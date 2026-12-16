import type { TuiInputEvent } from "./inputParser.ts";
import {
  adjacentCursor,
  displayWidth,
  graphemes,
  sanitizeSingleLine,
  splitDisplayLine,
} from "./screen.ts";

export interface ComposerState {
  readonly text: string;
  readonly cursor: number;
  readonly preferredColumn?: number;
}

export const emptyComposer: ComposerState = { text: "", cursor: 0 };

export const composerFrom = (text: string): ComposerState => ({ text, cursor: text.length });

export function insertText(state: ComposerState, inserted: string): ComposerState {
  return {
    text: `${state.text.slice(0, state.cursor)}${inserted}${state.text.slice(state.cursor)}`,
    cursor: state.cursor + inserted.length,
  };
}

function previousWordStart(state: ComposerState): number {
  const before = state.text.slice(0, state.cursor).replace(/\s+$/, "");
  return Math.max(0, before.search(/\S+$/));
}

function nextWordEnd(state: ComposerState): number {
  const match = /^\s*\S+/.exec(state.text.slice(state.cursor));
  return match === null ? state.text.length : state.cursor + match[0].length;
}

function remove(state: ComposerState, from: number, to: number): ComposerState {
  return { text: `${state.text.slice(0, from)}${state.text.slice(to)}`, cursor: from };
}

/** Shared display rows keep cursor movement and drawing in sync across soft wraps. */
export function composerRows(state: ComposerState, width: number) {
  const rows: Array<{ start: number; text: string }> = [];
  let start = 0;
  for (const line of state.text.split("\n")) {
    const parts = splitDisplayLine(line, width);
    for (const text of parts) {
      rows.push({ start, text });
      start += text.length;
    }
    // At the right edge, a new row owns the insertion point after the last character.
    if (displayWidth(sanitizeSingleLine(parts.at(-1)!)) >= width) rows.push({ start, text: "" });
    start += 1;
  }
  const index = rows.findLastIndex((row) => row.start <= state.cursor);
  const column = displayWidth(
    sanitizeSingleLine(state.text.slice(rows[index]!.start, state.cursor)),
  );
  return { rows, index, column };
}

export function moveComposerRow(state: ComposerState, width: number, step: number) {
  const { rows, index, column } = composerRows(state, width);
  const target = rows[index + step];
  if (!target) return undefined;
  const preferredColumn = state.preferredColumn ?? column;
  let cursor = target.start;
  let used = 0;
  for (const part of graphemes(target.text)) {
    used += part === "\t" ? 4 - (used % 4) : displayWidth(sanitizeSingleLine(part));
    if (used > preferredColumn || cursor + part.length === rows[index + step + 1]?.start) break;
    cursor += part.length;
  }
  return { text: state.text, cursor, preferredColumn };
}

/** The composer after an editing key, or undefined when the key does not edit it. */
export function editComposer(
  state: ComposerState,
  event: Extract<TuiInputEvent, { kind: "key" }>,
): ComposerState | undefined {
  const { text, cursor } = state;
  const moveTo = (next: number) => ({ text, cursor: Math.max(0, Math.min(text.length, next)) });
  if (event.name === "char") {
    const char = event.str ?? "";
    if (event.ctrl !== true) return insertText(state, char);
    if (char === "j") return insertText(state, "\n");
    if (char === "w") return remove(state, previousWordStart(state), cursor);
    if (char === "a") return moveTo(0);
    if (char === "e") return moveTo(text.length);
    if (char === "u") return remove(state, 0, cursor);
    if (char === "k") return remove(state, cursor, text.length);
    return undefined;
  }
  switch (event.name) {
    case "return":
      return event.shift === true ? insertText(state, "\n") : undefined;
    case "backspace":
      return remove(
        state,
        event.alt === true ? previousWordStart(state) : adjacentCursor(text, cursor, -1),
        cursor,
      );
    case "delete":
      return { text: remove(state, cursor, adjacentCursor(text, cursor, 1)).text, cursor };
    case "left":
      return moveTo(
        event.alt === true ? previousWordStart(state) : adjacentCursor(text, cursor, -1),
      );
    case "right":
      return moveTo(event.alt === true ? nextWordEnd(state) : adjacentCursor(text, cursor, 1));
    case "home":
      return moveTo(text.slice(0, cursor).lastIndexOf("\n") + 1);
    case "end": {
      const end = text.indexOf("\n", cursor);
      return moveTo(end < 0 ? text.length : end);
    }
    default:
      return undefined;
  }
}
