import { threadDragAction as sharedThreadDragAction } from "@drgloo/client-runtime/state/thread-order";
import type { ThreadDragSection } from "@drgloo/client-runtime/state/thread-order";

import { m, type MessageResolver } from "../../i18n/messages";

export {
  computeThreadMoveAvailability,
  createPendingThreadOrder,
  createThreadMovePlanner,
  reconcilePendingThreadOrder,
  threadDropLifecycle,
  threadOrderAfterMove,
  type OrderRow,
  type PendingThreadOrder,
  type ThreadDragSection,
  type ThreadMoveDestination,
} from "@drgloo/client-runtime/state/thread-order";

export function threadDragAction(
  source: ThreadDragSection,
  destination: ThreadDragSection,
  resolve: MessageResolver = m,
) {
  return sharedThreadDragAction(source, destination, resolve);
}
