package expo.modules.temponativecontrols

import android.content.ComponentName
import android.content.pm.PackageManager
import android.app.UiModeManager
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.text.format.DateFormat
import android.view.WindowManager
import androidx.annotation.RequiresApi
import androidx.core.content.FileProvider
import androidx.core.view.WindowCompat
import com.facebook.react.bridge.ReactContext
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.URI
import java.util.zip.GZIPInputStream
import java.util.zip.GZIPOutputStream
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient

class TempoNativeControlsModule : Module() {
  private var filePreviewPromise: Promise? = null
  private var idleFrameSignals: IdleFrameSignals? = null

  // Expo keeps its fetch client private. Found by type, because release builds rename the field.
  private fun fetchClient(): OkHttpClient? {
    val fetch = appContext.registry.getModule("ExpoFetchModule")
    return fetch?.javaClass?.declaredFields.orEmpty()
      .filter { Lazy::class.java.isAssignableFrom(it.type) }
      .map { it.apply { isAccessible = true }.get(fetch) as Lazy<*> }
      .firstNotNullOfOrNull { if (it.isInitialized()) it.value as? OkHttpClient else null }
  }

  @Suppress("LongMethod") // One entry per native function.
  override fun definition() = ModuleDefinition {
    Name("TempoNativeControls")

    AsyncFunction("setScoutIcon") { name: String ->
      val context = appContext.reactContext ?: return@AsyncFunction false
      setScoutIcon(context, name)
    }

    AsyncFunction("setApplicationNightMode", ::setApplicationNightMode)

    AsyncFunction("setNavigationBarStyle", ::setNavigationBarStyle).runOnQueue(Queues.MAIN)

    Function("is24HourFormat") {
      val context = appContext.reactContext ?: error("The app is not active.")
      DateFormat.is24HourFormat(context)
    }

    // Best effort: a failure here must not fail the request that follows.
    Function("dropIdleFetchConnections") {
      runCatching { fetchClient()?.connectionPool?.evictAll() }
      Unit
    }

    // Synchronous, so it runs on the JS thread it watches.
    Function("enableIdleFrames") {
      val context = appContext.reactContext as? ReactContext
      if (idleFrameSignals == null && context != null) {
        idleFrameSignals = IdleFrameSignals.attach(context)
      }
    }

    OnDestroy { idleFrameSignals?.detach() }

    AsyncFunction("consumeLaunchIntent", ::consumeLaunchIntent).runOnQueue(Queues.MAIN)

    AsyncFunction("generateDpopKey") { TempoDpopKeys.generate() }

    AsyncFunction("dpopKeyMatches", TempoDpopKeys::matches)

    AsyncFunction("signDpop") { key: ByteArray, input: ByteArray -> TempoDpopKeys.sign(key, input) }

    // On the JS thread: a launch connect signs before the UI modules load.
    Function("dpopKeyMatchesSync") { privateKey: ByteArray, publicKey: ByteArray ->
      TempoDpopKeys.matches(privateKey, publicKey)
    }

    Function("signDpopSync") { key: ByteArray, input: ByteArray -> TempoDpopKeys.sign(key, input) }

    Function("launchURLNow") { appContext.currentActivity?.intent?.dataString }

    Function("isProtectedDataAvailableSync") { true }

    AsyncFunction("compressText", ::compressText)

    AsyncFunction("decompressText", ::decompressText)

    AsyncFunction("openFile") { uri: String, mimeType: String, promise: Promise ->
      openFilePreview(uri, mimeType, promise)
    }

    // Off the shared module queue: copying a long video must not hold up other native calls.
    AsyncFunction("saveToMediaLibrary").Coroutine { uri: String, mimeType: String, name: String ->
      val context = appContext.reactContext ?: error("The app is not active.")
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        withContext(Dispatchers.IO) { saveToMediaLibrary(context, Uri.parse(uri), mimeType, name) }
      } else {
        error("Saving to the gallery needs Android 10 or later.")
      }
    }

    // False when the content is longer than maxBytes; no copy is left then or after a failure.
    AsyncFunction("copyContentWithinLimit").Coroutine { uri: String, to: String, maxBytes: Long ->
      val context = appContext.reactContext ?: error("The app is not active.")
      withContext(Dispatchers.IO) { copyContentWithinLimit(context, uri, to, maxBytes) }
    }

