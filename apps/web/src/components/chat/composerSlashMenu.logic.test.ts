import { ProviderDriverKind } from "@drgloo/contracts/providerInstance";
import { describe, expect, it } from "vite-plus/test";

import { m } from "~/i18n/messages";
import type { ComposerCommandItem } from "./ComposerCommandMenu";
import { nextComposerMenuIndex, resolveComposerMenuActiveItemId } from "./composerMenuHighlight";
import {
  EMPTY_SLASH_SKILL_USAGE,
  organizeSlashMenuItems,
  recordSlashSkillUsage,
  SLASH_MENU_BACK_ID,
  type SlashMenuGroup,
  type SlashSkillUsage,
} from "./composerSlashMenu.logic";

const NOW = Date.UTC(2026, 11, 25);
const DAY_MS = 24 * 3600 * 1000;

const skill = (name: string): ComposerCommandItem => ({
  id: `skill:claudeAgent:${name}`,
  type: "skill",
  provider: ProviderDriverKind.make("claudeAgent"),
  skill: { name, enabled: true, path: `/skills/${name}/SKILL.md` },
  label: `/skill:${name}`,
  description: "",
});

const command = (name: string): ComposerCommandItem => ({
  id: `provider-slash-command:claudeAgent:${name}`,
  type: "provider-slash-command",
  provider: ProviderDriverKind.make("claudeAgent"),
  command: { name },
  label: `/${name}`,
  description: "",
});

const labels = (groups: ReadonlyArray<SlashMenuGroup>) =>
  groups.flatMap(({ items }) => items.map((item) => item.label));

const SEED_USAGE: SlashSkillUsage = {
  "design-review": { count: 5, lastUsedAt: NOW - DAY_MS },
  ship: { count: 4, lastUsedAt: NOW - DAY_MS },
  "release-notes": { count: 3, lastUsedAt: NOW - DAY_MS },
  "fix-tests": { count: 2, lastUsedAt: NOW - DAY_MS },
  commit: { count: 1, lastUsedAt: NOW - DAY_MS },
};

const SKILLS = [
  "plugin:docx",
  "apex",
  "commit",
  "release-notes",
  "fix-tests",
  "design-review",
  "ship",
];
const ITEMS = [command("goal"), command("compact"), ...SKILLS.map(skill)];

