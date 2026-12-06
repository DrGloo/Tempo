// @effect-diagnostics nodeBuiltinImport:off
import * as NodeStringDecoder from "node:string_decoder";

export type TuiInputEvent =
  | {
      readonly kind: "key";
      readonly name:
        | "up"
        | "down"
        | "left"
        | "right"
        | "home"
        | "end"
        | "pageup"
        | "pagedown"
        | "delete"
        | "backspace"
        | "tab"
        | "return"
        | "escape"
        | "f2"
        | "char";
      readonly str?: string | undefined;
      readonly ctrl?: boolean | undefined;
      readonly shift?: boolean | undefined;
      readonly alt?: boolean | undefined;
    }
  | {
      readonly kind: "mouse";
      readonly button: number;
      readonly x: number;
      readonly y: number;
      readonly release: boolean;
    }
  | {
      readonly kind: "paste";
      readonly text: string;
    };

type KeyEvent = Extract<TuiInputEvent, { kind: "key" }>;

const SGR_MOUSE_PREFIX = /^\x1b\[<(\d+);(\d+);(\d+)([Mm])/;
const CSI_SEQ = /^\x1b\[([0-9;?]*)([A-Za-z~])/;
const SS3_SEQ = /^\x1bO([A-Za-z])/;
// A sequence the next chunk may still complete.
const INCOMPLETE_SEQ = /^\x1b(?:|O|\[[0-9;?]*|\[<[0-9;]*|\[M[\s\S]{0,2})$/;
const PASTE_START = "\x1b[200~";
const PASTE_END = "\x1b[201~";

const ARROW_KEYS: Readonly<Record<string, KeyEvent["name"]>> = {
  A: "up",
  B: "down",
  C: "right",
  D: "left",
  H: "home",
  F: "end",
};

const TILDE_KEYS: Readonly<Record<string, KeyEvent["name"]>> = {
  "1": "home",
  "7": "home",
  "4": "end",
  "8": "end",
  "3": "delete",
  "5": "pageup",
  "6": "pagedown",
  "12": "f2",
};

function csiKey(params: string, final: string): KeyEvent | undefined {
  const arrow = ARROW_KEYS[final];
  if (arrow !== undefined) {
    const alt = (arrow === "left" || arrow === "right") && (params === "1;3" || params === "1;9");
    return { kind: "key", name: arrow, ...(alt ? { alt } : {}) };
  }
  if (final === "~") {
    const name = TILDE_KEYS[params];
    return name === undefined ? undefined : { kind: "key", name };
  }
  // Kitty / Ghostty CSI u Shift+Enter
  if (final === "u" && params.startsWith("13;")) {
    return { kind: "key", name: "return", shift: true };
  }
  return undefined;
}

/** Parses one escape sequence at the start of `slice`; `length` is how much it consumed. */
function parseEscape(slice: string): { length: number; event?: TuiInputEvent | undefined } {
  const mouse = SGR_MOUSE_PREFIX.exec(slice);
  if (mouse !== null) {
    return {
      length: mouse[0].length,
      event: {
        kind: "mouse",
        button: Number(mouse[1]),
        x: Number(mouse[2]),
        y: Number(mouse[3]),
        release: mouse[4] === "m",
      },
    };
  }
  // Legacy X10 mouse: ESC [ M <b+32> <x+32> <y+32>
  if (slice.startsWith("\x1b[M") && slice.length >= 6) {
    return {
      length: 6,
      event: {
        kind: "mouse",
        button: slice.charCodeAt(3) - 32,
        x: slice.charCodeAt(4) - 32,
        y: slice.charCodeAt(5) - 32,
        release: false,
      },
    };
  }
  const csi = CSI_SEQ.exec(slice);
  // Any other CSI sequence (focus in/out, etc.) is silently consumed.
  if (csi !== null) return { length: csi[0].length, event: csiKey(csi[1] ?? "", csi[2] ?? "") };
  const ss3 = SS3_SEQ.exec(slice);
  if (ss3 !== null) {
    const final = ss3[1] ?? "";
    const name = final === "Q" ? "f2" : ARROW_KEYS[final];
    return { length: 3, event: name === undefined ? undefined : { kind: "key", name } };
  }
  const next = slice[1];
  if (next === undefined || next === "\x1b") {
    return { length: 1, event: { kind: "key", name: "escape" } };
  }
  if (next === "\r" || next === "\n") {
    return { length: 2, event: { kind: "key", name: "return", shift: true } };
  }
  if (next === "\x7f" || next === "\x08") {
    return { length: 2, event: { kind: "key", name: "backspace", alt: true } };
  }
  // Alt+b / Alt+f (macOS Option+Left / Option+Right)
  if (next === "b") return { length: 2, event: { kind: "key", name: "left", alt: true } };
  if (next === "f") return { length: 2, event: { kind: "key", name: "right", alt: true } };
  // Unknown Alt+<char>: consume both without leaking text.
  return { length: 2 };
}

function parseCharacter(raw: string, index: number): { length: number; event?: KeyEvent } {
  const code = raw.charCodeAt(index);
  const key = (name: KeyEvent["name"]) => ({ length: 1, event: { kind: "key" as const, name } });
  if (code === 0x0d) return key("return");
  if (code === 0x09) return key("tab");
  if (code === 0x7f || code === 0x08) return key("backspace");
  // Ctrl+A .. Ctrl+Z; LF arrives here as Ctrl+J (newline).
  if (code >= 1 && code <= 26) {
    return {
      length: 1,
      event: { kind: "key", name: "char", str: String.fromCharCode(code + 96), ctrl: true },
    };
  }
  if (code < 32) return { length: 1 };
  const str = String.fromCodePoint(raw.codePointAt(index) ?? code);
  return { length: str.length, event: { kind: "key", name: "char", str } };
}

const pasteEvent = (body: string): ReadonlyArray<TuiInputEvent> => {
  const text = body.replaceAll("\r\n", "\n").replaceAll("\r", "\n");
  return text.length > 0 ? [{ kind: "paste", text }] : [];
};

/**
 * Stateful stdin parser: escape sequences, bracketed paste, and UTF-8 characters may all arrive
 * split across chunks. Consumes sequences atomically so mouse coordinates never leak into text.
 */
export function createTerminalInputParser() {
  const decoder = new NodeStringDecoder.StringDecoder("utf8");
  let pending = "";
  let paste: string | undefined;

  const parse = (text: string): ReadonlyArray<TuiInputEvent> => {
    const events: Array<TuiInputEvent> = [];
    let raw = pending + text;
    pending = "";
    let index = 0;
    while (index < raw.length) {
      if (paste !== undefined) {
        // The end marker itself can be split, so search the accumulated tail.
        const searchFrom = Math.max(0, paste.length - PASTE_END.length);
        paste += raw.slice(index);
        const end = paste.indexOf(PASTE_END, searchFrom);
        if (end === -1) return events;
        events.push(...pasteEvent(paste.slice(0, end)));
        raw = paste.slice(end + PASTE_END.length);
        paste = undefined;
        index = 0;
        continue;
      }
      let parsed: { length: number; event?: TuiInputEvent | undefined };
      if (raw[index] === "\x1b") {
        const slice = raw.slice(index);
        if (slice.startsWith(PASTE_START)) {
          paste = "";
          index += PASTE_START.length;
          continue;
        }
        if (INCOMPLETE_SEQ.test(slice)) {
          pending = slice;
          break;
        }
        parsed = parseEscape(slice);
      } else {
        parsed = parseCharacter(raw, index);
      }
      if (parsed.event !== undefined) events.push(parsed.event);
      index += parsed.length;
    }
    return events;
  };

  return {
    push: (chunk: Buffer | string): ReadonlyArray<TuiInputEvent> =>
      parse(typeof chunk === "string" ? chunk : decoder.write(chunk)),
    /** True while a partial escape sequence waits; call `flush` if nothing else arrives. */
    hasPendingEscape: (): boolean => pending.length > 0,
    /** Treats what is buffered as complete, so a lone ESC becomes the Escape key. */
    flush: (): ReadonlyArray<TuiInputEvent> => {
      const rest = pending;
      pending = "";
      if (rest.length === 0) return [];
      const parsed = parseEscape(rest);
      return parsed.event === undefined ? [] : [parsed.event];
    },
  };
}

/** Parses one complete chunk. */
export function parseTerminalInput(raw: string): ReadonlyArray<TuiInputEvent> {
  const parser = createTerminalInputParser();
  return [...parser.push(raw), ...parser.flush()];
}
