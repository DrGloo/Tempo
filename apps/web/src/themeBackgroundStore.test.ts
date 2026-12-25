import {
  THEME_BACKGROUND_MAX_BYTES,
  THEME_BACKGROUND_VIDEO_MAX_BYTES,
} from "@drgloo/contracts/assets";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { useFakeIndexedDb } from "../test/fakeIndexedDb";
import * as themeBackgroundStill from "./themeBackgroundStill";
import {
  copyCustomThemeBackground,
  describeThemeBackgroundProblem,
  deleteCustomThemeBackground,
  getCustomThemeBackgroundUrl,
  getCustomThemeBackgroundUrls,
  getCustomThemeBackgroundVersion,
  loadCustomThemeBackground,
  setCustomThemeBackground,
  validateThemeBackgroundFile,
} from "./themeBackgroundStore";

const file = (type: string, size = 4) => ({ type, size });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("validateThemeBackgroundFile", () => {
  it.each([
    ["image/png", 4, null],
    ["image/JPEG", 4, null],
    ["image/webp", THEME_BACKGROUND_MAX_BYTES, null],
    ["image/gif", 4, null],
    ["video/mp4", THEME_BACKGROUND_VIDEO_MAX_BYTES, null],
    ["video/webm", 4, null],
    ["image/svg+xml", 4, "type"],
    ["image/png", 0, "size"],
    ["image/png", THEME_BACKGROUND_MAX_BYTES + 1, "size"],
    ["video/mp4", THEME_BACKGROUND_VIDEO_MAX_BYTES + 1, "size"],
  ] as const)("%s of %i bytes is %s", (type, size, expected) => {
    expect(validateThemeBackgroundFile(file(type, size))).toBe(expected);
  });

  it("keeps distinct size messages for images and videos", () => {
    expect(describeThemeBackgroundProblem("size")).toBe("Images must be at most 16 MB.");
    expect(describeThemeBackgroundProblem("size", undefined, "video/mp4")).toBe(
      "Videos must be at most 64 MB.",
    );
    expect(describeThemeBackgroundProblem("type")).toBe(
      "Use a JPEG, PNG, WebP, GIF, MP4, or WebM file.",
    );
  });
});

describe("custom theme background store", () => {
  it("publishes a stored image to a first read and bumps the version on every write", async () => {
    const db = useFakeIndexedDb();
    db.seed("store-a", new Blob(["a"], { type: "image/png" }));
    expect(getCustomThemeBackgroundUrl("store-a")).toBeUndefined();
    const url = await loadCustomThemeBackground("store-a");
    expect(url).toMatch(/^blob:/);
    expect(getCustomThemeBackgroundUrl("store-a")).toBe(url);

    const before = getCustomThemeBackgroundVersion("store-a");
    await setCustomThemeBackground("store-a", new Blob(["b"], { type: "image/webp" }));
    expect(getCustomThemeBackgroundVersion("store-a")).toBe(before + 1);
    expect(getCustomThemeBackgroundUrl("store-a")).not.toBe(url);
    await deleteCustomThemeBackground("store-a");
    expect(getCustomThemeBackgroundUrl("store-a")).toBeNull();
    expect(db.storedIds()).toEqual([]);
  });

  it("refuses an invalid file without touching the stored image", async () => {
    const db = useFakeIndexedDb();
    await setCustomThemeBackground("store-b", new Blob(["a"], { type: "image/png" }));
    const shown = getCustomThemeBackgroundUrl("store-b");
    await expect(
      setCustomThemeBackground("store-b", new Blob(["x"], { type: "image/svg+xml" })),
    ).rejects.toThrow("Use a JPEG, PNG, WebP, GIF, MP4, or WebM file.");
    expect(getCustomThemeBackgroundUrl("store-b")).toBe(shown);
    expect(db.storedIds()).toEqual(["store-b"]);
  });

  it("revokes the file and still URLs together when an image is replaced", async () => {
    useFakeIndexedDb();
    let pair = 0;
    using _urls = vi
      .spyOn(themeBackgroundStill, "themeBackgroundUrlsFromBlob")
      .mockImplementation(async () => {
        pair += 1;
        return {
          kind: "animated-image",
          fileUrl: `blob:file-${pair}`,
          stillUrl: `blob:still-${pair}`,
        };
      });
    await setCustomThemeBackground("store-still", new Blob(["a"], { type: "image/png" }));
    const first = getCustomThemeBackgroundUrls("store-still");
    expect(first).toEqual({
      kind: "animated-image",
      fileUrl: "blob:file-1",
      stillUrl: "blob:still-1",
    });
    const revoke = vi.spyOn(URL, "revokeObjectURL");
    await setCustomThemeBackground("store-still", new Blob(["b"], { type: "image/png" }));
    expect(revoke).toHaveBeenCalledWith("blob:file-1");
    expect(revoke).toHaveBeenCalledWith("blob:still-1");
  });

  it("copies one theme's image to another and reports a source without one", async () => {
    const db = useFakeIndexedDb();
    await setCustomThemeBackground("store-from", new Blob(["a"], { type: "image/png" }));
    await expect(copyCustomThemeBackground("store-from", "store-to")).resolves.toBe(true);
    await expect(copyCustomThemeBackground("store-none", "store-other")).resolves.toBe(false);
    expect(db.storedIds().toSorted()).toEqual(["store-from", "store-to"]);
  });
});

