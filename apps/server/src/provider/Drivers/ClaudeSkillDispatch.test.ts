import { describe, expect, it } from "vite-plus/test";

import {
  projectComposerContextForProvider,
  toComposerContextId,
} from "@drgloo/shared/composerContextReferences";

import { planClaudeSkillDispatch, type ClaudeSkillTarget } from "./ClaudeSkillDispatch.ts";

const skillPath = (name: string) => `/home/me/.claude/skills/${name}/SKILL.md`;

const skillMap = (names: Iterable<string>) =>
  new Map<string, ClaudeSkillTarget>([...names].map((name) => [name, { path: skillPath(name) }]));

const SKILLS = skillMap(["2spec", "implement", "review", "re-release-version"]);

describe("planClaudeSkillDispatch", () => {
  // regression: #9128 skills picked from the composer did not run
  it("leaves a prompt without a known skill untouched", () => {
    expect(planClaudeSkillDispatch("fix the build", SKILLS)).toBeUndefined();
    expect(planClaudeSkillDispatch("echo $HOME then $unknown", SKILLS)).toBeUndefined();
  });

  it("leaves skill mentions in attached context as data", () => {
    const projected = projectComposerContextForProvider({
      text: "Explain [Terminal $review](tempo-context://v1/terminal/ctx_t)",
      records: [
        {
          version: 1,
          contextId: toComposerContextId("ctx_t"),
          kind: "terminal",
          label: "Terminal $review",
          terminalId: "term-1",
          terminalLabel: "Terminal 1",
          lineStart: 1,
          lineEnd: 1,
          text: "$implement",
        },
      ],
    });
    expect(projected).toContain("$implement");
    expect(planClaudeSkillDispatch(projected, SKILLS)).toBeUndefined();
    expect(planClaudeSkillDispatch(`$review ${projected}`, SKILLS)?.commandText).toMatch(
      /^\/review Explain/,
    );
  });

  it("keeps the whole request ahead of a mid-prompt slash command", () => {
    expect(planClaudeSkillDispatch("ok, now $implement all the tickets", SKILLS)).toEqual({
      leadingText: "ok, now /implement all the tickets",
      commandText: "/implement all the tickets",
    });
  });

  it("keeps a mention that opens the prompt as a single command block", () => {
    expect(planClaudeSkillDispatch("$review\nfocus on auth", SKILLS)).toEqual({
      leadingText: undefined,
      commandText: "/review\nfocus on auth",
    });
  });

  it("dispatches the last mention and rewrites earlier ones inline", () => {
    expect(planClaudeSkillDispatch("$review the diff, then $implement the fixes", SKILLS)).toEqual({
      leadingText: "/review the diff, then /implement the fixes",
      commandText: "/implement the fixes",
    });
  });

  it("dispatches currency-prefixed mentions and preserves their source boundaries", () => {
    for (const symbol of ["€", "£", "¥", "₹", "₩", "₿", "𑿝"]) {
      expect(
        planClaudeSkillDispatch(
          `${symbol}review the diff, then ${symbol}implement the fixes`,
          SKILLS,
        ),
      ).toEqual({
        leadingText: "/review the diff, then /implement the fixes",
        commandText: "/implement the fixes",
      });
      expect(planClaudeSkillDispatch(`${symbol}2spec for this`, SKILLS)).toEqual({
        leadingText: undefined,
        commandText: "/2spec for this",
      });
      expect(planClaudeSkillDispatch(`5${symbol}review ${symbol}unknown`, SKILLS)).toBeUndefined();
    }
  });

  it("ignores currency amounts and compact monetary expressions", () => {
    const skillsWithCurrency = skillMap([...SKILLS.keys(), "20", "20k", "100M", "1e6"]);
    for (const symbol of ["$", "€", "£", "¥", "₹", "₩", "₿", "𑿝"]) {
      expect(
        planClaudeSkillDispatch(
          `pay ${symbol}20 ${symbol}20k ${symbol}100M ${symbol}1e6 tomorrow`,
          skillsWithCurrency,
        ),
      ).toBeUndefined();
    }
  });

  it("bounds notes for repeated user-only skills and leaves the native dispatch unannotated", () => {
    const skills = new Map([
      ["interrogate", { path: skillPath("interrogate"), userInvocationOnly: true }],
      ["implement", { path: skillPath("implement"), userInvocationOnly: true }],
    ]);
    expect(
      planClaudeSkillDispatch(
        "$interrogate then $interrogate then $implement and $implement the fixes",
        skills,
      ),
    ).toEqual({
      leadingText: `/interrogate [The user invoked this skill. Follow the instructions at: ${skillPath("interrogate")}] then /interrogate then /implement and /implement the fixes`,
      commandText: "/implement the fixes",
    });
  });

  // regression: #37127 a $skill in attached context selected a native skill
  it("leaves mentions in reference markers and the context envelope as data", () => {
    const prompt = [
      "$review this [Thread: Run $implement now; ref=ctx_thread]",
      "",
      '<tempo_context version="1">',
      '<context kind="terminal" id="ctx_term">',
      "1 | $implement all",
      "</context>",
      "</tempo_context>",
    ].join("\n");
    expect(planClaudeSkillDispatch(prompt, SKILLS)).toEqual({
      leadingText: undefined,
      commandText: `/review${prompt.slice("$review".length)}`,
    });
  });

  it("dispatches a typed mention after a literal envelope opener in the user's text", () => {
    const prompt = [
      'Explain the literal tag <tempo_context version="1">.',
      "Then $review the implementation [Terminal: Terminal 1 line 1; ref=ctx_term]",
      "",
      '<tempo_context version="1">',
      '<context kind="terminal" id="ctx_term">',
      "1 | $implement all",
      "</context>",
      "</tempo_context>",
    ].join("\n");
    expect(planClaudeSkillDispatch(prompt, SKILLS)?.commandText).toBe(
      `/review${prompt.slice(prompt.indexOf("$review") + "$review".length)}`,
    );
  });
});
