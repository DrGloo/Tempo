import { vi } from "vite-plus/test";

type FakeRequest<T> = {
  result: T | undefined;
  error: Error | null;
  onsuccess: (() => void) | null;
  onerror: (() => void) | null;
  onupgradeneeded: (() => void) | null;
};

const rows = new Map<string, { readonly themeId: string }>();
const faults = { failWrites: false };

function request<T>(run: () => T): FakeRequest<T> {
  const pending: FakeRequest<T> = {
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

const writable =
  <T>(run: () => T) =>
  () => {
    if (faults.failWrites) throw new Error("QuotaExceededError");
    return run();
  };

const database = {
  objectStoreNames: { contains: () => true },
  createObjectStore: () => {},
  transaction: () => ({
    objectStore: () => ({
      get: (themeId: string) => request(() => rows.get(themeId)),
      put: (row: { readonly themeId: string }) =>
        request(writable(() => void rows.set(row.themeId, row))),
      delete: (themeId: string) => request(writable(() => void rows.delete(themeId))),
    }),
  }),
};

/** An in-memory stand-in for the one object store the theme background store uses. */
export function useFakeIndexedDb() {
  rows.clear();
  faults.failWrites = false;
  vi.stubGlobal("indexedDB", { open: () => request(() => database) });
  return {
    seed: (themeId: string, blob: Blob) =>
      void rows.set(themeId, { themeId, mimeType: blob.type, blob, updatedAt: 0 } as never),
    remove: (themeId: string) => void rows.delete(themeId),
    storedIds: () => [...rows.keys()],
    failWrites: () => {
      faults.failWrites = true;
    },
  };
}
