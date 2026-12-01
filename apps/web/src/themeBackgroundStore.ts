import { THEME_BACKGROUND_MAX_BYTES, THEME_BACKGROUND_MIME_TYPES } from "@drgloo/contracts";
import { msg } from "gt-react";

import { m, type MessageResolver } from "./i18n/messages";
import {
  revokeThemeBackgroundUrls,
  themeBackgroundUrlsFromBlob,
  type ThemeBackgroundUrls,
} from "./themeBackgroundStill";

const DB_NAME = "tempo:theme-backgrounds";
const DB_VERSION = 1;
const STORE_NAME = "backgrounds";
const CHANNEL_NAME = "tempo:theme-backgrounds";
const MAX_MEGABYTES = THEME_BACKGROUND_MAX_BYTES / (1024 * 1024);

export type ThemeBackgroundMimeType = (typeof THEME_BACKGROUND_MIME_TYPES)[number];

type ThemeBackgroundRecord = {
  readonly themeId: string;
  readonly mimeType: ThemeBackgroundMimeType;
  readonly blob: Blob;
  readonly updatedAt: number;
};

export type ThemeBackgroundProblem = "type" | "size";

/**
 * `urls` is undefined until the first read settles. `version` changes on every write so a
 * consumer keyed on it repaints when an image is replaced.
 */
type Entry = {
  version: number;
  urls: ThemeBackgroundUrls | null | undefined;
  blob: Blob | null | undefined;
  loading: Promise<ThemeBackgroundUrls | null> | null;
  /** Counts announcements from other contexts so only the latest re-read is applied. */
  syncs: number;
};

let dbPromise: Promise<IDBDatabase> | null = null;
const listeners = new Set<() => void>();
const entries = new Map<string, Entry>();
let channel: BroadcastChannel | null | undefined;

/** Other tabs and windows re-read IndexedDB themselves; the channel only names the theme. */
function backgroundChannel(): BroadcastChannel | null {
  if (channel !== undefined) return channel;
  if (typeof BroadcastChannel === "undefined") return (channel = null);
  channel = new BroadcastChannel(CHANNEL_NAME);
  channel.onmessage = (event: MessageEvent<unknown>) => {
    if (typeof event.data === "string") syncFromOtherContext(event.data);
  };
  return channel;
}

function announce(themeId: string): void {
  try {
    backgroundChannel()?.postMessage(themeId);
  } catch {
    // Other contexts keep their image until they reload.
  }
}

function syncFromOtherContext(themeId: string): void {
  const entry = entries.get(themeId);
  if (entry === undefined) return;
  const sync = ++entry.syncs;
  // The old URLs stay on screen until the replacement is ready, as with a local write.
  void readRecord(themeId)
    .then(async (record) => {
      if (record === null) return { urls: null, blob: null } as const;
      return { urls: await themeBackgroundUrlsFromBlob(record.blob), blob: record.blob } as const;
    })
    .catch(() => ({ urls: null, blob: null }) as const)
    .then((result) => {
      if (entry.syncs !== sync) {
        if (result.urls !== null) revokeThemeBackgroundUrls(result.urls);
        return;
      }
      commit(themeId, result.urls, result.blob);
    });
}

function entryOf(themeId: string): Entry {
  backgroundChannel();
  let entry = entries.get(themeId);
  if (entry === undefined) {
    entry = { version: 0, urls: undefined, blob: undefined, loading: null, syncs: 0 };
    entries.set(themeId, entry);
  }
  return entry;
}

function notify(): void {
  for (const listener of listeners) listener();
}

export function subscribeToCustomThemeBackgrounds(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The file object URL for a custom theme's image: null when it has none, undefined while unread. */
export function getCustomThemeBackgroundUrl(themeId: string): string | null | undefined {
  const urls = entries.get(themeId)?.urls;
  if (urls === undefined) return undefined;
  return urls?.fileUrl ?? null;
}

export function getCustomThemeBackgroundUrls(
  themeId: string,
): ThemeBackgroundUrls | null | undefined {
  return entries.get(themeId)?.urls;
}

/** The stored bytes for a custom theme's image: null when it has none, undefined while unread. */
export function getCustomThemeBackgroundBlob(themeId: string): Blob | null | undefined {
  return entries.get(themeId)?.blob;
}

export function getCustomThemeBackgroundVersion(themeId: string): number {
  return entries.get(themeId)?.version ?? 0;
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
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "themeId" });
      }
    };
    request.onsuccess = () => resolve(request.result);
  });
  return dbPromise;
}

