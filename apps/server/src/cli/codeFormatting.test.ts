// @effect-diagnostics anyUnknownInErrorContext:off - Effect CLI typing erases R/E through Command.run.
import {
  ProviderDriverKind,
  ProviderInstanceId,
  ThreadId,
  TrimmedNonEmptyString,
  type ServerProvider,
} from "@drgloo/contracts";
// @effect-diagnostics-next-line nodeBuiltinImport:off
import * as NodeStream from "node:stream";

import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";

import {
  completeCodeInput,
  formatAgentsList,
  formatCodeHelp,
  formatProvidersList,
  makeAnsiPalette,
  parseCodeSlashCommand,
  pickDefaultModelSelection,
  resolveProviderModelSelection,
  sortProvidersForPicker,
} from "./codeFormatting.ts";
import { computePickerWindow, filterPickerItems, interactiveSelect } from "./codePicker.ts";
import {
  StreamingMarkdownRenderer,
  formatTurnFooter,
  renderHeaderCard,
  renderMarkdownBlock,
} from "./codeRender.ts";
import { visibleLength } from "./tui/screen.ts";

function makeModel(slug: string, name: string): ServerProvider["models"][number] {
  return {
    slug,
    name,
    isCustom: false,
    capabilities: {},
  };
}

function makeProvider(
  overrides: Omit<Partial<ServerProvider>, "instanceId" | "driver" | "models"> & {
    readonly instanceId: string;
    readonly driver: string;
    readonly models: ReadonlyArray<ServerProvider["models"][number]>;
  },
): ServerProvider {
  return {
    instanceId: ProviderInstanceId.make(overrides.instanceId),
    driver: ProviderDriverKind.make(overrides.driver),
    displayName: overrides.displayName ?? TrimmedNonEmptyString.make(overrides.instanceId),
    enabled: overrides.enabled ?? true,
    installed: overrides.installed ?? true,
    version: null,
    status: overrides.status ?? "ready",
    auth: { status: "authenticated" },
    checkedAt: "2026-01-01T00:00:00.000Z" as ServerProvider["checkedAt"],
    models: overrides.models,
    slashCommands: [],
    skills: [],
  };
}

const sampleProviders: ReadonlyArray<ServerProvider> = [
  makeProvider({
    instanceId: "claudeAgent",
    driver: "claudeAgent",
    displayName: TrimmedNonEmptyString.make("Claude Code"),
    status: "ready",
    models: [
      makeModel("claude-sonnet-4-5", "Claude Sonnet 4.5"),
      makeModel("claude-opus-4-1", "Claude Opus 4.1"),
    ],
  }),
  makeProvider({
    instanceId: "codex",
    driver: "codex",
    displayName: TrimmedNonEmptyString.make("Codex"),
    status: "ready",
    models: [makeModel("gpt-5.4", "GPT-5.4"), makeModel("gpt-5.4-mini", "GPT-5.4 Mini")],
  }),
  makeProvider({
    instanceId: "disabledProvider",
    driver: "cursor",
    displayName: TrimmedNonEmptyString.make("Cursor"),
    enabled: false,
    status: "disabled",
    models: [makeModel("cursor-fast", "Cursor Fast")],
  }),
];

const plain = makeAnsiPalette(false);