    OnActivityResult { _, (requestCode) ->
      if (requestCode == 7343) {
        filePreviewPromise?.resolve(null)
        filePreviewPromise = null
      }
    }

    Function("getShowcasePairingUrl") {
      appContext.currentActivity?.intent?.getStringExtra("showcasePairingUrl")
    }

    Function("getShowcaseScene") { readShowcaseScene() }

    // The palette is fixed for the whole capture, so it only ever arrives as a
    // launch extra — unlike the scene, which the runner rewrites in place.
    Function("getShowcaseTheme") {
      appContext.currentActivity?.intent?.getStringExtra("showcaseTheme")
    }

    Function("prepareShowcaseCapture") {
      // Android app data is cleared by the host runner before launch.
    }

    Function("markShowcaseReady") { scene: String ->
      appContext.reactContext
        ?.filesDir
        ?.resolve("tempo-showcase-ready")
        ?.writeText(scene)
    }
  }

  private fun setApplicationNightMode(mode: String) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
    val manager = appContext.reactContext?.getSystemService(UiModeManager::class.java) ?: return
    val nightMode = when (mode) {
      "dark" -> UiModeManager.MODE_NIGHT_YES
      "light" -> UiModeManager.MODE_NIGHT_NO
      else -> UiModeManager.MODE_NIGHT_AUTO
    }
    manager.setApplicationNightMode(nightMode)
  }

  // React Native sets this once, at launch, from the system theme rather than the app's.
  @Suppress("DEPRECATION")
  private fun setNavigationBarStyle(light: Boolean, backgroundColor: Int?) {
    val window = appContext.currentActivity?.window ?: return
    WindowCompat.setDecorFitsSystemWindows(window, false)
    if (backgroundColor != null) {
      window.decorView.setBackgroundColor(backgroundColor)
    }
    window.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_NAVIGATION)
    window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS)
    window.navigationBarColor = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      Color.TRANSPARENT
    } else {
      Color.BLACK
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      window.isNavigationBarContrastEnforced = false
    }
    val controller = WindowCompat.getInsetsController(window, window.decorView)
    controller.isAppearanceLightNavigationBars = light
  }

  private fun compressText(text: String): ByteArray {
    val data = ByteArrayOutputStream()
    GZIPOutputStream(data).use { it.write(text.toByteArray()) }
    return data.toByteArray()
  }

  private fun decompressText(data: ByteArray): String =
    GZIPInputStream(data.inputStream()).bufferedReader().use { it.readText() }

  // Clears a consumed cold-start navigation intent so an in-process JS reload
  // (such as an expo-updates background restart) or activity recreation cannot reopen the same thread.
  private fun consumeLaunchIntent(kind: String): Boolean {
    val activity = appContext.currentActivity
    val currentIntent = activity?.intent ?: return false
    val consumable = isConsumableLaunchIntent(
      currentIntent.action,
      currentIntent.dataString,
      kind,
      currentIntent.extras?.containsKey("google.message_id") == true
    )
    if (consumable) {
      activity.intent = Intent(Intent.ACTION_MAIN)
        .addCategory(Intent.CATEGORY_LAUNCHER)
        .putExtra(EXTRA_LAUNCH_INTENT_CONSUMED, true)
    }
    return consumable
  }
}

private fun scoutIconAliases(pm: PackageManager, pkg: String): List<ComponentName> {
  @Suppress("DEPRECATION")
  val info = pm.getPackageInfo(
    pkg,
    PackageManager.GET_ACTIVITIES or PackageManager.MATCH_DISABLED_COMPONENTS
  )
  return info.activities.orEmpty()
    .filter { it.targetActivity != null && it.name.startsWith("$pkg.scout_") }
    .map { ComponentName(pkg, it.name) }
}

private fun isScoutIconEnabled(pm: PackageManager, alias: ComponentName, pkg: String): Boolean =
  when (pm.getComponentEnabledSetting(alias)) {
    PackageManager.COMPONENT_ENABLED_STATE_DEFAULT ->
      alias.className == "$pkg.scout_mint_classic"
    PackageManager.COMPONENT_ENABLED_STATE_ENABLED -> true
    else -> false
  }

