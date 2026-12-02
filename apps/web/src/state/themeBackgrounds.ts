import { resolveAssetUrl } from "@drgloo/client-runtime/state/assets";
import { executeAtomQuery } from "@drgloo/client-runtime/state/runtime";

import { appAtomRegistry } from "../rpc/atomRegistry";
import { assetEnvironment } from "./assets";
import { localEnvironmentIdAtom } from "./primaryEnvironment";
import { environmentSession } from "./session";

/** Fetch a published theme background blob for copying into a custom theme. */
export async function fetchPublishedThemeBackgroundBlob(
  themeId: string,
  signal?: AbortSignal,
): Promise<Blob | null> {
  const environmentId = appAtomRegistry.get(localEnvironmentIdAtom);
  if (environmentId === null) return null;
  const minted = await executeAtomQuery(
    appAtomRegistry,
    assetEnvironment.createUrl({
      environmentId,
      input: { resource: { _tag: "environment-theme-background", themeId } },
    }),
    { label: "theme background copy", reportFailure: false, refresh: true, signal },
  );
  const connection = appAtomRegistry.get(
    environmentSession.preparedConnectionValueAtom(environmentId),
  );
  if (minted._tag !== "Success" || connection._tag === "None") return null;
  const url = resolveAssetUrl(connection.value.httpBaseUrl, minted.value.relativeUrl);
  if (url === null) return null;
  const response = await fetch(url, signal ? { signal } : {});
  if (!response.ok) return null;
  const blob = await response.blob();
  if (blob.type.startsWith("image/") || blob.type.startsWith("video/")) return blob;
  // Published blobs can arrive without a reliable Content-Type; accept opaque media.
  if (blob.type === "" || blob.type === "application/octet-stream") return blob;
  return null;
}
