// @effect-diagnostics nodeBuiltinImport:off
import * as NodeUtil from "node:util";

import { textWidth } from "@drgloo/shared/terminalOutput";

import { bgRgb, RESET, type Rgb } from "./themes.ts";

// Disable bracketed paste + mouse events + show cursor + restore main screen
const RESTORE_TERMINAL = "\x1b[?2004l\x1b[?1006l\x1b[?1000l\x1b[?25h\x1b[?1049l";

// C0/C1 controls other than \n, plus bidi overrides that can visually reorder an approval prompt.
const UNSAFE = /[\x00-\x09\x0b-\x1f\x7f-\x9f‪-‮⁦-⁩]/;
const UNSAFE_GLOBAL = new RegExp(UNSAFE.source, "g");
const SGR_SPLIT = /(\x1b\[[0-9;]*m)/;
const PRINTABLE_ASCII = /^[\x20-\x7e]*$/;
const EMOJI = new RegExp("^\\p{RGI_Emoji}$", "v");
const segmenter = new Intl.Segmenter();

export function adjacentCursor(text: string, cursor: number, direction: -1 | 1): number {
  const part = segmenter.segment(text).containing(direction < 0 ? cursor - 1 : cursor);
  if (!part) return cursor;
  return direction < 0 ? part.index : part.index + part.segment.length;
}

/** Makes untrusted text safe to print. Only `\n` survives as a control character. */
export function sanitizeTerminalText(text: string): string {
  if (!UNSAFE.test(text)) return text;
  return NodeUtil.stripVTControlCharacters(text)
    .replaceAll(/\r\n?/g, "\n")
    .split("\n")
    .map(expandTabs)
    .join("\n")
    .replaceAll(UNSAFE_GLOBAL, "");
}

/** Sanitized text collapsed onto one row, for titles, labels and status fields. */
export function sanitizeSingleLine(text: string): string {
  return sanitizeTerminalText(text).replaceAll(/\s*\n\s*/g, " ");
}

function expandTabs(line: string): string {
  const [first = "", ...rest] = line.split("\t");
  return rest.reduce(
    (out, part) => `${out}${" ".repeat(4 - (displayWidth(out) % 4))}${part}`,
    first,
  );
}

export function graphemes(text: string): Array<string> {
  if (PRINTABLE_ASCII.test(text)) return text.split("");
  return Array.from(segmenter.segment(text), (part) => part.segment);
}

const graphemeWidth = (grapheme: string): number =>
  EMOJI.test(grapheme) ? 2 : textWidth(grapheme);

/** Split at terminal columns without losing spaces or splitting a grapheme. */
export function splitDisplayLine(line: string, width: number): string[] {
  const limit = Math.max(1, width);
  if (PRINTABLE_ASCII.test(line)) {
    const chunks: string[] = [];
    for (let pos = 0; pos < line.length; pos += limit) chunks.push(line.slice(pos, pos + limit));
    return chunks.length ? chunks : [""];
  }
  const chunks: string[] = [];
  let used = 0;
  let chunk = "";
  for (const part of graphemes(line)) {
    const size = part === "\t" ? 4 - (used % 4) : graphemeWidth(part);
    if (chunk && used + size > limit) {
      chunks.push(chunk);
      chunk = "";
      used = 0;
    }
    chunk += part;
    used += part === "\t" ? 4 - (used % 4) : size;
  }
  chunks.push(chunk);
  return chunks;
}

/** Terminal columns occupied by unstyled text. */
export function displayWidth(text: string): number {
  if (PRINTABLE_ASCII.test(text)) return text.length;
  return graphemes(text).reduce((sum, grapheme) => sum + graphemeWidth(grapheme), 0);
}

export function stripAnsi(text: string): string {
  return NodeUtil.stripVTControlCharacters(text);
}

export function visibleLength(text: string): number {
  return displayWidth(stripAnsi(text));
}

/**
 * Clips a styled ANSI string to at most `maxWidth` visible columns,
 * appending an ellipsis when truncated and always preserving valid ANSI reset.
 */
export function clipAnsi(text: string, maxWidth: number, ellipsis = "…"): string {
  if (maxWidth <= 0) return "";
  if (visibleLength(text) <= maxWidth) return text;
  const suffix = maxWidth > 1 ? ellipsis : "";
  const limit = maxWidth - displayWidth(suffix);
  let used = 0;
  let out = "";
  // Odd indexes are the captured SGR sequences.
  for (const [index, chunk] of text.split(SGR_SPLIT).entries()) {
    if (index % 2 === 1) {
      out += chunk;
      continue;
    }
    for (const grapheme of graphemes(chunk)) {
      used += graphemeWidth(grapheme);
      if (used > limit) return `${out}${suffix}${RESET}`;
      out += grapheme;
    }
  }
  return `${out}${suffix}${RESET}`;
}

/**
 * Scrolls a single input row horizontally so the cursor (a UTF-16 index) stays visible.
 * `column` is the cursor's display column inside the returned text.
 */
export function scrollToCursor(
  text: string,
  cursor: number,
  width: number,
): { readonly text: string; readonly column: number } {
  const before = graphemes(sanitizeSingleLine(text.slice(0, cursor)));
  const full = graphemes(sanitizeSingleLine(text));
  let column = before.reduce((sum, grapheme) => sum + graphemeWidth(grapheme), 0);
  let start = 0;
  while (column > Math.max(0, width - 1) && start < before.length) {
    column -= graphemeWidth(before[start]!);
    start += 1;
  }
  let used = 0;
  let visible = "";
  for (const grapheme of full.slice(start)) {
    used += graphemeWidth(grapheme);
    if (used > width) break;
    visible += grapheme;
  }
  return { text: visible, column };
}

/**
 * Pads or clips a styled string to an exact visible column width,
 * optionally filling the row background with `bg`.
 */
export function fitWidth(text: string, width: number, bg?: Rgb): string {
  if (width <= 0) return "";
  const clipped = clipAnsi(text, width);
  const len = visibleLength(clipped);
  const pad = len < width ? " ".repeat(width - len) : "";
  if (bg === undefined) {
    return `${clipped}${pad}`;
  }
  const bgSeq = bgRgb(bg);
  // Re-apply row background after any inner resets so background stays continuous across the row.
  const withBg = clipped.replaceAll(RESET, `${RESET}${bgSeq}`);
  return `${bgSeq}${withBg}${pad}${RESET}`;
}

/**
 * Word-wraps plain text into lines of at most `width` visible columns.
 */
export function wrapPlainText(text: string, width: number): Array<string> {
  const safeWidth = Math.max(8, width);
  return text.split("\n").flatMap((rawLine) => wrapLine(rawLine, safeWidth));
}

function wrapLine(rawLine: string, width: number): Array<string> {
  if (displayWidth(rawLine) <= width) return [rawLine];
  const out: Array<string> = [];
  let line = "";
  let used = 0;
  for (const grapheme of graphemes(rawLine)) {
    const size = graphemeWidth(grapheme);
    while (line.length > 0 && used + size > width) {
      const space = grapheme === " " ? -1 : line.lastIndexOf(" ");
      out.push(space > 0 ? line.slice(0, space) : line);
      line = space > 0 ? line.slice(space + 1).trimStart() : "";
      used = displayWidth(line);
    }
    if (line.length === 0 && grapheme === " " && out.length > 0) continue;
    line += grapheme;
    used += size;
  }
  if (line.length > 0) out.push(line);
  return out;
}

/**
 * Coalesces draw requests so a burst of streamed tokens costs one frame, and waits for a slow
 * terminal (such as over SSH) to drain instead of queueing frames behind it.
 */
export function createFrameScheduler(
  draw: () => void,
  output: Pick<NodeJS.WriteStream, "writableNeedDrain" | "once" | "off">,
  intervalMs = 33,
) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let draining = false;
  let lastDrawnAt = -intervalMs;

  const onDrain = () => {
    draining = false;
    request();
  };

  const flush = () => {
    timer = undefined;
    if (output.writableNeedDrain) {
      draining = true;
      output.once("drain", onDrain);
      return;
    }
    lastDrawnAt = performance.now();
    draw();
  };

  const request = () => {
    if (timer !== undefined || draining) return;
    // @effect-diagnostics-next-line globalTimers:off -- Cleared by cancel on teardown.
    timer = setTimeout(flush, Math.max(0, lastDrawnAt + intervalMs - performance.now()));
  };

  const cancel = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    if (draining) output.off("drain", onDrain);
    draining = false;
  };

  return { request, cancel };
}

