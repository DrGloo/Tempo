// What one chat pet does: which pose the visible conversation calls for, and how it plays.
import type { ChatPetAccessory, ChatPetPreferences } from "@drgloo/contracts/settings";

import { threadRuntimeIsActive, type EnvironmentThreadShell } from "./models.ts";
import { classifyThreadActivity } from "./threadActivity.ts";

export type ChatPetPose =
  | "rest"
  | "sleep"
  | "typing"
  | "working"
  | "waiting"
  | "attention"
  | "success"
  | "failure";

export type ChatPetReaction = "hearts" | "wave" | "note";

/** The displayed thread as the pet sees it. `null` for drafts. */
export interface ChatPetThread {
  readonly connected: boolean;
  readonly activity: "attention" | "working" | "waiting" | null;
  readonly runId: string | null;
  readonly runActive: boolean;
  readonly runOutcome: "success" | "failure" | null;
}

export function chatPetThread(shell: EnvironmentThreadShell, connected: boolean): ChatPetThread {
  const run = shell.latestRun;
  return {
    connected,
    activity: classifyThreadActivity(shell),
    runId: run?.runId ?? null,
    runActive: threadRuntimeIsActive(shell.runtime),
    runOutcome:
      run?.status === "completed" ? "success" : run?.status === "failed" ? "failure" : null,
  };
}

const CHAT_PET_TYPING_MS = 900;
const CHAT_PET_SLEEP_MS = 20_000;
const CHAT_PET_RESULT_MS = 4_000;
/** A cached shell can still show a finished run as active for a moment after (re)connecting. */
const CHAT_PET_SETTLE_MS = 3_000;

export interface ChatPetClock {
  readonly now: () => number;
  /** Runs `run` after `delay`; the returned function cancels it. */
  readonly after: (delay: number, run: () => void) => () => void;
}

/**
 * One controller per visible chat. Discard it when the chat, visibility or
 * connection scope changes, so nothing from before can replay.
 */
export function createChatPetController(
  clock: ChatPetClock,
  onPose: (pose: ChatPetPose) => void,
  onSuccess: () => void = () => {},
) {
  let thread: ChatPetThread | null = null;
  let automatic = true;
  let typingUntil = 0;
  let resultUntil = 0;
  let result: "success" | "failure" = "success";
  let watchedRun: string | null = null;
  let restSince = clock.now();
  let connectedSince = restSince;
  let pose: ChatPetPose = "rest";
  let cancel: (() => void) | null = null;

  const clearEffects = () => {
    typingUntil = 0;
    resultUntil = 0;
  };

  const update = () => {
    cancel?.();
    cancel = null;
    const now = clock.now();
    const live = thread?.connected === false ? null : (thread?.activity ?? null);
    let next: ChatPetPose;
    let deadline = 0;
    if (!automatic || thread?.connected === false) next = "rest";
    else if (live !== null) next = live;
    else if (resultUntil > now) [next, deadline] = [result, resultUntil];
    else if (typingUntil > now) [next, deadline] = ["typing", typingUntil];
    else {
      const resting = pose === "rest" || pose === "sleep";
      if (!resting) restSince = now;
      const sleepsAt = restSince + CHAT_PET_SLEEP_MS;
      if (now >= sleepsAt) next = "sleep";
      else [next, deadline] = ["rest", sleepsAt];
    }
    if (next !== pose) {
      pose = next;
      onPose(pose);
    }
    if (deadline > 0) cancel = clock.after(deadline - now, update);
  };

  const wake = () => {
    restSince = clock.now();
    if (pose === "sleep") {
      pose = "rest";
      onPose(pose);
    }
  };

  update();

  return {
    pose: () => pose,
    setThread(next: ChatPetThread | null) {
      if (thread?.connected === false && next?.connected) connectedSince = clock.now();
      thread = next;
      if (next === null || !next.connected) {
        // A finish that happens while disconnected was not observed.
        watchedRun = null;
        clearEffects();
      } else if (next.runActive) {
        watchedRun = next.runId;
        resultUntil = 0;
      } else if (watchedRun !== null && watchedRun === next.runId && next.runOutcome !== null) {
        watchedRun = null;
        if (automatic && clock.now() - connectedSince >= CHAT_PET_SETTLE_MS) {
          result = next.runOutcome;
          resultUntil = clock.now() + CHAT_PET_RESULT_MS;
          if (result === "success") onSuccess();
        }
      } else if (next.runId !== watchedRun) {
        watchedRun = null;
      }
      if (next?.activity) resultUntil = 0;
      update();
    },
    setAutomatic(next: boolean) {
      if (next === automatic) return;
      automatic = next;
      clearEffects();
      wake();
      update();
    },
    edit() {
      if (!automatic) return;
      typingUntil = clock.now() + CHAT_PET_TYPING_MS;
      resultUntil = 0;
      wake();
      update();
    },
    interact() {
      wake();
      update();
    },
    dispose() {
      cancel?.();
      cancel = null;
    },
  };
}

export type ChatPetController = ReturnType<typeof createChatPetController>;

const REACTIONS: readonly ChatPetReaction[] = ["hearts", "wave", "note"];

/** Never the same reaction twice in a row. */
export function nextChatPetReaction(previous: ChatPetReaction | null): ChatPetReaction {
  return REACTIONS[(previous === null ? 0 : REACTIONS.indexOf(previous) + 1) % REACTIONS.length]!;
}

export const CHAT_PET_HOP = 0.08;
const THROW = 0.45;
/** Horizontal speed, in pixels per millisecond, above which a release is a flick. */
const CHAT_PET_FLICK_SPEED = 0.6;

export interface ChatPetMove {
  /** Where the pet ends up, 0 to 1. */
  readonly to: number;
  /** The edge it bounces off on the way, if any. */
  readonly bounce: 0 | 1 | null;
}

/** A move by `delta` of the perch width, with one bounce off an edge. */
export function chatPetMove(from: number, delta: number): ChatPetMove {
  const target = from + delta;
  if (target >= 0 && target <= 1) return { to: target, bounce: null };
  const edge = target < 0 ? 0 : 1;
  const rebound = Math.min(1, Math.abs(target - edge) / 2);
  return { to: edge === 0 ? rebound : 1 - rebound, bounce: edge };
}

export function chatPetThrow(from: number, direction: -1 | 1): ChatPetMove {
  return chatPetMove(from, direction * THROW);
}

/** Where a released drag lands. `velocity` is in pixels per millisecond. */
export function chatPetRelease(position: number, velocity: number, width: number): ChatPetMove {
  const at = Math.min(1, Math.max(0, position));
  if (width <= 0 || Math.abs(velocity) < CHAT_PET_FLICK_SPEED) return { to: at, bounce: null };
  return chatPetMove(at, Math.min(1, Math.max(-1, (velocity * 220) / width)));
}

/** True once the direction has flipped three times within 1.5 seconds. */
export function createChatPetDizzyDetector(now: () => number) {
  let direction = 0;
  let flips: number[] = [];
  return (next: -1 | 1) => {
    const at = now();
    if (direction !== 0 && next !== direction) flips.push(at);
    direction = next;
    flips = flips.filter((flip) => at - flip <= 1500);
    if (flips.length < 3) return false;
    flips = [];
    return true;
  };
}

/** Preferences with `accessory` earned, or `null` if it already was. */
export function unlockChatPetAccessory(
  pet: ChatPetPreferences,
  accessory: ChatPetAccessory,
): ChatPetPreferences | null {
  return pet.unlocked.includes(accessory)
    ? null
    : { ...pet, unlocked: [...pet.unlocked, accessory] };
}
