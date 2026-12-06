import { computePickerWindow } from "../codePicker.ts";
import {
  clipAnsi,
  fitWidth,
  sanitizeSingleLine,
  sanitizeTerminalText,
  scrollToCursor,
  visibleLength,
  wrapPlainText,
  type ScreenFrame,
} from "./screen.ts";
import { bgRgb, RESET, styleText, type TuiTheme } from "./themes.ts";

export interface TuiTranscriptEntry {
  readonly id: string;
  readonly kind: "user" | "assistant" | "activity" | "system" | "error" | "plan";
  readonly text: string;
  readonly header?: string | undefined;
  readonly footer?: string | undefined;
  readonly status?: string | undefined;
}

export interface TuiSidebarAgent {
  readonly index: number;
  readonly threadId: string;
  readonly provider: string;
  readonly model: string;
  readonly status: string;
  readonly title: string;
  readonly active: boolean;
}

export interface TuiSidebarFile {
  readonly code: string;
  readonly path: string;
}

export interface TuiModalItem<T = unknown> {
  readonly id: string;
  readonly label: string;
  readonly detail?: string | undefined;
  readonly badge?: string | undefined;
  readonly searchText?: string | undefined;
  readonly value: T;
}

export type TuiModalState =
  | {
      readonly kind: "list";
      readonly modalId:
        | "palette"
        | "providers"
        | "models"
        | "themes"
        | "modes"
        | "options"
        | "agents";
      readonly title: string;
      readonly subtitle?: string | undefined;
      readonly items: ReadonlyArray<TuiModalItem>;
      readonly query: string;
      readonly cursor: number;
      readonly allowBack?: boolean | undefined;
    }
  | {
      readonly kind: "approval";
      readonly requestId: string;
      readonly requestKind: string;
      readonly prompt: string;
      readonly selectedIndex: number;
    }
  | {
      readonly kind: "question";
      readonly requestId: string;
      readonly question: string;
      readonly options: ReadonlyArray<{
        readonly label: string;
        readonly description?: string | undefined;
      }>;
      readonly selectedIndex: number;
      readonly customInput: string;
    };

export interface TuiRenderState {
  readonly rows: number;
  readonly cols: number;
  readonly theme: TuiTheme;
  readonly projectTitle: string;
  readonly workspaceRoot: string;
  readonly branch: string | null;
  readonly serverOrigin: string;
  readonly autoStarted: boolean;
  readonly threadId: string;
  readonly threadTitle: string;
  readonly provider: string;
  readonly model: string;
  readonly runtimeMode: string;
  readonly providerCount: number;
  readonly readyProviderCount: number;
  readonly sidebarOpen: boolean;
  readonly entries: ReadonlyArray<TuiTranscriptEntry>;
  readonly scrollOffset: number;
  readonly running: boolean;
  /** What the empty composer says while a run is active. */
  readonly runningHint?: string | undefined;
  /** Queued messages and pending attachments, shown above the composer. */
  readonly tray?: ReadonlyArray<string> | undefined;
  readonly spinnerFrame: string;
  readonly statusLabel: string;
  readonly inputText: string;
  readonly inputCursor: number;
  readonly slashSuggestions: ReadonlyArray<{
    readonly command: string;
    readonly description: string;
  }>;
  readonly agents: ReadonlyArray<TuiSidebarAgent>;
  readonly modifiedFiles: ReadonlyArray<TuiSidebarFile>;
  readonly modal: TuiModalState | undefined;
  readonly toast:
    | { readonly text: string; readonly tone: "info" | "success" | "warning" | "error" }
    | undefined;
}

const TEMPO_WORDMARK = [
  "████████╗███████╗███╗   ███╗██████╗  ██████╗ ",
  "╚══██╔══╝██╔════╝████╗ ████║██╔══██╗██╔═══██╗",
  "   ██║   █████╗  ██╔████╔██║██████╔╝██║   ██║",
  "   ██║   ██╔══╝  ██║╚██╔╝██║██╔═══╝ ██║   ██║",
  "   ██║   ███████╗██║ ╚═╝ ██║██║     ╚██████╔╝",
  "   ╚═╝   ╚══════╝╚═╝     ╚═╝╚═╝      ╚═════╝ ",
] as const;

export function filterModalItems<T>(
  items: ReadonlyArray<TuiModalItem<T>>,
  query: string,
): ReadonlyArray<TuiModalItem<T>> {
  const lower = query.trim().toLowerCase();
  if (lower.length === 0) return items;
  return items.filter((item) => {
    const searchable = `${item.label} ${item.detail ?? ""} ${item.badge ?? ""} ${item.searchText ?? ""}`;
    return searchable.toLowerCase().includes(lower);
  });
}

