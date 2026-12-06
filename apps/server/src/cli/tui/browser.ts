// The full-screen thread browser: pure state, keys and rendering.
import type { ProjectId, ThreadId } from "@drgloo/contracts";

import type { BrowserRow, ThreadListStatus } from "../codeThreads.ts";
import type { TuiInputEvent } from "./inputParser.ts";
import {
  clipAnsi,
  fitWidth,
  sanitizeSingleLine,
  scrollToCursor,
  type ScreenFrame,
} from "./screen.ts";
import { styleText, type TuiTheme } from "./themes.ts";

export interface BrowserState {
  readonly query: string;
  /** Rows are addressed by key so live updates never move the selection to another thread. */
  readonly selected: string | undefined;
}

export type BrowserKeyResult =
  | { readonly kind: "update"; readonly state: BrowserState }
  | { readonly kind: "open"; readonly threadId: ThreadId }
  | { readonly kind: "create"; readonly projectId: ProjectId }
  | { readonly kind: "close" }
  | { readonly kind: "quit" }
  | { readonly kind: "retry" }
  | { readonly kind: "ignore" };

export function selectedIndex(rows: ReadonlyArray<BrowserRow>, state: BrowserState): number {
  const index = rows.findIndex((row) => row.key === state.selected);
  if (index !== -1) return index;
  // With nothing chosen, or the chosen row gone, land on the first thread.
  return Math.max(
    0,
    rows.findIndex((row) => row.kind === "thread"),
  );
}

export function moveSelection(
  rows: ReadonlyArray<BrowserRow>,
  state: BrowserState,
  step: number,
): BrowserState {
  if (rows.length === 0) return state;
  const next = Math.max(0, Math.min(rows.length - 1, selectedIndex(rows, state) + step));
  return { ...state, selected: rows[next]?.key };
}

export function browserKey(
  rows: ReadonlyArray<BrowserRow>,
  state: BrowserState,
  event: Extract<TuiInputEvent, { kind: "key" }>,
  pageSize: number,
): BrowserKeyResult {
  const ctrl = event.ctrl === true;
  const update = (next: BrowserState) => ({ kind: "update" as const, state: next });
  const move = (step: number) => update(moveSelection(rows, state, step));
  const row = rows[selectedIndex(rows, state)];
  if (event.name === "escape" || (ctrl && (event.str === "c" || event.str === "t"))) {
    return { kind: "close" };
  }
  if (ctrl && event.str === "q") return { kind: "quit" };
  if (ctrl && event.str === "r") return { kind: "retry" };
  if (event.name === "up" || (ctrl && event.str === "p")) return move(-1);
  if (event.name === "down") return move(1);
  if (event.name === "pageup") return move(-pageSize);
  if (event.name === "pagedown") return move(pageSize);
  if (ctrl && event.str === "n") {
    return row === undefined ? { kind: "ignore" } : { kind: "create", projectId: row.projectId };
  }
  if (event.name === "return") {
    if (row === undefined) return { kind: "ignore" };
    return row.kind === "thread"
      ? { kind: "open", threadId: row.thread.id }
      : { kind: "create", projectId: row.projectId };
  }
  if (event.name === "backspace") {
    return update({ query: state.query.slice(0, -1), selected: undefined });
  }
  if (event.name === "char" && event.str && !ctrl) {
    return update({ query: `${state.query}${event.str}`, selected: undefined });
  }
  return { kind: "ignore" };
}

const STATUS_LABELS: Readonly<Record<ThreadListStatus, string>> = {
  approval: "▲ approval",
  input: "? input",
  running: "● running",
  waiting: "◷ waiting",
  failed: "✗ failed",
  unread: "• unread",
  idle: "  idle",
};

function statusColor(status: ThreadListStatus, theme: TuiTheme) {
  if (status === "approval" || status === "input") return theme.warning;
  if (status === "failed") return theme.error;
  if (status === "running") return theme.primary;
  return status === "unread" ? theme.success : theme.textMuted;
}

