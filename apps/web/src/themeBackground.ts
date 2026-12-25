import {
  type BackgroundEffect,
  type BackgroundMotionSpeed,
  type BackgroundStillMotion,
} from "@drgloo/contracts/settings";
import { appAtomRegistry, subscribeAtomChanges } from "./rpc/atomRegistry";
import { localEnvironmentIdAtom } from "./state/primaryEnvironment";
import { themeServerEnvironmentThemesAtom } from "./state/server";
import { fetchPublishedThemeBackgroundBlob } from "./state/themeBackgrounds";
import { applyBackgroundMotion } from "./themeBackgroundMotion";
import { getCustomThemes, getThemeDefinition } from "./themePalette";
import {
  getCustomThemeBackgroundUrls,
  getCustomThemeBackgroundVersion,
  loadCustomThemeBackground,
  subscribeToCustomThemeBackgrounds,
} from "./themeBackgroundStore";
import {
  prunePublishedVideoCache,
  readPublishedVideoCache,
  writePublishedVideoCache,
} from "./themeBackgroundPublishedCache";
import {
  revokeThemeBackgroundUrls,
  selectThemeBackgroundUrl,
  themeBackgroundUrlsFromBlob,
  type ThemeBackgroundUrls,
} from "./themeBackgroundStill";

const THEME_BACKGROUND_VARIABLE = "--theme-background-image";
const THEME_BACKGROUND_NEXT_VARIABLE = "--theme-background-image-next";
/** Marks html so index.css can paint the wallpaper behind chrome (see [data-theme-background]). */
const THEME_BACKGROUND_ATTR = "themeBackground";
const THEME_BACKGROUND_ANIMATED_ATTR = "themeBackgroundAnimated";
const THEME_BACKGROUND_CROSSFADE_ATTR = "themeBackgroundCrossfade";
const THEME_BACKGROUND_VIDEO_ATTR = "data-theme-background-video";
const CROSSFADE_MS = 200;
const RETRY_DELAYS_MS = [1_000, 2_000, 4_000, 8_000];

// The editor's draft preview replaces the root's theme id, so retries track this instead.
let appliedThemeId: string | undefined;
let shownKey: string | null = null;
let loading: AbortController | null = null;
let currentUrls: ThemeBackgroundUrls | null = null;
/** Object URLs from IndexedDB are owned by the store; published and preview URLs are revoked here. */
let ownsUrls = false;
/** Owned URLs waiting on decode; revoked if a newer `show` supersedes them before paint. */
let pendingOwnedUrls: ThemeBackgroundUrls | null = null;
let paintedUrl: string | null = null;
/** The latest image asked for. It can still be decoding, so play-state changes re-show this one. */
let wanted: { readonly urls: ThemeBackgroundUrls | null; readonly owned: boolean } = {
  urls: null,
  owned: false,
};
let showGeneration = 0;
let videoElement: HTMLVideoElement | null = null;
let videoPlaybackFailed = false;
let crossfadeTimer: ReturnType<typeof setTimeout> | null = null;

let animateBackgrounds = false;
let backgroundPauseOnBlur = false;
let backgroundPlaybackSpeed = 1 as 0.5 | 0.75 | 1;
let backgroundStillMotion: BackgroundStillMotion = "none";
/** Per-theme choices, or `null` while every theme shares `backgroundStillMotion`. */
let backgroundStillMotionByTheme: Readonly<Record<string, BackgroundStillMotion>> | null = null;
let backgroundMotionSpeed: BackgroundMotionSpeed = 1;
let backgroundEffect: BackgroundEffect = "none";
let agentActive = false;
let prefersReducedMotion = false;
let documentHidden = false;
let windowInUse = true;

const displayListeners = new Set<() => void>();

// The editor's draft CSS decides the default rule while its preview is showing.
let previewCss: string | null = null;

function notifyDisplay(): void {
  for (const listener of displayListeners) listener();
}

export function subscribeThemeBackgroundDisplay(listener: () => void): () => void {
  displayListeners.add(listener);
  return () => displayListeners.delete(listener);
}

/** The URL currently painted for the wallpaper and editor thumbnail. */
export function getThemeBackgroundDisplayUrl(): string | null {
  return paintedUrl;
}

/** The theme whose background is applied, which is the one per-theme motion is saved under. */
export function getThemeBackgroundThemeId(): string | undefined {
  return appliedThemeId;
}

