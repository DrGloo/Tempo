import { EDITORS, type EditorId } from "@drgloo/contracts/editor";
import { m } from "~/i18n/messages";

import { getLocalFileManagerName } from "~/lib/utils";
import { msg } from "gt-react";

import type { MessageResolver } from "./i18n/messages";

const editorLabels = new Map<EditorId, string>(EDITORS.map((editor) => [editor.id, editor.label]));

// Desktop uses the contract label to find Cursor.app and the Windows install directory.
export function editorDisplayName(editorId: EditorId, resolve: MessageResolver, shiftHeld = false) {
  if (editorId === "cursor" && !shiftHeld) return "Grok Build";
  return (
    editorLabels.get(editorId) ?? resolve(msg("Editor", { $context: "noun, a code editor app" }))
  );
}

export function editorLabelForPlatform(
  editorId: EditorId,
  platform: string,
  resolve: MessageResolver = m,
  shiftHeld = false,
): string {
  if (editorId === "file-manager") {
    return getLocalFileManagerName(platform, resolve);
  }

  return editorDisplayName(editorId, resolve, shiftHeld);
}

export function openInEditorMenuLabel(
  editorId: EditorId | null,
  resolve: MessageResolver = m,
): string {
  return editorId === null || editorId === "file-manager"
    ? resolve(msg("Open in editor"))
    : resolve(msg("Open in {editor}", { editor: editorDisplayName(editorId, resolve) }));
}