describe("parseCodeSlashCommand", () => {
  it("returns undefined for regular prompts", () => {
    expect(parseCodeSlashCommand("Fix the failing tests")).toBeUndefined();
    expect(parseCodeSlashCommand("  explain src/index.ts")).toBeUndefined();
  });

  it("parses core slash commands and aliases", () => {
    expect(parseCodeSlashCommand("/help")).toEqual({ type: "help" });
    expect(parseCodeSlashCommand("/?")).toEqual({ type: "help" });
    expect(parseCodeSlashCommand("/providers")).toEqual({ type: "providers" });
    expect(parseCodeSlashCommand("/models")).toEqual({ type: "providers" });
    expect(parseCodeSlashCommand("/model")).toEqual({ type: "model", query: undefined });
    expect(parseCodeSlashCommand("/model codex/gpt-5.4")).toEqual({
      type: "model",
      query: "codex/gpt-5.4",
    });
    expect(parseCodeSlashCommand("/agents")).toEqual({ type: "agents" });
    expect(parseCodeSlashCommand("/subagents")).toEqual({ type: "agents" });
    expect(parseCodeSlashCommand("/switch 1")).toEqual({ type: "switch", target: "1" });
    expect(parseCodeSlashCommand("/switch parent")).toEqual({ type: "switch", target: "parent" });
    expect(parseCodeSlashCommand("/threads")).toEqual({ type: "threads" });
    expect(parseCodeSlashCommand("/new")).toEqual({ type: "new", title: undefined });
    expect(parseCodeSlashCommand("/new Refactor auth")).toEqual({
      type: "new",
      title: "Refactor auth",
    });
    expect(parseCodeSlashCommand("/stop")).toEqual({ type: "stop" });
    expect(parseCodeSlashCommand("/status")).toEqual({ type: "status" });
    expect(parseCodeSlashCommand("/exit")).toEqual({ type: "exit" });
    expect(parseCodeSlashCommand("/quit")).toEqual({ type: "exit" });
  });

  it("parses /delegate with and without --worktree", () => {
    expect(parseCodeSlashCommand("/delegate codex/gpt-5.4 Review the auth changes")).toEqual({
      type: "delegate",
      target: "codex/gpt-5.4",
      task: "Review the auth changes",
      worktree: undefined,
    });
    expect(
      parseCodeSlashCommand("/delegate --worktree main claudeAgent Write unit tests for CLI"),
    ).toEqual({
      type: "delegate",
      target: "claudeAgent",
      task: "Write unit tests for CLI",
      worktree: "main",
    });
    expect(parseCodeSlashCommand("/delegate -w dev codex Fix lint")).toEqual({
      type: "delegate",
      target: "codex",
      task: "Fix lint",
      worktree: "dev",
    });
    expect(parseCodeSlashCommand("/delegate codex")).toMatchObject({ type: "error" });
    expect(parseCodeSlashCommand("/delegate")).toMatchObject({ type: "error" });
  });

  it("validates /mode values", () => {
    expect(parseCodeSlashCommand("/mode")).toEqual({ type: "mode", mode: undefined });
    expect(parseCodeSlashCommand("/mode full-access")).toEqual({
      type: "mode",
      mode: "full-access",
    });
    expect(parseCodeSlashCommand("/mode invalid-mode")).toMatchObject({ type: "error" });
  });

  it("parses /fanout, /wait, /diff, /resume, and /clear", () => {
    expect(parseCodeSlashCommand("/fanout codex,claudeAgent Review the auth changes")).toEqual({
      type: "fanout",
      targets: ["codex", "claudeAgent"],
      task: "Review the auth changes",
      worktree: undefined,
    });
    expect(
      parseCodeSlashCommand("/orchestrate --worktree main codex,claudeAgent Add tests"),
    ).toEqual({
      type: "fanout",
      targets: ["codex", "claudeAgent"],
      task: "Add tests",
      worktree: "main",
    });
    expect(parseCodeSlashCommand("/wait")).toEqual({ type: "wait" });
    expect(parseCodeSlashCommand("/diff")).toEqual({ type: "diff" });
    expect(parseCodeSlashCommand("/resume 2")).toEqual({ type: "resume", target: "2" });
    expect(parseCodeSlashCommand("/clear")).toEqual({ type: "clear" });
  });

  it("reports unknown slash commands", () => {
    expect(parseCodeSlashCommand("/foobar")).toEqual({ type: "unknown", name: "foobar" });
  });
});

describe("completeCodeInput", () => {
  it("completes slash commands, models, modes, and fanout lists", () => {
    const [cmds] = completeCodeInput("/fa", sampleProviders);
    expect(cmds).toEqual(["/fanout"]);

    const [models] = completeCodeInput("/model codex/", sampleProviders);
    expect(models).toEqual(["codex/gpt-5.4", "codex/gpt-5.4-mini"]);

    const [modes] = completeCodeInput("/mode full", sampleProviders);
    expect(modes).toEqual(["full-access"]);

    const [fanout] = completeCodeInput("/fanout codex,cl", sampleProviders);
    expect(fanout).toEqual(["codex,claudeAgent"]);
  });
});

