import type { TuiInputEvent } from "./inputParser.ts";

export interface ComposerState {
  readonly text: string;
  readonly cursor: number;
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
        event.alt === true ? previousWordStart(state) : Math.max(0, cursor - 1),
        cursor,
      );
    case "delete":
      return { text: remove(state, cursor, cursor + 1).text, cursor };
    case "left":
      return moveTo(event.alt === true ? previousWordStart(state) : cursor - 1);
    case "right":
      return moveTo(event.alt === true ? nextWordEnd(state) : cursor + 1);
    case "home":
      return moveTo(0);
    case "end":
      return moveTo(text.length);
    default:
      return undefined;
  }
}