class FakeBroadcastChannel {
  static readonly open = new Set<FakeBroadcastChannel>();
  onmessage: ((event: { data: unknown }) => void) | null = null;
  readonly received: unknown[] = [];
  constructor(readonly name: string) {
    FakeBroadcastChannel.open.add(this);
  }
  postMessage(data: unknown) {
    for (const other of FakeBroadcastChannel.open) {
      if (other === this || other.name !== this.name) continue;
      other.received.push(data);
      other.onmessage?.({ data });
    }
  }
}

async function freshStore() {
  vi.resetModules();
  return import("./themeBackgroundStore");
}

// The fake IndexedDB settles on microtasks, so draining them settles a remote re-read.
const flush = async () => {
  for (let turn = 0; turn < 50; turn += 1) await Promise.resolve();
};

describe("custom theme background sync across contexts", () => {
  it("reflects another context's set, replace and delete, revoking the old URL last", async () => {
    FakeBroadcastChannel.open.clear();
    vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);
    const db = useFakeIndexedDb();
    const store = await freshStore();
    db.seed("sync-a", new Blob(["a"], { type: "image/png" }));
    const first = await store.loadCustomThemeBackground("sync-a");
    const revoke = vi.spyOn(URL, "revokeObjectURL");
    const revokedAtNotify: number[] = [];
    const listener = vi.fn(() => {
      revokedAtNotify.push(revoke.mock.calls.length);
    });
    store.subscribeToCustomThemeBackgrounds(listener);
    const other = new FakeBroadcastChannel("tempo:theme-backgrounds");

    db.seed("sync-a", new Blob(["b"], { type: "image/webp" }));
    const version = store.getCustomThemeBackgroundVersion("sync-a");
    other.postMessage("sync-a");
    expect(store.getCustomThemeBackgroundUrl("sync-a")).toBe(first);
    await flush();
    const second = store.getCustomThemeBackgroundUrl("sync-a");
    expect(second).toMatch(/^blob:/);
    expect(second).not.toBe(first);
    expect(store.getCustomThemeBackgroundVersion("sync-a")).toBe(version + 1);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(revoke).toHaveBeenCalledWith(first);
    expect(revokedAtNotify).toEqual([0]);

    db.remove("sync-a");
    other.postMessage("sync-a");
    await flush();
    expect(store.getCustomThemeBackgroundUrl("sync-a")).toBeNull();
    expect(revoke).toHaveBeenCalledWith(second);

    db.seed("sync-a", new Blob(["c"], { type: "image/png" }));
    other.postMessage("sync-a");
    await flush();
    expect(store.getCustomThemeBackgroundUrl("sync-a")).toMatch(/^blob:/);
  });

  it("announces local writes without bytes and ignores themes it never read", async () => {
    FakeBroadcastChannel.open.clear();
    vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);
    useFakeIndexedDb();
    const store = await freshStore();
    const other = new FakeBroadcastChannel("tempo:theme-backgrounds");
    await store.setCustomThemeBackground("sync-b", new Blob(["a"], { type: "image/png" }));
    await store.deleteCustomThemeBackground("sync-b");
    expect(other.received).toEqual(["sync-b", "sync-b"]);

    const listener = vi.fn();
    store.subscribeToCustomThemeBackgrounds(listener);
    other.postMessage("never-read");
    await flush();
    expect(listener).not.toHaveBeenCalled();
    expect(store.getCustomThemeBackgroundUrl("never-read")).toBeUndefined();
  });

  it("does not react to its own announcement", async () => {
    FakeBroadcastChannel.open.clear();
    vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);
    useFakeIndexedDb();
    const store = await freshStore();
    const listener = vi.fn();
    store.subscribeToCustomThemeBackgrounds(listener);
    await store.setCustomThemeBackground("sync-c", new Blob(["a"], { type: "image/png" }));
    await flush();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getCustomThemeBackgroundVersion("sync-c")).toBe(1);
  });

  it("works without BroadcastChannel", async () => {
    vi.stubGlobal("BroadcastChannel", undefined);
    useFakeIndexedDb();
    const store = await freshStore();
    await store.setCustomThemeBackground("sync-d", new Blob(["a"], { type: "image/png" }));
    await store.deleteCustomThemeBackground("sync-d");
    expect(store.getCustomThemeBackgroundUrl("sync-d")).toBeNull();
  });
});
