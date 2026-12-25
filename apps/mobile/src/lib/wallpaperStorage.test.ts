import { THEME_BACKGROUND_VIDEO_MAX_BYTES } from "@drgloo/contracts/assets";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

const mocks = vi.hoisted(() => {
  const files = new Map<string, { size: number; exists: boolean; uri: string }>();
  return {
    files,
    copy: vi.fn(async (destination: { uri: string; exists: boolean; size: number | null }) => {
      const sourceKey = [...files.keys()][0];
      const source = sourceKey ? files.get(sourceKey) : undefined;
      destination.exists = true;
      destination.size = source?.size ?? 0;
      files.set(destination.uri, {
        size: destination.size ?? 0,
        exists: true,
        uri: destination.uri,
      });
    }),
    delete: vi.fn((file: { uri: string; exists: boolean }) => {
      files.delete(file.uri);
      file.exists = false;
    }),
  };
});

vi.mock("expo-file-system", () => {
  class Directory {
    readonly uri: string;
    constructor(...parts: Array<{ uri: string } | string>) {
      this.uri = parts
        .map((part) => (typeof part === "string" ? part : part.uri))
        .join("/")
        .replace(/\/+/g, "/");
    }
    create() {}
  }
  class File {
    readonly uri: string;
    exists = false;
    size: number | null = null;
    constructor(directory: { uri: string } | string, name?: string) {
      this.uri =
        typeof directory === "string"
          ? directory
          : `${directory.uri.replace(/\/$/, "")}/${name ?? ""}`;
      const existing = mocks.files.get(this.uri);
      if (existing) {
        this.exists = existing.exists;
        this.size = existing.size;
      }
    }
    async copy(destination: File) {
      mocks.copy(destination);
      destination.exists = true;
      destination.size = this.size ?? 0;
      mocks.files.set(destination.uri, {
        size: destination.size ?? 0,
        exists: true,
        uri: destination.uri,
      });
    }
    delete() {
      mocks.delete(this);
    }
  }
  return {
    Directory,
    File,
    Paths: { document: { uri: "/documents" } },
  };
});

vi.mock("../i18n/messages", () => ({
  m: (message: unknown) =>
    typeof message === "string"
      ? message
      : ((message as { defaultMessage?: string }).defaultMessage ?? "message"),
}));

vi.mock("gt-react-native", () => ({
  msg: (message: string) => message,
}));

import { persistWallpaperFile, WallpaperTooLargeError } from "./wallpaperStorage";

describe("wallpaperStorage", () => {
  beforeEach(() => {
    mocks.files.clear();
    mocks.copy.mockClear();
    mocks.delete.mockClear();
  });

  it("refuses an oversize video before copying", async () => {
    await expect(
      persistWallpaperFile({
        uri: "/tmp/huge.mp4",
        mimeType: "video/mp4",
        name: "huge.mp4",
        sizeBytes: THEME_BACKGROUND_VIDEO_MAX_BYTES + 1,
      }),
    ).rejects.toBeInstanceOf(WallpaperTooLargeError);
    expect(mocks.copy).not.toHaveBeenCalled();
  });

  it("copies a photo into the wallpaper directory and deletes the previous file", async () => {
    mocks.files.set("/tmp/photo.jpg", { size: 1200, exists: true, uri: "/tmp/photo.jpg" });
    const previous = {
      kind: "file" as const,
      fileName: "old-wallpaper.jpg",
      mimeType: "image/jpeg",
    };
    mocks.files.set("/documents/wallpaper/old-wallpaper.jpg", {
      size: 800,
      exists: true,
      uri: "/documents/wallpaper/old-wallpaper.jpg",
    });

    const next = await persistWallpaperFile({
      uri: "/tmp/photo.jpg",
      mimeType: "image/jpeg",
      name: "photo.jpg",
      sizeBytes: 1200,
      previous,
    });

    expect(next.kind).toBe("file");
    expect(next.mimeType).toBe("image/jpeg");
    expect(next.fileName).toMatch(/photo\.jpg$/);
    expect(mocks.copy).toHaveBeenCalled();
    expect(mocks.files.has("/documents/wallpaper/old-wallpaper.jpg")).toBe(false);
  });

  it("keeps a gallery previous without deleting a file", async () => {
    mocks.files.set("/tmp/photo.jpg", { size: 100, exists: true, uri: "/tmp/photo.jpg" });
    const next = await persistWallpaperFile({
      uri: "/tmp/photo.jpg",
      mimeType: "image/jpeg",
      name: "photo.jpg",
      previous: { kind: "gallery", id: "aurora" },
    });
    expect(next.kind).toBe("file");
    expect(mocks.delete).not.toHaveBeenCalled();
  });
});
