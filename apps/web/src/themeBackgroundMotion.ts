import type {
  BackgroundEffect,
  BackgroundMotionSpeed,
  BackgroundStillMotion,
} from "@drgloo/contracts";

import { backgroundToneFilter } from "./themeBackgroundTone";

const MOTION_ATTR = "themeBackgroundMotion";
const EFFECT_ATTR = "themeBackgroundEffect";
const PAUSED_ATTR = "themeBackgroundMotionPaused";
const AGENT_ACTIVE_ATTR = "themeBackgroundAgentActive";
const CUT_ATTR = "themeBackgroundCut";
const SPEED_VARIABLE = "--theme-background-motion-speed";
const TONE_VARIABLE = "--theme-background-tone";
const SHIFT_X_VARIABLE = "--theme-background-shift-x";
const SHIFT_Y_VARIABLE = "--theme-background-shift-y";

/** The loops Shuffle rotates through; the reactive motions need the user and are left out. */
export const SHUFFLE_MOTIONS = [
  "drift",
  "zoom",
  "pan",
  "sway",
  "kenBurns",
  "orbit",
  "breathe",
  "rise",
] as const satisfies ReadonlyArray<BackgroundStillMotion>;
export const SHUFFLE_INTERVAL_MS = 3 * 60_000;
/** Half of the fade through the theme color that hides the jump between two loops. */
export const SHUFFLE_CUT_MS = 450;
const TONE_INTERVAL_MS = 10 * 60_000;
/** How far the image travels each way, as a share of the viewport. index.css scales to cover it. */
const SHIFT_REACH = 0.025;

export type BackgroundMotionState = {
  /** `none` when nothing should move, whatever the setting says. */
  readonly motion: BackgroundStillMotion;
  readonly effect: BackgroundEffect;
  readonly speed: BackgroundMotionSpeed;
  readonly paused: boolean;
  readonly agentActive: boolean;
};

let shuffleIndex = 0;
let shuffleTimer: ReturnType<typeof setInterval> | null = null;
let cutTimer: ReturnType<typeof setTimeout> | null = null;
let toneTimer: ReturnType<typeof setInterval> | null = null;
let stopReacting: (() => void) | null = null;
let reactingTo: "parallax" | "scroll" | null = null;

function setShift(x: number, y: number): void {
  const style = document.body.style;
  style.setProperty(SHIFT_X_VARIABLE, `${x.toFixed(1)}px`);
  style.setProperty(SHIFT_Y_VARIABLE, `${y.toFixed(1)}px`);
}

function clearShift(): void {
  const style = document.body.style;
  style.removeProperty(SHIFT_X_VARIABLE);
  style.removeProperty(SHIFT_Y_VARIABLE);
}

function followPointer(): () => void {
  const onMove = (event: PointerEvent) => {
    const x = (event.clientX / Math.max(window.innerWidth, 1)) * 2 - 1;
    const y = (event.clientY / Math.max(window.innerHeight, 1)) * 2 - 1;
    setShift(-x * SHIFT_REACH * window.innerWidth, -y * SHIFT_REACH * window.innerHeight);
  };
  window.addEventListener("pointermove", onMove, { passive: true });
  return () => window.removeEventListener("pointermove", onMove);
}

function followScroll(): () => void {
  const onScroll = (event: Event) => {
    const scroller = event.target;
    if (typeof Element === "undefined" || !(scroller instanceof Element)) return;
    const range = scroller.scrollHeight - scroller.clientHeight;
    // Short lists and menus would swing the whole wallpaper for a few pixels of travel.
    if (range < window.innerHeight) return;
    const progress = Math.min(1, Math.max(0, scroller.scrollTop / range));
    setShift(0, (0.5 - progress) * 2 * SHIFT_REACH * window.innerHeight);
  };
  document.addEventListener("scroll", onScroll, { capture: true, passive: true });
  return () => document.removeEventListener("scroll", onScroll, { capture: true });
}

function syncReacting(motion: BackgroundStillMotion, paused: boolean): void {
  const wanted = !paused && (motion === "parallax" || motion === "scroll") ? motion : null;
  if (wanted === reactingTo) return;
  stopReacting?.();
  stopReacting = null;
  reactingTo = wanted;
  // The image eases back to centre through the transform transition in index.css.
  clearShift();
  if (wanted === "parallax") stopReacting = followPointer();
  if (wanted === "scroll") stopReacting = followScroll();
}

function stopShuffle(root: HTMLElement): void {
  if (shuffleTimer !== null) clearInterval(shuffleTimer);
  if (cutTimer !== null) clearTimeout(cutTimer);
  shuffleTimer = null;
  cutTimer = null;
  delete root.dataset[CUT_ATTR];
}

function syncShuffle(root: HTMLElement, shuffling: boolean): void {
  if (!shuffling) {
    stopShuffle(root);
    return;
  }
  if (shuffleTimer !== null) return;
  shuffleTimer = setInterval(() => {
    root.dataset[CUT_ATTR] = "";
    cutTimer = setTimeout(() => {
      shuffleIndex = (shuffleIndex + 1) % SHUFFLE_MOTIONS.length;
      root.dataset[MOTION_ATTR] = SHUFFLE_MOTIONS[shuffleIndex];
      cutTimer = setTimeout(() => {
        cutTimer = null;
        delete root.dataset[CUT_ATTR];
      }, SHUFFLE_CUT_MS);
    }, SHUFFLE_CUT_MS);
  }, SHUFFLE_INTERVAL_MS);
}

function syncTone(root: HTMLElement, following: boolean): void {
  if (!following) {
    if (toneTimer !== null) clearInterval(toneTimer);
    toneTimer = null;
    root.style.removeProperty(TONE_VARIABLE);
    return;
  }
  const apply = () => root.style.setProperty(TONE_VARIABLE, backgroundToneFilter(new Date()));
  apply();
  toneTimer ??= setInterval(apply, TONE_INTERVAL_MS);
}

/** Writes the motion and effect onto the document and runs the timers and listeners they need. */
export function applyBackgroundMotion(state: BackgroundMotionState): void {
  const root = document.documentElement;
  const moving = state.motion !== "none";
  const active = moving || state.effect !== "none";

  if (!moving) delete root.dataset[MOTION_ATTR];
  else if (state.motion !== "shuffle") root.dataset[MOTION_ATTR] = state.motion;
  else if (shuffleTimer === null) root.dataset[MOTION_ATTR] = SHUFFLE_MOTIONS[shuffleIndex];

  if (state.effect === "none") delete root.dataset[EFFECT_ATTR];
  else root.dataset[EFFECT_ATTR] = state.effect;

  if (active && state.paused) root.dataset[PAUSED_ATTR] = "";
  else delete root.dataset[PAUSED_ATTR];

  if (state.motion === "activity" && state.agentActive) root.dataset[AGENT_ACTIVE_ATTR] = "";
  else delete root.dataset[AGENT_ACTIVE_ATTR];

  if (active && state.speed !== 1) root.style.setProperty(SPEED_VARIABLE, String(state.speed));
  else root.style.removeProperty(SPEED_VARIABLE);

  syncReacting(state.motion, state.paused);
  syncShuffle(root, state.motion === "shuffle" && !state.paused);
  syncTone(root, state.effect === "dayNight");
}