function renderInlineMarkdown(line: string, theme: TuiTheme): string {
  const segments = line.split(/(`[^`]+`)/g);
  return segments
    .map((segment) => {
      if (segment.startsWith("`") && segment.endsWith("`") && segment.length >= 2) {
        return styleText(` ${segment.slice(1, -1)} `, { fg: theme.primary, bg: theme.bgElement });
      }
      return segment
        .replaceAll(
          /\[([^\]]+)\]\(([^)]+)\)/g,
          (_match, label: string, url: string) =>
            `${styleText(label, { fg: theme.secondary })} ${styleText(`(${url})`, { fg: theme.textMuted })}`,
        )
        .replaceAll(/\*\*([^*]+)\*\*/g, (_match, body: string) =>
          styleText(body, { fg: theme.text, bold: true }),
        )
        .replaceAll(
          /(^|[^*])\*([^*\s][^*]*?)\*(?!\*)/g,
          (_match, prefix: string, body: string) =>
            `${prefix}${styleText(body, { fg: theme.text, italic: true })}`,
        );
    })
    .join("");
}

function renderMarkdownLines(text: string, width: number, theme: TuiTheme): Array<string> {
  const lines: Array<string> = [];
  const safeWidth = Math.max(16, width);
  let inCode = false;

  for (const raw of text.split("\n")) {
    const trimmed = raw.trim();
    if (trimmed.startsWith("```")) {
      if (!inCode) {
        inCode = true;
        const lang = trimmed.slice(3).trim();
        const label = lang.length > 0 ? ` ${lang} ` : "";
        const rule = "─".repeat(Math.max(4, safeWidth - label.length - 4));
        lines.push(styleText(`┌─${label}${rule}`, { fg: theme.border }));
      } else {
        inCode = false;
        lines.push(styleText(`└${"─".repeat(Math.max(6, safeWidth - 2))}`, { fg: theme.border }));
      }
      continue;
    }

    if (inCode) {
      const codeContent = clipAnsi(raw, Math.max(8, safeWidth - 4));
      lines.push(
        `${styleText("│", { fg: theme.border })} ${styleText(codeContent, { fg: theme.accent })}`,
      );
      continue;
    }

    if (/^#{1,6}\s+/.test(trimmed)) {
      const heading = trimmed.replace(/^#{1,6}\s+/, "");
      lines.push("");
      for (const wrapped of wrapPlainText(heading, safeWidth)) {
        lines.push(styleText(wrapped, { fg: theme.primary, bold: true }));
      }
      continue;
    }

    if (/^(?:---+|\*\*\*+|___+)$/.test(trimmed)) {
      lines.push(styleText("─".repeat(Math.max(8, safeWidth - 2)), { fg: theme.border }));
      continue;
    }

    if (trimmed.startsWith("> ")) {
      for (const wrapped of wrapPlainText(trimmed.slice(2), safeWidth - 4)) {
        lines.push(
          `${styleText("▎", { fg: theme.secondary })} ${styleText(renderInlineMarkdown(wrapped, theme), { fg: theme.textMuted })}`,
        );
      }
      continue;
    }

    const bullet = /^(\s*)[-*+]\s+(.*)$/.exec(raw);
    if (bullet !== null) {
      const indent = bullet[1] ?? "";
      const body = bullet[2] ?? "";
      const wrapped = wrapPlainText(body, Math.max(10, safeWidth - indent.length - 4));
      wrapped.forEach((part, idx) => {
        const prefix =
          idx === 0 ? `${indent} ${styleText("•", { fg: theme.primary })} ` : `${indent}   `;
        lines.push(`${prefix}${styleText(renderInlineMarkdown(part, theme), { fg: theme.text })}`);
      });
      continue;
    }

    if (raw.trim().length === 0) {
      lines.push("");
      continue;
    }

    for (const wrapped of wrapPlainText(raw, safeWidth)) {
      lines.push(styleText(renderInlineMarkdown(wrapped, theme), { fg: theme.text }));
    }
  }

  if (inCode) {
    lines.push(styleText(`└${"─".repeat(Math.max(6, safeWidth - 2))}`, { fg: theme.border }));
  }

  return lines;
}

