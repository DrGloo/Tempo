import { EnvironmentId } from "@drgloo/contracts";
import { describe, expect, it, vi } from "vite-plus/test";

const query = vi.hoisted(() => vi.fn());
vi.mock(
  import("@drgloo/client-runtime/state/runtime"),
  () =>
    ({
      executeAtomQuery: query,
    }) as never,
);
vi.mock(import("./state/primaryEnvironment"), async () => {
  const { Atom } = await import("effect/reactivity");
  return { localEnvironmentIdAtom: Atom.make(EnvironmentId.make("host")) } as never;
});
vi.mock(import("./state/server"), async () => {
  const { Atom } = await import("effect/reactivity");
  return {
    themeServerEnvironmentThemesAtom: Atom.make([{ id: "nightfall", background: "revision-1" }]),
  } as never;
});
vi.mock(import("./state/session"), async () => {
  const { Atom } = await import("effect/reactivity");
  return {
    environmentSession: {
      preparedConnectionValueAtom: Atom.family(() =>
        Atom.make({ _tag: "Some", value: { httpBaseUrl: "https://example.com/" } }),
      ),
    },
  } as never;
});
vi.mock(
  import("./state/assets"),
  () =>
    ({
      assetEnvironment: { createUrl: vi.fn() },
    }) as never,
);

import { useFakeIndexedDb } from "../test/fakeIndexedDb";
import * as themeBackgroundStill from "./themeBackgroundStill";
import {
  applyThemeBackground,
  getThemeBackgroundVideoElement,
  previewThemeBackground,
  setAnimateBackgrounds,
  setBackgroundPauseOnBlur,
  setBackgroundPlaybackSpeed,
  setBackgroundStillMotion,
  startThemeBackground,
} from "./themeBackground";
import {
  deleteCustomThemeBackground,
  getCustomThemeBackgroundUrls,
  setCustomThemeBackground,
  subscribeToCustomThemeBackgrounds,
} from "./themeBackgroundStore";
import {
  CUSTOM_THEMES_STORAGE_KEY,
  getThemeDefinition,
  invalidateCustomThemes,
  removeCustomThemes,
  THEME_PREVIEW_ID,
} from "./themePalette";

const BACKGROUND = "--theme-background-image";
const image = new Blob(["image"], { type: "image/png" });
const offline = () => Promise.reject(new TypeError("Failed to fetch"));
const loaded = async () => ({ ok: true, blob: async () => image });

type MotionMedia = {
  matches: boolean;
  addEventListener: (type: string, listener: () => void) => void;
  removeEventListener: (type: string, listener: () => void) => void;
};

