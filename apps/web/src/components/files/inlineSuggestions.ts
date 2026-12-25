import { type EnvironmentId, type ProjectId } from "@drgloo/contracts/baseSchemas";
import {
  EDIT_PREDICTION_MAX_HISTORY_ENTRIES,
  type EditPredictionHistoryEntry,
  type EditPredictionInput,
  type EditPredictionResult,
} from "@drgloo/contracts/editPrediction";
import { isSensitiveFilePath } from "@drgloo/shared/sensitiveFiles";
import { runAtomCommand } from "@drgloo/client-runtime/state/runtime";
import type {
  EditPredictContext,
  EditPredictProvider,
  EditPredictRequest,
  EditPredictResponse,
  Position,
  TextEdit,
} from "@pierre/diffs/edit";

import { appAtomRegistry } from "~/rpc/atomRegistry";
import { projectPredictEdit } from "~/state/projects";

const EMPTY_RESPONSE: EditPredictResponse = {
  edits: [],
  newCursor: { line: 0, character: 0 },
};

const AUTO_CLOSE_PAIRS = new Set(["()", "[]", "{}", '""', "''", "``"]);
const WORKSPACE_HISTORY_LIMIT = 10;

export interface CachedEditPrediction {
  readonly path: string;
  readonly baseEditableText: string;
  readonly replacement: string;
  readonly baseCursorOffsetInEditable: number;
}

interface OffsetEdit {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

function normalizeEol(text: string, eol: "\n" | "\r\n" | "\r"): string {
  const lf = text.replace(/\r\n|\r/g, "\n");
  return eol === "\n" ? lf : lf.replace(/\n/g, eol);
}

function lineStartsOf(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code === 13 && text.charCodeAt(i + 1) === 10) {
      i += 1;
      starts.push(i + 1);
    } else if (code === 10 || code === 13) {
      starts.push(i + 1);
    }
  }
  return starts;
}

function positionAtOffset(
  starts: readonly number[],
  excerptStartLine: number,
  offset: number,
): Position {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (starts[mid]! <= offset) low = mid;
    else high = mid - 1;
  }
  return {
    line: excerptStartLine + low,
    character: offset - starts[low]!,
  };
}

function splitLinesKeepEol(text: string): string[] {
  if (text.length === 0) return [];
  const lines: string[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code === 13 && text.charCodeAt(i + 1) === 10) {
      lines.push(text.slice(start, i + 2));
      i += 1;
      start = i + 1;
    } else if (code === 10 || code === 13) {
      lines.push(text.slice(start, i + 1));
      start = i + 1;
    }
  }
  if (start < text.length) lines.push(text.slice(start));
  return lines;
}

function trimCommonPrefixSuffix(
  oldText: string,
  newText: string,
  baseOffset: number,
): OffsetEdit | null {
  if (oldText === newText) return null;
  let prefix = 0;
  const maxPrefix = Math.min(oldText.length, newText.length);
  while (prefix < maxPrefix && oldText.charCodeAt(prefix) === newText.charCodeAt(prefix)) {
    prefix += 1;
  }
  let suffix = 0;
  const maxSuffix = Math.min(oldText.length - prefix, newText.length - prefix);
  while (
    suffix < maxSuffix &&
    oldText.charCodeAt(oldText.length - 1 - suffix) ===
      newText.charCodeAt(newText.length - 1 - suffix)
  ) {
    suffix += 1;
  }
  return {
    start: baseOffset + prefix,
    end: baseOffset + oldText.length - suffix,
    text: newText.slice(prefix, newText.length - suffix),
  };
}