/** The mounted video element, if any. Exposed for tests. */
export function getThemeBackgroundVideoElement(): HTMLVideoElement | null {
  return videoElement;
}

/** Reactive video `src` for `useSyncExternalStore` consumers such as the editor thumbnail. */
export function getThemeBackgroundVideoSrc(): string | null {
  return videoElement?.src || null;
}

export function setAnimateBackgrounds(enabled: boolean): void {
  if (animateBackgrounds === enabled) return;
  animateBackgrounds = enabled;
  show(wanted.urls, { owned: wanted.owned });
}

export function setBackgroundPauseOnBlur(enabled: boolean): void {
  if (backgroundPauseOnBlur === enabled) return;
  backgroundPauseOnBlur = enabled;
  show(wanted.urls, { owned: wanted.owned });
}

export function setBackgroundPlaybackSpeed(speed: 0.5 | 0.75 | 1): void {
  if (backgroundPlaybackSpeed === speed) return;
  backgroundPlaybackSpeed = speed;
  show(wanted.urls, { owned: wanted.owned });
}

export function setBackgroundStillMotion(motion: BackgroundStillMotion): void {
  if (backgroundStillMotion === motion) return;
  backgroundStillMotion = motion;
  show(wanted.urls, { owned: wanted.owned });
}

export function setBackgroundStillMotionByTheme(
  byTheme: Readonly<Record<string, BackgroundStillMotion>> | null,
): void {
  if (backgroundStillMotionByTheme === byTheme) return;
  backgroundStillMotionByTheme = byTheme;
  show(wanted.urls, { owned: wanted.owned });
}

export function setBackgroundMotionSpeed(speed: BackgroundMotionSpeed): void {
  if (backgroundMotionSpeed === speed) return;
  backgroundMotionSpeed = speed;
  syncMotion(currentUrls);
}

export function setBackgroundEffect(effect: BackgroundEffect): void {
  if (backgroundEffect === effect) return;
  backgroundEffect = effect;
  show(wanted.urls, { owned: wanted.owned });
}

/** Whether any agent is working, which is what the Activity motion follows. */
export function setBackgroundAgentActive(active: boolean): void {
  if (agentActive === active) return;
  agentActive = active;
  syncMotion(currentUrls);
}

function isWindowInUse(): boolean {
  if (typeof document === "undefined") return true;
  return document.hasFocus() || !!document.activeElement?.matches("iframe, webview");
}

function activeThemeCss(): string | undefined {
  return (
    previewCss ??
    (appliedThemeId === undefined ? undefined : getThemeDefinition(appliedThemeId)?.css)
  );
}

function themePlacesBackgroundImage(css: string | undefined): boolean {
  return typeof css === "string" && css.includes(THEME_BACKGROUND_VARIABLE);
}

function themeStylesVideoElement(css: string | undefined): boolean {
  return typeof css === "string" && css.includes(THEME_BACKGROUND_VIDEO_ATTR);
}

function pauseConditionsActive(): boolean {
  return prefersReducedMotion || documentHidden || (backgroundPauseOnBlur && !windowInUse);
}

function shouldPlay(urls: ThemeBackgroundUrls | null): boolean {
  if (!animateBackgrounds || urls === null) return false;
  if (urls.kind === "static") return false;
  if (urls.kind === "video" && videoPlaybackFailed) return false;
  if (pauseConditionsActive()) return false;
  return true;
}

/** The motion for the applied theme: its own choice when per-theme motion is on, else the shared one. */
function stillMotion(): BackgroundStillMotion {
  const own =
    appliedThemeId === undefined ? undefined : backgroundStillMotionByTheme?.[appliedThemeId];
  return own ?? backgroundStillMotion;
}

function shouldMove(urls: ThemeBackgroundUrls | null): boolean {
  if (!animateBackgrounds || stillMotion() === "none" || urls?.kind !== "static") return false;
  if (themePlacesBackgroundImage(activeThemeCss())) return false;
  return true;
}

/** Effects sit on the default layers, so they follow any kind of background Tempo places itself. */
function shouldShowEffect(urls: ThemeBackgroundUrls | null): boolean {
  if (!animateBackgrounds || backgroundEffect === "none" || urls === null) return false;
  if (themePlacesBackgroundImage(activeThemeCss())) return false;
  return true;
}