function buildHomeScreenLines(state: TuiRenderState, width: number, height: number): Array<string> {
  const { theme } = state;
  const content: Array<string> = [];

  if (width >= 50 && height >= 14) {
    for (const row of TEMPO_WORDMARK) {
      content.push(styleText(row, { fg: theme.primary, bold: true }));
    }
  } else {
    content.push(styleText("◆ TEMPO CODE", { fg: theme.primary, bold: true }));
  }

  content.push("");
  content.push(styleText("Multi-provider coding agent in your terminal", { fg: theme.textMuted }));
  content.push("");

  const pillLine = [
    styleText(` ${sanitizeSingleLine(`${state.provider}/${state.model}`)} `, {
      fg: theme.bg,
      bg: theme.primary,
      bold: true,
    }),
    "  ",
    styleText(` ${state.runtimeMode} `, { fg: theme.text, bg: theme.bgElement }),
    ...(state.branch
      ? [
          "  ",
          styleText(` ${sanitizeSingleLine(state.branch)} `, {
            fg: theme.secondary,
            bg: theme.bgElement,
          }),
        ]
      : []),
  ].join("");
  content.push(pillLine);
  content.push("");

  const tips = [
    `${styleText("Ctrl+P", { fg: theme.primary, bold: true })} ${styleText("Command palette", { fg: theme.textMuted })}    ${styleText("Ctrl+O", { fg: theme.primary, bold: true })} ${styleText("Switch provider / model", { fg: theme.textMuted })}`,
    `${styleText("Ctrl+B", { fg: theme.primary, bold: true })} ${styleText("Toggle sidebar", { fg: theme.textMuted })}     ${styleText("/fanout", { fg: theme.primary, bold: true })} ${styleText("Run multiple providers in parallel", { fg: theme.textMuted })}`,
  ];
  for (const tip of tips) {
    content.push(tip);
  }

  const topPad = Math.max(0, Math.floor((height - content.length) / 2));
  const out: Array<string> = [];
  for (let i = 0; i < topPad; i++) {
    out.push(fitWidth("", width, theme.bg));
  }
  for (const line of content) {
    const leftPad = Math.max(0, Math.floor((width - visibleLength(line)) / 2));
    out.push(fitWidth(`${" ".repeat(leftPad)}${line}`, width, theme.bg));
  }
  while (out.length < height) {
    out.push(fitWidth("", width, theme.bg));
  }
  return out.slice(0, height);
}

function userEntryLines(entry: TuiTranscriptEntry, width: number, theme: TuiTheme): Array<string> {
  const bar = styleText("┃", { fg: theme.primary, bold: true });
  const body = wrapPlainText(sanitizeTerminalText(entry.text), width - 6).map((line) =>
    fitWidth(` ${bar} ${styleText(line, { fg: theme.text, bold: true })}`, width, theme.bgElement),
  );
  const blank = fitWidth("", width, theme.bg);
  return [blank, ...body, blank];
}

function assistantEntryLines(
  entry: TuiTranscriptEntry,
  width: number,
  theme: TuiTheme,
): Array<string> {
  const lines: Array<string> = [];
  if (entry.header) {
    lines.push(
      ` ${styleText("◆", { fg: theme.secondary })} ${styleText(sanitizeSingleLine(entry.header), { fg: theme.secondary, bold: true })}`,
    );
  }
  for (const line of renderMarkdownLines(sanitizeTerminalText(entry.text), width - 4, theme)) {
    lines.push(`   ${line}`);
  }
  if (entry.footer) {
    lines.push(`   ${styleText(sanitizeSingleLine(entry.footer), { fg: theme.textMuted })}`);
  }
  lines.push("");
  return lines.map((line) => fitWidth(line, width, theme.bg));
}

function planEntryLines(entry: TuiTranscriptEntry, width: number, theme: TuiTheme): Array<string> {
  const bar = styleText("│", { fg: theme.border });
  const body = renderMarkdownLines(sanitizeTerminalText(entry.text), width - 6, theme);
  return [
    `   ${styleText("≡ Proposed Plan", { fg: theme.accent, bold: true })}`,
    ...body.map((line) => `   ${bar} ${line}`),
    "",
  ].map((line) => fitWidth(line, width, theme.bg));
}

function activityEntryLines(
  entry: TuiTranscriptEntry,
  width: number,
  theme: TuiTheme,
): Array<string> {
  const color =
    entry.status === "failed"
      ? theme.error
      : entry.status === "completed"
        ? theme.success
        : theme.textMuted;
  return sanitizeTerminalText(entry.text)
    .split("\n")
    .map((line) =>
      fitWidth(`   ${styleText(clipAnsi(line, width - 4), { fg: color })}`, width, theme.bg),
    );
}

function noticeEntryLines(
  entry: TuiTranscriptEntry,
  width: number,
  theme: TuiTheme,
): Array<string> {
  const isError = entry.kind === "error";
  const style = isError ? { fg: theme.error, bold: true } : { fg: theme.warning };
  const lines = wrapPlainText(sanitizeTerminalText(entry.text), width - 6).map((line) =>
    fitWidth(`   ${styleText(`${isError ? "✗" : "ℹ"} ${line}`, style)}`, width, theme.bg),
  );
  return isError ? [...lines, fitWidth("", width, theme.bg)] : lines;
}

// Entries are replaced, never mutated, so their wrapped lines are reused between frames.
const entryLineCache = new WeakMap<
  TuiTranscriptEntry,
  { readonly width: number; readonly theme: TuiTheme; readonly lines: ReadonlyArray<string> }
>();

function entryLines(
  entry: TuiTranscriptEntry,
  width: number,
  theme: TuiTheme,
): ReadonlyArray<string> {
  const cached = entryLineCache.get(entry);
  if (cached?.width === width && cached.theme === theme) return cached.lines;
  const lines = ENTRY_RENDERERS[entry.kind](entry, width, theme);
  entryLineCache.set(entry, { width, theme, lines });
  return lines;
}

