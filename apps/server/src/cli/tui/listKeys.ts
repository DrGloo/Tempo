// Keys of the TUI's list modals.
import type { TuiInputEvent } from "./inputParser.ts";
import { filterModalItems, type TuiModalItem } from "./layout.ts";
import type { ListModal } from "./modals.ts";

export type ListKeyResult =
  | { readonly kind: "update"; readonly modal: ListModal }
  | { readonly kind: "select"; readonly item: TuiModalItem }
  | { readonly kind: "back" | "close" | "ignore" };

export function listKey(
  list: ListModal,
  event: Extract<TuiInputEvent, { kind: "key" }>,
): ListKeyResult {
  const filtered = filterModalItems(list.items, list.query);
  const ctrl = event.ctrl === true;
  const move = (step: number): ListKeyResult =>
    filtered.length === 0
      ? { kind: "ignore" }
      : {
          kind: "update",
          modal: { ...list, cursor: (list.cursor + step + filtered.length) % filtered.length },
        };
  const search = (query: string): ListKeyResult => ({
    kind: "update",
    modal: { ...list, query, cursor: 0 },
  });
  if (event.name === "escape" || (ctrl && event.str === "c")) return { kind: "close" };
  if (event.name === "up" || (ctrl && event.str === "p")) return move(-1);
  if (event.name === "down" || (ctrl && event.str === "n")) return move(1);
  if (event.name === "left" && list.allowBack && list.query.length === 0) return { kind: "back" };
  if (event.name === "return") {
    const item = filtered[Math.max(0, Math.min(list.cursor, filtered.length - 1))];
    return item === undefined ? { kind: "ignore" } : { kind: "select", item };
  }
  if (event.name === "backspace") {
    if (list.query.length > 0) return search(list.query.slice(0, -1));
    return list.allowBack ? { kind: "back" } : { kind: "ignore" };
  }
  if (event.name === "char" && event.str && !ctrl) return search(`${list.query}${event.str}`);
  return { kind: "ignore" };
}