function shouldMountVideo(urls: ThemeBackgroundUrls | null): boolean {
  if (!animateBackgrounds || urls?.kind !== "video" || videoPlaybackFailed) return false;
  const css = activeThemeCss();
  if (themePlacesBackgroundImage(css) && !themeStylesVideoElement(css)) return false;
  return true;
}

function removeVideoElement(): void {
  if (videoElement === null) return;
  videoElement.pause();
  videoElement.removeAttribute("src");
  videoElement.load();
  videoElement.remove();
  videoElement = null;
}

function syncVideoElement(urls: ThemeBackgroundUrls | null, playing: boolean): void {
  if (typeof document === "undefined") return;
  if (!shouldMountVideo(urls)) {
    removeVideoElement();
    return;
  }
  if (videoElement === null) {
    const video = document.createElement("video");
    video.setAttribute(THEME_BACKGROUND_VIDEO_ATTR, "");
    video.muted = true;
    video.loop = true;
    video.playsInline = true;
    video.disablePictureInPicture = true;
    video.setAttribute("aria-hidden", "true");
    video.tabIndex = -1;
    video.style.cssText =
      "position:fixed;inset:0;width:100%;height:100%;object-fit:cover;z-index:-1;pointer-events:none;";
    video.addEventListener("error", () => {
      videoPlaybackFailed = true;
      removeVideoElement();
      refreshPlayState();
    });
    document.body.prepend(video);
    videoElement = video;
  }
  if (videoElement.src !== urls!.fileUrl) {
    videoElement.src = urls!.fileUrl;
  }
  videoElement.playbackRate = backgroundPlaybackSpeed;
  if (playing) {
    void videoElement.play().catch(() => {
      videoPlaybackFailed = true;
      removeVideoElement();
      refreshPlayState();
    });
  } else {
    videoElement.pause();
  }
}

function syncDefaultBackgroundRule(): void {
  if (typeof document === "undefined") return;
  const placedByTheme = themePlacesBackgroundImage(activeThemeCss());
  const root = document.documentElement;
  if (paintedUrl !== null && !placedByTheme) root.dataset[THEME_BACKGROUND_ATTR] = "";
  else delete root.dataset[THEME_BACKGROUND_ATTR];
}

function clearCrossfade(root: HTMLElement): void {
  if (crossfadeTimer !== null) {
    clearTimeout(crossfadeTimer);
    crossfadeTimer = null;
  }
  delete root.dataset[THEME_BACKGROUND_CROSSFADE_ATTR];
  root.style.removeProperty(THEME_BACKGROUND_NEXT_VARIABLE);
}

function stageCrossfade(root: HTMLElement, fromUrl: string, toUrl: string): void {
  if (prefersReducedMotion) {
    root.style.setProperty(THEME_BACKGROUND_VARIABLE, `url("${toUrl}")`);
    clearCrossfade(root);
    return;
  }
  clearCrossfade(root);
  root.style.setProperty(THEME_BACKGROUND_VARIABLE, `url("${fromUrl}")`);
  root.style.setProperty(THEME_BACKGROUND_NEXT_VARIABLE, `url("${toUrl}")`);
  // Force style flush so the transition runs from opacity 0 → 1.
  void root.offsetWidth;
  root.dataset[THEME_BACKGROUND_CROSSFADE_ATTR] = "";
  crossfadeTimer = setTimeout(() => {
    root.style.setProperty(THEME_BACKGROUND_VARIABLE, `url("${toUrl}")`);
    clearCrossfade(root);
  }, CROSSFADE_MS);
}

function syncMotion(urls: ThemeBackgroundUrls | null): void {
  if (typeof document === "undefined") return;
  applyBackgroundMotion({
    motion: shouldMove(urls) ? stillMotion() : "none",
    effect: shouldShowEffect(urls) ? backgroundEffect : "none",
    speed: backgroundMotionSpeed,
    paused: pauseConditionsActive(),
    agentActive,
  });
}

