// @effect-diagnostics nodeBuiltinImport:off
import * as NodeReadline from "node:readline";

import * as Effect from "effect/Effect";

import type { AnsiPalette } from "./codeFormatting.ts";
import { clipAnsi, sanitizeSingleLine, sanitizeTerminalText } from "./tui/screen.ts";

export interface PickerItem<T> {
  readonly value: T;
  readonly label: string;
  readonly detail?: string | undefined;
  readonly badge?: string | undefined;
  readonly searchText?: string | undefined;
}

export type PickerOutcome<T> =
  | { readonly kind: "selected"; readonly item: PickerItem<T> }
  | { readonly kind: "back" }
  | { readonly kind: "cancelled" };

export interface InteractivePickerOptions<T> {
  readonly title: string;
  readonly items: ReadonlyArray<PickerItem<T>>;
  readonly initialIndex?: number | undefined;
  readonly allowBack?: boolean | undefined;
  readonly pageSize?: number | undefined;
  readonly ansi: AnsiPalette;
  readonly input?: NodeJS.ReadStream | undefined;
  readonly output?: NodeJS.WriteStream | undefined;
}

/**
 * Computes the visible slice of a scrollable list given cursor index and viewport size.
 */
export function computePickerWindow(
  total: number,
  cursor: number,
  pageSize: number,
): {
  readonly start: number;
  readonly end: number;
  readonly above: number;
  readonly below: number;
} {
  if (total <= pageSize) {
    return { start: 0, end: total, above: 0, below: 0 };
  }
  const clamped = Math.max(0, Math.min(cursor, total - 1));
  const half = Math.floor(pageSize / 2);
  let start = Math.max(0, clamped - half);
  let end = start + pageSize;
  if (end > total) {
    end = total;
    start = Math.max(0, end - pageSize);
  }
  return {
    start,
    end,
    above: start,
    below: Math.max(0, total - end),
  };
}

export function filterPickerItems<T>(
  items: ReadonlyArray<PickerItem<T>>,
  query: string,
): ReadonlyArray<PickerItem<T>> {
  const lower = query.trim().toLowerCase();
  if (lower.length === 0) return items;
  return items.filter((item) => {
    const searchable = `${item.label} ${item.detail ?? ""} ${item.searchText ?? ""}`;
    return searchable.toLowerCase().includes(lower);
  });
}

