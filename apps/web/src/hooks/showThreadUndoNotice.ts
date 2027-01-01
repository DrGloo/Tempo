import { thrownErrorMessage } from "@drgloo/client-runtime/errors";
import {
  type AtomCommandResult,
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@drgloo/client-runtime/state/runtime";
import { msg } from "gt-react";
import { create } from "zustand";

import { stackedThreadToast, toastManager } from "../components/ui/toast";
import { m, type MessageResolver } from "../i18n/messages";
import { shortcutLabelForCommand } from "../keybindings";
import { announce, cancelAnnouncement } from "../lib/announce";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { primaryServerKeybindingsAtom } from "../state/server";
import * as ThreadUndo from "@drgloo/client-runtime/state/thread-undo";

type UndoResult =
  | AtomCommandResult<unknown, unknown>
  | { readonly _tag: "Refused"; readonly message: string };

type UndoOptions = {
  action: "Settled" | "Snoozed" | "Unpinned" | "Archived" | "Discarded";
  undo: () => Promise<UndoResult>;
  failureTitle: string;
  claim: ReturnType<typeof ThreadUndo.begin>;
  commit?: () => void;
};

type LiveUndo = UndoOptions & { batch?: object };

// Restores a few threads at a time, so undoing a long batch does not flood the connection.
const UNDO_CONCURRENCY = 6;

type UndoNotice = {
  action: UndoOptions["action"];
  count: number;
  undo: () => Promise<void>;
};

export const useThreadUndoNotice = create<{ notice: UndoNotice | null }>(() => ({ notice: null }));

const SUMMARY = {
  Settled: msg("Settled {count, plural, one {{count} thread} other {{count} threads}}"),
  Snoozed: msg("Snoozed {count, plural, one {{count} thread} other {{count} threads}}"),
  Unpinned: msg("Unpinned {count, plural, one {{count} thread} other {{count} threads}}"),
  Archived: msg("Archived {count, plural, one {{count} thread} other {{count} threads}}"),
  Discarded: msg("Discarded {count, plural, one {{count} draft} other {{count} drafts}}"),
} satisfies Record<UndoOptions["action"], string>;

const UNDONE = {
  Settled: msg("Undid settle of {count, plural, one {{count} thread} other {{count} threads}}"),
  Snoozed: msg("Undid snooze of {count, plural, one {{count} thread} other {{count} threads}}"),
  Unpinned: msg("Undid unpin of {count, plural, one {{count} thread} other {{count} threads}}"),
  Archived: msg("Undid archive of {count, plural, one {{count} thread} other {{count} threads}}"),
  Discarded: msg("Undid discard of {count, plural, one {{count} draft} other {{count} drafts}}"),
} satisfies Record<UndoOptions["action"], string>;

function threadUndoNoticeSummary(
  notice: Pick<UndoNotice, "action" | "count">,
  resolve: MessageResolver = m,
): string {
  return resolve(SUMMARY[notice.action], { count: notice.count });
}

/** Components pass `useMessages()` so the label follows a language switch. */
export function threadUndoLabel(
  keybindings: Parameters<typeof shortcutLabelForCommand>[0],
  resolve: MessageResolver = m,
) {
  const shortcut = shortcutLabelForCommand(keybindings, "thread.undo");
  return shortcut ? resolve(msg("{shortcut} to undo", { shortcut })) : resolve(msg("Undo"));
}

let announcedSummary: string | null = null;

// A live region that mounts already filled is skipped by screen readers, and settling
// usually moves focus to the next thread at the same moment, so the notice is announced
// separately from the alert that shows it.
function setNotice(notice: UndoNotice | null) {
  useThreadUndoNotice.setState({ notice });
  if (!notice) {
    announcedSummary = null;
    cancelAnnouncement("thread-undo-notice");
    return;
  }
  const summary = threadUndoNoticeSummary(notice, m);
  if (summary === announcedSummary) return;
  announcedSummary = summary;
  const label = threadUndoLabel(appAtomRegistry.get(primaryServerKeybindingsAtom), m);
  announce(m(msg("{summary}, {label}", { summary, label })), "thread-undo-notice");
}

let liveUndos: LiveUndo[] = [];
let expiry: ReturnType<typeof setTimeout> | undefined;
// A new notice owns mod+z even inside a text field, until the user presses
// another key or edits text. After that, mod+z is the field's own undo again.
let shortcutClaimed = false;

function scheduleExpiry() {
  clearTimeout(expiry);
  expiry = setTimeout(() => {
    const expired = liveUndos;
    liveUndos = [];
    for (const { claim, commit } of expired) {
      claim.finish();
      commit?.();
    }
    refreshNotice();
  }, 5_000);
}

function refreshNotice() {
  const stale = liveUndos.filter(({ claim }) => !claim.isCurrent());
  liveUndos = liveUndos.filter((entry) => !stale.includes(entry));
  for (const entry of stale) entry.commit?.();
  const latest = liveUndos.at(-1);
  if (!latest) {
    clearTimeout(expiry);
    setNotice(null);
    return;
  }
  const group: LiveUndo[] = [];
  for (let index = liveUndos.length - 1; index >= 0; index--) {
    const entry = liveUndos[index]!;
    if (entry.action !== latest.action || entry.batch !== latest.batch) break;
    group.push(entry);
  }
  setNotice({
    action: latest.action,
    count: group.length,
    undo: async () => {
      const current = group.filter((entry) => liveUndos.includes(entry) && entry.claim.isCurrent());
      if (current.length === 0) return;
      // Remove before awaiting to prevent repeated actions restoring a group twice.
      liveUndos = liveUndos.filter((entry) => !group.includes(entry));
      refreshNotice();
      let undone = 0;
      const refused: LiveUndo[] = [];
      const queue = [...current];
      const restore = async (entry: LiveUndo) => {
        const { undo, failureTitle, claim } = entry;
        if (!claim.isCurrent()) {
          entry.commit?.();
          return;
        }
        const reportFailure = (error: unknown) => {
          toastManager.add(
            stackedThreadToast({
              type: "error",
              title: m(failureTitle),
              description: thrownErrorMessage(error, m) ?? m(msg("An error occurred.")),
            }),
          );
        };
        try {
          const result = await undo();
          if (result._tag === "Refused") {
            reportFailure(new Error(result.message));
            if (claim.isCurrent()) {
              refused.push(entry);
            } else {
              entry.commit?.();
            }
            return;
          }
          claim.finish();
          if (result._tag === "Success") undone++;
          else if (!isAtomCommandInterrupted(result)) {
            reportFailure(squashAtomCommandFailure(result));
          }
        } catch (error) {
          claim.finish();
          reportFailure(error);
        }
      };
      await Promise.all(
        Array.from({ length: Math.min(UNDO_CONCURRENCY, queue.length) }, async () => {
          for (let entry = queue.shift(); entry; entry = queue.shift()) await restore(entry);
        }),
      );
      if (refused.length > 0) {
        const stillCurrent: LiveUndo[] = [];
        for (const entry of refused) {
          if (entry.claim.isCurrent()) {
            stillCurrent.push(entry);
          } else {
            entry.commit?.();
          }
        }
        if (stillCurrent.length > 0) {
          stillCurrent.reverse();
          liveUndos.push(...stillCurrent);
          refreshNotice();
          scheduleExpiry();
        }
      }
      // Failures already raise a toast, so only what was actually restored is spoken.
      if (undone > 0) {
        announce(m(UNDONE[latest.action], { count: undone }));
      }
    },
  });
}

ThreadUndo.subscribe(refreshNotice);

export function undoLatestThreadAction(): boolean {
  const notice = useThreadUndoNotice.getState().notice;
  if (!notice) return false;
  void notice.undo();
  return true;
}

/** Whether mod+z should undo the notice's actions even while a text field is focused. */
export function threadUndoClaimsShortcut(): boolean {
  return shortcutClaimed && useThreadUndoNotice.getState().notice !== null;
}

/** Called on any other keypress or text edit; hands mod+z back to text fields. */
export function releaseThreadUndoShortcut() {
  shortcutClaimed = false;
}

/** Shows one compact confirmation for the currently undoable thread actions. */
export function showThreadUndoNotice(options: UndoOptions) {
  showLiveUndos([options]);
}

function showLiveUndos(entries: readonly LiveUndo[]) {
  const current = entries.filter((entry) => {
    if (entry.claim.isCurrent()) return true;
    entry.commit?.();
    return false;
  });
  if (current.length === 0) return;
  liveUndos.push(...current);
  shortcutClaimed = true;
  refreshNotice();
  scheduleExpiry();
}

export type ThreadUndoBatch = {
  /** Holds an action's Undo until `close`, in place of `showThreadUndoNotice`. */
  readonly show: (options: UndoOptions) => void;
  /** Shows every held Undo as one notice that restores them together. */
  readonly close: () => void;
};

/**
 * Collects the Undos of one bulk action. Nothing shows while it runs, so Undo cannot restore
 * only the part that finished, and the batch never merges with other actions' notices.
 */
export function beginThreadUndoBatch(): ThreadUndoBatch {
  const batch = {};
  let held: LiveUndo[] = [];
  let closed = false;
  return {
    show: (options) => {
      if (closed) showThreadUndoNotice(options);
      else held.push({ ...options, batch });
    },
    close: () => {
      if (closed) return;
      closed = true;
      const entries = held;
      held = [];
      showLiveUndos(entries);
    },
  };
}