export interface ScreenFrame {
  readonly lines: ReadonlyArray<string>;
  readonly cursorRow?: number | undefined;
  readonly cursorCol?: number | undefined;
  readonly showCursor?: boolean | undefined;
}

/**
 * Double-buffered alternate-screen ANSI compositor using Synchronized Output (DEC mode 2026)
 * so every frame renders atomically with zero flicker and zero scrollback artifacts.
 */
export class AlternateScreen {
  private prevLines: Array<string> = [];
  private prevCursor = "";
  private active = false;
  private readonly output: NodeJS.WriteStream;

  constructor(output: NodeJS.WriteStream = process.stdout) {
    this.output = output;
  }

  enter(): void {
    if (this.active) return;
    this.active = true;
    this.prevLines = [];
    // Alternate screen + hide cursor + enable SGR mouse wheel + bracketed paste
    this.output.write("\x1b[?1049h\x1b[?25l\x1b[?1000h\x1b[?1006h\x1b[?2004h\x1b[2J\x1b[H");
    // Crashes and process.exit skip Effect finalizers; without this the shell keeps mouse tracking on.
    process.once("exit", this.restoreOnExit);
  }

  leave(): void {
    if (!this.active) return;
    this.active = false;
    this.prevLines = [];
    process.off("exit", this.restoreOnExit);
    this.output.write(RESTORE_TERMINAL);
  }

  private readonly restoreOnExit = (): void => {
    if (!this.active) return;
    this.active = false;
    try {
      this.output.write(RESTORE_TERMINAL);
    } catch {}
  };

  invalidate(): void {
    this.prevLines = [];
  }

  render(frame: ScreenFrame): void {
    if (!this.active) return;
    const rows = this.output.rows || 24;
    const cols = this.output.columns || 80;
    const chunks: Array<string> = ["\x1b[?2026h\x1b[?25l"];

    const forceFull = this.prevLines.length !== rows;
    if (forceFull) {
      this.prevLines = new Array<string>(rows).fill("");
    }

    for (let r = 0; r < rows; r++) {
      const next = frame.lines[r] ?? "";
      if (forceFull || this.prevLines[r] !== next) {
        chunks.push(`\x1b[${r + 1};1H${fitWidth(next, cols)}`);
        this.prevLines[r] = next;
      }
    }

    let cursor = "";
    if (frame.showCursor && frame.cursorRow !== undefined && frame.cursorCol !== undefined) {
      const clampedRow = Math.max(1, Math.min(rows, frame.cursorRow + 1));
      const clampedCol = Math.max(1, Math.min(cols, frame.cursorCol + 1));
      cursor = `\x1b[${clampedRow};${clampedCol}H\x1b[?25h`;
    }
    if (chunks.length === 1 && cursor === this.prevCursor) return;
    this.prevCursor = cursor;
    chunks.push(cursor);

    chunks.push("\x1b[?2026l");
    this.output.write(chunks.join(""));
  }
}
