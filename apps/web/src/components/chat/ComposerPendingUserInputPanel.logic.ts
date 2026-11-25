type SelectionEnds = Pick<Selection, "isCollapsed" | "anchorNode" | "focusNode">;

/** A drag that selects text inside an option ends in a click; that click copies, not chooses. */
export function selectsTextInside(
  selection: SelectionEnds | null,
  container: Pick<Node, "contains">,
): boolean {
  if (selection === null || selection.isCollapsed) return false;
  return container.contains(selection.anchorNode) || container.contains(selection.focusNode);
}