describe("codeRender", () => {
  it("renders a framed header card with project, model, branch, and hints", () => {
    const card = renderHeaderCard(
      {
        projectTitle: "Tempo",
        workspaceRoot: "/Users/rai/Documents/GitHub/Tempo",
        provider: "claudeAgent",
        model: "claude-opus-5-5",
        runtimeMode: "auto-accept-edits",
        threadId: "a3c9652b-1111-2222-3333-444444444444",
        serverOrigin: "http://127.0.0.1:57416",
        autoStarted: true,
        branch: "feat/tempo-code-cli",
        providerCount: 2,
        columns: 84,
      },
      plain,
    );
    expect(card).toContain("◆ Tempo Code");
    expect(card).toContain("2 providers");
    expect(card).toContain("claudeAgent/claude-opus-5-5");
    expect(card).toContain("feat/tempo-code-cli");
    expect(card).toContain("/fanout");
  });

  it("renders streaming markdown headings, bullets, inline code, and fenced code blocks", () => {
    const out: Array<string> = [];
    const renderer = new StreamingMarkdownRenderer(plain, (chunk) => out.push(chunk));
    renderer.push("# Title\n\n- **Bold** item with `code`\n```ts\nconst x = 1;\n```\n");
    renderer.finish();
    const joined = out.join("");
    expect(joined).toContain("Title");
    expect(joined).toContain("• Bold item with code");
    expect(joined).toContain("┌─ ts");
    expect(joined).toContain("│ const x = 1;");
    expect(joined).toContain("└─");

    expect(renderMarkdownBlock("> Quoted note", plain)).toContain("▎ Quoted note");

    const singleLineOut: Array<string> = [];
    const singleLine = new StreamingMarkdownRenderer(plain, (chunk) => singleLineOut.push(chunk));
    singleLine.push("Hi there!");
    expect(singleLine.wroteAnything).toBe(true);
    singleLine.finish();
    expect(singleLineOut.join("")).toBe("Hi there!\n");
  });

  it("formats turn summary footer with duration, tools, edits, and active agents", () => {
    const footer = formatTurnFooter(
      {
        provider: "codex",
        model: "gpt-5.4",
        durationMs: 4200,
        toolCount: 3,
        fileEditCount: 1,
        activeDelegatedCount: 2,
      },
      plain,
    );
    expect(footer).toContain("codex/gpt-5.4");
    expect(footer).toContain("4.2s");
    expect(footer).toContain("3 tools");
    expect(footer).toContain("1 edit");
    expect(footer).toContain("2 delegated agents running");
  });
});

describe("untrusted text and picker lifecycle", () => {
  it("strips escapes from streamed markdown and the header card", () => {
    expect(renderMarkdownBlock("a\x1b[2Jb\r\n```\r\n\x1b]0;x\x07c\r\n```\r\n", plain)).not.toMatch(
      /\x1b|\r/,
    );
    const card = renderHeaderCard(
      {
        projectTitle: "漢字😀\nproject\x1b[2J",
        workspaceRoot: "/tmp",
        provider: "codex",
        model: "m",
        runtimeMode: "auto",
        threadId: "t",
        serverOrigin: "http://localhost",
        autoStarted: false,
        branch: null,
        providerCount: 1,
        columns: 30,
      },
      plain,
    );
    expect(card).not.toContain("\x1b[2J");
    for (const line of card.split("\n")) expect(visibleLength(line)).toBeLessThanOrEqual(30);
  });

  it.effect("restores raw mode when the picker is interrupted", () =>
    Effect.gen(function* () {
      const rawModes: Array<boolean> = [];
      const input = Object.assign(new NodeStream.PassThrough(), {
        isTTY: true,
        isRaw: false,
        setRawMode: (mode: boolean) => rawModes.push(mode),
      });
      const output = Object.assign(new NodeStream.PassThrough(), {
        isTTY: true,
        rows: 8,
        columns: 40,
      });
      const fiber = yield* interactiveSelect({
        title: "Pick",
        items: [{ value: 1, label: "one" }],
        ansi: plain,
        input: input as unknown as NodeJS.ReadStream,
        output: output as unknown as NodeJS.WriteStream,
      }).pipe(Effect.forkChild({ startImmediately: true }));
      yield* Fiber.interrupt(fiber);
      expect(rawModes).toEqual([true, false]);
      expect(input.listenerCount("keypress")).toBe(0);
    }),
  );
});