const ENTRY_RENDERERS = {
  user: userEntryLines,
  assistant: assistantEntryLines,
  plan: planEntryLines,
  activity: activityEntryLines,
  error: noticeEntryLines,
  system: noticeEntryLines,
} satisfies Record<TuiTranscriptEntry["kind"], unknown>;

function buildTranscriptLines(
  state: TuiRenderState,
  width: number,
  height: number,
): { readonly lines: ReadonlyArray<string>; readonly maxScroll: number } {
  const { theme } = state;
  if (state.entries.length === 0 && !state.running) {
    return { lines: buildHomeScreenLines(state, width, height), maxScroll: 0 };
  }

  const allLines: Array<string> = [];
  for (const entry of state.entries) {
    for (const line of entryLines(entry, width, theme)) allLines.push(line);
  }

  if (state.running) {
    allLines.push(
      fitWidth(
        `   ${styleText(state.spinnerFrame, { fg: theme.primary, bold: true })} ${styleText(sanitizeSingleLine(state.statusLabel), { fg: theme.textMuted })}`,
        width,
        theme.bg,
      ),
    );
  }

  const maxScroll = Math.max(0, allLines.length - height);
  const clampedScroll = Math.max(0, Math.min(state.scrollOffset, maxScroll));
  const end = allLines.length - clampedScroll;
  const start = Math.max(0, end - height);
  const slice = allLines.slice(start, end);

  while (slice.length < height) {
    slice.push(fitWidth("", width, theme.bg));
  }

  if (clampedScroll > 0 && slice.length > 0) {
    const indicator = styleText(` ↓ ${clampedScroll} lines below (PgDn / scroll) `, {
      fg: theme.bg,
      bg: theme.secondary,
      bold: true,
    });
    const pad = Math.max(0, width - visibleLength(indicator) - 2);
    slice[slice.length - 1] = fitWidth(`${" ".repeat(pad)}${indicator}`, width, theme.bg);
  }

  return { lines: slice, maxScroll };
}

function buildSidebarLines(state: TuiRenderState, width: number, height: number): Array<string> {
  const { theme } = state;
  const inner = Math.max(12, width - 3);
  const rows: Array<string> = [];
  const pushRow = (content: string) => {
    const border = styleText("│", { fg: theme.border });
    rows.push(fitWidth(`${border} ${content}`, width, theme.bgPanel));
  };
  const section = (title: string) => {
    rows.push(fitWidth(styleText("│", { fg: theme.border }), width, theme.bgPanel));
    pushRow(styleText(title.toUpperCase(), { fg: theme.textMuted, bold: true }));
  };

  pushRow(styleText("SESSION", { fg: theme.textMuted, bold: true }));
  pushRow(
    styleText(clipAnsi(sanitizeSingleLine(state.projectTitle), inner), {
      fg: theme.text,
      bold: true,
    }),
  );
  if (state.branch) {
    pushRow(
      styleText(`⎇ ${clipAnsi(sanitizeSingleLine(state.branch), inner - 2)}`, {
        fg: theme.secondary,
      }),
    );
  }
  pushRow(
    styleText(`● ${clipAnsi(sanitizeSingleLine(`${state.provider}/${state.model}`), inner - 2)}`, {
      fg: theme.primary,
    }),
  );
  pushRow(styleText(`mode: ${state.runtimeMode}`, { fg: theme.textMuted }));
  pushRow(styleText(`id: ${state.threadId.slice(0, 8)}`, { fg: theme.textMuted }));

  section(`AGENTS (${Math.max(1, state.agents.length)})`);
  if (state.agents.length === 0) {
    pushRow(styleText(`▸ [0] ${sanitizeSingleLine(state.provider)}`, { fg: theme.primary }));
  } else {
    for (const agent of state.agents.slice(0, 6)) {
      const dot =
        agent.status === "running" || agent.status === "starting"
          ? styleText("●", { fg: theme.warning })
          : agent.status === "failed"
            ? styleText("✗", { fg: theme.error })
            : styleText("✓", { fg: theme.success });
      const name = `[${agent.index}] ${sanitizeSingleLine(agent.provider)}`;
      const label = agent.active
        ? styleText(name, { fg: theme.primary, bold: true })
        : styleText(name, { fg: theme.text });
      pushRow(`${dot} ${label}`);
    }
  }

  section(`CHANGES (${state.modifiedFiles.length})`);
  if (state.modifiedFiles.length === 0) {
    pushRow(styleText("Working tree clean", { fg: theme.textMuted }));
  } else {
    for (const file of state.modifiedFiles.slice(0, 8)) {
      const codeColor = file.code.includes("?")
        ? theme.warning
        : file.code.includes("D")
          ? theme.error
          : theme.success;
      pushRow(
        `${styleText(sanitizeSingleLine(file.code), { fg: codeColor })} ${styleText(clipAnsi(sanitizeSingleLine(file.path), inner - 4), { fg: theme.text })}`,
      );
    }
    if (state.modifiedFiles.length > 8) {
      pushRow(styleText(`+${state.modifiedFiles.length - 8} more`, { fg: theme.textMuted }));
    }
  }

  section("SHORTCUTS");
  pushRow(
    `${styleText("Ctrl+P", { fg: theme.primary })} ${styleText("Palette", { fg: theme.textMuted })}`,
  );
  pushRow(
    `${styleText("Ctrl+T", { fg: theme.primary })} ${styleText("Threads", { fg: theme.textMuted })}`,
  );
  pushRow(
    `${styleText("Ctrl+O", { fg: theme.primary })} ${styleText("Models", { fg: theme.textMuted })}`,
  );
  pushRow(
    `${styleText("Ctrl+B", { fg: theme.primary })} ${styleText("Sidebar", { fg: theme.textMuted })}`,
  );
  pushRow(
    `${styleText("Ctrl+N", { fg: theme.primary })} ${styleText("New chat", { fg: theme.textMuted })}`,
  );
  pushRow(
    `${styleText("Ctrl+C", { fg: theme.primary })} ${styleText("Stop / Quit", { fg: theme.textMuted })}`,
  );

  while (rows.length < height) {
    rows.push(fitWidth(styleText("│", { fg: theme.border }), width, theme.bgPanel));
  }
  return rows.slice(0, height);
}

