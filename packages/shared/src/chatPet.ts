// Chat pet pixel art, drawn on a 100 x 100 grid and rendered by web and mobile.
import type { ChatPetAccessory, ChatPetKind } from "@drgloo/contracts/settings";
import { msg } from "gt-i18n";

import { scoutColors, scoutPath } from "./scout.ts";

export const chatPetKinds = {
  scout: { label: msg("Scout") },
  rascal: { label: msg("Rascal") },
} as const satisfies Record<ChatPetKind, unknown>;

export const chatPetAccessories = {
  heart: { label: msg("Heart pin"), unlock: msg("Play with your pet once.") },
  scarf: { label: msg("Scarf"), unlock: msg("Move your pet once.") },
  star: { label: msg("Star"), unlock: msg("Watch a run succeed with your pet.") },
} as const satisfies Record<ChatPetAccessory, unknown>;

export type ChatPetArtPose =
  | "rest"
  | "sleep"
  | "typing"
  | "working"
  | "waiting"
  | "attention"
  | "success"
  | "failure"
  | "dizzy";

export interface ChatPetLayer {
  readonly d: string;
  readonly fill: string;
  /** Outlines a body too dark to read on a dark theme. */
  readonly stroke?: string;
}

const RASCAL_BODY =
  "M14 18H24V26H32V34H68V26H76V18H86V42H83V34H79V50H87V71H78V79H22V71H13V50H21V34H17V42H14Z";

const eyes = {
  open: "M30 50H40V65H30ZM60 50H70V65H60Z",
  grin: "M26 54H32V48H40V54H46V60H40V56H32V60H26ZM54 54H60V48H68V54H74V60H68V56H60V60H54Z",
  shut: "M25 58H44V63H25ZM56 58H75V63H56Z",
  wide: "M26 47H44V66H26ZM56 47H74V66H56Z",
  sad: "M28 56H42V65H28ZM58 56H72V65H58ZM28 48H34V53H28ZM66 48H72V53H66Z",
  cross:
    "M26 48H32L35 52L38 48H44L38 56L44 64H38L35 60L32 64H26L32 56ZM56 48H62L65 52L68 48H74L68 56L74 64H68L65 60L62 64H56L62 56Z",
};

/** Small marks above the pet's right shoulder that say what it is doing. */
const props: Partial<Record<ChatPetArtPose, Record<ChatPetKind, string>>> = {
  attention: {
    scout: "M82 2H96V14H92V18H88V12H92V6H86V10H82ZM88 21H92V25H88Z",
    rascal: "M82 2H96V14H92V18H88V12H92V6H86V10H82ZM88 21H92V25H88Z",
  },
  waiting: {
    scout: "M82 4H98V8L93 15L98 22V26H82V22L87 15L82 8Z",
    rascal: "M82 4H98V8L93 15L98 22V26H82V22L87 15L82 8Z",
  },
  working: {
    scout: "M70 82H98V98H70ZM74 86H78V90H74ZM78 90H82V94H78ZM84 92H94V95H84Z",
    rascal: "M70 82L79 86L89 82L98 86V98L89 94L79 98L70 94ZM78 88H80V95H78ZM88 85H90V92H88Z",
  },
  typing: {
    scout: "M22 84H78V96H22ZM28 87H34V90H28ZM40 87H46V90H40ZM52 87H58V90H52ZM64 87H72V90H64Z",
    rascal: "M62 90L84 68L92 76L70 98H62ZM66 92H68V94H66Z",
  },
  success: {
    scout: "M80 12L85 8L89 13L97 3L100 7L89 21Z",
    rascal: "M82 6H86V12H82ZM90 2H94V10H90ZM98 8H100V14H98ZM84 14H98V24H84Z",
  },
  sleep: {
    scout: "M82 4H94V8L87 15H94V19H82V15L89 8H82Z",
    rascal: "M82 4H94V8L87 15H94V19H82V15L89 8H82Z",
  },
  dizzy: {
    scout: "M40 4H46V10H40ZM60 4H66V10H60ZM80 10H86V16H80Z",
    rascal: "M40 4H46V10H40ZM60 4H66V10H60ZM80 10H86V16H80Z",
  },
};

const poseEyes: Record<ChatPetArtPose, keyof typeof eyes> = {
  rest: "open",
  sleep: "shut",
  typing: "open",
  working: "open",
  waiting: "shut",
  attention: "wide",
  success: "grin",
  failure: "sad",
  dizzy: "cross",
};

const accessories: Record<ChatPetAccessory, ChatPetLayer> = {
  heart: { d: "M18 68H23V71H26V68H31V74H28V77H21V74H18Z", fill: "#f0527a" },
  scarf: { d: "M16 74H84V81H72V95H62V81H16Z", fill: "#e5533d" },
  star: {
    d: "M46 14H54V22H64V28H58V36H52V31H48V36H42V28H36V22H46Z",
    fill: "#f5b72e",
  },
};

/**
 * Layers to fill in order. `look` shifts the eyes toward the pointer, -1 to 1.
 * The prop layer uses `currentColor` so it stays legible on any theme.
 */
export function chatPetLayers(input: {
  readonly kind: ChatPetKind;
  readonly color: keyof typeof scoutColors;
  readonly pose: ChatPetArtPose;
  readonly accessory: ChatPetAccessory | null;
  readonly look?: -1 | 0 | 1;
}): { readonly body: ChatPetLayer[]; readonly eyes: ChatPetLayer; readonly eyeShift: number } {
  const palette = scoutColors[input.color];
  // Scout's body is its icon outline without the eye subpaths.
  const scoutBody = scoutPath("classic").slice(0, scoutPath("classic").indexOf("M30 50V65"));
  const body: ChatPetLayer[] = [
    {
      d: input.kind === "scout" ? scoutBody : RASCAL_BODY,
      fill: palette.background,
      ...(input.color === "midnight" ? { stroke: palette.ink } : {}),
    },
  ];
  if (input.kind === "rascal") {
    body.push({ d: "M38 70H62V73H58V78H54V73H46V78H42V73H38Z", fill: palette.ink });
  }
  const prop = props[input.pose]?.[input.kind];
  if (prop) body.push({ d: prop, fill: "currentColor" });
  if (input.accessory) body.push(accessories[input.accessory]);
  return {
    body,
    eyes: { d: eyes[poseEyes[input.pose]], fill: palette.ink },
    eyeShift: (input.look ?? 0) * 3,
  };
}