/** The rows outside the list: header, search, and footer. */
export const BROWSER_CHROME_ROWS = 3;

export function renderBrowser(input: {
  readonly rows: number;
  readonly cols: number;
  readonly theme: TuiTheme;
  readonly items: ReadonlyArray<BrowserRow>;
  readonly state: BrowserState;
  readonly activeThreadId: string;
  readonly loading: boolean;
  readonly error: string | undefined;
  readonly notice: string | undefined;
}): ScreenFrame {
  const { theme, cols, items, state } = input;
  const height = Math.max(0, input.rows - BROWSER_CHROME_ROWS);
  const cursor = selectedIndex(items, state);
  const start = Math.max(
    0,
    Math.min(cursor - Math.floor(height / 2), Math.max(0, items.length - height)),
  );
  const search = scrollToCursor(state.query, state.query.length, Math.max(1, cols - 12));
  const lines: Array<string> = [
    fitWidth(
      styleText(" Threads · all projects", { fg: theme.primary, bold: true }),
      cols,
      theme.bgPanel,
    ),
    fitWidth(
      ` ${styleText("⌕ ", { fg: theme.primary })}${
        state.query.length > 0
          ? styleText(search.text, { fg: theme.text })
          : styleText("Type to search title, project or branch…", { fg: theme.textMuted })
      }`,
      cols,
      theme.bgElement,
    ),
  ];
  // Only the visible slice is formatted, however long the list is.
  for (const [offset, item] of items.slice(start, start + height).entries()) {
    const selected = start + offset === cursor;
    const pointer = selected ? styleText("▸", { fg: theme.primary, bold: true }) : " ";
    let content: string;
    if (item.kind === "project") {
      const title = clipAnsi(sanitizeSingleLine(item.title), Math.max(8, cols - 30));
      content = `${pointer}${styleText(title, { fg: theme.secondary, bold: true })} ${styleText(`(${item.count})${selected ? "  Enter: new thread" : ""}`, { fg: theme.textMuted })}`;
    } else {
      const label = STATUS_LABELS[item.status].padEnd(11);
      const active = item.thread.id === input.activeThreadId ? " [open]" : "";
      const detail = `${active}  ${sanitizeSingleLine(`${item.thread.modelSelection.instanceId}/${item.thread.modelSelection.model}`)}`;
      const title = clipAnsi(sanitizeSingleLine(item.thread.title), Math.max(8, cols - 16));
      content = `${pointer}  ${styleText(label, { fg: statusColor(item.status, theme) })} ${styleText(title, { fg: theme.text, bold: selected || item.status === "unread" })}${styleText(detail, { fg: theme.textMuted })}`;
    }
    lines.push(fitWidth(content, cols, selected ? theme.bgSelected : theme.bg));
  }
  if (items.length === 0 && height > 0) {
    const empty =
      input.error !== undefined
        ? ""
        : input.loading
          ? "  Loading threads…"
          : state.query.length > 0
            ? "  (no matches)"
            : "  No projects yet.";
    lines.push(fitWidth(styleText(empty, { fg: theme.textMuted }), cols, theme.bg));
  }
  while (lines.length < input.rows - 1) lines.push(fitWidth("", cols, theme.bg));
  const footer =
    input.error !== undefined
      ? styleText(` ${sanitizeSingleLine(input.error)} (Ctrl+R retries)`, { fg: theme.error })
      : input.notice !== undefined
        ? styleText(` ${sanitizeSingleLine(input.notice)}`, { fg: theme.warning })
        : styleText(" ↑/↓ PgUp/PgDn · Enter open · Ctrl+N new in project · Esc close", {
            fg: theme.textMuted,
          });
  lines.push(fitWidth(footer, cols, theme.bgPanel));
  return {
    lines: lines.slice(0, input.rows),
    showCursor: true,
    cursorRow: 1,
    cursorCol: Math.min(cols - 1, 3 + search.column),
  };
}