function buildComposerLines(
  state: TuiRenderState,
  width: number,
): {
  readonly lines: ReadonlyArray<string>;
  readonly cursorRowOffset: number;
  readonly cursorCol: number;
} {
  const { theme } = state;
  const inner = Math.max(1, width - 4);
  const borderColor = state.running ? theme.warning : theme.borderActive;
  const top = fitWidth(
    styleText(`╭${"─".repeat(inner + 2)}╮`, { fg: borderColor }),
    width,
    theme.bg,
  );
  const bottom = fitWidth(
    styleText(`╰${"─".repeat(inner + 2)}╯`, { fg: borderColor }),
    width,
    theme.bg,
  );

  const rawLines = state.inputText.split("\n");
  const maxVisibleInputRows = Math.max(1, Math.min(4, state.rows - 6));

  // Compute cursor (row, col) inside rawLines
  let remaining = state.inputCursor;
  let cursorLineIdx = 0;
  let cursorColInLine = 0;
  for (let i = 0; i < rawLines.length; i++) {
    const lineLen = rawLines[i]?.length ?? 0;
    if (remaining <= lineLen) {
      cursorLineIdx = i;
      cursorColInLine = remaining;
      break;
    }
    remaining -= lineLen + 1;
  }

  const startLine = Math.max(0, cursorLineIdx - maxVisibleInputRows + 1);
  const visibleInputLines = rawLines.slice(startLine, startLine + maxVisibleInputRows);
  const lines: Array<string> = [top];
  const textWidth = Math.max(1, inner - 2);
  const cursorView = scrollToCursor(rawLines[cursorLineIdx] ?? "", cursorColInLine, textWidth);

  visibleInputLines.forEach((line, idx) => {
    const isEmptyPlaceholder = state.inputText.length === 0 && idx === 0;
    const prefix = idx === 0 ? styleText("› ", { fg: theme.primary, bold: true }) : "  ";
    const bodyText = isEmptyPlaceholder
      ? styleText(
          state.running
            ? (state.runningHint ?? "Agent is working… (Ctrl+C to stop)")
            : "Ask anything… (/ for commands, Ctrl+P palette, Ctrl+O models)",
          { fg: theme.textMuted },
        )
      : styleText(
          startLine + idx === cursorLineIdx
            ? cursorView.text
            : clipAnsi(sanitizeSingleLine(line), textWidth),
          { fg: theme.text },
        );
    const leftBorder = styleText("│", { fg: borderColor });
    const rightBorder = styleText("│", { fg: borderColor });
    const rowContent = `${leftBorder} ${fitWidth(`${prefix}${bodyText}`, inner, theme.bgPanel)} ${rightBorder}`;
    lines.push(fitWidth(rowContent, width, theme.bg));
  });

  lines.push(bottom);

  const cursorRowOffset = 1 + (cursorLineIdx - startLine);
  const cursorCol = Math.min(width - 3, 4 + cursorView.column);
  return { lines, cursorRowOffset, cursorCol };
}

type ListModal = Extract<TuiModalState, { kind: "list" }>;
type ApprovalModal = Extract<TuiModalState, { kind: "approval" }>;
type QuestionModal = Extract<TuiModalState, { kind: "question" }>;

interface ModalBox {
  readonly row: (content: string, bg?: TuiTheme["bg"]) => string;
  readonly divider: string;
  readonly inner: number;
  /** Rows available between the top and bottom borders. */
  readonly height: number;
  readonly theme: TuiTheme;
}

