import type { ScoutColor, ScoutExpression } from "@drgloo/contracts/settings";
import { msg } from "gt-i18n";

// Matches the face layer in assets/prod/app-icon.icon: scale 9.5 on a 100pt SVG in a 1024pt canvas.
export const SCOUT_ICON_FACE_SCALE = 950 / 1024;

export const scoutColors = {
  mint: { label: msg("Mint"), background: "#a2f3d6", ink: "#102924" },
  sky: { label: msg("Sky"), background: "#91d5ff", ink: "#102654" },
  lilac: { label: msg("Lilac"), background: "#cbb1ff", ink: "#281449" },
  peach: { label: msg("Peach"), background: "#ffb397", ink: "#401525" },
  midnight: { label: msg("Midnight"), background: "#121b31", ink: "#a2f3d6" },
} as const satisfies Record<ScoutColor, unknown>;

export const scoutExpressions = {
  classic: { label: msg("Classic"), eyes: "M30 50V65H40V50ZM60 50V65H70V50Z" },
  wink: { label: msg("Wink"), eyes: "M30 50V65H40V50ZM56 56H74V63H56Z" },
  happy: {
    label: msg("Happy"),
    eyes: "M24 65V57H29V51H41V57H46V65H38V60H32V65ZM54 65V57H59V51H71V57H76V65H68V60H62V65Z",
  },
  sleepy: { label: msg("Sleepy"), eyes: "M25 57H44V64H25ZM56 57H75V64H56Z" },
  prompt: {
    label: msg("Terminal"),
    eyes: "M28 45H36V50H42V55H48V61H42V66H36V71H28V64H34V60H39V56H34V52H28ZM52 64H73V71H52Z",
  },
} as const satisfies Record<ScoutExpression, unknown>;

export type ScoutFace = ScoutExpression | "attention" | "failed";

const reactionEyes = {
  attention: "M27 46H41V68H27ZM59 46H73V68H59Z",
  failed:
    "M24 47H33L35 50L37 47H46L40 57L46 67H37L35 64L33 67H24L30 57ZM54 47H63L65 50L67 47H76L70 57L76 67H67L65 64L63 67H54L60 57Z",
};

export function scoutPath(expression: ScoutFace) {
  return (
    "M18 21H29V28H36V35H64V28H71V21H82V35H75V42H83V50H89V71H80V79H20V71H11V50H17V42H25V35H18Z" +
    (expression === "attention" || expression === "failed"
      ? reactionEyes[expression]
      : scoutExpressions[expression].eyes)
  );
}
