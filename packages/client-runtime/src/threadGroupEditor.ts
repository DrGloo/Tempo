import {
  ProjectMonogramText,
  sameThreadGroup,
  type ProjectIconColor,
  type ProjectIconOverride,
  type ThreadGroup,
} from "@drgloo/contracts";
import { PROJECT_ICON_COLORS } from "@drgloo/shared/mobileTheme";
import { countProjectMonogramGraphemes, projectMonogram } from "@drgloo/shared/projectMonogram";
import * as Schema from "effect/Schema";
import emojiRegex from "emoji-regex";
import { msg } from "gt-i18n";
import { icons, type Icons } from "lucide";
import type { EnvironmentThreadShell } from "./state/models.ts";
import { threadGroupEditTargets, threadGroupIcons, threadGroupName } from "./state/threadGroups.ts";

export const groupIconColorLabels = {
  gray: msg("Gray", { $context: "colour name, project icon colour" }),
  red: msg("Red", { $context: "colour name, project icon colour" }),
  orange: msg("Orange", { $context: "colour name, project icon colour" }),
  amber: msg("Amber", { $context: "colour name, project icon colour" }),
  yellow: msg("Yellow", { $context: "colour name, project icon colour" }),
  lime: msg("Lime", { $context: "colour name, project icon colour" }),
  green: msg("Green", { $context: "colour name, project icon colour" }),
  emerald: msg("Emerald", { $context: "colour name, project icon colour" }),
  teal: msg("Teal", { $context: "colour name, project icon colour" }),
  cyan: msg("Cyan", { $context: "colour name, project icon colour" }),
  sky: msg("Sky", { $context: "colour name, project icon colour" }),
  blue: msg("Blue", { $context: "colour name, project icon colour" }),
  indigo: msg("Indigo", { $context: "colour name, project icon colour" }),
  violet: msg("Violet", { $context: "colour name, project icon colour" }),
  purple: msg("Purple", { $context: "colour name, project icon colour" }),
  fuchsia: msg("Fuchsia", { $context: "colour name, project icon colour" }),
  pink: msg("Pink", { $context: "colour name, project icon colour" }),
  rose: msg("Rose", { $context: "colour name, project icon colour" }),
} as const;

const isMonogram = Schema.is(ProjectMonogramText);
const iconsByName: Icons = icons;
const suggestions = [
  "folder-code",
  "bug",
  "git-pull-request",
  "git-branch",
  "terminal",
  "code-xml",
  "list-todo",
  "calendar",
  "kanban",
  "briefcase",
  "target",
  "flag",
  "star",
  "heart",
  "rocket",
  "sparkles",
  "zap",
  "bot",
  "database",
  "server",
  "globe",
  "cloud",
  "layers",
  "blocks",
  "message-square",
  "users",
  "mail",
  "book-open",
  "palette",
  "lightbulb",
];

let iconNames: string[] | undefined;

export function groupIconNames(query: string) {
  const filter = query.trim().toLowerCase().replaceAll(/\s+/g, "-");
  if (!filter) return suggestions;
  iconNames ??= Object.keys(icons).map((name) =>
    (name.match(/[A-Z][a-z]*|[0-9]+[a-z]*/g) ?? []).join("-").toLowerCase(),
  );
  const matches = iconNames.filter((name) => name.includes(filter));
  const exact = matches.indexOf(filter);
  if (exact > 0) {
    matches.splice(exact, 1);
    matches.unshift(filter);
  }
  return matches.slice(0, 60);
}

export function groupIconSvg(icon: Extract<ProjectIconOverride, { kind: "lucide" }>) {
  const key = icon.name
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");
  const nodes = iconsByName[key] ?? icons.FolderCode;
  const color = PROJECT_ICON_COLORS[icon.color];
  const body = nodes
    .map(([tag, attrs]) => {
      const attributes = Object.entries(attrs)
        .map(([name, value]) => `${name}="${value}"`)
        .join(" ");
      return `<${tag} ${attributes}/>`;
    })
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body.replaceAll("currentColor", color)}</svg>`;
}

interface Draft {
  id: string;
  originalName: string;
  originalIcon: ThreadGroup["icon"];
  name: string;
  mode: ProjectIconOverride["kind"];
  color: ProjectIconColor;
  iconName: string | undefined;
  emoji: string;
  letters: string;
}

export function groupDraft(group: ThreadGroup, threads: readonly EnvironmentThreadShell[]): Draft {
  const { id, name } = group;
  const icon = group.icon ?? threadGroupIcons(threads).get(id);
  return {
    id,
    originalName: name,
    originalIcon: icon,
    name,
    mode: icon?.kind ?? "lucide",
    color: icon && icon.kind !== "emoji" ? icon.color : "blue",
    iconName: icon?.kind === "lucide" ? icon.name : undefined,
    emoji: icon?.kind === "emoji" ? icon.emoji : "",
    letters: icon?.kind === "monogram" ? icon.text : projectMonogram(name),
  };
}

export function threadGroupEdits(draft: Draft, threads: readonly EnvironmentThreadShell[]) {
  const next = editedThreadGroup(draft);
  if (!next) return [];
  const keepIcon = sameThreadGroup(next, { ...next, icon: draft.originalIcon });
  return threadGroupEditTargets(threads, draft.id).flatMap((thread) => {
    const live = thread.group!;
    const name = next.name === draft.originalName ? live.name : next.name;
    const group = { ...(keepIcon ? live : next), name };
    return sameThreadGroup(live, group) ? [] : [{ thread, group }];
  });
}

export function editedThreadGroup(draft: Draft): ThreadGroup | null {
  const name = threadGroupName(draft.name);
  if (!name) return null;
  const { id, mode: kind, color, originalIcon } = draft;
  if (kind === "lucide") {
    return draft.iconName
      ? { id, name, icon: { kind, name: draft.iconName, color } }
      : { id, name };
  }
  if (kind === "emoji") {
    const emoji = draft.emoji.trim();
    if (originalIcon?.kind === kind && originalIcon.emoji === emoji)
      return { id, name, icon: originalIcon };
    return emoji.length <= 32 && emojiRegex().exec(emoji)?.[0] === emoji
      ? { id, name, icon: { kind, emoji } }
      : null;
  }
  if (originalIcon?.kind === kind && originalIcon.text === draft.letters)
    return { id, name, icon: { ...originalIcon, color } };
  const text = draft.letters.normalize("NFKC").trim().toUpperCase();
  return isMonogram(text) && countProjectMonogramGraphemes(text) <= 2
    ? { id, name, icon: { kind, text, color } }
    : null;
}
