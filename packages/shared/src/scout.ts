import type { ScoutColor, ScoutExpression } from "@drgloo/contracts/settings";
import { msg } from "gt-i18n";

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
    eyes: "M25 64V54H31V48H40V54H46V64H39V56H32V64ZM54 64V54H60V48H69V54H75V64H68V56H61V64Z",
  },
  sleepy: { label: msg("Sleepy"), eyes: "M25 57H44V64H25ZM56 57H75V64H56Z" },
  prompt: {
    label: msg("Terminal"),
    eyes: "M28 45H36V50H42V55H48V61H42V66H36V71H28V64H34V60H39V56H34V52H28ZM52 64H73V71H52Z",
  },
} as const satisfies Record<ScoutExpression, unknown>;

export type ScoutFace = ScoutExpression | "attention" | "failed";

const reactionEyes = {
  attention: "M24 46H46V69H24ZM31 52H39V63H31ZM54 46H76V69H54ZM61 52H69V63H61Z",
  failed:
    "M24 48H31L35 53L39 48H46L39 57L46 66H39L35 61L31 66H24L31 57ZM54 48H61L65 53L69 48H76L69 57L76 66H69L65 61L61 66H54L61 57Z",
};

export function scoutPath(expression: ScoutFace) {
  return (
    "M18 21H29V28H36V35H64V28H71V21H82V35H75V42H83V50H89V71H80V79H20V71H11V50H17V42H25V35H18Z" +
    (expression === "attention" || expression === "failed"
      ? reactionEyes[expression]
      : scoutExpressions[expression].eyes)
  );
}
