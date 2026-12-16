import {
  createChatPetDizzyDetector,
  nextChatPetReaction,
  type ChatPetController,
  type ChatPetReaction,
} from "@drgloo/client-runtime/state/chat-pet";

/**
 * The mutable, non-rendered state of one mounted pet. Gesture and menu callbacks are built during
 * render, where the compiler forbids touching refs, so it lives behind methods instead.
 */
export function createChatPetSession() {
  let controller: ChatPetController | null = null;
  let reaction: ChatPetReaction | null = null;
  let drag: { from: number; lastX: number; direction: number } | null = null;
  let sentTo: number | null = null;
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const isDizzy = createChatPetDizzyDetector(() => performance.now());

  return {
    isDizzy,
    attach(next: ChatPetController) {
      controller = next;
    },
    controller: () => controller,
    nextReaction() {
      reaction = nextChatPetReaction(reaction);
      return reaction;
    },
    /** One timer per effect, so an earlier one never cuts a later one short. */
    later(key: "reaction" | "dizzy", delay: number, run: () => void) {
      clearTimeout(timers.get(key));
      timers.set(key, setTimeout(run, delay));
    },
    startDrag(from: number) {
      drag = { from, lastX: 0, direction: 0 };
    },
    /** The horizontal direction to check for a reversal, or 0 when it has not changed. */
    moveDrag(translationX: number) {
      if (!drag) return null;
      const direction = Math.sign(translationX - drag.lastX) as -1 | 0 | 1;
      drag.lastX = translationX;
      const changed = direction !== 0 && direction !== drag.direction;
      if (changed) drag.direction = direction;
      return { from: drag.from, turned: changed ? direction : (0 as const) };
    },
    endDrag() {
      const ended = drag;
      drag = null;
      return ended;
    },
    dragging: () => drag !== null,
    /** Remembers where the pet was sent; false when it is already headed there. */
    sendTo(target: number) {
      if (sentTo === target) return false;
      sentTo = target;
      return true;
    },
    dispose() {
      controller?.dispose();
      controller = null;
      for (const id of timers.values()) clearTimeout(id);
      timers.clear();
    },
  };
}
