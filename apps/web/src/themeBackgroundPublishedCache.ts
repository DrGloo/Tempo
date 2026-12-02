/**
 * Per-revision cache for published theme videos in the shared theme-backgrounds IndexedDB.
 * Images stay uncached; only video blobs and their posters are kept.
 */

const DB_NAME = "tempo:theme-backgrounds";
const DB_VERSION = 2;
const CUSTOM_STORE = "backgrounds";
const PUBLISHED_STORE = "published-videos";

export type PublishedVideoCacheKey = {
  readonly environmentId: string;
  readonly themeId: string;
  readonly revision: string;
};

type PublishedVideoRecord = {
  readonly key: string;
  readonly environmentId: string;
  readonly themeId: string;
  readonly revision: string;
  readonly blob: Blob;
  readonly poster: Blob | null;
  readonly updatedAt: number;
};

let dbPromise: Promise<IDBDatabase> | null = null;

function recordKey(parts: PublishedVideoCacheKey): string {
  return `${parts.environmentId}\0${parts.themeId}\0${parts.revision}`;
}

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("IndexedDB is unavailable."));
  }
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error("Failed to open theme backgrounds."));
    };
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(CUSTOM_STORE)) {
        db.createObjectStore(CUSTOM_STORE, { keyPath: "themeId" });
      }
      if (!db.objectStoreNames.contains(PUBLISHED_STORE)) {
        db.createObjectStore(PUBLISHED_STORE, { keyPath: "key" });
      }
    };
    request.onsuccess = () => resolve(request.result);
  });
  return dbPromise;
}

/** Reads a cached published video. Returns null when missing or unreadable. */
export async function readPublishedVideoCache(
  parts: PublishedVideoCacheKey,
): Promise<{ readonly blob: Blob; readonly poster: Blob | null } | null> {
  try {
    const db = await openDatabase();
    const record = await new Promise<PublishedVideoRecord | null>((resolve, reject) => {
      const request = db
        .transaction(PUBLISHED_STORE, "readonly")
        .objectStore(PUBLISHED_STORE)
        .get(recordKey(parts));
      request.onerror = () => reject(request.error ?? new Error("Failed to read published video."));
      request.onsuccess = () =>
        resolve((request.result as PublishedVideoRecord | undefined) ?? null);
    });
    if (record === null) return null;
    return { blob: record.blob, poster: record.poster };
  } catch {
    return null;
  }
}

/**
 * Writes a published video and its poster. Returns false when the write fails so the caller can
 * keep using the in-memory blob for the session.
 */
export async function writePublishedVideoCache(
  parts: PublishedVideoCacheKey,
  blob: Blob,
  poster: Blob | null,
): Promise<boolean> {
  try {
    const db = await openDatabase();
    const record: PublishedVideoRecord = {
      key: recordKey(parts),
      environmentId: parts.environmentId,
      themeId: parts.themeId,
      revision: parts.revision,
      blob,
      poster,
      updatedAt: Date.now(),
    };
    await new Promise<void>((resolve, reject) => {
      const request = db
        .transaction(PUBLISHED_STORE, "readwrite")
        .objectStore(PUBLISHED_STORE)
        .put(record);
      request.onerror = () =>
        reject(request.error ?? new Error("Failed to write published video."));
      request.onsuccess = () => resolve();
    });
    // Drop other revisions of the same theme so only the current one remains.
    await removeOtherRevisions(parts);
    return true;
  } catch {
    return false;
  }
}

async function removeOtherRevisions(keep: PublishedVideoCacheKey): Promise<void> {
  const db = await openDatabase();
  const prefix = `${keep.environmentId}\0${keep.themeId}\0`;
  const keepKey = recordKey(keep);
  await new Promise<void>((resolve, reject) => {
    const store = db.transaction(PUBLISHED_STORE, "readwrite").objectStore(PUBLISHED_STORE);
    const request = store.openCursor();
    request.onerror = () => reject(request.error ?? new Error("Failed to prune published videos."));
    request.onsuccess = () => {
      const cursor = request.result;
      if (cursor === null) {
        resolve();
        return;
      }
      const value = cursor.value as PublishedVideoRecord;
      if (value.key.startsWith(prefix) && value.key !== keepKey) cursor.delete();
      cursor.continue();
    };
  });
}

/**
 * Removes cached videos for themes that are no longer published in this environment.
 * `publishedThemeIds` is the current set of theme ids that still have a background revision.
 */
export async function prunePublishedVideoCache(
  environmentId: string,
  publishedThemeIds: ReadonlySet<string>,
): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const store = db.transaction(PUBLISHED_STORE, "readwrite").objectStore(PUBLISHED_STORE);
      const request = store.openCursor();
      request.onerror = () =>
        reject(request.error ?? new Error("Failed to prune published videos."));
      request.onsuccess = () => {
        const cursor = request.result;
        if (cursor === null) {
          resolve();
          return;
        }
        const value = cursor.value as PublishedVideoRecord;
        if (value.environmentId === environmentId && !publishedThemeIds.has(value.themeId)) {
          cursor.delete();
        }
        cursor.continue();
      };
    });
  } catch {
    // Cache maintenance is best-effort.
  }
}

/** Test helper: reset the open-database memo so a new fake IndexedDB is used. */
export function resetPublishedVideoCacheForTests(): void {
  dbPromise = null;
}