/** Fits a list into `budget` rows, keeping the selected row visible. */
function windowRows(
  items: ReadonlyArray<string>,
  selected: number,
  budget: number,
  box: ModalBox,
): Array<string> {
  if (items.length <= budget) return [...items];
  const markers = budget >= 3;
  const page = computePickerWindow(items.length, selected, markers ? budget - 2 : budget);
  const marker = (text: string) => box.row(styleText(text, { fg: box.theme.textMuted }));
  return [
    ...(markers && page.above > 0 ? [marker(`  ▲ ${page.above} more above`)] : []),
    ...items.slice(page.start, page.end),
    ...(markers && page.below > 0 ? [marker(`  ▼ ${page.below} more below`)] : []),
  ];
}

/** Wrapped text limited to `budget` rows; anything cut is counted rather than silently dropped. */
function promptRows(
  text: string,
  budget: number,
  box: ModalBox,
  style: { readonly bold?: boolean },
): Array<string> {
  const wrapped = wrapPlainText(sanitizeTerminalText(text), box.inner);
  const toRow = (line: string) => box.row(styleText(line, { fg: box.theme.text, ...style }));
  if (wrapped.length <= budget) return wrapped.map(toRow);
  const shown = Math.max(0, budget - 1);
  return [
    ...wrapped.slice(0, shown).map(toRow),
    box.row(styleText(`… ${wrapped.length - shown} more lines`, { fg: box.theme.warning })),
  ];
}

function choiceRow(content: string, selected: boolean, box: ModalBox): string {
  const pointer = selected ? styleText("▸ ", { fg: box.theme.primary, bold: true }) : "  ";
  return box.row(`${pointer}${content}`, selected ? box.theme.bgSelected : box.theme.bgPanel);
}

function listModalRows(modal: ListModal, box: ModalBox): Array<string> {
  const { theme } = box;
  const backHint = modal.allowBack ? " · ← back" : "";
  const title = styleText(sanitizeSingleLine(modal.title), { fg: theme.primary, bold: true });
  const hint = styleText(`↑/↓ · Enter${backHint} · Esc`, { fg: theme.textMuted });
  const gap = Math.max(2, box.inner - visibleLength(title) - visibleLength(hint));
  const filter =
    modal.query.length > 0
      ? styleText(scrollToCursor(modal.query, modal.query.length, box.inner - 2).text, {
          fg: theme.text,
        })
      : styleText("Type to filter…", { fg: theme.textMuted });
  const filterRow = box.row(`${styleText("⌕ ", { fg: theme.primary })}${filter}`, theme.bgElement);
  const roomy = box.height >= 10;
  const head = [
    box.row(`${title}${" ".repeat(gap)}${hint}`),
    ...(roomy && modal.subtitle
      ? [box.row(styleText(sanitizeSingleLine(modal.subtitle), { fg: theme.textMuted }))]
      : []),
    ...(roomy ? [box.divider, filterRow, box.divider] : [filterRow]),
  ];

  const filtered = filterModalItems(modal.items, modal.query);
  if (filtered.length === 0) {
    return [...head, box.row(styleText("  (no matches)", { fg: theme.textMuted }))];
  }
  const cursor = Math.max(0, Math.min(modal.cursor, filtered.length - 1));
  const items = filtered.map((item, index) => {
    const selected = index === cursor;
    const label = styleText(sanitizeSingleLine(item.label), { fg: theme.text, bold: selected });
    const badge = item.badge
      ? ` ${styleText(sanitizeSingleLine(item.badge), { fg: theme.primary })}`
      : "";
    const detail = item.detail
      ? ` ${styleText(sanitizeSingleLine(item.detail), { fg: theme.textMuted })}`
      : "";
    return choiceRow(`${label}${badge}${detail}`, selected, box);
  });
  const budget = Math.max(1, Math.min(14, box.height - head.length));
  return [...head, ...windowRows(items, cursor, budget, box)];
}

function approvalModalRows(modal: ApprovalModal, box: ModalBox): Array<string> {
  const { theme } = box;
  const choices = [
    { key: "a", label: "Accept once", color: theme.success },
    { key: "s", label: "Accept for session", color: theme.secondary },
    { key: "d", label: "Decline", color: theme.error },
    { key: "c", label: "Cancel", color: theme.textMuted },
  ].map((choice, index) =>
    choiceRow(
      `${styleText(`[${choice.key}]`, { fg: choice.color, bold: true })} ${styleText(choice.label, { fg: theme.text })}`,
      index === modal.selectedIndex,
      box,
    ),
  );
  const dividers = box.height >= 9 ? [box.divider] : [];
  const title = box.row(
    styleText(`⚠ Approval Required (${sanitizeSingleLine(modal.requestKind)})`, {
      fg: theme.warning,
      bold: true,
    }),
  );
  const choiceBudget = Math.max(1, Math.min(choices.length, box.height - 2));
  const shownChoices = windowRows(choices, modal.selectedIndex, choiceBudget, box);
  const promptBudget = Math.max(1, box.height - 1 - dividers.length * 2 - shownChoices.length);
  return [
    title,
    ...dividers,
    ...promptRows(modal.prompt, promptBudget, box, {}),
    ...dividers,
    ...shownChoices,
  ];
}