function setup(storage: Record<string, string> = {}) {
  vi.useFakeTimers();
  const properties = new Map<string, string>();
  const motionListeners = new Set<() => void>();
  const media: MotionMedia = {
    matches: false,
    addEventListener: (_type, listener) => motionListeners.add(listener),
    removeEventListener: (_type, listener) => motionListeners.delete(listener),
  };
  let hidden = false;
  let focused = true;
  let activeElement: { matches: (selector: string) => boolean } | null = null;
  const browser = Object.assign(new EventTarget(), {
    localStorage: {
      getItem: (key: string) => storage[key] ?? null,
      setItem: (key: string, value: string) => void (storage[key] = value),
    },
    matchMedia: (query: string) =>
      query.includes("prefers-reduced-motion")
        ? media
        : { matches: false, addEventListener() {}, removeEventListener() {} },
  });
  const indexedDb = useFakeIndexedDb();
  vi.stubGlobal("window", browser);
  vi.stubGlobal("matchMedia", browser.matchMedia);
  invalidateCustomThemes();
  const dataset = { themeId: "nightfall" } as DOMStringMap & {
    themeId: string;
    themeBackground?: string;
    themeBackgroundAnimated?: string;
    themeBackgroundDrift?: string;
    themeBackgroundDriftPaused?: string;
    themeBackgroundCrossfade?: string;
  };
  const bodyChildren: Array<{ remove: () => void }> = [];
  const documentStub = {
    documentElement: {
      dataset,
      style: {
        setProperty: (name: string, value: string) => properties.set(name, value),
        removeProperty: (name: string) => properties.delete(name),
      },
    },
    body: {
      prepend: (node: { remove: () => void }) => {
        bodyChildren.unshift(node);
      },
    },
    createElement: (tag: string) => {
      if (tag !== "video") throw new Error(`unexpected createElement(${tag})`);
      const listeners = new Map<string, Set<() => void>>();
      const video = {
        muted: false,
        loop: false,
        playsInline: false,
        disablePictureInPicture: false,
        tabIndex: 0,
        style: { cssText: "" },
        src: "",
        playbackRate: 1,
        paused: true,
        setAttribute: () => undefined,
        addEventListener: (type: string, listener: () => void) => {
          const set = listeners.get(type) ?? new Set();
          set.add(listener);
          listeners.set(type, set);
        },
        removeEventListener: (type: string, listener: () => void) => {
          listeners.get(type)?.delete(listener);
        },
        play: async () => {
          video.paused = false;
        },
        pause: () => {
          video.paused = true;
        },
        removeAttribute: (name: string) => {
          if (name === "src") video.src = "";
        },
        load: () => undefined,
        remove: () => {
          const index = bodyChildren.indexOf(video);
          if (index >= 0) bodyChildren.splice(index, 1);
        },
        dispatchError: () => {
          for (const listener of listeners.get("error") ?? []) listener();
        },
      };
      return video;
    },
    get hidden() {
      return hidden;
    },
    set hidden(value: boolean) {
      hidden = value;
    },
    hasFocus: () => focused,
    get activeElement() {
      return activeElement;
    },
    addEventListener: browser.addEventListener.bind(browser),
    removeEventListener: browser.removeEventListener.bind(browser),
  };
  vi.stubGlobal("document", documentStub);
  query.mockResolvedValue({ _tag: "Success", value: { relativeUrl: "/background.png" } });
  const fetchBackground = vi.fn<() => Promise<unknown>>(offline);
  vi.stubGlobal("fetch", fetchBackground);
  setAnimateBackgrounds(false);
  setBackgroundPauseOnBlur(false);
  const stop = startThemeBackground();
  return {
    properties,
    dataset,
    storage,
    indexedDb,
    browser,
    fetchBackground,
    media,
    motionListeners,
    setHidden: (value: boolean) => {
      hidden = value;
      browser.dispatchEvent(new Event("visibilitychange"));
    },
    setFocused: (value: boolean) => {
      focused = value;
      browser.dispatchEvent(new Event(value ? "focus" : "blur"));
    },
    setActiveElement: (element: { matches: (selector: string) => boolean } | null) => {
      activeElement = element;
      browser.dispatchEvent(new Event("blur"));
    },
    stop,
    [Symbol.dispose]() {
      stop();
      applyThemeBackground(undefined);
      setAnimateBackgrounds(false);
      setBackgroundPauseOnBlur(false);
      setBackgroundStillMotion("none");
      setBackgroundPlaybackSpeed(1);
      vi.unstubAllGlobals();
      invalidateCustomThemes();
      vi.useRealTimers();
    },
  };
}

