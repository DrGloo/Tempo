import type { AnsiPalette } from "./codeFormatting.ts";

export interface HeaderCardInput {
  readonly projectTitle: string;
  readonly workspaceRoot: string;
  readonly provider: string;
  readonly model: string;
  readonly runtimeMode: string;
  readonly threadId: string;
  readonly serverOrigin: string;
  readonly autoStarted: boolean;
  readonly branch: string | null;
  readonly providerCount: number;
  readonly columns: number;
}

// Strips ANSI escape codes when measuring visible display width.
export const stripAnsi = (text: string): string => text.replaceAll(/\x1b\[[0-9;]*m/g, "");

export const clipAnsi = (text: string, maxWidth: number): string => {
  if (stripAnsi(text).length <= maxWidth) return text;
  let visible = 0;
  let out = "";
  let i = 0;
  while (i < text.length && visible < Math.max(1, maxWidth - 1)) {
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
  return `${out}…\x1b[0m`;
};

const padRightVisible = (text: string, width: number): string => {
  const clipped = clipAnsi(text, width);
  const len = stripAnsi(clipped).length;
  return len >= width ? clipped : `${clipped}${" ".repeat(width - len)}`;
};

const clipVisible = (text: string, maxWidth: number): string => {
  if (text.length <= maxWidth) return text;
  if (maxWidth <= 1) return text.slice(0, maxWidth);
  return `${text.slice(0, maxWidth - 1)}…`;
};

export function renderHeaderCard(input: HeaderCardInput, ansi: AnsiPalette): string {
  const cols = input.columns > 0 ? input.columns : 84;
  const innerWidth = Math.max(54, Math.min(86, cols - 4));
  const topBorder = ansi.dim(`╭${"─".repeat(innerWidth + 2)}╮`);
  const midBorder = ansi.dim(`├${"─".repeat(innerWidth + 2)}┤`);
  const botBorder = ansi.dim(`╰${"─".repeat(innerWidth + 2)}╯`);

  const row = (content: string) =>
    `${ansi.dim("│")} ${padRightVisible(content, innerWidth)} ${ansi.dim("│")}`;

  const titleLeft = `${ansi.bold(ansi.cyan("◆ Tempo Code"))}  ${ansi.bold(clipVisible(input.projectTitle, 28))}`;
  const providerPill = ansi.dim(
    `${input.providerCount} ${input.providerCount === 1 ? "provider" : "providers"}`,
  );
  const gap = Math.max(
    2,
    innerWidth - stripAnsi(titleLeft).length - stripAnsi(providerPill).length,
  );
  const titleLine = `${titleLeft}${" ".repeat(gap)}${providerPill}`;

  const modelPart = `${ansi.dim("Model")} ${ansi.green(`${input.provider}/${input.model}`)}`;
  const modePart = `${ansi.dim("Mode")} ${ansi.yellow(input.runtimeMode)}`;
  const metaLine = `${modelPart}  ${modePart}`;

  const branchSuffix = input.branch ? `  ${ansi.magenta(`[${input.branch}]`)}` : "";
  const maxDirWidth = Math.max(20, innerWidth - 8 - stripAnsi(branchSuffix).length);
  const pathClipped = clipVisible(input.workspaceRoot, maxDirWidth);
  const pathLine = `${ansi.dim("Dir")}   ${ansi.dim(pathClipped)}${branchSuffix}`;

  const serverLabel = input.autoStarted
    ? `${input.serverOrigin} (auto-started)`
    : input.serverOrigin;
  const serverLine = `${ansi.dim("Host")}  ${ansi.dim(serverLabel)}  ${ansi.dim(`thread:${input.threadId.slice(0, 8)}`)}`;

  const hintsLine = ansi.dim(
    "/providers  /model  /delegate  /fanout  /agents  /diff  /help  (Tab)",
  );

  return [
    topBorder,
    row(titleLine),
    midBorder,
    row(metaLine),
    row(pathLine),
    row(serverLine),
    midBorder,
    row(hintsLine),
    botBorder,
  ].join("\n");
}

export function formatTurnFooter(
  input: {
    readonly provider: string;
    readonly model: string;
    readonly durationMs: number;
    readonly toolCount: number;
    readonly fileEditCount: number;
    readonly activeDelegatedCount: number;
  },
  ansi: AnsiPalette,
): string {
  const seconds = (input.durationMs / 1000).toFixed(1);
  const parts: Array<string> = [
    `${ansi.green("✓")} ${ansi.dim(`${input.provider}/${input.model}`)}`,
    ansi.dim(`${seconds}s`),
  ];
  if (input.toolCount > 0) {
    parts.push(ansi.dim(`${input.toolCount} ${input.toolCount === 1 ? "tool" : "tools"}`));
  }
  if (input.fileEditCount > 0) {
    parts.push(ansi.dim(`${input.fileEditCount} ${input.fileEditCount === 1 ? "edit" : "edits"}`));
  }
  if (input.activeDelegatedCount > 0) {
    parts.push(
      ansi.magenta(
        `⚡ ${input.activeDelegatedCount} delegated ${input.activeDelegatedCount === 1 ? "agent" : "agents"} running (/agents)`,
      ),
    );
  }
  return parts.join(ansi.dim(" · "));
}

/**
 * Formats inline markdown constructs (inline code, bold, italic, links) for terminal output.
 */
function formatInlineMarkdown(line: string, ansi: AnsiPalette): string {
  // Split on inline code spans so we don't style markdown characters inside backticks.
  const segments = line.split(/(`[^`]+`)/g);
  return segments
    .map((segment) => {
      if (segment.startsWith("`") && segment.endsWith("`") && segment.length >= 2) {
        return ansi.cyan(segment.slice(1, -1));
      }
      return segment
        .replaceAll(
          /\[([^\]]+)\]\(([^)]+)\)/g,
          (_m, label: string, url: string) => `${ansi.cyan(label)} ${ansi.dim(`(${url})`)}`,
        )
        .replaceAll(/\*\*([^*]+)\*\*/g, (_m, inner: string) => ansi.bold(inner))
        .replaceAll(
          /(^|[^*])\*([^*\s][^*]*?)\*(?!\*)/g,
          (_m, prefix: string, inner: string) => `${prefix}${ansi.dim(inner)}`,
        );
    })
    .join("");
}

/**
 * Stateful line-buffered Markdown renderer for streaming assistant output in a terminal.
 * Emits formatted lines as soon as a newline arrives, and flushes any trailing text on `finish()`.
 */
export class StreamingMarkdownRenderer {
  private buffer = "";
  private inCodeBlock = false;
  private codeLang = "";
  private hasWrittenOutput = false;
  private readonly ansi: AnsiPalette;
  private readonly write: (chunk: string) => void;

  constructor(ansi: AnsiPalette, write: (chunk: string) => void) {
    this.ansi = ansi;
    this.write = write;
  }

  get wroteAnything(): boolean {
    return this.hasWrittenOutput || this.buffer.length > 0;
  }

  push(chunk: string): void {
    if (chunk.length === 0) return;
    this.buffer += chunk;
    let newlineIndex = this.buffer.indexOf("\n");
    while (newlineIndex !== -1) {
      const line = this.buffer.slice(0, newlineIndex);
      this.buffer = this.buffer.slice(newlineIndex + 1);
      this.emitLine(line);
      newlineIndex = this.buffer.indexOf("\n");
    }
  }

  finish(): void {
    if (this.buffer.length > 0) {
      this.emitLine(this.buffer);
      this.buffer = "";
    }
    if (this.inCodeBlock) {
      this.write(`${this.ansi.dim("  └─")}\n`);
      this.inCodeBlock = false;
      this.codeLang = "";
    }
  }

  private emitLine(rawLine: string): void {
    this.hasWrittenOutput = true;
    const trimmed = rawLine.trim();

    if (trimmed.startsWith("```")) {
      if (!this.inCodeBlock) {
        this.inCodeBlock = true;
        this.codeLang = trimmed.slice(3).trim();
        const header = this.codeLang.length > 0 ? ` ${this.codeLang} ` : "";
        this.write(
          `${this.ansi.dim(`  ┌─${header}${"─".repeat(Math.max(8, 36 - header.length))}`)}\n`,
        );
      } else {
        this.inCodeBlock = false;
        this.codeLang = "";
        this.write(`${this.ansi.dim(`  └${"─".repeat(38)}`)}\n`);
      }
      return;
    }

    if (this.inCodeBlock) {
      this.write(`${this.ansi.dim("  │")} ${this.ansi.cyan(rawLine)}\n`);
      return;
    }

    if (/^#{1,6}\s+/.test(trimmed)) {
      const text = trimmed.replace(/^#{1,6}\s+/, "");
      this.write(`\n${this.ansi.bold(this.ansi.cyan(text))}\n`);
      return;
    }

    if (/^(?:---+|\*\*\*+|___+)$/.test(trimmed)) {
      this.write(`${this.ansi.dim("─".repeat(48))}\n`);
      return;
    }

    if (trimmed.startsWith("> ")) {
      const quote = trimmed.slice(2);
      this.write(
        `  ${this.ansi.dim("▎")} ${this.ansi.dim(formatInlineMarkdown(quote, this.ansi))}\n`,
      );
      return;
    }

    const bulletMatch = /^(\s*)[-*+]\s+(.*)$/.exec(rawLine);
    if (bulletMatch !== null) {
      const indent = bulletMatch[1] ?? "";
      const body = bulletMatch[2] ?? "";
      this.write(`${indent}  ${this.ansi.cyan("•")} ${formatInlineMarkdown(body, this.ansi)}\n`);
      return;
    }

    this.write(`${formatInlineMarkdown(rawLine, this.ansi)}\n`);
  }
}

export function renderMarkdownBlock(markdown: string, ansi: AnsiPalette): string {
  let out = "";
  const renderer = new StreamingMarkdownRenderer(ansi, (chunk) => {
    out += chunk;
  });
  renderer.push(markdown);
  renderer.finish();
  return out;
}

const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"] as const;

/**
 * Lightweight TTY spinner that overwrites a single status line and clears cleanly
 * before any output is written so scrollback stays spotless.
 */
export class TerminalSpinner {
  private timer: ReturnType<typeof setInterval> | undefined;
  private frameIndex = 0;
  private label = "Thinking…";
  private visible = false;
  private readonly enabled: boolean;
  private readonly ansi: AnsiPalette;
  private readonly output: NodeJS.WritableStream;

  constructor(enabled: boolean, ansi: AnsiPalette, output: NodeJS.WritableStream) {
    this.enabled = enabled;
    this.ansi = ansi;
    this.output = output;
  }

  start(label: string): void {
    this.label = label;
    if (!this.enabled) return;
    if (this.timer !== undefined) {
      this.render();
      return;
    }
    this.render();
    // @effect-diagnostics-next-line globalTimers:off -- Spinner timer is cleared deterministically on stop/clear.
    this.timer = setInterval(() => {
      this.frameIndex = (this.frameIndex + 1) % SPINNER_FRAMES.length;
      this.render();
    }, 80);
  }

  update(label: string): void {
    this.label = label;
    if (this.enabled && this.timer !== undefined) {
      this.render();
    }
  }

  clear(): void {
    if (!this.enabled || !this.visible) return;
    this.output.write("\r\x1b[2K");
    this.visible = false;
  }

  stop(): void {
    if (this.timer !== undefined) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
    this.clear();
  }

  private render(): void {
    const frame = SPINNER_FRAMES[this.frameIndex] ?? "⠋";
    this.output.write(`\r\x1b[2K${this.ansi.cyan(frame)} ${this.ansi.dim(this.label)}`);
    this.visible = true;
  }
}