function questionModalRows(modal: QuestionModal, box: ModalBox): Array<string> {
  const { theme } = box;
  const dividers = box.height >= 7 ? [box.divider] : [];
  const title = box.row(styleText("? Agent Question", { fg: theme.secondary, bold: true }));
  const options = modal.options.map((option, index) => {
    const description =
      option.description && option.description !== option.label
        ? styleText(` - ${sanitizeSingleLine(option.description)}`, { fg: theme.textMuted })
        : "";
    return choiceRow(
      `${styleText(sanitizeSingleLine(option.label), { fg: theme.text })}${description}`,
      index === modal.selectedIndex,
      box,
    );
  });
  const chrome = 1 + dividers.length * 2;
  const questionLength = wrapPlainText(sanitizeTerminalText(modal.question), box.inner).length;
  const optionBudget = Math.max(1, box.height - chrome - Math.min(4, questionLength));
  const typed = scrollToCursor(modal.customInput, modal.customInput.length, box.inner - 2).text;
  const answer =
    options.length > 0
      ? windowRows(options, modal.selectedIndex, optionBudget, box)
      : [
          box.row(
            `${styleText("› ", { fg: theme.primary })}${styleText(typed || "Type answer and press Enter…", { fg: typed ? theme.text : theme.textMuted })}`,
            theme.bgElement,
          ),
        ];
  const questionBudget = Math.max(1, box.height - chrome - answer.length);
  return [
    title,
    ...dividers,
    ...promptRows(modal.question, questionBudget, box, { bold: true }),
    ...dividers,
    ...answer,
  ];
}

function overlayModal(
  baseLines: Array<string>,
  modal: TuiModalState,
  rows: number,
  cols: number,
  theme: TuiTheme,
): void {
  const modalWidth = Math.min(cols, Math.max(44, Math.min(78, cols - 6)));
  const inner = Math.max(1, modalWidth - 4);
  const border = (line: string) => styleText(line, { fg: theme.borderActive, bg: theme.bgPanel });
  const box: ModalBox = {
    row: (content, bg = theme.bgPanel) =>
      `${border("│")}${styleText(" ", { bg: theme.bgPanel })}${fitWidth(content, inner, bg)}${styleText(" ", { bg: theme.bgPanel })}${border("│")}`,
    divider: border(`├${"─".repeat(inner + 2)}┤`),
    inner,
    height: Math.max(1, rows - 2),
    theme,
  };
  const content =
    modal.kind === "list"
      ? listModalRows(modal, box)
      : modal.kind === "approval"
        ? approvalModalRows(modal, box)
        : questionModalRows(modal, box);
  // On terminals too short even for the compact layout, the choices at the bottom win.
  const boxLines = [
    border(`╭${"─".repeat(inner + 2)}╮`),
    ...content.slice(-box.height),
    border(`╰${"─".repeat(inner + 2)}╯`),
  ];

  const startRow = Math.max(0, Math.floor((rows - boxLines.length) / 2));
  const leftPad = Math.max(0, Math.floor((cols - modalWidth) / 2));
  const margin = (width: number) => `${bgRgb(theme.bg)}${" ".repeat(width)}${RESET}`;

  for (const [index, line] of boxLines.entries()) {
    const target = startRow + index;
    if (target >= baseLines.length) break;
    baseLines[target] =
      `${margin(leftPad)}${line}${margin(Math.max(0, cols - leftPad - modalWidth))}`;
  }
}

