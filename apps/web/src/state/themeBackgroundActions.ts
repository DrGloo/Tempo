import { createThemeBackgroundEnvironmentAtoms } from "@drgloo/client-runtime/state/theme-backgrounds";
import { runAtomCommand, squashAtomCommandFailure } from "@drgloo/client-runtime/state/runtime";
import { resolveAssetUrl } from "@drgloo/client-runtime/state/assets";
import { type EnvironmentId } from "@drgloo/contracts/baseSchemas";
import { msg } from "gt-react";

import { connectionAtomRuntime } from "../connection/runtime";
import { m } from "../i18n/messages";
import { appAtomRegistry } from "../rpc/atomRegistry";
import {
  describeThemeBackgroundProblem,
  themeBackgroundMimeType,
  validateThemeBackgroundFile,
} from "../themeBackgroundStore";
import { readPreparedConnection } from "./session";

export const themeBackgroundEnvironment =
  createThemeBackgroundEnvironmentAtoms(connectionAtomRuntime);

const quiet = { reportFailure: false, reportDefect: false } as const;

/** The server republishes the theme list afterwards, which is what repaints clients. */
export async function uploadPublishedThemeBackground(
  environmentId: EnvironmentId,
  themeId: string,
  file: File,
): Promise<void> {
  const mimeType = themeBackgroundMimeType(file);
  const problem = validateThemeBackgroundFile(file);
  if (mimeType === null || problem !== null) {
    throw new Error(describeThemeBackgroundProblem(problem ?? "type", undefined, mimeType));
  }
  const minted = await runAtomCommand(
    appAtomRegistry,
    themeBackgroundEnvironment.createUploadUrl,
    { environmentId, input: { themeId, mimeType, sizeBytes: file.size } },
    quiet,
  );
  if (minted._tag !== "Success") throw squashAtomCommandFailure(minted);
  const connection = readPreparedConnection(environmentId);
  const url = connection ? resolveAssetUrl(connection.httpBaseUrl, minted.value.relativeUrl) : null;
  if (url === null) throw new Error(m(msg("Not connected")));
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": mimeType },
    body: file,
  });
  if (!response.ok) {
    throw new Error(m(msg("Upload rejected ({status})", { status: response.status })));
  }
}

export async function removePublishedThemeBackground(
  environmentId: EnvironmentId,
  themeId: string,
): Promise<void> {
  const result = await runAtomCommand(
    appAtomRegistry,
    themeBackgroundEnvironment.remove,
    { environmentId, input: { themeId } },
    quiet,
  );
  if (result._tag !== "Success") throw squashAtomCommandFailure(result);
}