// Badges arrive pre-colored from the caller, so keep their SGR and sanitize everything between.
const sanitizeBadge = (badge: string): string =>
  badge
    .split(/(\x1b\[[0-9;]*m)/)
    .map((part, index) => (index % 2 === 1 ? part : sanitizeSingleLine(part)))
    .join("");

/**
 * Interactive raw-mode terminal list picker supporting ↑/↓ scrolling, live typing filter,
 * Enter to confirm, optional ← to go back, and Esc/Ctrl+C to cancel.
 * Erases its own rendered frame on exit so terminal scrollback stays clean.
 */
export const interactiveSelect = <T>(
  options: InteractivePickerOptions<T>,
): Effect.Effect<PickerOutcome<T>> =>
  Effect.callback<PickerOutcome<T>>((resume) => {
    const input = options.input ?? process.stdin;
    const output = options.output ?? process.stdout;
    const ansi = options.ansi;
    // Title, filter, both "more" markers and the trailing newline take five rows.
    const pageSize = () => Math.max(1, Math.min(options.pageSize ?? 10, (output.rows || 24) - 5));

    if (!input.isTTY || !output.isTTY || typeof input.setRawMode !== "function") {
      resume(Effect.succeed({ kind: "cancelled" }));
      return;
    }

    let query = "";
    let filtered = filterPickerItems(options.items, query);
    let cursor = Math.max(0, Math.min(options.initialIndex ?? 0, Math.max(0, filtered.length - 1)));
    let renderedLines = 0;

    const clearRendered = () => {
      if (renderedLines > 0) {
        output.write(`\r\x1b[${renderedLines}A\x1b[J`);
        renderedLines = 0;
      }
    };

    const render = () => {
      clearRendered();
      const cols = Math.max(24, output.columns || 80);
      const maxLineWidth = cols - 1;
      const rawLines: Array<string> = [];
      const backHint = options.allowBack ? " · ← back" : "";
      rawLines.push(
        `${ansi.bold(ansi.cyan(sanitizeSingleLine(options.title)))} ${ansi.dim(`(↑/↓ · filter · Enter${backHint} · Esc)`)}`,
      );
      rawLines.push(
        `  ${ansi.dim("Filter:")} ${query.length > 0 ? ansi.cyan(query) : ansi.dim("type to search…")}`,
      );

      if (filtered.length === 0) {
        rawLines.push(`  ${ansi.dim("(no matches)")}`);
      } else {
        const page = computePickerWindow(filtered.length, cursor, pageSize());
        if (page.above > 0) {
          rawLines.push(`  ${ansi.dim(`▲ ${page.above} more above`)}`);
        }
        for (let i = page.start; i < page.end; i++) {
          const item = filtered[i];
          if (item === undefined) continue;
          const isSelected = i === cursor;
          const pointer = isSelected ? ansi.cyan("▸ ") : "  ";
          const text = sanitizeSingleLine(item.label);
          const label = isSelected ? ansi.bold(ansi.cyan(text)) : text;
          const badge = item.badge ? ` ${sanitizeBadge(item.badge)}` : "";
          const detail = item.detail ? ` ${ansi.dim(sanitizeSingleLine(item.detail))}` : "";
          rawLines.push(`  ${pointer}${label}${badge}${detail}`);
        }
        if (page.below > 0) {
          rawLines.push(`  ${ansi.dim(`▼ ${page.below} more below`)}`);
        }
      }

      const clippedLines = rawLines.map((line) => clipAnsi(line, maxLineWidth));
      output.write(`${clippedLines.join("\n")}\n`);
      renderedLines = clippedLines.length;
    };

    const wasRaw = input.isRaw;
    NodeReadline.emitKeypressEvents(input);
    input.setRawMode(true);
    input.resume();

    const release = () => {
      input.off("keypress", onKeypress);
      input.setRawMode(Boolean(wasRaw));
      clearRendered();
    };

    const finish = (outcome: PickerOutcome<T>) => {
      release();
      resume(Effect.succeed(outcome));
    };

    const onKeypress = (str: string | undefined, key: NodeReadline.Key | undefined) => {
      if (key?.ctrl && key.name === "c") {
        finish({ kind: "cancelled" });
        return;
      }
      if (key?.name === "escape") {
        finish({ kind: "cancelled" });
        return;
      }
      if (key?.name === "return" || key?.name === "enter") {
        const picked = filtered[cursor];
        if (picked !== undefined) {
          finish({ kind: "selected", item: picked });
        } else {
          finish({ kind: "cancelled" });
        }
        return;
      }
      if (key?.name === "left" && options.allowBack && query.length === 0) {
        finish({ kind: "back" });
        return;
      }
      if (key?.name === "up" || (key?.ctrl && key.name === "p")) {
        if (filtered.length > 0) {
          cursor = (cursor - 1 + filtered.length) % filtered.length;
          render();
        }
        return;
      }
      if (key?.name === "down" || (key?.ctrl && key.name === "n")) {
        if (filtered.length > 0) {
          cursor = (cursor + 1) % filtered.length;
          render();
        }
        return;
      }
      if (key?.name === "pageup") {
        if (filtered.length > 0) {
          cursor = Math.max(0, cursor - pageSize());
          render();
        }
        return;
      }
      if (key?.name === "pagedown") {
        if (filtered.length > 0) {
          cursor = Math.min(filtered.length - 1, cursor + pageSize());
          render();
        }
        return;
      }
      if (key?.name === "backspace") {
        if (query.length > 0) {
          query = Array.from(query).slice(0, -1).join("");
          filtered = filterPickerItems(options.items, query);
          cursor = Math.min(cursor, Math.max(0, filtered.length - 1));
          render();
        } else if (options.allowBack) {
          finish({ kind: "back" });
        }
        return;
      }
      if (str && sanitizeTerminalText(str) === str && str >= " " && !key?.ctrl && !key?.meta) {
        query += str;
        filtered = filterPickerItems(options.items, query);
        cursor = 0;
        render();
      }
    };

    input.on("keypress", onKeypress);
    render();
    // Interrupting the picker must not leave the terminal in raw mode.
    return Effect.sync(release);
  });