/** Computes minimal non-overlapping UTF-16 offset edits between `oldText` and `newText`. */
function diffToOffsetEdits(oldText: string, newText: string): OffsetEdit[] {
  if (oldText === newText) return [];
  const oldLines = splitLinesKeepEol(oldText);
  const newLines = splitLinesKeepEol(newText);

  // Strip unchanged leading and trailing lines first so the LCS table stays tiny.
  let prefixLines = 0;
  while (
    prefixLines < oldLines.length &&
    prefixLines < newLines.length &&
    oldLines[prefixLines] === newLines[prefixLines]
  ) {
    prefixLines += 1;
  }
  let suffixLines = 0;
  while (
    suffixLines < oldLines.length - prefixLines &&
    suffixLines < newLines.length - prefixLines &&
    oldLines[oldLines.length - 1 - suffixLines] === newLines[newLines.length - 1 - suffixLines]
  ) {
    suffixLines += 1;
  }

  let baseOffset = 0;
  for (let i = 0; i < prefixLines; i += 1) baseOffset += oldLines[i]!.length;

  const midOld = oldLines.slice(prefixLines, oldLines.length - suffixLines);
  const midNew = newLines.slice(prefixLines, newLines.length - suffixLines);

  if (midOld.length === 0 || midNew.length === 0 || midOld.length * midNew.length > 20_000) {
    const single = trimCommonPrefixSuffix(midOld.join(""), midNew.join(""), baseOffset);
    return single ? [single] : [];
  }

  // Standard LCS over the changed middle slice to split multi-hunk nearby edits cleanly.
  const rows = midOld.length;
  const cols = midNew.length;
  const dp = new Int32Array((rows + 1) * (cols + 1));
  for (let i = rows - 1; i >= 0; i -= 1) {
    for (let j = cols - 1; j >= 0; j -= 1) {
      dp[i * (cols + 1) + j] =
        midOld[i] === midNew[j]
          ? dp[(i + 1) * (cols + 1) + (j + 1)]! + 1
          : Math.max(dp[(i + 1) * (cols + 1) + j]!, dp[i * (cols + 1) + (j + 1)]!);
    }
  }

  const edits: OffsetEdit[] = [];
  let i = 0;
  let j = 0;
  let offset = baseOffset;
  let hunkOld = "";
  let hunkNew = "";
  let hunkOffset = offset;

  const flushHunk = () => {
    if (hunkOld.length === 0 && hunkNew.length === 0) return;
    const trimmed = trimCommonPrefixSuffix(hunkOld, hunkNew, hunkOffset);
    if (trimmed) edits.push(trimmed);
    hunkOld = "";
    hunkNew = "";
  };

  while (i < rows && j < cols) {
    if (midOld[i] === midNew[j]) {
      flushHunk();
      offset += midOld[i]!.length;
      i += 1;
      j += 1;
    } else if (dp[(i + 1) * (cols + 1) + j]! >= dp[i * (cols + 1) + (j + 1)]!) {
      if (hunkOld.length === 0 && hunkNew.length === 0) hunkOffset = offset;
      hunkOld += midOld[i]!;
      offset += midOld[i]!.length;
      i += 1;
    } else {
      if (hunkOld.length === 0 && hunkNew.length === 0) hunkOffset = offset;
      hunkNew += midNew[j]!;
      j += 1;
    }
  }
  while (i < rows) {
    if (hunkOld.length === 0 && hunkNew.length === 0) hunkOffset = offset;
    hunkOld += midOld[i]!;
    offset += midOld[i]!.length;
    i += 1;
  }
  while (j < cols) {
    if (hunkOld.length === 0 && hunkNew.length === 0) hunkOffset = offset;
    hunkNew += midNew[j]!;
    j += 1;
  }
  flushHunk();
  return edits;
}

/**
 * Converts a model's replacement string for `request.editableRange` into minimal
 * `@pierre/diffs` `TextEdit[]` and a post-edit `newCursor` position.
 */
export function computeEditPredictionResponse(
  request: EditPredictRequest,
  rawReplacement: string,
): EditPredictResponse {
  const editableText = request.excerptText.slice(
    request.editableRange.start,
    request.editableRange.end,
  );
  const replacement = normalizeEol(rawReplacement, request.eol);
  if (replacement === editableText) {
    return EMPTY_RESPONSE;
  }

  const offsetEdits = diffToOffsetEdits(editableText, replacement);
  if (offsetEdits.length === 0) {
    return EMPTY_RESPONSE;
  }

  const excerptLineStarts = lineStartsOf(request.excerptText);
  const edits: TextEdit[] = offsetEdits.map((edit) => ({
    range: {
      start: positionAtOffset(
        excerptLineStarts,
        request.excerptStartLine,
        request.editableRange.start + edit.start,
      ),
      end: positionAtOffset(
        excerptLineStarts,
        request.excerptStartLine,
        request.editableRange.start + edit.end,
      ),
    },
    newText: edit.text,
  }));

  // Compute post-edit cursor at the end of the last changed span in the predicted excerpt.
  const predictedExcerpt =
    request.excerptText.slice(0, request.editableRange.start) +
    replacement +
    request.excerptText.slice(request.editableRange.end);
  const predictedLineStarts = lineStartsOf(predictedExcerpt);

  let delta = 0;
  let lastEditEndOffsetInPredicted = request.editableRange.start;
  for (const edit of offsetEdits) {
    const startInPredicted = request.editableRange.start + edit.start + delta;
    lastEditEndOffsetInPredicted = startInPredicted + edit.text.length;
    delta += edit.text.length - (edit.end - edit.start);
  }

  return {
    edits,
    newCursor: positionAtOffset(
      predictedLineStarts,
      request.excerptStartLine,
      lastEditEndOffsetInPredicted,
    ),
  };
}

