import { appAtomRegistry, subscribeAtomChanges } from "./rpc/atomRegistry";
import { localEnvironmentIdAtom } from "./state/primaryEnvironment";
import { themeServerEnvironmentThemesAtom } from "./state/server";
import { fetchPublishedThemeBackgroundBlob } from "./state/themeBackgrounds";
import { getCustomThemes, getThemeDefinition } from "./themePalette";
import {
  getCustomThemeBackgroundUrls,
  getCustomThemeBackgroundVersion,
  loadCustomThemeBackground,
  subscribeToCustomThemeBackgrounds,
} from "./themeBackgroundStore";
import {
  revokeThemeBackgroundUrls,
  selectThemeBackgroundUrl,
  themeBackgroundUrlsFromBlob,
  type ThemeBackgroundUrls,
} from "./themeBackgroundStill";

const THEME_BACKGROUND_VARIABLE = "--theme-background-image";
/** Marks html so index.css can paint the wallpaper behind chrome (see [data-theme-background]). */
const THEME_BACKGROUND_ATTR = "themeBackground";
const THEME_BACKGROUND_ANIMATED_ATTR = "themeBackgroundAnimated";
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

let animateBackgrounds = false;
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

export function setAnimateBackgrounds(enabled: boolean): void {
  if (animateBackgrounds === enabled) return;
  animateBackgrounds = enabled;
  show(wanted.urls, { owned: wanted.owned });
}

function isWindowInUse(): boolean {
  if (typeof document === "undefined") return true;
  return document.hasFocus() || !!document.activeElement?.matches("iframe, webview");
}

function shouldPlay(urls: ThemeBackgroundUrls | null): boolean {
  if (!animateBackgrounds || urls === null) return false;
  if (urls.stillUrl === undefined) return false;
  if (prefersReducedMotion || documentHidden || !windowInUse) return false;
  return true;
}

function syncDefaultBackgroundRule(): void {
  if (typeof document === "undefined") return;
  const css =
    previewCss ??
    (appliedThemeId === undefined ? undefined : getThemeDefinition(appliedThemeId)?.css);
  const placedByTheme = typeof css === "string" && css.includes(THEME_BACKGROUND_VARIABLE);
  const root = document.documentElement;
  if (paintedUrl !== null && !placedByTheme) root.dataset[THEME_BACKGROUND_ATTR] = "";
  else delete root.dataset[THEME_BACKGROUND_ATTR];
}

function paint(
  nextUrl: string | null,
  urls: ThemeBackgroundUrls | null,
  playing: boolean,
  options?: { readonly owned?: boolean },
): void {
  const root = document.documentElement;
  if (nextUrl === null) root.style.removeProperty(THEME_BACKGROUND_VARIABLE);
  else root.style.setProperty(THEME_BACKGROUND_VARIABLE, `url("${nextUrl}")`);
  if (playing) root.dataset[THEME_BACKGROUND_ANIMATED_ATTR] = "";
  else delete root.dataset[THEME_BACKGROUND_ANIMATED_ATTR];
  if (ownsUrls && currentUrls !== null && currentUrls !== urls) {
    revokeThemeBackgroundUrls(currentUrls);
  }
  currentUrls = urls;
  ownsUrls = options?.owned === true && urls !== null;
  paintedUrl = nextUrl;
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
  appliedThemeId = themeId;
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
  const load = () => {
    fetchPublishedThemeBackgroundBlob(themeId, controller.signal)
      .then((blob) => (blob === null ? null : themeBackgroundUrlsFromBlob(blob)))
      .then((urls) => {
        if (controller.signal.aborted) {
          if (urls !== null) revokeThemeBackgroundUrls(urls);
          return;
        }
        if (urls === null) failed();
        else {
          loading = null;
          show(urls, { owned: true });
        }
      }, failed);
  };
  load();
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
    if (previewCss === null) applyThemeBackground(appliedThemeId);
  };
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
