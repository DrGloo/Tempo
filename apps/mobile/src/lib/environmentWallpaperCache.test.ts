import { EnvironmentId } from "@drgloo/contracts";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

const mocks = vi.hoisted(() => {
  const files = new Map<string, Uint8Array>();
  const refreshAssetUrl = vi.fn<(...args: unknown[]) => Promise<string | null>>();
  const downloadFileAsync = vi.fn<(...args: unknown[]) => Promise<void>>();
  return { files, refreshAssetUrl, downloadFileAsync };
});

vi.mock("../state/assets", () => ({
  refreshAssetUrl: (...args: unknown[]) => mocks.refreshAssetUrl(...args),
}));

vi.mock("expo-file-system", () => {
  class MockDirectory {
    readonly uri: string;
    constructor(...parts: Array<string | { uri: string }>) {
      this.uri = parts
        .map((part) => (typeof part === "string" ? part : part.uri))
        .join("/")
        .replace(/\/+/g, "/");
    }
    create() {}
    list() {
      const prefix = `${this.uri}/`;
      const entries: MockFile[] = [];
      for (const uri of mocks.files.keys()) {
        if (uri.startsWith(prefix) && !uri.slice(prefix.length).includes("/")) {
          entries.push(new MockFile(this, uri.slice(prefix.length)));
        }
      }
      return entries;
    }
  }

  class MockFile {
    readonly uri: string;
    readonly name: string;
    constructor(dir: MockDirectory, name: string) {
      this.name = name;
      this.uri = `${dir.uri}/${name}`.replace(/\/+/g, "/");
    }
    get exists() {
      return mocks.files.has(this.uri);
    }
    delete() {
      mocks.files.delete(this.uri);
    }
    move(destination: MockFile) {
      const data = mocks.files.get(this.uri);
      if (data === undefined) throw new Error(`Missing source file: ${this.uri}`);
      mocks.files.set(destination.uri, data);
      mocks.files.delete(this.uri);
    }
    open() {
      const data = mocks.files.get(this.uri) ?? new Uint8Array();
      return {
        readBytes: async (length: number) => data.slice(0, length),
        close: () => {},
      };
    }
    static downloadFileAsync = mocks.downloadFileAsync;
  }

  return {
    Directory: MockDirectory,
    File: MockFile,
    FileMode: { ReadOnly: "r" },
    Paths: { cache: { uri: "/cache" } },
  };
});

import {
  detectWallpaperMediaFormat,
  resetEnvironmentWallpaperCacheInFlightForTest,
  resolveEnvironmentWallpaperMedia,
} from "./environmentWallpaperCache";

const PNG_HEADER = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
const JPEG_HEADER = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
const GIF_HEADER = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);
const WEBP_HEADER = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
]);
const MP4_HEADER = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73]);
const WEBM_HEADER = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x00]);

describe("environmentWallpaperCache", () => {
  beforeEach(() => {
    mocks.files.clear();
    mocks.refreshAssetUrl.mockReset();
    mocks.downloadFileAsync.mockReset();
    resetEnvironmentWallpaperCacheInFlightForTest();
  });

  it("detects supported image and video magic bytes", () => {
    expect(detectWallpaperMediaFormat(PNG_HEADER)).toEqual({ extension: ".png", kind: "image" });
    expect(detectWallpaperMediaFormat(JPEG_HEADER)).toEqual({ extension: ".jpg", kind: "image" });
    expect(detectWallpaperMediaFormat(GIF_HEADER)).toEqual({ extension: ".gif", kind: "image" });
    expect(detectWallpaperMediaFormat(WEBP_HEADER)).toEqual({ extension: ".webp", kind: "image" });
    expect(detectWallpaperMediaFormat(MP4_HEADER)).toEqual({ extension: ".mp4", kind: "video" });
    expect(detectWallpaperMediaFormat(WEBM_HEADER)).toEqual({ extension: ".webm", kind: "video" });
    expect(detectWallpaperMediaFormat(new Uint8Array([0x00, 0x01, 0x02]))).toBeNull();
  });

  it("returns cached media immediately without requesting a new signed URL", async () => {
    mocks.files.set("/cache/environment-wallpaper/env-1--frieren--rev-1.jpg", JPEG_HEADER);

    const media = await resolveEnvironmentWallpaperMedia({
      kind: "environment",
      environmentId: EnvironmentId.make("env-1"),
      themeId: "frieren",
      revision: "rev-1",
    });

    expect(media).toEqual({
      kind: "image",
      uri: "/cache/environment-wallpaper/env-1--frieren--rev-1.jpg",
      posterUri: null,
    });
    expect(mocks.refreshAssetUrl).not.toHaveBeenCalled();
  });

  it("downloads, detects format, caches, and prunes stale revisions for the same theme", async () => {
    mocks.files.set("/cache/environment-wallpaper/env-1--frieren--rev-old.png", PNG_HEADER);
    mocks.files.set("/cache/environment-wallpaper/env-1--other--rev-keep.png", PNG_HEADER);
    mocks.refreshAssetUrl.mockResolvedValue("https://host/api/assets/token/frieren-background");
    mocks.downloadFileAsync.mockImplementation(async (_url: unknown, destination: unknown) => {
      mocks.files.set((destination as { uri: string }).uri, MP4_HEADER);
    });

    const media = await resolveEnvironmentWallpaperMedia({
      kind: "environment",
      environmentId: EnvironmentId.make("env-1"),
      themeId: "frieren",
      revision: "rev-new",
    });

    expect(media).toEqual({
      kind: "video",
      uri: "/cache/environment-wallpaper/env-1--frieren--rev-new.mp4",
      posterUri: null,
    });
    expect(mocks.files.has("/cache/environment-wallpaper/env-1--frieren--rev-old.png")).toBe(false);
    expect(mocks.files.has("/cache/environment-wallpaper/env-1--other--rev-keep.png")).toBe(true);
  });

  it("cleans up the temp file and returns null when the downloaded bytes are unrecognized", async () => {
    mocks.refreshAssetUrl.mockResolvedValue("https://host/api/assets/token/frieren-background");
    mocks.downloadFileAsync.mockImplementation(async (_url: unknown, destination: unknown) => {
      mocks.files.set((destination as { uri: string }).uri, new Uint8Array([1, 2, 3, 4]));
    });

    const media = await resolveEnvironmentWallpaperMedia({
      kind: "environment",
      environmentId: EnvironmentId.make("env-1"),
      themeId: "frieren",
      revision: "rev-bad",
    });

    expect(media).toBeNull();
    expect(mocks.files.size).toBe(0);
  });
});