/**
 * Typing-through cache check: returns the cached replacement when the user's current
 * editable text is a matching prefix (or auto-closed pair) of the cached prediction,
 * or `null` when the user diverged or moved away.
 */
export function matchCachedPrediction(
  cached: CachedEditPrediction | null,
  request: EditPredictRequest,
): string | null {
  if (cached === null || cached.path !== request.path) return null;

  const currentEditable = request.excerptText.slice(
    request.editableRange.start,
    request.editableRange.end,
  );
  const cursorInEditable = request.cursorOffsetInExcerpt - request.editableRange.start;
  if (cursorInEditable < 0 || cursorInEditable > currentEditable.length) return null;

  const normalizedReplacement = normalizeEol(cached.replacement, request.eol);
  if (currentEditable === normalizedReplacement) return null;

  if (currentEditable === cached.baseEditableText) {
    return cursorInEditable === cached.baseCursorOffsetInEditable ? normalizedReplacement : null;
  }

  const base = cached.baseEditableText;
  let prefix = 0;
  const maxPrefix = Math.min(base.length, currentEditable.length);
  while (prefix < maxPrefix && base.charCodeAt(prefix) === currentEditable.charCodeAt(prefix)) {
    prefix += 1;
  }
  let suffix = 0;
  const maxSuffix = Math.min(base.length - prefix, currentEditable.length - prefix);
  while (
    suffix < maxSuffix &&
    base.charCodeAt(base.length - 1 - suffix) ===
      currentEditable.charCodeAt(currentEditable.length - 1 - suffix)
  ) {
    suffix += 1;
  }

  // Only pure insertions (typing forward) reuse the cached suggestion.
  if (base.length - suffix !== prefix) return null;
  const typed = currentEditable.slice(prefix, currentEditable.length - suffix);
  if (typed.length === 0) return null;

  const basePrefix = base.slice(0, prefix);
  const baseSuffix = base.slice(base.length - suffix);
  if (
    !normalizedReplacement.startsWith(basePrefix) ||
    !normalizedReplacement.endsWith(baseSuffix) ||
    normalizedReplacement.length < basePrefix.length + baseSuffix.length
  ) {
    return null;
  }

  const expectedInsertion = normalizedReplacement.slice(
    basePrefix.length,
    normalizedReplacement.length - baseSuffix.length,
  );

  if (expectedInsertion.startsWith(typed)) {
    return cursorInEditable === prefix + typed.length ? normalizedReplacement : null;
  }

  if (
    typed.length === 2 &&
    AUTO_CLOSE_PAIRS.has(typed) &&
    expectedInsertion.startsWith(typed[0]!) &&
    expectedInsertion.includes(typed[1]!, 1) &&
    cursorInEditable === prefix + 1
  ) {
    return normalizedReplacement;
  }

  return null;
}

export class WorkspaceEditHistoryRing {
  readonly #byWorkspace = new Map<string, EditPredictionHistoryEntry[]>();
  readonly #maxEntries: number;

  constructor(maxEntries = WORKSPACE_HISTORY_LIMIT) {
    this.#maxEntries = maxEntries;
  }

