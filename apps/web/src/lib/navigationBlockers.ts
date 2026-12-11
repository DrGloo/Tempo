import type { HistoryState, RouterHistory } from "@tanstack/react-router";

type BlockedListener = (state: HistoryState) => void;
const listenersByHistory = new WeakMap<RouterHistory, Set<BlockedListener>>();

function listenersFor(history: RouterHistory) {
  observeNavigationBlockers(history);
  return listenersByHistory.get(history)!;
}

export function observeNavigationBlockers(history: RouterHistory) {
  if (listenersByHistory.has(history)) return history;
  const listeners = new Set<BlockedListener>();
  listenersByHistory.set(history, listeners);
  const block = history.block.bind(history);
  history.block = (blocker) =>
    block({
      ...blocker,
      blockerFn: async (args) => {
        const blocked = await blocker.blockerFn(args);
        if (blocked) {
          for (const listener of listeners) listener(args.nextLocation.state);
        }
        return blocked;
      },
    });
  return history;
}

/** Subscribe to history pushes that a blocker declined. */
export function onNavigationBlocked(history: RouterHistory, listener: BlockedListener) {
  const listeners = listenersFor(history);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
