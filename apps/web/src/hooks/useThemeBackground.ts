import { useAtomValue } from "@effect/atom-react";
import { useEffect, useState, useSyncExternalStore } from "react";

import { themeServerEnvironmentThemesAtom } from "../state/server";
import { fetchPublishedThemeBackgroundBlob } from "../state/themeBackgrounds";
import {
  getCustomThemeBackgroundBlob,
  getCustomThemeBackgroundUrl,
  loadCustomThemeBackground,
  subscribeToCustomThemeBackgrounds,
} from "../themeBackgroundStore";

/** The device-local image of a custom theme, or null while unread or absent. */
export function useCustomThemeBackgroundUrl(themeId: string | null): string | null {
  // oxlint-disable-next-line tempo/no-unreasoned-state-sync -- starts the IndexedDB read; the store publishes the result to the subscription below
  useEffect(() => {
    if (themeId !== null) void loadCustomThemeBackground(themeId);
  }, [themeId]);
  return useSyncExternalStore(
    subscribeToCustomThemeBackgrounds,
    () => (themeId === null ? null : (getCustomThemeBackgroundUrl(themeId) ?? null)),
    () => null,
  );
}

/** The stored blob for a custom theme's image, or null while unread or absent. */
export function useCustomThemeBackgroundBlob(themeId: string | null): Blob | null {
  // oxlint-disable-next-line tempo/no-unreasoned-state-sync -- starts the IndexedDB read; the store publishes the result to the subscription below
  useEffect(() => {
    if (themeId !== null) void loadCustomThemeBackground(themeId);
  }, [themeId]);
  return useSyncExternalStore(
    subscribeToCustomThemeBackgrounds,
    () => (themeId === null ? null : (getCustomThemeBackgroundBlob(themeId) ?? null)),
    () => null,
  );
}

type PublishedBackground = {
  readonly key: string;
  readonly blob: Blob;
  readonly url: string;
};

/** The image a published theme currently has on the server, downloaded for the editor. */
export function usePublishedThemeBackground(themeId: string | null): {
  readonly exists: boolean;
  readonly blob: Blob | null;
  readonly url: string | null;
} {
  const themes = useAtomValue(themeServerEnvironmentThemesAtom);
  const revision =
    themeId === null ? undefined : themes?.find((theme) => theme.id === themeId)?.background;
  const key =
    themeId !== null && revision !== undefined ? JSON.stringify([themeId, revision]) : null;
  const [loaded, setLoaded] = useState<PublishedBackground | null>(null);
  // oxlint-disable-next-line tempo/no-unreasoned-state-sync -- downloads the published image, an external resource, and owns the object URL made from it
  useEffect(() => {
    if (key === null || themeId === null) return;
    const controller = new AbortController();
    let objectUrl: string | null = null;
    void fetchPublishedThemeBackgroundBlob(themeId, controller.signal).then(
      (blob) => {
        if (blob === null || controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setLoaded({ key, blob, url: objectUrl });
      },
      () => {},
    );
    return () => {
      controller.abort();
      if (objectUrl !== null) URL.revokeObjectURL(objectUrl);
    };
  }, [key, themeId]);
  const current = loaded !== null && loaded.key === key ? loaded : null;
  return { exists: key !== null, blob: current?.blob ?? null, url: current?.url ?? null };
}