function paint(
  nextUrl: string | null,
  urls: ThemeBackgroundUrls | null,
  playing: boolean,
  options?: { readonly owned?: boolean },
): void {
  const root = document.documentElement;
  const previousUrl = paintedUrl;
  const canCrossfade =
    urls?.kind === "animated-image" &&
    previousUrl !== null &&
    nextUrl !== null &&
    previousUrl !== nextUrl &&
    !themePlacesBackgroundImage(activeThemeCss());
  if (nextUrl === null) {
    root.style.removeProperty(THEME_BACKGROUND_VARIABLE);
    clearCrossfade(root);
  } else if (canCrossfade) {
    stageCrossfade(root, previousUrl!, nextUrl);
  } else {
    root.style.setProperty(THEME_BACKGROUND_VARIABLE, `url("${nextUrl}")`);
    clearCrossfade(root);
  }
  if (playing || shouldMove(urls)) root.dataset[THEME_BACKGROUND_ANIMATED_ATTR] = "";
  else delete root.dataset[THEME_BACKGROUND_ANIMATED_ATTR];
  if (ownsUrls && currentUrls !== null && currentUrls !== urls) {
    revokeThemeBackgroundUrls(currentUrls);
  }
  if (currentUrls !== urls) videoPlaybackFailed = false;
  currentUrls = urls;
  ownsUrls = options?.owned === true && urls !== null;
  paintedUrl = nextUrl;
  syncVideoElement(urls, playing);
  syncMotion(urls);
  syncDefaultBackgroundRule();
  notifyDisplay();
}

async function decodeUrl(url: string): Promise<void> {
  if (typeof Image === "undefined") return;
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
  } catch {
    // Swap anyway; hanging on the previous frame is worse than a failed decode.
  }
}

function show(urls: ThemeBackgroundUrls | null, options?: { readonly owned?: boolean }): void {
  if (typeof document === "undefined") return;
  const generation = ++showGeneration;
  wanted = { urls, owned: options?.owned === true && urls !== null };
  const playing = shouldPlay(urls);
  const nextUrl = urls === null ? null : selectThemeBackgroundUrl(urls, playing);
  if (pendingOwnedUrls !== null && pendingOwnedUrls !== urls) {
    revokeThemeBackgroundUrls(pendingOwnedUrls);
    pendingOwnedUrls = null;
  }
  if (options?.owned === true && urls !== null && urls !== currentUrls) {
    pendingOwnedUrls = urls;
  }
  const apply = () => {
    if (generation !== showGeneration) return;
    pendingOwnedUrls = null;
    paint(nextUrl, urls, playing, options);
  };
  if (nextUrl !== null && nextUrl !== paintedUrl && typeof Image !== "undefined") {
    void decodeUrl(nextUrl).then(apply);
    return;
  }
  apply();
}

/**
 * Sets `--theme-background-image` to the image for `themeId`, or clears it.
 * Custom themes use IndexedDB; published themes use the signed asset URL.
 * A custom theme without a local image does not fall through to a published one.
 */
export function applyThemeBackground(themeId: string | undefined): void {
  if (typeof document === "undefined") return;
  previewCss = null;
  const themeChanged = appliedThemeId !== themeId;
  appliedThemeId = themeId;
  // Two themes without a background share a key and return early below, so tell listeners here.
  if (themeChanged) notifyDisplay();
  const customTheme =
    themeId !== undefined && getCustomThemes().some((theme) => theme.id === themeId);
  if (customTheme && themeId !== undefined) {
    const urls = getCustomThemeBackgroundUrls(themeId);
    const key = `custom:${themeId}:${getCustomThemeBackgroundVersion(themeId)}:${urls === undefined}`;
    if (key === shownKey) {
      syncDefaultBackgroundRule();
      return;
    }
    shownKey = key;
    loading?.abort();
    loading = null;
    show(urls === undefined ? null : urls);
    if (urls === undefined) void loadCustomThemeBackground(themeId);
    return;
  }

  const environmentId = appAtomRegistry.get(localEnvironmentIdAtom);
  const revision =
    themeId === undefined
      ? undefined
      : appAtomRegistry.get(themeServerEnvironmentThemesAtom)?.find((theme) => theme.id === themeId)
          ?.background;
  const key =
    environmentId === null || themeId === undefined || revision === undefined
      ? null
      : JSON.stringify([environmentId, themeId, revision]);
  if (key === shownKey) {
    syncDefaultBackgroundRule();
    return;
  }
  shownKey = key;
  loading?.abort();
  loading = null;
  // The previous image must not show under the next theme while it loads.
  show(null);
  if (environmentId === null || themeId === undefined || key === null) return;
  const controller = new AbortController();
  loading = controller;
  let retries = 0;
  const failed = () => {
    if (controller.signal.aborted) return;
    const delay = RETRY_DELAYS_MS[retries++];
    if (delay !== undefined) {
      // Transient HTTP failures may never produce a browser online event.
      const timer = setTimeout(load, delay);
      controller.signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
      return;
    }
    loading = null;
    // Lets the next repaint or `online` event try again.
    shownKey = null;
  };
  const cacheKey = {
    environmentId,
    themeId,
    revision: revision!,
  };
  const load = () => {
    void (async () => {
      try {
        const cached = await readPublishedVideoCache(cacheKey);
        if (controller.signal.aborted) return;
        if (cached !== null) {
          const fileUrl = URL.createObjectURL(cached.blob);
          const stillUrl = cached.poster === null ? null : URL.createObjectURL(cached.poster);
          const urls: ThemeBackgroundUrls = { kind: "video", fileUrl, stillUrl };
          if (controller.signal.aborted) {
            revokeThemeBackgroundUrls(urls);
            return;
          }
          loading = null;
          show(urls, { owned: true });
          return;
        }
        const blob = await fetchPublishedThemeBackgroundBlob(themeId, controller.signal);
        if (controller.signal.aborted) return;
        if (blob === null) {
          failed();
          return;
        }
        const urls = await themeBackgroundUrlsFromBlob(blob);
        if (controller.signal.aborted) {
          revokeThemeBackgroundUrls(urls);
          return;
        }
        loading = null;
        show(urls, { owned: true });
        if (urls.kind === "video") {
          const poster =
            typeof urls.stillUrl === "string"
              ? await fetch(urls.stillUrl).then((response) => response.blob())
              : null;
          void writePublishedVideoCache(cacheKey, blob, poster);
        }
      } catch {
        failed();
      }
    })();
  };
  load();
}

