import { clipAnsi, fitWidth, visibleLength, wrapPlainText, type ScreenFrame } from "./screen.ts";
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
    const hay =
      `${item.label} ${item.detail ?? ""} ${item.badge ?? ""} ${item.searchText ?? ""}`.toLowerCase();
    return hay.includes(lower);
  });
}

function renderInlineMarkdown(line: string, theme: TuiTheme): string {
  const segments = line.split(/(`[^`]+`)/g);
  return segments
    .map((seg) => {
      if (seg.startsWith("`") && seg.endsWith("`") && seg.length >= 2) {
        return styleText(` ${seg.slice(1, -1)} `, { fg: theme.primary, bg: theme.bgElement });
      }
      return seg
        .replaceAll(
          /\[([^\]]+)\]\(([^)]+)\)/g,
          (_m, label: string, url: string) =>
            `${styleText(label, { fg: theme.secondary })} ${styleText(`(${url})`, { fg: theme.textMuted })}`,
        )
        .replaceAll(/\*\*([^*]+)\*\*/g, (_m, inner: string) =>
          styleText(inner, { fg: theme.text, bold: true }),
        )
        .replaceAll(
          /(^|[^*])\*([^*\s][^*]*?)\*(?!\*)/g,
          (_m, prefix: string, inner: string) =>
            `${prefix}${styleText(inner, { fg: theme.text, italic: true })}`,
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

  if (width >= 50) {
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
    styleText(` ${state.provider}/${state.model} `, {
      fg: theme.bg,
      bg: theme.primary,
      bold: true,
    }),
    "  ",
    styleText(` ${state.runtimeMode} `, { fg: theme.text, bg: theme.bgElement }),
    ...(state.branch
      ? ["  ", styleText(` ${state.branch} `, { fg: theme.secondary, bg: theme.bgElement })]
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

  const topPad = Math.max(1, Math.floor((height - content.length) / 2));
  const out: Array<string> = [];
  for (let i = 0; i < topPad; i++) {
    out.push(fitWidth("", width, theme.bg));
  }
  for (const line of content) {
    const vLen = visibleLength(line);
    const leftPad = Math.max(0, Math.floor((width - vLen) / 2));
    out.push(fitWidth(`${" ".repeat(leftPad)}${line}`, width, theme.bg));
  }
  while (out.length < height) {
    out.push(fitWidth("", width, theme.bg));
  }
  return out.slice(0, height);
}

function buildTranscriptLines(
  state: TuiRenderState,
  width: number,
  height: number,
): { readonly lines: ReadonlyArray<string>; readonly maxScroll: number } {
  const { theme } = state;
  if (state.entries.length === 0 && !state.running) {
    return { lines: buildHomeScreenLines(state, width, height), maxScroll: 0 };
  }

  const innerWidth = Math.max(20, width - 4);
  const allLines: Array<string> = [];

  for (const entry of state.entries) {
    if (entry.kind === "user") {
      allLines.push(fitWidth("", width, theme.bg));
      const wrapped = wrapPlainText(entry.text, innerWidth - 2);
      for (const line of wrapped) {
        const bar = styleText("┃", { fg: theme.primary, bold: true });
        const content = ` ${bar} ${styleText(line, { fg: theme.text, bold: true })}`;
        allLines.push(fitWidth(content, width, theme.bgElement));
      }
      allLines.push(fitWidth("", width, theme.bg));
      continue;
    }

    if (entry.kind === "assistant") {
      if (entry.header) {
        allLines.push(
          fitWidth(
            ` ${styleText("◆", { fg: theme.secondary })} ${styleText(entry.header, { fg: theme.secondary, bold: true })}`,
            width,
            theme.bg,
          ),
        );
      }
      const mdLines = renderMarkdownLines(entry.text, innerWidth, theme);
      for (const l of mdLines) {
        allLines.push(fitWidth(`   ${l}`, width, theme.bg));
      }
      if (entry.footer) {
        allLines.push(
          fitWidth(`   ${styleText(entry.footer, { fg: theme.textMuted })}`, width, theme.bg),
        );
      }
      allLines.push(fitWidth("", width, theme.bg));
      continue;
    }

    if (entry.kind === "plan") {
      allLines.push(
        fitWidth(
          `   ${styleText("☰ Proposed Plan", { fg: theme.accent, bold: true })}`,
          width,
          theme.bg,
        ),
      );
      for (const l of renderMarkdownLines(entry.text, innerWidth - 2, theme)) {
        allLines.push(fitWidth(`   ${styleText("│", { fg: theme.border })} ${l}`, width, theme.bg));
      }
      allLines.push(fitWidth("", width, theme.bg));
      continue;
    }

    if (entry.kind === "activity") {
      for (const rawLine of entry.text.split("\n")) {
        const color =
          entry.status === "failed"
            ? theme.error
            : entry.status === "completed"
              ? theme.success
              : theme.textMuted;
        allLines.push(
          fitWidth(
            `   ${styleText(clipAnsi(rawLine, innerWidth), { fg: color })}`,
            width,
            theme.bg,
          ),
        );
      }
      continue;
    }

    if (entry.kind === "error") {
      for (const w of wrapPlainText(entry.text, innerWidth - 2)) {
        allLines.push(
          fitWidth(`   ${styleText(`✗ ${w}`, { fg: theme.error, bold: true })}`, width, theme.bg),
        );
      }
      allLines.push(fitWidth("", width, theme.bg));
      continue;
    }

    // system
    for (const w of wrapPlainText(entry.text, innerWidth - 2)) {
      allLines.push(fitWidth(`   ${styleText(`ℹ ${w}`, { fg: theme.warning })}`, width, theme.bg));
    }
  }

  if (state.running) {
    allLines.push(
      fitWidth(
        `   ${styleText(state.spinnerFrame, { fg: theme.primary, bold: true })} ${styleText(state.statusLabel, { fg: theme.textMuted })}`,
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
  pushRow(styleText(clipAnsi(state.projectTitle, inner), { fg: theme.text, bold: true }));
  if (state.branch) {
    pushRow(styleText(`⎇ ${clipAnsi(state.branch, inner - 2)}`, { fg: theme.secondary }));
  }
  pushRow(
    styleText(`● ${clipAnsi(`${state.provider}/${state.model}`, inner - 2)}`, {
      fg: theme.primary,
    }),
  );
  pushRow(styleText(`mode: ${state.runtimeMode}`, { fg: theme.textMuted }));
  pushRow(styleText(`id: ${state.threadId.slice(0, 8)}`, { fg: theme.textMuted }));

  section(`AGENTS (${Math.max(1, state.agents.length)})`);
  if (state.agents.length === 0) {
    pushRow(styleText(`▸ [0] ${state.provider}`, { fg: theme.primary }));
  } else {
    for (const agent of state.agents.slice(0, 6)) {
      const dot =
        agent.status === "running" || agent.status === "starting"
          ? styleText("●", { fg: theme.warning })
          : agent.status === "failed"
            ? styleText("✗", { fg: theme.error })
            : styleText("✓", { fg: theme.success });
      const label = agent.active
        ? styleText(`[${agent.index}] ${agent.provider}`, { fg: theme.primary, bold: true })
        : styleText(`[${agent.index}] ${agent.provider}`, { fg: theme.text });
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
        `${styleText(file.code, { fg: codeColor })} ${styleText(clipAnsi(file.path, inner - 4), { fg: theme.text })}`,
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
  const inner = Math.max(16, width - 4);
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
  const maxVisibleInputRows = 4;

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

  visibleInputLines.forEach((line, idx) => {
    const isEmptyPlaceholder = state.inputText.length === 0 && idx === 0;
    const prefix = idx === 0 ? styleText("› ", { fg: theme.primary, bold: true }) : "  ";
    const bodyText = isEmptyPlaceholder
      ? styleText(
          state.running
            ? "Agent is working… (Ctrl+C to stop)"
            : "Ask anything… (/ for commands, Ctrl+P palette, Ctrl+O models)",
          { fg: theme.textMuted },
        )
      : styleText(clipAnsi(line, inner - 2, ""), { fg: theme.text });
    const leftBorder = styleText("│", { fg: borderColor });
    const rightBorder = styleText("│", { fg: borderColor });
    const rowContent = `${leftBorder} ${fitWidth(`${prefix}${bodyText}`, inner, theme.bgPanel)} ${rightBorder}`;
    lines.push(fitWidth(rowContent, width, theme.bg));
  });

  lines.push(bottom);

  const cursorRowOffset = 1 + (cursorLineIdx - startLine);
  const cursorCol = Math.min(width - 3, 4 + cursorColInLine);
  return { lines, cursorRowOffset, cursorCol };
}

function overlayModal(
  baseLines: Array<string>,
  modal: TuiModalState,
  rows: number,
  cols: number,
  theme: TuiTheme,
): void {
  const modalWidth = Math.max(44, Math.min(78, cols - 6));
  const inner = modalWidth - 4;
  const boxLines: Array<string> = [];

  const border = (s: string) => styleText(s, { fg: theme.borderActive, bg: theme.bgPanel });
  const row = (content: string, bg = theme.bgPanel) =>
    `${border("│")} ${fitWidth(content, inner, bg)} ${border("│")}`;

  boxLines.push(border(`╭${"─".repeat(inner + 2)}╮`));

  if (modal.kind === "list") {
    const backHint = modal.allowBack ? " · ← back" : "";
    const titleLeft = styleText(modal.title, { fg: theme.primary, bold: true });
    const hintRight = styleText(`↑/↓ · Enter${backHint} · Esc`, { fg: theme.textMuted });
    const gap = Math.max(2, inner - visibleLength(titleLeft) - visibleLength(hintRight));
    boxLines.push(row(`${titleLeft}${" ".repeat(gap)}${hintRight}`));
    if (modal.subtitle) {
      boxLines.push(row(styleText(modal.subtitle, { fg: theme.textMuted })));
    }
    boxLines.push(border(`├${"─".repeat(inner + 2)}┤`));
    const filterText =
      modal.query.length > 0
        ? styleText(modal.query, { fg: theme.text })
        : styleText("Type to filter…", { fg: theme.textMuted });
    boxLines.push(row(`${styleText("⌕ ", { fg: theme.primary })}${filterText}`, theme.bgElement));
    boxLines.push(border(`├${"─".repeat(inner + 2)}┤`));

    const filtered = filterModalItems(modal.items, modal.query);
    const maxItems = Math.max(5, Math.min(12, rows - 12));

    if (filtered.length === 0) {
      boxLines.push(row(styleText("  (no matches)", { fg: theme.textMuted })));
    } else {
      const clampedCursor = Math.max(0, Math.min(modal.cursor, filtered.length - 1));
      const half = Math.floor(maxItems / 2);
      let start = Math.max(0, clampedCursor - half);
      let end = Math.min(filtered.length, start + maxItems);
      if (end - start < maxItems) {
        start = Math.max(0, end - maxItems);
      }
      if (start > 0) {
        boxLines.push(row(styleText(`  ▲ ${start} more above`, { fg: theme.textMuted })));
      }
      for (let i = start; i < end; i++) {
        const item = filtered[i];
        if (!item) continue;
        const selected = i === clampedCursor;
        const rowBg = selected ? theme.bgSelected : theme.bgPanel;
        const pointer = selected ? styleText("▸ ", { fg: theme.primary, bold: true }) : "  ";
        const label = selected
          ? styleText(item.label, { fg: theme.text, bold: true })
          : styleText(item.label, { fg: theme.text });
        const badge = item.badge ? ` ${styleText(item.badge, { fg: theme.primary })}` : "";
        const detail = item.detail ? ` ${styleText(item.detail, { fg: theme.textMuted })}` : "";
        boxLines.push(row(`${pointer}${label}${badge}${detail}`, rowBg));
      }
      if (end < filtered.length) {
        boxLines.push(
          row(styleText(`  ▼ ${filtered.length - end} more below`, { fg: theme.textMuted })),
        );
      }
    }
  } else if (modal.kind === "approval") {
    boxLines.push(
      row(
        styleText(`⚠ Approval Required (${modal.requestKind})`, { fg: theme.warning, bold: true }),
      ),
    );
    boxLines.push(border(`├${"─".repeat(inner + 2)}┤`));
    for (const line of wrapPlainText(modal.prompt, inner).slice(0, 6)) {
      boxLines.push(row(styleText(line, { fg: theme.text })));
    }
    boxLines.push(border(`├${"─".repeat(inner + 2)}┤`));
    const choices = [
      { key: "a", label: "Accept once", color: theme.success },
      { key: "s", label: "Accept for session", color: theme.secondary },
      { key: "d", label: "Decline", color: theme.error },
      { key: "c", label: "Cancel", color: theme.textMuted },
    ];
    choices.forEach((choice, idx) => {
      const selected = idx === modal.selectedIndex;
      const rowBg = selected ? theme.bgSelected : theme.bgPanel;
      const ptr = selected ? styleText("▸ ", { fg: theme.primary, bold: true }) : "  ";
      boxLines.push(
        row(
          `${ptr}${styleText(`[${choice.key}]`, { fg: choice.color, bold: true })} ${styleText(choice.label, { fg: theme.text })}`,
          rowBg,
        ),
      );
    });
  } else {
    boxLines.push(row(styleText("? Agent Question", { fg: theme.secondary, bold: true })));
    boxLines.push(border(`├${"─".repeat(inner + 2)}┤`));
    for (const line of wrapPlainText(modal.question, inner).slice(0, 4)) {
      boxLines.push(row(styleText(line, { fg: theme.text, bold: true })));
    }
    boxLines.push(border(`├${"─".repeat(inner + 2)}┤`));
    if (modal.options.length > 0) {
      modal.options.forEach((opt, idx) => {
        const selected = idx === modal.selectedIndex;
        const rowBg = selected ? theme.bgSelected : theme.bgPanel;
        const ptr = selected ? styleText("▸ ", { fg: theme.primary, bold: true }) : "  ";
        const desc = opt.description
          ? styleText(` - ${opt.description}`, { fg: theme.textMuted })
          : "";
        boxLines.push(row(`${ptr}${styleText(opt.label, { fg: theme.text })}${desc}`, rowBg));
      });
    } else {
      boxLines.push(
        row(
          `${styleText("› ", { fg: theme.primary })}${styleText(modal.customInput || "Type answer and press Enter…", { fg: modal.customInput ? theme.text : theme.textMuted })}`,
          theme.bgElement,
        ),
      );
    }
  }

  boxLines.push(border(`╰${"─".repeat(inner + 2)}╯`));

  const startRow = Math.max(1, Math.floor((rows - boxLines.length) / 2));
  const leftPad = Math.max(0, Math.floor((cols - modalWidth) / 2));

  for (let i = 0; i < boxLines.length; i++) {
    const r = startRow + i;
    if (r < 0 || r >= baseLines.length) continue;
    const prefix = `${bgRgb(theme.bg)}${" ".repeat(leftPad)}${RESET}`;
    const suffixWidth = Math.max(0, cols - leftPad - modalWidth);
    const suffix = `${bgRgb(theme.bg)}${" ".repeat(suffixWidth)}${RESET}`;
    baseLines[r] = `${prefix}${boxLines[i]}${suffix}`;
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
      clipAnsi(state.threadTitle || state.projectTitle, Math.max(12, Math.floor(cols * 0.3))),
      {
        fg: theme.text,
        bold: true,
      },
    ),
    ...(state.branch ? [" ", styleText(`[${state.branch}]`, { fg: theme.secondary })] : []),
  ].join("");
  const rightHeader = [
    styleText(`${state.provider}/${state.model}`, { fg: theme.primary }),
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
      ? Math.min(6, state.slashSuggestions.length)
      : 0;

  // 3. Bottom Status Bar (1 row)
  const statusLeft = state.toast
    ? styleText(` ${state.toast.text}`, {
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
      ? ` ${styleText(state.spinnerFrame, { fg: theme.primary })} ${styleText(state.statusLabel, { fg: theme.text })}`
      : ` ${styleText("●", { fg: theme.success })} ${styleText(`${state.readyProviderCount}/${state.providerCount} providers`, { fg: theme.textMuted })}`;
  const statusRight = styleText("Ctrl+P palette · Ctrl+O models · Ctrl+B sidebar · Ctrl+Q quit ", {
    fg: theme.textMuted,
  });
  const statusGap = Math.max(1, cols - visibleLength(statusLeft) - visibleLength(statusRight));
  const statusLine = fitWidth(
    `${statusLeft}${" ".repeat(statusGap)}${statusRight}`,
    cols,
    theme.bgPanel,
  );

  // 4. Main Body (Transcript + optional Sidebar)
  const bodyHeight = Math.max(3, rows - 2 - composer.lines.length - suggestionsCount);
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
  if (suggestionsCount > 0) {
    for (let i = 0; i < suggestionsCount; i++) {
      const sug = state.slashSuggestions[i];
      const text = sug
        ? `  ${styleText(sug.command.padEnd(14), { fg: theme.primary, bold: true })} ${styleText(sug.description, { fg: theme.textMuted })}`
        : "";
      const left = fitWidth(text, mainWidth, theme.bgElement);
      const right = sidebarLines ? (sidebarLines[bodyRow] ?? "") : "";
      frameLines.push(`${left}${right}`);
      bodyRow += 1;
    }
  }

  const composerStartRow = frameLines.length;
  for (let i = 0; i < composer.lines.length; i++) {
    const left = composer.lines[i] ?? fitWidth("", mainWidth, theme.bg);
    const right = sidebarLines ? (sidebarLines[bodyRow] ?? "") : "";
    frameLines.push(`${left}${right}`);
    bodyRow += 1;
  }

  frameLines.push(statusLine);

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