describe("resolveProviderModelSelection", () => {
  it("resolves explicit provider/model queries", () => {
    const res = resolveProviderModelSelection(sampleProviders, "codex/gpt-5.4-mini");
    expect(res).toEqual({
      providerInstanceId: "codex",
      providerLabel: "Codex",
      model: "gpt-5.4-mini",
      modelName: "GPT-5.4 Mini",
    });
  });

  it("resolves provider-only queries to the provider's first model", () => {
    const res = resolveProviderModelSelection(sampleProviders, "codex");
    expect(res).toEqual({
      providerInstanceId: "codex",
      providerLabel: "Codex",
      model: "gpt-5.4",
      modelName: "GPT-5.4",
    });
  });

  it("resolves fuzzy model queries across ready providers", () => {
    const res = resolveProviderModelSelection(sampleProviders, "opus");
    expect(res).toEqual({
      providerInstanceId: "claudeAgent",
      providerLabel: "Claude Code",
      model: "claude-opus-4-1",
      modelName: "Claude Opus 4.1",
    });
  });

  it("rejects empty provider or model tokens", () => {
    for (const query of ["/gpt", "codex/", "/", " / "]) {
      expect(resolveProviderModelSelection(sampleProviders, query)).toHaveProperty("error");
    }
  });

  it("prefers exact providers and accepts model slugs containing a slash", () => {
    const providers = [
      makeProvider({
        instanceId: "open_work",
        driver: "opencode",
        models: [makeModel("anthropic/claude-x", "Claude X")],
      }),
      makeProvider({ instanceId: "open", driver: "acp", models: [makeModel("m1", "M1")] }),
    ];
    expect(resolveProviderModelSelection(providers, "open/m1")).toMatchObject({
      providerInstanceId: "open",
    });
    for (const query of ["anthropic/claude-x", "open_work/anthropic/claude-x"]) {
      expect(resolveProviderModelSelection(providers, query)).toMatchObject({
        providerInstanceId: "open_work",
        model: "anthropic/claude-x",
      });
    }
  });

  it("ignores disabled providers", () => {
    const res = resolveProviderModelSelection(sampleProviders, "cursor-fast");
    expect("error" in res).toBe(true);
  });
});

describe("pickDefaultModelSelection", () => {
  it("picks the first ready provider by default", () => {
    expect(pickDefaultModelSelection(sampleProviders)).toEqual({
      instanceId: "claudeAgent",
      model: "claude-sonnet-4-5",
    });
  });

  it("honors explicit provider and model flags", () => {
    expect(
      pickDefaultModelSelection(sampleProviders, { provider: "codex", model: "gpt-5.4-mini" }),
    ).toEqual({
      instanceId: "codex",
      model: "gpt-5.4-mini",
    });
  });
});

describe("formatters", () => {
  it("formats provider list including disabled providers and highlights active selection", () => {
    const text = formatProvidersList(
      sampleProviders,
      { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5.4" },
      plain,
    );
    expect(text).toContain("Claude Code (claudeAgent)");
    expect(text).toContain("Codex (codex): ready [active]");
    expect(text).toContain("▸ gpt-5.4");
    expect(text).toContain("Cursor (disabledProvider): disabled");
  });

  it("sorts providers ready-first and supports scrollable picker windowing & filtering", () => {
    const sorted = sortProvidersForPicker([...sampleProviders].reverse());
    expect(sorted[0]?.status).toBe("ready");
    expect(sorted[sorted.length - 1]?.instanceId).toBe("disabledProvider");

    expect(computePickerWindow(20, 10, 8)).toEqual({
      start: 6,
      end: 14,
      above: 6,
      below: 6,
    });
    expect(computePickerWindow(5, 2, 8)).toEqual({
      start: 0,
      end: 5,
      above: 0,
      below: 0,
    });

    const items = [
      { value: "claude", label: "Claude Code", detail: "(claudeAgent)" },
      { value: "cursor", label: "Cursor", detail: "(cursor)" },
      { value: "codex", label: "Codex", detail: "(codex)" },
    ];
    expect(filterPickerItems(items, "cur").map((i) => i.value)).toEqual(["cursor"]);
  });

  it("formats agent list with active marker", () => {
    const rootId = ThreadId.make("11111111-1111-1111-1111-111111111111");
    const childId = ThreadId.make("22222222-2222-2222-2222-222222222222");
    const text = formatAgentsList(
      [
        {
          threadId: rootId,
          role: "root",
          title: "Main task",
          provider: "claudeAgent",
          model: "claude-sonnet-4-5",
          status: "idle",
          branch: "main",
        },
        {
          threadId: childId,
          role: "delegated",
          title: "Review PR",
          provider: "codex",
          model: "gpt-5.4",
          status: "running",
          branch: "review-branch",
        },
      ],
      childId,
      plain,
    );
    expect(text).toContain("[0] claudeAgent/claude-sonnet-4-5");
    expect(text).toContain("▸ [1] codex/gpt-5.4 running [review-branch]");
  });

  it("formats help text with multi-provider commands", () => {
    const help = formatCodeHelp(plain);
    expect(help).toContain("/providers");
    expect(help).toContain("/delegate");
    expect(help).toContain("/agents");
    expect(help).toContain("/switch");
  });
});