function prunePublishedCaches(): void {
  const environmentId = appAtomRegistry.get(localEnvironmentIdAtom);
  if (environmentId === null) return;
  const themes = appAtomRegistry.get(themeServerEnvironmentThemesAtom) ?? [];
  const published = new Set(
    themes.filter((theme) => theme.background !== undefined).map((theme) => theme.id),
  );
  void prunePublishedVideoCache(environmentId, published);
}

function refreshPlayState(): void {
  if (wanted.urls !== null) show(wanted.urls, { owned: wanted.owned });
}

/**
 * A new image revision does not change the palette, so it does not repaint the theme.
 * Coming back online retries a download that failed; a shown image is left alone.
 */
export function startThemeBackground(): () => void {
  const media =
    typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
  prefersReducedMotion = media?.matches === true;
  documentHidden = typeof document !== "undefined" && document.hidden;
  windowInUse = isWindowInUse();

  const onMotion = () => {
    prefersReducedMotion = media?.matches === true;
    refreshPlayState();
  };
  const onVisibility = () => {
    documentHidden = document.hidden;
    refreshPlayState();
  };
  const onFocusChange = () => {
    windowInUse = isWindowInUse();
    refreshPlayState();
  };

  media?.addEventListener("change", onMotion);
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("focus", onFocusChange);
  window.addEventListener("blur", onFocusChange);

  const reapply = () => {
    prunePublishedCaches();
    if (previewCss === null) applyThemeBackground(appliedThemeId);
  };
  prunePublishedCaches();
  const unsubscribeServer = subscribeAtomChanges(themeServerEnvironmentThemesAtom, reapply);
  const unsubscribeCustom = subscribeToCustomThemeBackgrounds(reapply);
  window.addEventListener("online", reapply);
  return () => {
    media?.removeEventListener("change", onMotion);
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("focus", onFocusChange);
    window.removeEventListener("blur", onFocusChange);
    unsubscribeServer();
    unsubscribeCustom();
    window.removeEventListener("online", reapply);
    loading?.abort();
    loading = null;
    shownKey = null;
    previewCss = null;
    removeVideoElement();
    show(null);
  };
}

/**
 * Shows the theme editor's draft image (or none) with the draft CSS. The next
 * `applyThemeBackground` ends the preview and paints the active theme again.
 */
export function previewThemeBackground(blob: Blob | null, css: string): void {
  if (typeof document === "undefined") return;
  previewCss = css;
  shownKey = null;
  loading?.abort();
  loading = null;
  if (blob === null) {
    show(null);
    return;
  }
  const controller = new AbortController();
  loading = controller;
  void themeBackgroundUrlsFromBlob(blob).then((urls) => {
    if (controller.signal.aborted) {
      revokeThemeBackgroundUrls(urls);
      return;
    }
    loading = null;
    show(urls, { owned: true });
  });
}
