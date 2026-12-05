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

const SGR_MOUSE_PREFIX = /^\x1b\[<(\d+);(\d+);(\d+)([Mm])/;
const CSI_SEQ = /^\x1b\[([0-9;?]*)([A-Za-z~])/;
const SS3_SEQ = /^\x1bO([A-Za-z])/;
const PASTE_START = "\x1b[200~";
const PASTE_END = "\x1b[201~";

/**
 * Parses a raw terminal stdin chunk into structured keyboard, SGR mouse, and paste events,
 * consuming all escape sequences atomically so mouse coordinates never leak into text input.
 */
export function parseTerminalInput(raw: string): ReadonlyArray<TuiInputEvent> {
  const events: Array<TuiInputEvent> = [];
  let i = 0;

  while (i < raw.length) {
    const ch = raw[i];
    if (ch === undefined) break;

    if (ch === "\x1b") {
      const slice = raw.slice(i);

      // 0. Bracketed paste: ESC [ 200 ~ ... ESC [ 201 ~
      if (slice.startsWith(PASTE_START)) {
        const endIdx = slice.indexOf(PASTE_END, PASTE_START.length);
        const body =
          endIdx >= 0 ? slice.slice(PASTE_START.length, endIdx) : slice.slice(PASTE_START.length);
        const normalized = body.replaceAll("\r\n", "\n").replaceAll("\r", "\n");
        if (normalized.length > 0) {
          events.push({ kind: "paste", text: normalized });
        }
        i += endIdx >= 0 ? endIdx + PASTE_END.length : slice.length;
        continue;
      }

      // 1. SGR mouse sequence: ESC [ < btn ; x ; y M|m
      const mouse = SGR_MOUSE_PREFIX.exec(slice);
      if (mouse !== null) {
        events.push({
          kind: "mouse",
          button: Number.parseInt(mouse[1] ?? "0", 10),
          x: Number.parseInt(mouse[2] ?? "0", 10),
          y: Number.parseInt(mouse[3] ?? "0", 10),
          release: mouse[4] === "m",
        });
        i += mouse[0].length;
        continue;
      }

      // 2. Legacy X10 mouse sequence: ESC [ M <b+32> <x+32> <y+32>
      if (slice.startsWith("\x1b[M") && slice.length >= 6) {
        const b = slice.charCodeAt(3) - 32;
        const x = slice.charCodeAt(4) - 32;
        const y = slice.charCodeAt(5) - 32;
        events.push({ kind: "mouse", button: b, x, y, release: false });
        i += 6;
        continue;
      }

      // 3. Standard CSI escape sequences (arrows, Home/End, PgUp/PgDn, Delete, F2, Shift+Enter)
      const csi = CSI_SEQ.exec(slice);
      if (csi !== null) {
        const params = csi[1] ?? "";
        const final = csi[2] ?? "";
        const hasAlt = params === "1;3" || params === "1;9";
        i += csi[0].length;
        if (final === "A") events.push({ kind: "key", name: "up" });
        else if (final === "B") events.push({ kind: "key", name: "down" });
        else if (final === "C")
          events.push({ kind: "key", name: "right", alt: hasAlt || undefined });
        else if (final === "D")
          events.push({ kind: "key", name: "left", alt: hasAlt || undefined });
        else if (final === "H") events.push({ kind: "key", name: "home" });
        else if (final === "F") events.push({ kind: "key", name: "end" });
        else if (final === "~") {
          if (params === "1" || params === "7") events.push({ kind: "key", name: "home" });
          else if (params === "4" || params === "8") events.push({ kind: "key", name: "end" });
          else if (params === "3") events.push({ kind: "key", name: "delete" });
          else if (params === "5") events.push({ kind: "key", name: "pageup" });
          else if (params === "6") events.push({ kind: "key", name: "pagedown" });
          else if (params === "12") events.push({ kind: "key", name: "f2" });
        } else if (final === "u" && params.startsWith("13;")) {
          // Kitty / Ghostty CSI u Shift+Enter
          events.push({ kind: "key", name: "return", shift: true });
        }
        // Any other CSI sequence (focus in/out, etc.) is silently consumed.
        continue;
      }

      // 4. SS3 sequences (arrows, Home/End, F2)
      const ss3 = SS3_SEQ.exec(slice);
      if (ss3 !== null) {
        const final = ss3[1] ?? "";
        i += ss3[0].length;
        if (final === "A") events.push({ kind: "key", name: "up" });
        else if (final === "B") events.push({ kind: "key", name: "down" });
        else if (final === "C") events.push({ kind: "key", name: "right" });
        else if (final === "D") events.push({ kind: "key", name: "left" });
        else if (final === "H") events.push({ kind: "key", name: "home" });
        else if (final === "F") events.push({ kind: "key", name: "end" });
        else if (final === "Q") events.push({ kind: "key", name: "f2" });
        continue;
      }

      // 5. Alt+Enter (ESC followed by CR or LF)
      if (slice.length >= 2 && (slice[1] === "\r" || slice[1] === "\n")) {
        events.push({ kind: "key", name: "return", shift: true });
        i += 2;
        continue;
      }

      // 6. Alt+Backspace (macOS Option+Backspace)
      if (slice.length >= 2 && (slice[1] === "\x7f" || slice[1] === "\x08")) {
        events.push({ kind: "key", name: "backspace", alt: true });
        i += 2;
        continue;
      }

      // 7. Alt+b / Alt+f (macOS Option+Left / Option+Right)
      if (slice.length >= 2 && slice[1] === "b") {
        events.push({ kind: "key", name: "left", alt: true });
        i += 2;
        continue;
      }
      if (slice.length >= 2 && slice[1] === "f") {
        events.push({ kind: "key", name: "right", alt: true });
        i += 2;
        continue;
      }

      // 8. Bare Escape key (only when ESC is alone at end of chunk or followed by another ESC)
      if (slice.length === 1 || slice[1] === "\x1b") {
        events.push({ kind: "key", name: "escape" });
        i += 1;
        continue;
      }

      // Unknown Alt+<char> sequence: consume both bytes cleanly without leaking text.
      i += 2;
      continue;
    }

    const code = ch.charCodeAt(0);

    // Enter / Return
    if (ch === "\r") {
      events.push({ kind: "key", name: "return" });
      i += 1;
      continue;
    }
    // Ctrl+J / LF -> newline
    if (ch === "\n") {
      events.push({ kind: "key", name: "char", str: "j", ctrl: true });
      i += 1;
      continue;
    }
    // Tab
    if (ch === "\t") {
      events.push({ kind: "key", name: "tab" });
      i += 1;
      continue;
    }
    // Backspace (DEL 0x7f or BS 0x08)
    if (code === 0x7f || code === 0x08) {
      events.push({ kind: "key", name: "backspace" });
      i += 1;
      continue;
    }
    // Ctrl+A .. Ctrl+Z (0x01 .. 0x1a)
    if (code >= 1 && code <= 26) {
      const letter = String.fromCharCode(code + 96);
      events.push({ kind: "key", name: "char", str: letter, ctrl: true });
      i += 1;
      continue;
    }

    // Printable UTF-8 character (including surrogate pairs / emoji)
    if (code >= 32) {
      const cp = raw.codePointAt(i);
      const charStr = cp !== undefined ? String.fromCodePoint(cp) : ch;
      events.push({ kind: "key", name: "char", str: charStr });
      i += charStr.length;
      continue;
    }

    i += 1;
  }

  return events;
}