describe("organizeSlashMenuItems", () => {
  it("shows top used skills first, then common commands, with section drill-downs", () => {
    expect(labels(organizeSlashMenuItems(m, ITEMS, SEED_USAGE, null, NOW))).toEqual([
      "/skill:design-review",
      "/skill:ship",
      "/skill:release-notes",
      "/skill:fix-tests",
      "All skills",
      "/compact",
      "All commands",
    ]);
  });

  it("lists all skills with plugin skills last when expanded", () => {
    const all = labels(organizeSlashMenuItems(m, ITEMS, SEED_USAGE, "skills", NOW));
    expect(all[0]).toBe("All skills");
    expect(all).toHaveLength(8);
    expect(all.slice(-2)).toEqual(["/skill:apex", "/skill:plugin:docx"]);
  });

  it("lists all commands without skills when expanded", () => {
    expect(labels(organizeSlashMenuItems(m, ITEMS, SEED_USAGE, "commands", NOW))).toEqual([
      "All commands",
      "/goal",
      "/compact",
    ]);
  });

  it("only treats native commands backed by skills as skills", () => {
    const items = [
      command("goal"),
      command("ship"),
      { ...command("design-review"), skillName: "design-review" },
    ];
    expect(labels(organizeSlashMenuItems(m, items, SEED_USAGE, null, NOW))).toEqual([
      "/design-review",
      "All commands",
    ]);
    expect(labels(organizeSlashMenuItems(m, items, SEED_USAGE, "commands", NOW))).toEqual([
      "All commands",
      "/goal",
      "/ship",
    ]);
  });

  it("promotes a recently used skill ahead of an older favorite", () => {
    let usage = SEED_USAGE;
    const later = NOW + 30 * DAY_MS;
    for (let i = 0; i < 2; i++) usage = recordSlashSkillUsage(usage, "apex", later);
    expect(labels(organizeSlashMenuItems(m, ITEMS, usage, null, later))[0]).toBe("/skill:apex");
  });

  it("deduplicates commands exposed by both Tempo and a provider", () => {
    const items = [command("model"), command("model"), command("goal")];
    expect(labels(organizeSlashMenuItems(m, items, EMPTY_SLASH_SKILL_USAGE, null, NOW))).toEqual([
      "/model",
      "All commands",
    ]);
  });

  it("omits section rows when nothing is hidden", () => {
    expect(
      labels(organizeSlashMenuItems(m, [skill("ship")], EMPTY_SLASH_SKILL_USAGE, null, NOW)),
    ).toEqual(["/skill:ship"]);
  });

  const search = (items: ComposerCommandItem[], query: string) =>
    organizeSlashMenuItems(m, items, SEED_USAGE, null, NOW, query);

  it("keeps skills and commands separated while filtering, up to four each", () => {
    const items = [
      ...["set", "show", "sign", "size", "sync"].map(command),
      ...["s-a", "s-b", "ship", "s-c", "s-d"].map(skill),
    ];
    const groups = search(items, "s");
    expect(groups.map(({ title }) => title)).toEqual(["Skills", "Commands"]);
    expect(labels(groups)).toEqual([
      "/skill:ship",
      "/skill:s-a",
      "/skill:s-b",
      "/skill:s-c",
      "All matching skills",
      "/set",
      "/show",
      "/sign",
      "/size",
      "All matching commands",
    ]);
  });

  it("drops description-only matches whenever at least one name matches", () => {
    const items = [command("model"), command("btw"), skill("ship")];
    expect(labels(search(items, "mo"))).toEqual(["/model"]);
    expect(labels(search(items, "side"))).toEqual(["/skill:ship", "/model", "/btw"]);
  });

  it("keeps exact commands ahead of namespaced skills and honors explicit skill searches", () => {
    const model = {
      id: "slash:model",
      type: "slash-command",
      command: "model",
      label: "/model",
      description: "",
    } as const;
    expect(labels(search([model, skill("plugin:model")], "model"))[0]).toBe("/model");
    const skills = [skill("skill-review"), skill("ship")];
    for (const query of ["skill", "skill:"]) expect(labels(search(skills, query))).toHaveLength(2);
    expect(labels(search(skills, "skill:ship"))).toEqual(["/skill:ship"]);
  });

  it("promotes an exact name match within and across groups", () => {
    const items = [command("doctor"), skill("doctor-who"), skill("plugin:docx")];
    expect(labels(search(items, "doctor"))[0]).toBe("/doctor");
    expect(labels(search(items, "docx"))[0]).toBe("/skill:plugin:docx");
  });
});

describe("composer menu highlight selection", () => {
  const items = [{ id: SLASH_MENU_BACK_ID }, { id: "a" }, { id: "b" }];
  const resolve = (selectsFirst: boolean, highlightedItemId: string | null = null) =>
    resolveComposerMenuActiveItemId({
      items,
      highlightedItemId,
      currentSearchKey: "key",
      highlightedSearchKey: "key",
      selectsFirst,
    });

  it("starts with no active item when selectsFirst is false", () => {
    expect(resolve(false)).toBeNull();
    expect(resolve(false, "b")).toBe("b");
    expect(resolve(true)).toBe(SLASH_MENU_BACK_ID);
  });

  it("skips the back row on initial ArrowDown and wraps around", () => {
    expect(nextComposerMenuIndex(items, null, "ArrowDown")).toBe(1);
    expect(nextComposerMenuIndex(items.slice(1), null, "ArrowDown")).toBe(0);
    expect(nextComposerMenuIndex(items, null, "ArrowUp")).toBe(2);
    expect(nextComposerMenuIndex(items, "b", "ArrowDown")).toBe(0);
  });
});