export function themeBackgroundMimeType(file: {
  readonly type: string;
}): ThemeBackgroundMimeType | null {
  const type = file.type.toLowerCase();
  return THEME_BACKGROUND_MIME_TYPES.find((supported) => supported === type) ?? null;
}

export function validateThemeBackgroundFile(file: {
  readonly type: string;
  readonly size: number;
}): ThemeBackgroundProblem | null {
  if (themeBackgroundMimeType(file) === null) return "type";
  if (file.size < 1 || file.size > THEME_BACKGROUND_MAX_BYTES) return "size";
  return null;
}

export function describeThemeBackgroundProblem(
  problem: ThemeBackgroundProblem,
  resolve: MessageResolver = m,
): string {
  return problem === "type"
    ? resolve(msg("Use a JPEG, PNG, WebP, or GIF image."))
    : resolve(msg("Images must be at most {mb} MB.", { mb: MAX_MEGABYTES }));
}

async function readRecord(themeId: string): Promise<ThemeBackgroundRecord | null> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(themeId);
    request.onerror = () => reject(request.error ?? new Error("Failed to read theme background."));
    request.onsuccess = () => {
      const value = request.result as ThemeBackgroundRecord | undefined;
      resolve(value ?? null);
    };
  });
}

/** Reads the stored image once and publishes it to subscribers; a failed read counts as no image. */
export function loadCustomThemeBackground(themeId: string): Promise<string | null> {
  const entry = entryOf(themeId);
  if (entry.urls !== undefined) return Promise.resolve(entry.urls?.fileUrl ?? null);
  if (entry.loading !== null) {
    return entry.loading.then((urls) => urls?.fileUrl ?? null);
  }
  const version = entry.version;
  const loading = readRecord(themeId)
    .then(async (record) => {
      if (record === null) return { urls: null, blob: null } as const;
      return { urls: await themeBackgroundUrlsFromBlob(record.blob), blob: record.blob } as const;
    })
    .catch(() => ({ urls: null, blob: null }) as const)
    .then((result) => {
      if (entry.version !== version) {
        if (result.urls !== null) revokeThemeBackgroundUrls(result.urls);
        return entry.urls ?? null;
      }
      entry.urls = result.urls;
      entry.blob = result.blob;
      entry.loading = null;
      notify();
      return result.urls;
    });
  entry.loading = loading;
  return loading.then((urls) => urls?.fileUrl ?? null);
}

function commit(themeId: string, urls: ThemeBackgroundUrls | null, blob: Blob | null): void {
  const entry = entryOf(themeId);
  const previous = entry.urls;
  entry.urls = urls;
  entry.blob = blob;
  entry.version += 1;
  entry.syncs += 1;
  entry.loading = null;
  notify();
  if (previous) revokeThemeBackgroundUrls(previous);
}

export async function setCustomThemeBackground(themeId: string, file: Blob): Promise<void> {
  const problem = validateThemeBackgroundFile(file);
  const mimeType = themeBackgroundMimeType(file);
  if (problem !== null || mimeType === null) {
    throw new Error(describeThemeBackgroundProblem(problem ?? "type"));
  }
  const record: ThemeBackgroundRecord = {
    themeId,
    mimeType,
    blob: file,
    updatedAt: Date.now(),
  };
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const request = db.transaction(STORE_NAME, "readwrite").objectStore(STORE_NAME).put(record);
    request.onerror = () => reject(request.error ?? new Error("Failed to save theme background."));
    request.onsuccess = () => resolve();
  });
  commit(themeId, await themeBackgroundUrlsFromBlob(file), file);
  announce(themeId);
}

export async function deleteCustomThemeBackground(themeId: string): Promise<void> {
  if (typeof indexedDB !== "undefined") {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const request = db
        .transaction(STORE_NAME, "readwrite")
        .objectStore(STORE_NAME)
        .delete(themeId);
      request.onerror = () =>
        reject(request.error ?? new Error("Failed to delete theme background."));
      request.onsuccess = () => resolve();
    });
  }
  commit(themeId, null, null);
  announce(themeId);
}

/** Returns false when the source theme has no stored image. */
export async function copyCustomThemeBackground(
  fromThemeId: string,
  toThemeId: string,
): Promise<boolean> {
  const record = await readRecord(fromThemeId);
  if (record === null) return false;
  await setCustomThemeBackground(toThemeId, record.blob);
  return true;
}
