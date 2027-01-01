import { SLASH_MENU_BACK_ID } from "./composerSlashMenu.logic";

export function resolveComposerMenuActiveItemId(input: {
  items: ReadonlyArray<{ id: string }>;
  highlightedItemId: string | null;
  currentSearchKey: string | null;
  highlightedSearchKey: string | null;
  /** False for `/` so descriptions open only when the user navigates or hovers a row. */
  selectsFirst?: boolean;
}): string | null {
  if (input.items.length === 0) {
    return null;
  }

  if (
    input.currentSearchKey === input.highlightedSearchKey &&
    input.highlightedItemId &&
    input.items.some((item) => item.id === input.highlightedItemId)
  ) {
    return input.highlightedItemId;
  }

  return (input.selectsFirst ?? true) ? (input.items[0]?.id ?? null) : null;
}

/** Initial ArrowDown in an expanded slash section lands on the first real entry, not the back row. */
export function nextComposerMenuIndex(
  items: ReadonlyArray<{ id: string }>,
  activeItemId: string | null,
  key: "ArrowDown" | "ArrowUp",
): number {
  const current = items.findIndex((item) => item.id === activeItemId);
  if (current === -1) {
    if (key === "ArrowUp") return items.length - 1;
    return items[0]?.id === SLASH_MENU_BACK_ID && items.length > 1 ? 1 : 0;
  }
  return (current + (key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
}
