import * as Schema from "effect/Schema";
import { msg } from "gt-react";

import type { MessageResolver } from "~/i18n/messages";
import type { ComposerCommandItem } from "./ComposerCommandMenu";

/** Usage count and last-used timestamp, keyed by skill name. */
export const SlashSkillUsageSchema = Schema.Record(
  Schema.String,
  Schema.Struct({ count: Schema.Number, lastUsedAt: Schema.Number }),
);
export type SlashSkillUsage = typeof SlashSkillUsageSchema.Type;

export const EMPTY_SLASH_SKILL_USAGE: SlashSkillUsage = {};

export type SlashMenuSection = "skills" | "commands";

export const SLASH_MENU_BACK_ID = "menu:back";
const TOP_SECTION_LIMIT = 4;
const TOP_COMMAND_NAMES = new Set(["model", "clear", "compact", "usage"]);
const WEEK_MS = 7 * 24 * 3600 * 1000;

export function recordSlashSkillUsage(
  usage: SlashSkillUsage,
  name: string,
  now: number,
): SlashSkillUsage {
  return {
    ...usage,
    [name]: { count: (usage[name]?.count ?? 0) + 1, lastUsedAt: now },
  };
}

function decayedSkillScore(usage: SlashSkillUsage, name: string, now: number): number {
  const entry = usage[name];
  if (!entry) return 0;
  return entry.count * Math.max(0.5 ** ((now - entry.lastUsedAt) / WEEK_MS), 0.1);
}

function slashItemName(item: ComposerCommandItem): string {
  if (item.type === "skill") return item.skill.name;
  if (item.type === "provider-slash-command") return item.skillName ?? item.command.name;
  return item.type === "slash-command" ? item.command : "";
}

function sectionRow(
  section: SlashMenuSection | null,
  id: string,
  label: string,
): ComposerCommandItem {
  return { id, type: "menu-section", section, label, description: "" };
}

export interface SlashMenuGroup {
  readonly title: string | null;
  readonly items: ReadonlyArray<ComposerCommandItem>;
}

/** -1: exact built-in, 0: exact name match, 1: prefix match, 2: substring match, 3: matched only via description. */
function nameMatchRank(item: ComposerCommandItem, query: string): number {
  const name = slashItemName(item).toLowerCase().normalize("NFC");
  if (item.type === "skill") {
    if (query === "skill") return 0;
    if (query.startsWith("skill:")) query = query.slice("skill:".length);
  }
  const shortName = name.slice(name.lastIndexOf(":") + 1);
  if (name === query && item.type === "slash-command") return -1;
  if (name === query || shortName === query) return 0;
  if (name.startsWith(query) || shortName.startsWith(query)) return 1;
  return name.includes(query) ? 2 : 3;
}

/**
 * Organizes `/` menu results skills-first: top used skills, then common commands,
 * with drill-down rows for the rest. `found` arrives ranked by search relevance.
 */
export function organizeSlashMenuItems(
  m: MessageResolver,
  found: ReadonlyArray<ComposerCommandItem>,
  usage: SlashSkillUsage,
  section: SlashMenuSection | null,
  now: number,
  query = "",
): SlashMenuGroup[] {
  // Descriptions are shown only on hover/highlight, so hide description-only matches when names match.
  query = query.normalize("NFC");
  const nameMatches = found.filter((item) => nameMatchRank(item, query) < 3);
  const items = nameMatches.length > 0 ? nameMatches : found;
  const isSkillItem = (item: ComposerCommandItem) =>
    item.type === "skill" ||
    (item.type === "provider-slash-command" && item.skillName !== undefined);
  // Plugin-provided skills are namespaced with a colon (e.g. "plugin:skill").
  const isPluginSkill = (item: ComposerCommandItem) => Number(slashItemName(item).includes(":"));
  const compareByNameRank = (a: ComposerCommandItem, b: ComposerCommandItem) =>
    nameMatchRank(a, query) - nameMatchRank(b, query);

  const skills = items.filter(isSkillItem).toSorted((a, b) => {
    if (query && (compareByNameRank(a, b) !== 0 || nameMatchRank(a, query) >= 2)) {
      return compareByNameRank(a, b);
    }
    return (
      decayedSkillScore(usage, slashItemName(b), now) -
        decayedSkillScore(usage, slashItemName(a), now) ||
      isPluginSkill(a) - isPluginSkill(b) ||
      slashItemName(a).localeCompare(slashItemName(b))
    );
  });

  // Deduplicate commands that both Tempo and a provider expose (e.g. /model): first entry wins.
  const seenCommandNames = new Set<string>();
  const commands = items
    .filter((item) => {
      if (isSkillItem(item) || seenCommandNames.has(slashItemName(item))) return false;
      seenCommandNames.add(slashItemName(item));
      return true;
    })
    .toSorted(query ? compareByNameRank : () => 0);

  const allSkillsLabel = m(query ? msg("All matching skills") : msg("All skills"));
  const allCommandsLabel = m(query ? msg("All matching commands") : msg("All commands"));
  if (section === "skills" && skills.length > 0) {
    return [
      { title: null, items: [sectionRow(null, SLASH_MENU_BACK_ID, allSkillsLabel), ...skills] },
    ];
  }
  if (section === "commands" && commands.length > 0) {
    return [
      { title: null, items: [sectionRow(null, SLASH_MENU_BACK_ID, allCommandsLabel), ...commands] },
    ];
  }

  const topCommands = query
    ? commands.slice(0, TOP_SECTION_LIMIT)
    : commands.filter((item) => TOP_COMMAND_NAMES.has(slashItemName(item)));
  const groups: SlashMenuGroup[] = [
    {
      title: m(msg("Skills")),
      items: [
        ...skills.slice(0, TOP_SECTION_LIMIT),
        ...(skills.length > TOP_SECTION_LIMIT
          ? [sectionRow("skills", "menu:skills", allSkillsLabel)]
          : []),
      ],
    },
    {
      title: m(msg("Commands")),
      items: [
        ...topCommands,
        ...(commands.length > topCommands.length
          ? [sectionRow("commands", "menu:commands", allCommandsLabel)]
          : []),
      ],
    },
  ];
  // Enter picks the first row when filtering, so promote Commands when a command matches better.
  const [topSkill, topCommand] = [skills[0], commands[0]];
  if (
    query &&
    topSkill &&
    topCommand &&
    (compareByNameRank(topCommand, topSkill) < 0 ||
      slashItemName(topCommand).toLowerCase().normalize("NFC") === query)
  ) {
    groups.reverse();
  }
  return groups.filter((group) => group.items.length > 0);
}