  record(
    workspaceKey: string,
    path: string,
    entries: ReadonlyArray<{ readonly diff: string; readonly source: "user" | "prediction" }>,
  ): void {
    if (isSensitiveFilePath(path) || entries.length === 0) return;
    const ring = this.#byWorkspace.get(workspaceKey) ?? [];
    for (const entry of entries) {
      const existingIndex = ring.findIndex(
        (candidate) => candidate.path === path && candidate.diff === entry.diff,
      );
      if (existingIndex !== -1) ring.splice(existingIndex, 1);
      ring.push({ path, diff: entry.diff, source: entry.source });
    }
    if (ring.length > this.#maxEntries) {
      ring.splice(0, ring.length - this.#maxEntries);
    }
    this.#byWorkspace.set(workspaceKey, ring);
  }

  mergeForRequest(
    workspaceKey: string,
    currentPath: string,
    currentHistory: ReadonlyArray<{
      readonly diff: string;
      readonly source: "user" | "prediction";
    }>,
  ): EditPredictionHistoryEntry[] {
    const ring = this.#byWorkspace.get(workspaceKey) ?? [];
    const otherFiles = ring.filter(
      (entry) => entry.path !== currentPath && (!entry.path || !isSensitiveFilePath(entry.path)),
    );
    const currentEntries: EditPredictionHistoryEntry[] = currentHistory.map((entry) => ({
      path: currentPath,
      diff: entry.diff,
      source: entry.source,
    }));
    const combined = [...otherFiles, ...currentEntries];
    return combined.slice(-EDIT_PREDICTION_MAX_HISTORY_ENTRIES);
  }

  clearWorkspace(workspaceKey: string): void {
    this.#byWorkspace.delete(workspaceKey);
  }
}

const sharedWorkspaceHistory = new WorkspaceEditHistoryRing();

export interface InlineSuggestionProviderOptions {
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
  readonly projectId?: ProjectId | undefined;
  readonly historyRing?: WorkspaceEditHistoryRing | undefined;
  readonly predictRpc?:
    | ((input: EditPredictionInput, signal: AbortSignal) => Promise<EditPredictionResult | null>)
    | undefined;
}

async function defaultPredictRpc(
  environmentId: EnvironmentId,
  input: EditPredictionInput,
  signal: AbortSignal,
): Promise<EditPredictionResult | null> {
  const result = await runAtomCommand(
    appAtomRegistry,
    projectPredictEdit,
    { environmentId, input },
    { signal, reportFailure: false },
  );
  return result._tag === "Success" ? result.value : null;
}

/**
 * Creates an `@pierre/diffs/edit` `EditPredictProvider` backed by the owning environment's
 * server RPC, with a typing-through cache and per-workspace cross-file edit history.
 */
export function createInlineSuggestionProvider(
  options: InlineSuggestionProviderOptions,
): EditPredictProvider {
  const workspaceKey = `${options.environmentId}\u0000${options.cwd}`;
  const historyRing = options.historyRing ?? sharedWorkspaceHistory;
  const invokeRpc =
    options.predictRpc ??
    ((input: EditPredictionInput, signal: AbortSignal) =>
      defaultPredictRpc(options.environmentId, input, signal));

  let cached: CachedEditPrediction | null = null;

  return {
    async predict(
      request: EditPredictRequest,
      context: EditPredictContext,
    ): Promise<EditPredictResponse> {
      if (context.signal.aborted || isSensitiveFilePath(request.path)) {
        return EMPTY_RESPONSE;
      }

      historyRing.record(workspaceKey, request.path, request.editHistory);

      const cachedReplacement = matchCachedPrediction(cached, request);
      if (cachedReplacement !== null) {
        return computeEditPredictionResponse(request, cachedReplacement);
      }

      const rpcInput: EditPredictionInput = {
        path: request.path,
        excerptText: request.excerptText,
        cursorOffsetInExcerpt: request.cursorOffsetInExcerpt,
        editableRange: request.editableRange,
        editHistory: historyRing.mergeForRequest(workspaceKey, request.path, request.editHistory),
        ...(options.projectId !== undefined ? { projectId: options.projectId } : {}),
      };

      let result: EditPredictionResult | null = null;
      try {
        result = await invokeRpc(rpcInput, context.signal);
      } catch {
        return EMPTY_RESPONSE;
      }

      if (context.signal.aborted || result === null || result.replacement === null) {
        cached = null;
        return EMPTY_RESPONSE;
      }

      const baseEditableText = request.excerptText.slice(
        request.editableRange.start,
        request.editableRange.end,
      );
      cached = {
        path: request.path,
        baseEditableText,
        replacement: result.replacement,
        baseCursorOffsetInEditable: request.cursorOffsetInExcerpt - request.editableRange.start,
      };

      return computeEditPredictionResponse(request, result.replacement);
    },
  };
}
