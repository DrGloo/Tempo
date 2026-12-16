import { composerRows } from "./composer.ts";
import { CLI_VERSION } from "../../cliVersion.ts";
import { computePickerWindow } from "../codePicker.ts";
import {
  clipAnsi,
  fitWidth,
  sanitizeSingleLine,
  sanitizeTerminalText,
  scrollToCursor,
  splitDisplayLine,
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
        | "all-models"
        | "projects"
        | "themes"
        | "modes"
        | "threads"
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
  readonly spinnerFrame: string;
  readonly statusLabel: string;
  readonly inputText: string;
  readonly inputCursor: number;
  readonly slashIndex?: number;
  readonly previousMaxScroll?: number;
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

// The Scout icon on an 11×8 half-block grid.
const SCOUT_MARK = [" ▀█▄   ▄█▀ ", " ▄███████▄ ", "███ ███ ███", " ▀███████▀ "] as const;

export function filterModalItems<T>(
  items: ReadonlyArray<TuiModalItem<T>>,
  query: string,
): ReadonlyArray<TuiModalItem<T>> {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return items;
  return items.filter((item) => {
    const searchable =
      `${item.label} ${item.detail ?? ""} ${item.badge ?? ""} ${item.searchText ?? ""}`.toLowerCase();
    return terms.every((term) => searchable.includes(term));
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
      for (const [index, part] of splitDisplayLine(raw, Math.max(1, safeWidth - 3)).entries()) {
        const gutter = styleText(index === 0 ? "│" : "↳", { fg: theme.border });
        lines.push(`${gutter} ${styleText(part, { fg: theme.accent })}`);
      }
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
  const inset = Math.max(1, Math.min(6, Math.floor(width / 18)));
  const detailWidth = Math.max(1, width - inset - 15);
  const detail = (text: string, fg = theme.textMuted) =>
    styleText(clipAnsi(sanitizeSingleLine(text), detailWidth), { fg });
  const details = [
    `${styleText("Scout", { fg: theme.text, bold: true })}  ${detail(`v${CLI_VERSION}`)}`,
    detail(
      state.model === "default" ? state.provider : `${state.provider} / ${state.model}`,
      theme.secondary,
    ),
    detail(state.workspaceRoot.length > detailWidth ? state.projectTitle : state.workspaceRoot),
    detail(state.branch ? `⎇ ${state.branch}` : state.projectTitle),
  ];
  const content = SCOUT_MARK.map(
    (row, index) => `${styleText(row, { fg: theme.primary })}   ${details[index] ?? ""}`,
  );
  if (height >= 9) {
    const action = (key: string, description: string) =>
      `${styleText(key.padEnd(10), { fg: theme.primary, bold: true })}${styleText(description, { fg: theme.text })}`;
    content.push(
      "",
      styleText("Quick actions", { fg: theme.textMuted }),
      action("Ctrl+P", "Find a command"),
      action("Ctrl+O", "Choose a model"),
      action("/threads", "Resume a session"),
    );
    if (height >= 11) content.push(action("/fanout", "Run agents in parallel"));
  }
  const top = Math.max(0, Math.min(2, Math.floor((height - content.length) / 3)));
  return Array.from({ length: height }, (_, index) =>
    fitWidth(`${" ".repeat(inset)}${content[index - top] ?? ""}`, width, theme.bg),
  );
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
    `   ${styleText("☰ Proposed Plan", { fg: theme.accent, bold: true })}`,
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
  const style = isError ? { fg: theme.error, bold: true } : { fg: theme.secondary };
  const lines = wrapPlainText(sanitizeTerminalText(entry.text), width - 6).map((line, index) =>
    fitWidth(
      ` ${styleText(index === 0 ? (isError ? "✗" : "ℹ") : "│", style)} ${styleText(line, { fg: isError ? theme.error : theme.text })}`,
      width,
      theme.bg,
    ),
  );
  return isError ? [...lines, fitWidth("", width, theme.bg)] : lines;
}

const ENTRY_RENDERERS = {
  user: userEntryLines,
  assistant: assistantEntryLines,
  plan: planEntryLines,
  activity: activityEntryLines,
  error: noticeEntryLines,
  system: noticeEntryLines,
} satisfies Record<TuiTranscriptEntry["kind"], unknown>;

// Streaming replaces entries by identity. Spinner and keyboard frames can reuse completed Markdown.
const renderedEntries = new WeakMap<
  TuiTranscriptEntry,
  { width: number; theme: TuiTheme; lines: string[] }
>();

function entryLines(entry: TuiTranscriptEntry, width: number, theme: TuiTheme) {
  const previous = renderedEntries.get(entry);
  if (previous?.width === width && previous.theme === theme) return previous.lines;
  const lines = ENTRY_RENDERERS[entry.kind](entry, width, theme);
  renderedEntries.set(entry, { width, theme, lines });
  return lines;
}

function buildTranscriptLines(state: TuiRenderState, width: number, height: number) {
  const { theme } = state;
  if (state.entries.length === 0 && !state.running) {
    return { lines: buildHomeScreenLines(state, width, height), maxScroll: 0, offset: 0 };
  }

  const blocks = state.entries.map((entry) => entryLines(entry, width, theme));
  const total = blocks.reduce((count, lines) => count + lines.length, 0);
  const maxScroll = Math.max(0, total - height);
  // Hold the top visible row steady as streaming appends text below the viewport.
  const growth = state.scrollOffset > 0 ? maxScroll - (state.previousMaxScroll ?? maxScroll) : 0;
  const offset = Math.max(0, Math.min(maxScroll, state.scrollOffset + growth));
  let skip = maxScroll - offset;
  const lines: string[] = [];
  for (const block of blocks) {
    if (skip >= block.length) {
      skip -= block.length;
      continue;
    }
    for (let i = skip; i < block.length && lines.length < height; i++) lines.push(block[i]!);
    if (lines.length >= height) break;
    skip = 0;
  }
  while (lines.length < height) lines.push(fitWidth("", width, theme.bg));
  return { lines, maxScroll, offset };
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
    styleText(`Thread  ${sanitizeSingleLine(state.threadId.slice(0, 8))}`, { fg: theme.textMuted }),
  );

  section(`AGENTS (${Math.max(1, state.agents.length)})`);
  if (state.agents.length === 0) {
    pushRow(styleText(`▸ [0] ${sanitizeSingleLine(state.provider)}`, { fg: theme.primary }));
  } else {
    for (const agent of state.agents.slice(0, 6)) {
      const dot =
        (agent.active && state.running) || agent.status === "running" || agent.status === "starting"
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
      const path = sanitizeSingleLine(file.path);
      const name = visibleLength(path) > inner - 4 ? path.slice(path.lastIndexOf("/") + 1) : path;
      pushRow(
        `${styleText(sanitizeSingleLine(file.code), { fg: codeColor })} ${styleText(clipAnsi(name, inner - 4), { fg: theme.text })}`,
      );
    }
    if (state.modifiedFiles.length > 8) {
      pushRow(styleText(`+${state.modifiedFiles.length - 8} more`, { fg: theme.textMuted }));
    }
  }

  if (rows.length + 5 <= height) {
    section("SHORTCUTS");
    for (const [key, label] of [
      ["Ctrl+N", "New chat"],
      ["Ctrl+B", "Hide sidebar"],
      ["/theme", "Change theme"],
    ] as const) {
      pushRow(
        `${styleText(key.padEnd(8), { fg: theme.primary })}${styleText(label, { fg: theme.textMuted })}`,
      );
    }
  }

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

  const textWidth = Math.max(1, inner - 2);
  const { rows, index, column } = composerRows(
    { text: state.inputText, cursor: state.inputCursor },
    textWidth,
  );
  const maxRows = Math.max(1, Math.min(6, Math.floor(state.rows / 3), state.rows - 4));
  const { start, end } = computePickerWindow(rows.length, index, maxRows);
  const lines: Array<string> = [top];
  rows.slice(start, end).forEach(({ text }, idx) => {
    const marker =
      idx === 0 && start > 0
        ? "↑ "
        : idx === 0
          ? "› "
          : start + idx === end - 1 && end < rows.length
            ? "↓ "
            : "  ";
    const prefix = styleText(marker, { fg: theme.primary, bold: true });
    const bodyText =
      state.inputText.length === 0
        ? styleText(state.running ? "Write a follow-up…" : "Ask Scout anything…", {
            fg: theme.textMuted,
          })
        : styleText(sanitizeSingleLine(text), { fg: theme.text });
    const leftBorder = styleText("│", { fg: borderColor });
    const rightBorder = styleText("│", { fg: borderColor });
    const rowContent = `${leftBorder} ${fitWidth(`${prefix}${bodyText}`, inner, theme.bgPanel)} ${rightBorder}`;
    lines.push(fitWidth(rowContent, width, theme.bg));
  });

  lines.push(bottom);

  const cursorRowOffset = 1 + index - start;
  const cursorCol = Math.min(width - 3, 4 + column);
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

/** Fits a list into `budget` rows, keeping the selected row visible. Only those are styled. */
function windowRows<T>(
  items: ReadonlyArray<T>,
  selected: number,
  budget: number,
  box: ModalBox,
  render: (item: T, index: number) => string,
): Array<string> {
  if (items.length <= budget) return items.map(render);
  const markers = budget >= 3;
  const page = computePickerWindow(items.length, selected, markers ? budget - 2 : budget);
  const marker = (text: string) => box.row(styleText(text, { fg: box.theme.textMuted }));
  return [
    ...(markers && page.above > 0 ? [marker(`  ▲ ${page.above} more above`)] : []),
    ...items.slice(page.start, page.end).map((item, index) => render(item, page.start + index)),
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
  const filtered = filterModalItems(modal.items, modal.query);
  const backHint = modal.allowBack ? " · ← back" : "";
  const title = styleText(sanitizeSingleLine(modal.title), { fg: theme.primary, bold: true });
  const hint = styleText(`↑/↓ · Enter${backHint} · Esc`, { fg: theme.textMuted });
  const gap = Math.max(2, box.inner - visibleLength(title) - visibleLength(hint));
  const count = styleText(`${filtered.length} of ${modal.items.length}`, { fg: theme.textMuted });
  const space = Math.max(1, box.inner - visibleLength(count) - 3);
  const filter =
    modal.query.length > 0
      ? styleText(scrollToCursor(modal.query, modal.query.length, space).text, {
          fg: theme.text,
        })
      : styleText("Type to filter…", { fg: theme.textMuted });
  const filterRow = box.row(
    `${styleText("› ", { fg: theme.primary })}${fitWidth(filter, space)} ${count}`,
    theme.bgElement,
  );
  const roomy = box.height >= 10;
  const head = [
    box.row(`${title}${" ".repeat(gap)}${hint}`),
    ...(roomy && modal.subtitle
      ? [box.row(styleText(sanitizeSingleLine(modal.subtitle), { fg: theme.textMuted }))]
      : []),
    ...(roomy ? [box.divider, filterRow, box.divider] : [filterRow]),
  ];

  if (filtered.length === 0) {
    return [
      ...head,
      box.row(
        styleText("  No matches. Backspace to edit or Esc to close.", { fg: theme.textMuted }),
      ),
    ];
  }
  const cursor = Math.max(0, Math.min(modal.cursor, filtered.length - 1));
  const renderItem = (item: TuiModalItem, index: number) => {
    const selected = index === cursor;
    const label = styleText(sanitizeSingleLine(item.label), { fg: theme.text, bold: selected });
    const badge = item.badge
      ? ` ${styleText(sanitizeSingleLine(item.badge), { fg: theme.primary })}`
      : "";
    const detail = item.detail
      ? ` ${styleText(sanitizeSingleLine(item.detail), { fg: theme.textMuted })}`
      : "";
    return choiceRow(`${label}${badge}${detail}`, selected, box);
  };
  const budget = Math.max(1, Math.min(14, box.height - head.length));
  return [...head, ...windowRows(filtered, cursor, budget, box, renderItem)];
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
  const shownChoices = windowRows(choices, modal.selectedIndex, choiceBudget, box, (row) => row);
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
      ? windowRows(options, modal.selectedIndex, optionBudget, box, (row) => row)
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

export function sidebarColumns(cols: number, open: boolean) {
  return open && cols >= 100 ? Math.min(32, Math.floor(cols * 0.25)) : 0;
}

export function renderTuiFrame(state: TuiRenderState): {
  readonly frame: ScreenFrame;
  readonly maxScroll: number;
  readonly offset: number;
  readonly pageSize: number;
} {
  const { rows, cols, theme } = state;

  const sidebarWidth = sidebarColumns(cols, state.sidebarOpen);
  const mainWidth = cols - sidebarWidth;
  const badge = styleText(" ◆ scout ", { fg: theme.bg, bg: theme.primary, bold: true });
  const model = sanitizeSingleLine(state.model === "default" ? state.provider : state.model);
  const mode = sanitizeSingleLine(state.runtimeMode);
  const right =
    cols >= 46 && visibleLength(model) + visibleLength(mode) + 28 <= cols
      ? `${styleText(model, { fg: theme.secondary })}  ·  ${mode}`
      : cols >= 36
        ? mode
        : "";
  const title = clipAnsi(
    sanitizeSingleLine(state.threadTitle || state.projectTitle),
    Math.max(0, cols - visibleLength(right) - 14),
  );
  const gap = Math.max(1, cols - visibleLength(title) - visibleLength(right) - 12);
  const headerLine = fitWidth(
    `${badge}  ${styleText(title, { fg: theme.text, bold: true })}${" ".repeat(gap)}${styleText(right, { fg: theme.textMuted })} `,
    cols,
    theme.bgPanel,
  );

  const composer = buildComposerLines(state, mainWidth);
  const suggestionsCount =
    state.modal === undefined && state.slashSuggestions.length > 0
      ? Math.max(0, Math.min(6, state.slashSuggestions.length, rows - 3 - composer.lines.length))
      : 0;

  const bodyHeight = Math.max(0, rows - 2 - composer.lines.length - suggestionsCount);
  const transcript = buildTranscriptLines(state, mainWidth, bodyHeight);
  const selected = Math.max(0, Math.min(state.slashIndex ?? 0, state.slashSuggestions.length - 1));
  const statusLeft = state.toast
    ? styleText(` ${sanitizeSingleLine(state.toast.text)}`, {
        fg: {
          error: theme.error,
          warning: theme.warning,
          success: theme.success,
          info: theme.secondary,
        }[state.toast.tone],
        bold: true,
      })
    : suggestionsCount
      ? styleText(` ${selected + 1}/${state.slashSuggestions.length} commands`, {
          fg: theme.primary,
        })
      : transcript.offset > 0
        ? styleText(` ↓ ${transcript.offset} below · Esc to latest`, { fg: theme.secondary })
        : state.running
          ? styleText(` ${state.spinnerFrame} ${sanitizeSingleLine(state.statusLabel)}`, {
              fg: theme.primary,
            })
          : styleText(` ● ${state.readyProviderCount}/${state.providerCount} providers`, {
              fg: state.readyProviderCount ? theme.success : theme.warning,
            });
  const exact = state.inputText.toLowerCase() === state.slashSuggestions[selected]?.command;
  const hints = suggestionsCount
    ? exact
      ? ["Enter run", "Tab complete", "Esc close"]
      : ["↑↓ select", "Tab complete", "Esc close"]
    : state.modal
      ? []
      : state.running
        ? ["Ctrl+C stop", "Ctrl+P palette"]
        : state.inputText
          ? [
              state.inputText.startsWith("/") ? "Enter run" : "Enter send",
              "Ctrl+J newline",
              "Ctrl+C clear",
            ]
          : ["/ commands", "Ctrl+P palette", "Ctrl+Q quit"];
  const available = cols - visibleLength(statusLeft) - 2;
  while (hints.length && hints.join("  ·  ").length > available) hints.pop();
  const statusRight = styleText(hints.join("  ·  "), { fg: theme.textMuted });
  const statusLine = fitWidth(
    `${statusLeft}${" ".repeat(Math.max(1, available - visibleLength(statusRight) + 1))}${statusRight} `,
    cols,
    theme.bgPanel,
  );
  const sidebarLines =
    sidebarWidth > 0 ? buildSidebarLines(state, sidebarWidth, rows - 2) : undefined;

  const frameLines: Array<string> = [headerLine];
  let bodyRow = 0;

  for (let i = 0; i < bodyHeight; i++) {
    const left = transcript.lines[i] ?? fitWidth("", mainWidth, theme.bg);
    const right = sidebarLines ? (sidebarLines[bodyRow] ?? "") : "";
    frameLines.push(`${left}${right}`);
    bodyRow += 1;
  }

  const window = computePickerWindow(state.slashSuggestions.length, selected, suggestionsCount);
  for (let i = window.start; i < window.end; i++) {
    const suggestion = state.slashSuggestions[i]!;
    const active = i === selected;
    const label = styleText(
      `${active ? " ▸ " : "   "}${sanitizeSingleLine(suggestion.command).padEnd(13)}`,
      { fg: theme.primary, bold: active },
    );
    const detail = styleText(sanitizeSingleLine(suggestion.description), {
      fg: active ? theme.text : theme.textMuted,
    });
    const right = sidebarLines?.[bodyRow++] ?? "";
    frameLines.push(
      `${fitWidth(label + detail, mainWidth, active ? theme.bgSelected : theme.bgElement)}${right}`,
    );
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
    offset: transcript.offset,
    pageSize: Math.max(1, bodyHeight - 1),
  };
}