describe("theme backgrounds", () => {
  it("retries a failed download after 1, 2, 4 and 8 seconds", async () => {
    using t = setup();
    t.fetchBackground
      .mockImplementationOnce(async () => new Response(null, { status: 503 }))
      .mockImplementationOnce(offline)
      .mockImplementationOnce(offline)
      .mockImplementationOnce(offline)
      .mockImplementation(loaded);

    applyThemeBackground("nightfall");
    await vi.advanceTimersByTimeAsync(0);
    for (const [delay, attempts] of [
      [1_000, 1],
      [2_000, 2],
      [4_000, 3],
      [8_000, 4],
    ] as const) {
      await vi.advanceTimersByTimeAsync(delay - 1);
      expect(t.fetchBackground).toHaveBeenCalledTimes(attempts);
      expect(t.properties.has(BACKGROUND)).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
    }
    expect(t.fetchBackground).toHaveBeenCalledTimes(5);
    expect(t.properties.get(BACKGROUND)).toMatch(/^url\("blob:/);
  });

  it("loads the background once when the browser comes back online after retries stop", async () => {
    using t = setup();
    applyThemeBackground("nightfall");
    await vi.advanceTimersByTimeAsync(30_000);
    expect(t.fetchBackground).toHaveBeenCalledTimes(5);
    expect(t.properties.has(BACKGROUND)).toBe(false);

    t.fetchBackground.mockImplementation(loaded);
    t.browser.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(0);
    expect(t.properties.get(BACKGROUND)).toMatch(/^url\("blob:/);

    t.browser.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(30_000);
    expect(t.fetchBackground).toHaveBeenCalledTimes(6);
  });

  it("keeps the shown background under a draft preview when the browser comes back online", async () => {
    using t = setup();
    t.fetchBackground.mockImplementation(loaded);
    applyThemeBackground("nightfall");
    await vi.advanceTimersByTimeAsync(0);
    const shown = t.properties.get(BACKGROUND);
    expect(shown).toMatch(/^url\("blob:/);

    document.documentElement.dataset.themeId = THEME_PREVIEW_ID;
    t.browser.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(0);
    expect(t.properties.get(BACKGROUND)).toBe(shown);
  });

  it.each(["theme change", "disposal"])("stops retrying after %s", async (reason) => {
    using t = setup();
    applyThemeBackground("nightfall");
    await vi.advanceTimersByTimeAsync(0);
    if (reason === "theme change") applyThemeBackground(undefined);
    else t.stop();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(t.fetchBackground).toHaveBeenCalledTimes(1);
  });

  it("shows no published background when a saved theme shares its id", async () => {
    using t = setup({
      [CUSTOM_THEMES_STORAGE_KEY]: JSON.stringify([
        {
          id: "nightfall",
          label: "Nightfall",
          appearance: "dark",
          colors: { canvas: "#162327", accent: "#cc3344" },
        },
      ]),
    });
    t.fetchBackground.mockImplementation(loaded);
    expect(getThemeDefinition("nightfall")?.colors.accent).toBeDefined();
    applyThemeBackground("nightfall");
    await vi.advanceTimersByTimeAsync(0);
    expect(t.fetchBackground).not.toHaveBeenCalled();
    expect(t.properties.has(BACKGROUND)).toBe(false);
  });

  describe("custom themes", () => {
    const customTheme = (id: string, css?: string) => ({
      id,
      label: id,
      appearance: "dark",
      colors: { canvas: "#162327", accent: "#cc3344" },
      ...(css === undefined ? {} : { css }),
    });
    const placedCss = "html { background: var(--theme-background-image) center / cover; }";
    const png = (label: string) => new Blob([label], { type: "image/png" });
    const withTheme = (id: string, css?: string) =>
      setup({ [CUSTOM_THEMES_STORAGE_KEY]: JSON.stringify([customTheme(id, css)]) });

    it("paints the device-local image of a custom theme and turns on the default placement", async () => {
      using t = withTheme("local-apply");
      t.indexedDb.seed("local-apply", png("stored"));
      applyThemeBackground("local-apply");
      expect(t.properties.has(BACKGROUND)).toBe(false);
      await vi.advanceTimersByTimeAsync(0);
      expect(t.properties.get(BACKGROUND)).toMatch(/^url\("blob:/);
      expect(t.dataset.themeBackground).toBe("");
      expect(t.fetchBackground).not.toHaveBeenCalled();
    });

    it("leaves the placement to theme CSS that references the variable", async () => {
      using t = withTheme("local-placed", placedCss);
      await setCustomThemeBackground("local-placed", png("one"));
      applyThemeBackground("local-placed");
      expect(t.properties.get(BACKGROUND)).toMatch(/^url\("blob:/);
      expect(t.dataset.themeBackground).toBeUndefined();
    });

    it("follows a CSS-only edit that adds or removes the variable without a reload", async () => {
      using t = withTheme("local-css");
      await setCustomThemeBackground("local-css", png("one"));
      applyThemeBackground("local-css");
      expect(t.dataset.themeBackground).toBe("");

      t.storage[CUSTOM_THEMES_STORAGE_KEY] = JSON.stringify([customTheme("local-css", placedCss)]);
      invalidateCustomThemes();
      applyThemeBackground("local-css");
      expect(t.dataset.themeBackground).toBeUndefined();

      t.storage[CUSTOM_THEMES_STORAGE_KEY] = JSON.stringify([customTheme("local-css")]);
      invalidateCustomThemes();
      applyThemeBackground("local-css");
      expect(t.dataset.themeBackground).toBe("");
    });

    it("shows a replaced image instead of the revoked one", async () => {
      using t = withTheme("local-replace");
      const revoke = vi.spyOn(URL, "revokeObjectURL");
      await setCustomThemeBackground("local-replace", png("first"));
      applyThemeBackground("local-replace");
      const first = t.properties.get(BACKGROUND);

      await setCustomThemeBackground("local-replace", png("second"));
      const second = t.properties.get(BACKGROUND);
      expect(second).toMatch(/^url\("blob:/);
      expect(second).not.toBe(first);
      expect(revoke).toHaveBeenCalledWith(first?.slice(5, -2));
    });

    it("clears the image when it is removed and when its theme is removed", async () => {
      using t = withTheme("local-remove");
      await setCustomThemeBackground("local-remove", png("one"));
      applyThemeBackground("local-remove");
      await deleteCustomThemeBackground("local-remove");
      expect(t.properties.has(BACKGROUND)).toBe(false);
      expect(t.dataset.themeBackground).toBeUndefined();

      await setCustomThemeBackground("local-remove", png("two"));
      expect(t.indexedDb.storedIds()).toEqual(["local-remove"]);
      const deleted = new Promise<void>((resolve) => {
        const stop = subscribeToCustomThemeBackgrounds(() => {
          stop();
          resolve();
        });
      });
      removeCustomThemes(["local-remove"]);
      await deleted;
      expect(t.indexedDb.storedIds()).toEqual([]);
    });

    it("keeps a failed write from changing what is shown", async () => {
      using t = withTheme("local-quota");
      await setCustomThemeBackground("local-quota", png("one"));
      applyThemeBackground("local-quota");
      const shown = t.properties.get(BACKGROUND);
      t.indexedDb.failWrites();
      await expect(setCustomThemeBackground("local-quota", png("two"))).rejects.toThrow();
      expect(t.properties.get(BACKGROUND)).toBe(shown);
    });

    it("previews a draft image with the draft CSS and gives the active theme back afterwards", async () => {
      using t = withTheme("local-preview");
      await setCustomThemeBackground("local-preview", png("saved"));
      applyThemeBackground("local-preview");
      const saved = t.properties.get(BACKGROUND);

      previewThemeBackground(png("draft"), "");
      await vi.advanceTimersByTimeAsync(0);
      expect(t.properties.get(BACKGROUND)).toMatch(/^url\("blob:/);
      expect(t.dataset.themeBackground).toBe("");
      previewThemeBackground(png("draft"), placedCss);
      await vi.advanceTimersByTimeAsync(0);
      expect(t.dataset.themeBackground).toBeUndefined();
      previewThemeBackground(null, "");
      expect(t.properties.has(BACKGROUND)).toBe(false);

      applyThemeBackground("local-preview");
      expect(t.properties.get(BACKGROUND)).toBe(saved);
      expect(t.dataset.themeBackground).toBe("");
    });

    it("keeps a draft preview when a stored image changes behind the editor", async () => {
      using t = withTheme("local-behind");
      applyThemeBackground("local-behind");
      previewThemeBackground(png("draft"), "");
      await vi.advanceTimersByTimeAsync(0);
      const draft = t.properties.get(BACKGROUND);
      await setCustomThemeBackground("local-behind", png("other"));
      expect(t.properties.get(BACKGROUND)).toBe(draft);
    });
  });

  describe("animated play state", () => {
    const customTheme = (id: string) => ({
      id,
      label: id,
      appearance: "dark",
      colors: { canvas: "#162327", accent: "#cc3344" },
    });
    const withTheme = (id: string) =>
      setup({ [CUSTOM_THEMES_STORAGE_KEY]: JSON.stringify([customTheme(id)]) });

    async function animatedUrls(file = "blob:file", still: string | null = "blob:still") {
      return {
        kind: "animated-image",
        fileUrl: file,
        stillUrl: still,
      } satisfies themeBackgroundStill.ThemeBackgroundUrls;
    }

    const settleCrossfade = async () => {
      await vi.advanceTimersByTimeAsync(200);
    };

    it("shows the still frame while the setting is off", async () => {
      using t = withTheme("anim-off");
      using _urls = vi
        .spyOn(themeBackgroundStill, "themeBackgroundUrlsFromBlob")
        .mockImplementation(async () => animatedUrls());
      await setCustomThemeBackground("anim-off", image);
      applyThemeBackground("anim-off");
      expect(t.properties.get(BACKGROUND)).toBe('url("blob:still")');
      expect(t.dataset.themeBackgroundAnimated).toBeUndefined();
    });

    it("plays when the setting is on and pauses under each condition", async () => {
      using t = withTheme("anim-on");
      using _urls = vi
        .spyOn(themeBackgroundStill, "themeBackgroundUrlsFromBlob")
        .mockImplementation(async () => animatedUrls());
      await setCustomThemeBackground("anim-on", image);
      applyThemeBackground("anim-on");
      setAnimateBackgrounds(true);
      await settleCrossfade();
      expect(t.properties.get(BACKGROUND)).toBe('url("blob:file")');
      expect(t.dataset.themeBackgroundAnimated).toBe("");

      t.media.matches = true;
      for (const listener of t.motionListeners) listener();
      await settleCrossfade();
      expect(t.properties.get(BACKGROUND)).toBe('url("blob:still")');
      expect(t.dataset.themeBackgroundAnimated).toBeUndefined();

      t.media.matches = false;
      for (const listener of t.motionListeners) listener();
      await settleCrossfade();
      expect(t.properties.get(BACKGROUND)).toBe('url("blob:file")');

      t.setHidden(true);
      await settleCrossfade();
      expect(t.properties.get(BACKGROUND)).toBe('url("blob:still")');
      t.setHidden(false);
      await settleCrossfade();
      expect(t.properties.get(BACKGROUND)).toBe('url("blob:file")');

      t.setFocused(false);
      await settleCrossfade();
      expect(t.properties.get(BACKGROUND)).toBe('url("blob:file")');
      expect(t.dataset.themeBackgroundAnimated).toBe("");
      t.setFocused(true);

      setBackgroundPauseOnBlur(true);
      t.setFocused(false);
      await settleCrossfade();
      expect(t.properties.get(BACKGROUND)).toBe('url("blob:still")');
      t.setFocused(true);
      await settleCrossfade();
      expect(t.properties.get(BACKGROUND)).toBe('url("blob:file")');
    });

    it("keeps playing when focus is inside an iframe while pause on blur is on", async () => {
      using t = withTheme("anim-iframe");
      using _urls = vi
        .spyOn(themeBackgroundStill, "themeBackgroundUrlsFromBlob")
        .mockImplementation(async () => animatedUrls());
      await setCustomThemeBackground("anim-iframe", image);
      applyThemeBackground("anim-iframe");
      setAnimateBackgrounds(true);
      setBackgroundPauseOnBlur(true);
      await settleCrossfade();
      t.setFocused(false);
      t.setActiveElement({ matches: (selector) => selector.includes("iframe") });
      await settleCrossfade();
      expect(t.properties.get(BACKGROUND)).toBe('url("blob:file")');
      expect(t.dataset.themeBackgroundAnimated).toBe("");
    });

    it("leaves a static image on its file URL regardless of the setting", async () => {
      using t = withTheme("anim-static");
      await setCustomThemeBackground("anim-static", image);
      applyThemeBackground("anim-static");
      const urls = getCustomThemeBackgroundUrls("anim-static");
      expect(urls?.stillUrl).toBeUndefined();
      const shown = t.properties.get(BACKGROUND);
      setAnimateBackgrounds(true);
      expect(t.properties.get(BACKGROUND)).toBe(shown);
      expect(t.dataset.themeBackgroundAnimated).toBeUndefined();
    });

    it("shows nothing when a still cannot be produced while not playing", async () => {
      using t = withTheme("anim-fail");
      using _urls = vi
        .spyOn(themeBackgroundStill, "themeBackgroundUrlsFromBlob")
        .mockImplementation(async () => animatedUrls("blob:file", null));
      await setCustomThemeBackground("anim-fail", image);
      applyThemeBackground("anim-fail");
      expect(t.properties.has(BACKGROUND)).toBe(false);
      setAnimateBackgrounds(true);
      expect(t.properties.get(BACKGROUND)).toBe('url("blob:file")');
      setAnimateBackgrounds(false);
      expect(t.properties.has(BACKGROUND)).toBe(false);
    });

    it("still shows a replaced image when focus changes while it decodes", async () => {
      using t = withTheme("anim-race");
      const decodes: Array<() => void> = [];
      vi.stubGlobal(
        "Image",
        class {
          src = "";
          decode = () => new Promise<void>((resolve) => decodes.push(resolve));
        },
      );
      using _urls = vi
        .spyOn(themeBackgroundStill, "themeBackgroundUrlsFromBlob")
        .mockImplementationOnce(async () => animatedUrls("blob:first", "blob:first-still"))
        .mockImplementationOnce(async () => animatedUrls("blob:second", "blob:second-still"));
      const settle = async () => {
        for (const resolve of decodes.splice(0)) resolve();
        await Promise.resolve();
        await Promise.resolve();
      };
      await setCustomThemeBackground("anim-race", image);
      applyThemeBackground("anim-race");
      await settle();
      expect(t.properties.get(BACKGROUND)).toBe('url("blob:first-still")');

      await setCustomThemeBackground("anim-race", image);
      applyThemeBackground("anim-race");
      setBackgroundPauseOnBlur(true);
      t.setFocused(false);
      await settle();
      await settleCrossfade();
      expect(t.properties.get(BACKGROUND)).toBe('url("blob:second-still")');
    });

    it("toggles the setting live without a reload", async () => {
      using t = withTheme("anim-toggle");
      using _urls = vi
        .spyOn(themeBackgroundStill, "themeBackgroundUrlsFromBlob")
        .mockImplementation(async () => animatedUrls());
      await setCustomThemeBackground("anim-toggle", image);
      applyThemeBackground("anim-toggle");
      expect(t.properties.get(BACKGROUND)).toBe('url("blob:still")');
      setAnimateBackgrounds(true);
      await settleCrossfade();
      expect(t.properties.get(BACKGROUND)).toBe('url("blob:file")');
      setAnimateBackgrounds(false);
      await settleCrossfade();
      expect(t.properties.get(BACKGROUND)).toBe('url("blob:still")');
    });
  });

  describe("still image drift", () => {
    const customTheme = (id: string, css?: string) => ({
      id,
      label: id,
      appearance: "dark" as const,
      colors: { canvas: "#162327", accent: "#cc3344" },
      ...(css ? { css } : {}),
    });
    const withTheme = (id: string, css?: string) =>
      setup({ [CUSTOM_THEMES_STORAGE_KEY]: JSON.stringify([customTheme(id, css)]) });

    it("sets the drift attribute only while static, default placement, setting on and playing", async () => {
      using t = withTheme("drift-on");
      await setCustomThemeBackground("drift-on", image);
      applyThemeBackground("drift-on");
      setBackgroundStillMotion("drift");
      expect(t.dataset.themeBackgroundDrift).toBeUndefined();
      setAnimateBackgrounds(true);
      expect(t.dataset.themeBackgroundDrift).toBe("");
      expect(t.dataset.themeBackgroundDriftPaused).toBeUndefined();

      t.setFocused(false);
      expect(t.dataset.themeBackgroundDrift).toBe("");
      expect(t.dataset.themeBackgroundDriftPaused).toBeUndefined();

      setBackgroundPauseOnBlur(true);
      t.setFocused(false);
      expect(t.dataset.themeBackgroundDrift).toBe("");
      expect(t.dataset.themeBackgroundDriftPaused).toBe("");
      t.setFocused(true);
      expect(t.dataset.themeBackgroundDriftPaused).toBeUndefined();

      setAnimateBackgrounds(false);
      expect(t.dataset.themeBackgroundDrift).toBeUndefined();
    });

    it("does not drift when theme CSS places the image", async () => {
      using t = withTheme(
        "drift-placed",
        "body { background-image: var(--theme-background-image); }",
      );
      await setCustomThemeBackground("drift-placed", image);
      applyThemeBackground("drift-placed");
      setBackgroundStillMotion("drift");
      setAnimateBackgrounds(true);
      expect(t.dataset.themeBackgroundDrift).toBeUndefined();
    });
  });

  describe("video play state", () => {
    const customTheme = (id: string, css?: string) => ({
      id,
      label: id,
      appearance: "dark" as const,
      colors: { canvas: "#162327", accent: "#cc3344" },
      ...(css ? { css } : {}),
    });
    const withTheme = (id: string, css?: string) =>
      setup({ [CUSTOM_THEMES_STORAGE_KEY]: JSON.stringify([customTheme(id, css)]) });

    async function videoUrls(file = "blob:video", still: string | null = "blob:poster") {
      return {
        kind: "video",
        fileUrl: file,
        stillUrl: still,
      } satisfies themeBackgroundStill.ThemeBackgroundUrls;
    }

    it("creates no video element while the setting is off", async () => {
      using t = withTheme("video-off");
      using _urls = vi
        .spyOn(themeBackgroundStill, "themeBackgroundUrlsFromBlob")
        .mockImplementation(async () => videoUrls());
      await setCustomThemeBackground("video-off", image);
      applyThemeBackground("video-off");
      expect(getThemeBackgroundVideoElement()).toBeNull();
      expect(t.properties.get(BACKGROUND)).toBe('url("blob:poster")');
    });

    it("plays, pauses in place, and resumes the same element", async () => {
      using t = withTheme("video-on");
      using _urls = vi
        .spyOn(themeBackgroundStill, "themeBackgroundUrlsFromBlob")
        .mockImplementation(async () => videoUrls());
      await setCustomThemeBackground("video-on", image);
      applyThemeBackground("video-on");
      setAnimateBackgrounds(true);
      const video = getThemeBackgroundVideoElement() as HTMLVideoElement & {
        paused: boolean;
        src: string;
        playbackRate: number;
      };
      expect(video).not.toBeNull();
      expect(video.src).toBe("blob:video");
      expect(video.paused).toBe(false);
      expect(t.properties.get(BACKGROUND)).toBe('url("blob:poster")');

      t.setFocused(false);
      expect(getThemeBackgroundVideoElement()).toBe(video);
      expect(video.paused).toBe(false);

      setBackgroundPauseOnBlur(true);
      t.setFocused(false);
      expect(getThemeBackgroundVideoElement()).toBe(video);
      expect(video.paused).toBe(true);

      t.setFocused(true);
      expect(getThemeBackgroundVideoElement()).toBe(video);
      expect(video.paused).toBe(false);

      setBackgroundPlaybackSpeed(0.5);
      expect(getThemeBackgroundVideoElement()).toBe(video);
      expect(video.playbackRate).toBe(0.5);
      expect(video.src).toBe("blob:video");
    });

    it("keeps the poster and skips the element when theme CSS places the image", async () => {
      using t = withTheme(
        "video-placed",
        "body { background-image: var(--theme-background-image); }",
      );
      using _urls = vi
        .spyOn(themeBackgroundStill, "themeBackgroundUrlsFromBlob")
        .mockImplementation(async () => videoUrls());
      await setCustomThemeBackground("video-placed", image);
      applyThemeBackground("video-placed");
      setAnimateBackgrounds(true);
      expect(getThemeBackgroundVideoElement()).toBeNull();
      expect(t.properties.get(BACKGROUND)).toBe('url("blob:poster")');
    });

    it("mounts the element when theme CSS styles the video selector", async () => {
      using _t = withTheme(
        "video-opt-in",
        "[data-theme-background-video] { opacity: 0.5; } body { background-image: var(--theme-background-image); }",
      );
      using _urls = vi
        .spyOn(themeBackgroundStill, "themeBackgroundUrlsFromBlob")
        .mockImplementation(async () => videoUrls());
      await setCustomThemeBackground("video-opt-in", image);
      applyThemeBackground("video-opt-in");
      setAnimateBackgrounds(true);
      expect(getThemeBackgroundVideoElement()).not.toBeNull();
    });

    it("falls back to the poster on playback error and removes the element", async () => {
      using t = withTheme("video-error");
      using _urls = vi
        .spyOn(themeBackgroundStill, "themeBackgroundUrlsFromBlob")
        .mockImplementation(async () => videoUrls());
      await setCustomThemeBackground("video-error", image);
      applyThemeBackground("video-error");
      setAnimateBackgrounds(true);
      const video = getThemeBackgroundVideoElement() as HTMLVideoElement & {
        dispatchError: () => void;
      };
      expect(video).not.toBeNull();
      video.dispatchError();
      expect(getThemeBackgroundVideoElement()).toBeNull();
      expect(t.properties.get(BACKGROUND)).toBe('url("blob:poster")');
    });

    it("revokes URLs and removes the element when the background is replaced", async () => {
      using _t = withTheme("video-replace");
      using _urls = vi
        .spyOn(themeBackgroundStill, "themeBackgroundUrlsFromBlob")
        .mockImplementationOnce(async () => videoUrls("blob:video-1", "blob:poster-1"))
        .mockImplementationOnce(async () => ({
          kind: "static",
          fileUrl: "blob:still-image",
          stillUrl: undefined,
        }));
      const revoke = vi.spyOn(URL, "revokeObjectURL");
      await setCustomThemeBackground("video-replace", image);
      applyThemeBackground("video-replace");
      setAnimateBackgrounds(true);
      expect(getThemeBackgroundVideoElement()).not.toBeNull();
      await setCustomThemeBackground("video-replace", image);
      applyThemeBackground("video-replace");
      expect(getThemeBackgroundVideoElement()).toBeNull();
      expect(revoke).toHaveBeenCalledWith("blob:video-1");
      expect(revoke).toHaveBeenCalledWith("blob:poster-1");
    });
  });
});
