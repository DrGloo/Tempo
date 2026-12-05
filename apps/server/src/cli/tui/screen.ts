import { bgRgb, RESET, type Rgb } from "./themes.ts";

// Disable bracketed paste + mouse events + show cursor + restore main screen
const RESTORE_TERMINAL = "\x1b[?2004l\x1b[?1006l\x1b[?1000l\x1b[?25h\x1b[?1049l";

// Strips ANSI CSI SGR sequences for accurate visible column width calculation.
export function stripAnsi(text: string): string {
  return text.replaceAll(/\x1b\[[0-9;]*m/g, "");
}

export function visibleLength(text: string): number {
  return stripAnsi(text).length;
}

/**
 * Clips a styled ANSI string to at most `maxWidth` visible columns,
 * appending an ellipsis when truncated and always preserving valid ANSI reset.
 */
export function clipAnsi(text: string, maxWidth: number, ellipsis = "…"): string {
  if (maxWidth <= 0) return "";
  if (visibleLength(text) <= maxWidth) return text;
  const limit = ellipsis.length > 0 && maxWidth > 1 ? maxWidth - ellipsis.length : maxWidth;
  let visible = 0;
  let out = "";
  let i = 0;
  while (i < text.length && visible < limit) {
    if (text[i] === "\x1b" && text[i + 1] === "[") {
      const end = text.indexOf("m", i + 2);
      if (end !== -1) {
        out += text.slice(i, end + 1);
        i = end + 1;
        continue;
      }
    }
    out += text[i];
    visible += 1;
    i += 1;
  }
  return maxWidth > 1 && ellipsis.length > 0 ? `${out}${ellipsis}${RESET}` : `${out}${RESET}`;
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
  const out: Array<string> = [];
  for (const rawLine of text.split("\n")) {
    if (rawLine.length <= safeWidth) {
      out.push(rawLine);
      continue;
    }
    let remaining = rawLine;
    while (remaining.length > safeWidth) {
      let breakAt = remaining.lastIndexOf(" ", safeWidth);
      if (breakAt <= 0) breakAt = safeWidth;
      out.push(remaining.slice(0, breakAt));
      remaining = remaining.slice(breakAt).replace(/^\s+/, "");
    }
    if (remaining.length > 0) {
      out.push(remaining);
    }
  }
  return out.length > 0 ? out : [""];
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
      const next = fitWidth(frame.lines[r] ?? "", cols);
      if (forceFull || this.prevLines[r] !== next) {
        chunks.push(`\x1b[${r + 1};1H\x1b[2K${next}`);
        this.prevLines[r] = next;
      }
    }

    if (frame.showCursor && frame.cursorRow !== undefined && frame.cursorCol !== undefined) {
      const clampedRow = Math.max(1, Math.min(rows, frame.cursorRow + 1));
      const clampedCol = Math.max(1, Math.min(cols, frame.cursorCol + 1));
      chunks.push(`\x1b[${clampedRow};${clampedCol}H\x1b[?25h`);
    }

    chunks.push("\x1b[?2026l");
    this.output.write(chunks.join(""));
  }
}