private fun setScoutIcon(context: Context, name: String): Boolean {
  val pm = context.packageManager
  val pkg = context.packageName
  val target = ComponentName(pkg, "$pkg.$name")
  val aliases = scoutIconAliases(pm, pkg)
  if (target !in aliases) return false
  val active = aliases.filter { isScoutIconEnabled(pm, it, pkg) }
  // Enable the replacement first so even an interrupted switch leaves a launcher.
  if (target !in active) {
    pm.setComponentEnabledSetting(
      target,
      PackageManager.COMPONENT_ENABLED_STATE_ENABLED,
      PackageManager.DONT_KILL_APP
    )
  }
  for (alias in active) {
    if (alias == target) continue
    pm.setComponentEnabledSetting(
      alias,
      PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
      PackageManager.DONT_KILL_APP
    )
  }
  return true
}

private const val EXTRA_LAUNCH_INTENT_CONSUMED = "com.drgloo.tempo.LAUNCH_INTENT_CONSUMED"

internal fun isConsumableLaunchIntent(
  action: String?,
  dataString: String?,
  kind: String,
  hasNotification: Boolean
): Boolean = when (kind) {
  "url" -> {
    val host = dataString?.let { Uri.parse(it).host }
    dataString != null &&
      host != "expo-development-client" &&
      host != "expo-sharing" &&
      (action == Intent.ACTION_VIEW || action == "android.nfc.action.NDEF_DISCOVERED")
  }
  "shortcut" -> action == "expo.modules.quickactions.SHORTCUT"
  "notification" -> {
    val host = dataString?.let { Uri.parse(it).host }
    hasNotification &&
      host !in setOf("expo-development-client", "expo-sharing") &&
      action !in setOf(Intent.ACTION_SEND, Intent.ACTION_SEND_MULTIPLE)
  }
  else -> false
}

private fun copyContentWithinLimit(
  context: Context,
  source: String,
  targetUri: String,
  maxBytes: Long
): Boolean {
  val target = File(URI(targetUri))
  var remaining = maxBytes
  runCatching {
    val input = context.contentResolver.openInputStream(Uri.parse(source))
      ?: error("The file is no longer available.")
    input.use { from ->
      target.outputStream().use { to ->
        val buffer = ByteArray(DEFAULT_BUFFER_SIZE)
        while (remaining >= 0) {
          val read = from.read(buffer, 0, minOf(buffer.size.toLong(), remaining + 1).toInt())
          if (read < 0) break
          remaining -= read
          if (remaining >= 0) to.write(buffer, 0, read)
        }
      }
    }
  }.onFailure { target.delete() }.getOrThrow()
  if (remaining < 0) target.delete()
  return remaining >= 0
}

// Android 10+ lets apps add their own media without a storage permission.
@RequiresApi(Build.VERSION_CODES.Q)
private fun saveToMediaLibrary(context: Context, source: Uri, mimeType: String, name: String) {
  val video = mimeType.startsWith("video/")
  val kind = if (video) "video" else "image"
  val resolver = context.contentResolver
  val values = ContentValues().apply {
    put(MediaStore.MediaColumns.DISPLAY_NAME, name)
    put(MediaStore.MediaColumns.MIME_TYPE, mimeType)
    put(
      MediaStore.MediaColumns.RELATIVE_PATH,
      "${if (video) Environment.DIRECTORY_MOVIES else Environment.DIRECTORY_PICTURES}/Tempo"
    )
    put(MediaStore.MediaColumns.IS_PENDING, 1)
  }
  val collection = if (video) {
    MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
  } else {
    MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
  }
  val target =
    resolver.insert(collection, values)
      ?: error("Could not create the $kind in the gallery.")
  runCatching {
    val input = resolver.openInputStream(source) ?: error("The $kind is no longer available.")
    input.use { from ->
      val output = resolver.openOutputStream(target) ?: error("Could not write the $kind.")
      output.use { from.copyTo(it) }
    }
    resolver.update(
      target,
      ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) },
      null,
      null
    )
  }.onFailure { resolver.delete(target, null, null) }.getOrThrow()
}
