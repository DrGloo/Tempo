import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import {
  prunePublishedVideoCache,
  readPublishedVideoCache,
  resetPublishedVideoCacheForTests,
  writePublishedVideoCache,
} from "./themeBackgroundPublishedCache";

type Row = {
  readonly key: string;
  readonly environmentId: string;
  readonly themeId: string;
  readonly revision: string;
  readonly blob: Blob;
  readonly poster: Blob | null;
  readonly updatedAt: number;
};

const rows = new Map<string, Row>();
let failWrites = false;

function request<T>(run: () => T) {
  const pending: {
    result: T | undefined;
    error: Error | null;
    onsuccess: (() => void) | null;
    onerror: (() => void) | null;
    onupgradeneeded: (() => void) | null;
  } = {
    result: undefined,
    error: null,
    onsuccess: null,
    onerror: null,
    onupgradeneeded: null,
  };
  queueMicrotask(() => {
    try {
      pending.result = run();
      pending.onsuccess?.();
    } catch (cause) {
      pending.error = cause instanceof Error ? cause : new Error(String(cause));
      pending.onerror?.();
    }
  });
  return pending;
}

function installFakeDb() {
  rows.clear();
  failWrites = false;
  resetPublishedVideoCacheForTests();
  const store = {
    get: (key: string) => request(() => rows.get(key)),
    put: (row: Row) =>
      request(() => {
        if (failWrites) throw new Error("QuotaExceededError");
        rows.set(row.key, row);
      }),
    openCursor: () => {
      const entries = [...rows.values()];
      let index = -1;
      const pending: {
        result: { value: Row; delete: () => void; continue: () => void } | null;
        error: Error | null;
        onsuccess: (() => void) | null;
        onerror: (() => void) | null;
      } = {
        result: null,
        error: null,
        onsuccess: null,
        onerror: null,
      };
      const step = () => {
        index += 1;
        if (index >= entries.length) {
          pending.result = null;
          pending.onsuccess?.();
          return;
        }
        const value = entries[index]!;
        pending.result = {
          value,
          delete: () => void rows.delete(value.key),
          continue: () => queueMicrotask(step),
        };
        pending.onsuccess?.();
      };
      queueMicrotask(step);
      return pending;
    },
  };
  vi.stubGlobal("indexedDB", {
    open: () =>
      request(() => ({
        objectStoreNames: { contains: () => true },
        createObjectStore: () => {},
        transaction: () => ({ objectStore: () => store }),
      })),
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  resetPublishedVideoCacheForTests();
});

describe("published video cache", () => {
  it("returns a written entry and replaces a prior revision", async () => {
    installFakeDb();
    const key = { environmentId: "env", themeId: "look", revision: "r1" };
    const blob = new Blob(["video"], { type: "video/mp4" });
    const poster = new Blob(["poster"], { type: "image/png" });
    expect(await writePublishedVideoCache(key, blob, poster)).toBe(true);
    expect(await readPublishedVideoCache(key)).toEqual({ blob, poster });

    const next = { ...key, revision: "r2" };
    const nextBlob = new Blob(["video2"], { type: "video/mp4" });
    expect(await writePublishedVideoCache(next, nextBlob, null)).toBe(true);
    expect(await readPublishedVideoCache(key)).toBeNull();
    expect(await readPublishedVideoCache(next)).toEqual({ blob: nextBlob, poster: null });
  });

  it("removes unpublished themes and keeps showing after a failed write", async () => {
    installFakeDb();
    const kept = { environmentId: "env", themeId: "kept", revision: "r1" };
    const gone = { environmentId: "env", themeId: "gone", revision: "r1" };
    await writePublishedVideoCache(kept, new Blob(["a"]), null);
    await writePublishedVideoCache(gone, new Blob(["b"]), null);
    await prunePublishedVideoCache("env", new Set(["kept"]));
    expect(await readPublishedVideoCache(kept)).not.toBeNull();
    expect(await readPublishedVideoCache(gone)).toBeNull();

    failWrites = true;
    expect(
      await writePublishedVideoCache(
        { environmentId: "env", themeId: "kept", revision: "r2" },
        new Blob(["c"]),
        null,
      ),
    ).toBe(false);
  });
});
