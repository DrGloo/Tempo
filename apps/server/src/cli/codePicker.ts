// @effect-diagnostics nodeBuiltinImport:off
import * as NodeReadline from "node:readline";

import * as Effect from "effect/Effect";

import type { AnsiPalette } from "./codeFormatting.ts";
import { clipAnsi, stripAnsi } from "./codeRender.ts";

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
    const haystack = `${item.label} ${item.detail ?? ""} ${item.searchText ?? ""}`.toLowerCase();
    return haystack.includes(lower);
  });
}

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
    const pageSize = options.pageSize ?? 10;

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
        `${ansi.bold(ansi.cyan(options.title))} ${ansi.dim(`(↑/↓ · filter · Enter${backHint} · Esc)`)}`,
      );
      rawLines.push(
        `  ${ansi.dim("Filter:")} ${query.length > 0 ? ansi.cyan(query) : ansi.dim("type to search…")}`,
      );

      if (filtered.length === 0) {
        rawLines.push(`  ${ansi.dim("(no matches)")}`);
      } else {
        const win = computePickerWindow(filtered.length, cursor, pageSize);
        if (win.above > 0) {
          rawLines.push(`  ${ansi.dim(`▲ ${win.above} more above`)}`);
        }
        for (let i = win.start; i < win.end; i++) {
          const item = filtered[i];
          if (item === undefined) continue;
          const isSelected = i === cursor;
          const pointer = isSelected ? ansi.cyan("▸ ") : "  ";
          const label = isSelected ? ansi.bold(ansi.cyan(item.label)) : item.label;
          const badge = item.badge ? ` ${item.badge}` : "";
          const detail = item.detail ? ` ${ansi.dim(item.detail)}` : "";
          rawLines.push(`  ${pointer}${label}${badge}${detail}`);
        }
        if (win.below > 0) {
          rawLines.push(`  ${ansi.dim(`▼ ${win.below} more below`)}`);
        }
      }

      const clippedLines = rawLines.map((line) => clipAnsi(line, maxLineWidth));
      output.write(`${clippedLines.join("\n")}\n`);
      renderedLines = clippedLines.reduce(
        (sum, line) => sum + Math.max(1, Math.ceil(stripAnsi(line).length / cols)),
        0,
      );
    };

    const wasRaw = input.isRaw;
    NodeReadline.emitKeypressEvents(input);
    input.setRawMode(true);
    input.resume();

    const finish = (outcome: PickerOutcome<T>) => {
      input.off("keypress", onKeypress);
      if (typeof input.setRawMode === "function") {
        input.setRawMode(Boolean(wasRaw));
      }
      clearRendered();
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
          cursor = Math.max(0, cursor - pageSize);
          render();
        }
        return;
      }
      if (key?.name === "pagedown") {
        if (filtered.length > 0) {
          cursor = Math.min(filtered.length - 1, cursor + pageSize);
          render();
        }
        return;
      }
      if (key?.name === "backspace") {
        if (query.length > 0) {
          query = query.slice(0, -1);
          filtered = filterPickerItems(options.items, query);
          cursor = Math.min(cursor, Math.max(0, filtered.length - 1));
          render();
        } else if (options.allowBack) {
          finish({ kind: "back" });
        }
        return;
      }
      if (str && str.length === 1 && !key?.ctrl && !key?.meta && str >= " ") {
        query += str;
        filtered = filterPickerItems(options.items, query);
        cursor = 0;
        render();
      }
    };

    input.on("keypress", onKeypress);
    render();
  });