export function renderTuiFrame(state: TuiRenderState): {
  readonly frame: ScreenFrame;
  readonly maxScroll: number;
} {
  const { rows, cols, theme } = state;

  // 1. Top Header Bar (1 row)
  const leftHeader = [
    styleText(" ◆ tempo ", { fg: theme.bg, bg: theme.primary, bold: true }),
    " ",
    styleText(
      clipAnsi(
        sanitizeSingleLine(state.threadTitle || state.projectTitle),
        Math.max(12, Math.floor(cols * 0.3)),
      ),
      {
        fg: theme.text,
        bold: true,
      },
    ),
    ...(state.branch
      ? [" ", styleText(`[${sanitizeSingleLine(state.branch)}]`, { fg: theme.secondary })]
      : []),
  ].join("");
  const rightHeader = [
    styleText(sanitizeSingleLine(`${state.provider}/${state.model}`), { fg: theme.primary }),
    styleText(" · ", { fg: theme.textMuted }),
    styleText(state.runtimeMode, { fg: theme.textMuted }),
    ...(state.agents.length > 1
      ? [
          styleText(" · ", { fg: theme.textMuted }),
          styleText(`⚡${state.agents.length}`, { fg: theme.accent }),
        ]
      : []),
  ].join("");
  const headerGap = Math.max(1, cols - visibleLength(leftHeader) - visibleLength(rightHeader) - 1);
  const headerLine = fitWidth(
    `${leftHeader}${" ".repeat(headerGap)}${rightHeader} `,
    cols,
    theme.bgPanel,
  );

  // 2. Composer + optional slash suggestions popup
  const showSidebar = state.sidebarOpen && cols >= 100;
  const sidebarWidth = showSidebar ? Math.min(32, Math.max(24, Math.floor(cols * 0.25))) : 0;
  const mainWidth = cols - sidebarWidth;

  const composer = buildComposerLines(state, mainWidth);
  const suggestionsCount =
    state.modal === undefined && state.slashSuggestions.length > 0
      ? Math.max(0, Math.min(6, state.slashSuggestions.length, rows - 3 - composer.lines.length))
      : 0;

  const trayCount = Math.max(
    0,
    Math.min(state.tray?.length ?? 0, rows - 3 - composer.lines.length - suggestionsCount),
  );

  // 3. Bottom Status Bar (1 row)
  const statusLeft = state.toast
    ? styleText(` ${sanitizeSingleLine(state.toast.text)}`, {
        fg:
          state.toast.tone === "error"
            ? theme.error
            : state.toast.tone === "warning"
              ? theme.warning
              : state.toast.tone === "success"
                ? theme.success
                : theme.secondary,
        bold: true,
      })
    : state.running
      ? ` ${styleText(state.spinnerFrame, { fg: theme.primary })} ${styleText(sanitizeSingleLine(state.statusLabel), { fg: theme.text })}`
      : ` ${styleText("●", { fg: theme.success })} ${styleText(`${state.readyProviderCount}/${state.providerCount} providers`, { fg: theme.textMuted })}`;
  const statusRight = styleText("Ctrl+P palette · Ctrl+T threads · Ctrl+O models · Ctrl+Q quit ", {
    fg: theme.textMuted,
  });
  const statusGap = Math.max(1, cols - visibleLength(statusLeft) - visibleLength(statusRight));
  const statusLine = fitWidth(
    `${statusLeft}${" ".repeat(statusGap)}${statusRight}`,
    cols,
    theme.bgPanel,
  );

  // 4. Main Body (Transcript + optional Sidebar)
  const bodyHeight = Math.max(0, rows - 2 - composer.lines.length - suggestionsCount - trayCount);
  const transcript = buildTranscriptLines(state, mainWidth, bodyHeight);
  const sidebarLines = showSidebar ? buildSidebarLines(state, sidebarWidth, rows - 2) : undefined;

  const frameLines: Array<string> = [headerLine];
  let bodyRow = 0;

  for (let i = 0; i < bodyHeight; i++) {
    const left = transcript.lines[i] ?? fitWidth("", mainWidth, theme.bg);
    const right = sidebarLines ? (sidebarLines[bodyRow] ?? "") : "";
    frameLines.push(`${left}${right}`);
    bodyRow += 1;
  }

  // Optional floating slash-command suggestions right above the composer
  for (const suggestion of state.slashSuggestions.slice(0, suggestionsCount)) {
    const text = `  ${styleText(sanitizeSingleLine(suggestion.command).padEnd(14), { fg: theme.primary, bold: true })} ${styleText(sanitizeSingleLine(suggestion.description), { fg: theme.textMuted })}`;
    const right = sidebarLines ? (sidebarLines[bodyRow] ?? "") : "";
    frameLines.push(`${fitWidth(text, mainWidth, theme.bgElement)}${right}`);
    bodyRow += 1;
  }

  for (const entry of (state.tray ?? []).slice(0, trayCount)) {
    const text = styleText(`  ${clipAnsi(sanitizeSingleLine(entry), mainWidth - 4)}`, {
      fg: theme.textMuted,
    });
    const right = sidebarLines ? (sidebarLines[bodyRow] ?? "") : "";
    frameLines.push(`${fitWidth(text, mainWidth, theme.bgElement)}${right}`);
    bodyRow += 1;
  }

  const composerStartRow = frameLines.length;
  for (let i = 0; i < composer.lines.length; i++) {
    const left = composer.lines[i] ?? fitWidth("", mainWidth, theme.bg);
    const right = sidebarLines ? (sidebarLines[bodyRow] ?? "") : "";
    frameLines.push(`${left}${right}`);
    bodyRow += 1;
  }

  frameLines.push(statusLine);

  // The status bar must survive when the terminal is shorter than the fixed chrome.
  if (frameLines.length > rows) frameLines.splice(Math.max(0, rows - 1), frameLines.length - rows);

  // 5. Optional centered floating modal overlay
  if (state.modal !== undefined) {
    overlayModal(frameLines, state.modal, rows, cols, theme);
  }

  return {
    frame: {
      lines: frameLines,
      showCursor: state.modal === undefined,
      cursorRow: composerStartRow + composer.cursorRowOffset,
      cursorCol: composer.cursorCol,
    },
    maxScroll: transcript.maxScroll,
  };
}
