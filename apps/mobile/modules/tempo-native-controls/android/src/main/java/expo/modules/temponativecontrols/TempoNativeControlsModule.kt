package expo.modules.temponativecontrols

import android.content.ComponentName
import android.content.pm.PackageManager
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.text.format.DateFormat
import androidx.annotation.RequiresApi
import androidx.core.content.FileProvider
import androidx.core.view.WindowCompat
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

class TempoNativeControlsModule : Module() {
  private var filePreviewPromise: Promise? = null

  override fun definition() = ModuleDefinition {
    Name("TempoNativeControls")

    AsyncFunction("setScoutIcon") { name: String ->
      val context = appContext.reactContext ?: return@AsyncFunction false
      setScoutIcon(context, name)
    }

    // React Native sets this once, at launch, from the system theme rather than the app's.
    AsyncFunction("setNavigationBarStyle") { light: Boolean ->
      // Below Android 10, React Native paints the navigation bar color itself.
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return@AsyncFunction
      val window = appContext.currentActivity?.window ?: return@AsyncFunction
      val controller = WindowCompat.getInsetsController(window, window.decorView)
      controller.isAppearanceLightNavigationBars = light
    }.runOnQueue(Queues.MAIN)

    Function("is24HourFormat") {
      val context = appContext.reactContext ?: error("The app is not active.")
      DateFormat.is24HourFormat(context)
    }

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

private const val EXTRA_LAUNCH_INTENT_CONSUMED = "com.tempotools.tempo.LAUNCH_INTENT_CONSUMED"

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
