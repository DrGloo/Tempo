// @effect-diagnostics anyUnknownInErrorContext:off - Effect CLI / Layer.build typing erases R/E through Command.run and test routers.
// @effect-diagnostics nodeBuiltinImport:off
import * as NodePath from "node:path";

import {
  GitRefName,
  ORCHESTRATION_V2_WS_METHODS,
  ProjectId,
  RuntimeMode,
  ThreadId,
  TrimmedNonEmptyString,
  type ModelSelection,
  type ServerProvider,
} from "@drgloo/contracts";
import * as HostProcess from "@drgloo/shared/HostProcess";
import * as Config from "effect/Config";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import { Argument, Command, Flag } from "effect/cli";

import { expandHomePath } from "../os-jank.ts";
import * as ProcessRunner from "../processRunner.ts";
import { baseDirFlag } from "./config.ts";
import {
  CodeServerConnectionError,
  CodeServerStartupError,
  type CodeServerConnection,
  withCodeServerConnection,
} from "./codeClient.ts";
import { makeAnsiPalette, pickDefaultModelSelection } from "./codeFormatting.ts";
import { runCodeRepl } from "./codeRepl.ts";
import {
  callMcpTool,
  CodeCliError,
  createThread,
  detectGitBranch,
  fetchProviders,
  loadThread,
  newCommandId,
  resolveWithAutoEnable,
  threadStateFromProjection,
  type CodeThreadState,
} from "./codeSession.ts";
import { runCodeTui } from "./tui/app.ts";
import { sanitizeSingleLine, sanitizeTerminalText } from "./tui/screen.ts";
import { TUI_THEME_IDS, type TuiThemeId } from "./tui/themes.ts";

const decodeRuntimeMode = Schema.decodeUnknownEffect(RuntimeMode);

const ProjectListResult = Schema.Struct({
  projects: Schema.Array(
    Schema.Struct({ id: ProjectId, title: Schema.String, workspaceRoot: Schema.String }),
  ),
  nextCursor: Schema.NullOr(Schema.Int),
});

const ProjectCreateResult = Schema.Struct({
  id: ProjectId,
  title: Schema.String,
  workspaceRoot: Schema.String,
});

const isExpectedCodeError = Schema.is(
  Schema.Union([CodeCliError, CodeServerStartupError, CodeServerConnectionError]),
);

const reportCodeErrors = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  effect.pipe(
    Effect.tapError((error) =>
      isExpectedCodeError(error) ? Console.error(sanitizeTerminalText(error.message)) : Effect.void,
    ),
  );

const resolveOrCreateProject = Effect.fn("cli.code.resolveOrCreateProject")(function* (
  connection: CodeServerConnection,
  targetPath: string,
) {
  const projects: Array<{ id: ProjectId; title: string; workspaceRoot: string }> = [];
  let cursor: number | null = 0;
  while (cursor !== null) {
    const page: typeof ProjectListResult.Type = yield* callMcpTool(
      connection,
      "tempo_project_list",
      { cursor, limit: 100 },
      ProjectListResult,
    );
    projects.push(...page.projects);
    cursor = page.nextCursor;
  }

  const byId = projects.find((project) => project.id === targetPath);
  if (byId !== undefined) return byId;

  const path = yield* Path.Path;
  const fs = yield* FileSystem.FileSystem;
  const cwd = yield* HostProcess.WorkingDirectory;
  const expanded = yield* expandHomePath(targetPath);
  const resolved = path.resolve(cwd, expanded);
  const canonical = yield* fs.realPath(resolved).pipe(Effect.orElseSucceed(() => resolved));

  const contains = (root: string, candidate: string) => {
    const rel = path.relative(root, candidate);
    return (
      rel === "" || (rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel))
    );
  };

  let bestMatch:
    | { id: ProjectId; title: string; workspaceRoot: string; rootLen: number }
    | undefined;
  for (const project of projects) {
    const projectReal = yield* fs
      .realPath(project.workspaceRoot)
      .pipe(Effect.orElseSucceed(() => project.workspaceRoot));
    if (contains(projectReal, canonical)) {
      if (bestMatch === undefined || projectReal.length > bestMatch.rootLen) {
        bestMatch = { ...project, rootLen: projectReal.length };
      }
    }
  }
  if (bestMatch !== undefined) {
    return {
      id: bestMatch.id,
      title: bestMatch.title,
      workspaceRoot: bestMatch.workspaceRoot,
    };
  }

  const dirExists = yield* fs.exists(canonical);
  if (!dirExists) {
    return yield* new CodeCliError({
      detail: `Directory does not exist: ${canonical}`,
    });
  }
  const title = NodePath.basename(canonical) || "workspace";
  return yield* callMcpTool(
    connection,
    "tempo_project_create",
    { title, workspaceRoot: canonical },
    ProjectCreateResult,
  );
});

interface CodeFlags {
  readonly path: string;
  readonly baseDir: Option.Option<string>;
  readonly thread: Option.Option<string>;
  readonly provider: Option.Option<string>;
  readonly model: Option.Option<string>;
  readonly mode: Option.Option<string>;
  readonly worktree: Option.Option<string>;
  readonly branch: Option.Option<string>;
  readonly title: Option.Option<string>;
  readonly prompt: Option.Option<string>;
  readonly theme: Option.Option<string>;
  readonly plain: boolean;
  readonly once: boolean;
  readonly noAutoStart: boolean;
}

/** Why a flag combination cannot work, or undefined when it can. */
export function codeFlagsProblem(flags: {
  readonly thread: Option.Option<string>;
  readonly provider: Option.Option<string>;
  readonly model: Option.Option<string>;
  readonly mode: Option.Option<string>;
  readonly worktree: Option.Option<string>;
  readonly branch: Option.Option<string>;
  readonly title: Option.Option<string>;
  readonly prompt: Option.Option<string>;
  readonly once: boolean;
}): string | undefined {
  if (flags.once && Option.getOrElse(flags.prompt, () => "").trim().length === 0) {
    return "--once needs --prompt.";
  }
  if (Option.isSome(flags.thread)) {
    const ignored = (["provider", "model", "mode", "worktree", "branch", "title"] as const).filter(
      (name) => Option.isSome(flags[name]),
    );
    if (ignored.length > 0) {
      return `--thread keeps the thread's own settings; remove ${ignored.map((name) => `--${name}`).join(", ")}.`;
    }
  }
  if (Option.isSome(flags.branch) && Option.isNone(flags.worktree)) {
    return "--branch needs --worktree.";
  }
  return undefined;
}

const parseRuntimeMode = (requested: Option.Option<string>) =>
  Option.isNone(requested)
    ? Effect.succeed<RuntimeMode>("auto-accept-edits")
    : decodeRuntimeMode(requested.value).pipe(
        Effect.mapError(
          () =>
            new CodeCliError({
              detail: `Unknown permission mode '${requested.value}'. Choose: approval-required, auto-accept-edits, auto, full-access.`,
            }),
        ),
      );

/** Attaches to `--thread`, or starts a new thread from the other flags. */
const openThread = Effect.fn("cli.code.openThread")(function* (
  connection: CodeServerConnection,
  project: { readonly id: ProjectId; readonly title: string; readonly workspaceRoot: string },
  initialProviders: ReadonlyArray<ServerProvider>,
  flags: CodeFlags,
) {
  const runtimeMode = yield* parseRuntimeMode(flags.mode);
  const branch = yield* detectGitBranch(project.workspaceRoot).pipe(
    Effect.provide(ProcessRunner.layer),
  );
  if (Option.isSome(flags.thread)) {
    const projection = yield* loadThread(connection, ThreadId.make(flags.thread.value));
    return { providers: initialProviders, thread: threadStateFromProjection(projection, branch) };
  }

  let providers = initialProviders;
  if (Option.isSome(flags.provider)) {
    const query = Option.isSome(flags.model)
      ? `${flags.provider.value}/${flags.model.value}`
      : flags.provider.value;
    providers = (yield* resolveWithAutoEnable({
      connection,
      providers,
      query,
      onEnabling: (label) =>
        process.stderr.write(`Enabling ${sanitizeSingleLine(label)} and loading models…\n`),
    })).providers;
  }
  const modelSelection: ModelSelection | { readonly error: string } = pickDefaultModelSelection(
    providers,
    {
      provider: Option.getOrUndefined(flags.provider),
      model: Option.getOrUndefined(flags.model),
    },
  );
  if ("error" in modelSelection) {
    return yield* new CodeCliError({ detail: modelSelection.error });
  }
  const title = TrimmedNonEmptyString.make(
    Option.getOrElse(flags.title, () => `${project.title} (CLI)`).trim(),
  );

  if (Option.isNone(flags.worktree)) {
    const threadId = yield* createThread(connection, {
      projectId: project.id,
      title,
      modelSelection,
      runtimeMode,
    });
    const thread: CodeThreadState = {
      threadId,
      title,
      modelSelection,
      runtimeMode,
      branch,
      worktreePath: null,
    };
    return { providers, thread };
  }

  const launched = yield* connection.rpc[ORCHESTRATION_V2_WS_METHODS.launchThread]({
    commandId: newCommandId(),
    projectId: project.id,
    title,
    modelSelection,
    runtimeMode,
    interactionMode: "default",
    workspaceStrategy: {
      type: "worktree",
      baseRef: GitRefName.make(flags.worktree.value),
      ...(Option.isSome(flags.branch) ? { branch: GitRefName.make(flags.branch.value) } : {}),
    },
  }).pipe(
    Effect.mapError(
      (cause) => new CodeCliError({ detail: `Failed to launch thread: ${String(cause)}` }),
    ),
  );
  return { providers, thread: threadStateFromProjection(launched.projection, branch) };
});

const runCodeSession = Effect.fn("cli.code.runSession")(function* (flags: CodeFlags) {
  const problem = codeFlagsProblem(flags);
  if (problem !== undefined) return yield* new CodeCliError({ detail: problem });

  const output = process.stdout;
  const isInteractive = Boolean(process.stdin.isTTY && output.isTTY) && !flags.once;
  const noColor = yield* Config.option(Config.String("NO_COLOR")).pipe(
    Effect.orElseSucceed(() => Option.none()),
  );
  const ansi = makeAnsiPalette(Boolean(output.isTTY) && Option.isNone(noColor));

  yield* withCodeServerConnection(
    { baseDir: flags.baseDir, noAutoStart: flags.noAutoStart },
    (connection) =>
      Effect.gen(function* () {
        const project = yield* resolveOrCreateProject(connection, flags.path);
        const opened = yield* openThread(
          connection,
          project,
          yield* fetchProviders(connection),
          flags,
        );

        if (isInteractive && !flags.plain && typeof process.stdin.setRawMode === "function") {
          const requestedTheme = Option.getOrUndefined(flags.theme)?.toLowerCase();
          const initialTheme =
            TUI_THEME_IDS.find((id: TuiThemeId) => id === requestedTheme) ?? "opencode";
          return yield* runCodeTui({
            connection,
            project,
            initialProviders: opened.providers,
            initialThread: opened.thread,
            initialPrompt: Option.getOrUndefined(flags.prompt),
            initialTheme,
          });
        }

        yield* runCodeRepl({
          connection,
          project,
          providers: opened.providers,
          thread: opened.thread,
          prompt: Option.getOrUndefined(flags.prompt),
          ansi,
          output,
          isInteractive,
        });
      }),
  );
});

export const codeCommand = Command.make("code", {
  baseDir: baseDirFlag,
  path: Argument.String("path").pipe(
    Argument.withDescription("Project directory or project id to work in (defaults to .)."),
    Argument.withDefault("."),
  ),
  thread: Flag.String("thread").pipe(
    Flag.withDescription("Attach to an existing thread id instead of starting a new one."),
    Flag.optional,
  ),
  provider: Flag.String("provider").pipe(
    Flag.withDescription("Provider instance id (e.g. claudeAgent, codex, cursor, opencode)."),
    Flag.optional,
  ),
  model: Flag.String("model").pipe(
    Flag.withDescription("Model slug (e.g. claude-sonnet-4-5, gpt-5.4)."),
    Flag.optional,
  ),
  mode: Flag.String("mode").pipe(
    Flag.withDescription(
      "Runtime permission mode: approval-required, auto-accept-edits, auto, or full-access.",
    ),
    Flag.optional,
  ),
  worktree: Flag.String("worktree").pipe(
    Flag.withDescription("Start in a new git worktree branched from this ref."),
    Flag.optional,
  ),
  branch: Flag.String("branch").pipe(
    Flag.withDescription("Branch name for the new worktree."),
    Flag.optional,
  ),
  title: Flag.String("title").pipe(Flag.withDescription("Initial thread title."), Flag.optional),
  prompt: Flag.String("prompt").pipe(
    Flag.withAlias("p"),
    Flag.withDescription("Send an initial prompt immediately on launch."),
    Flag.optional,
  ),
  theme: Flag.String("theme").pipe(
    Flag.withDescription("TUI theme: opencode, tokyonight, catppuccin, gruvbox, nord, or light."),
    Flag.optional,
  ),
  plain: Flag.Boolean("plain").pipe(
    Flag.withDescription("Use the plain scrollback REPL instead of the full-screen TUI."),
    Flag.withDefault(false),
  ),
  once: Flag.Boolean("once").pipe(
    Flag.withDescription(
      "Run the initial --prompt non-interactively and exit when the turn finishes.",
    ),
    Flag.withDefault(false),
  ),
  noAutoStart: Flag.Boolean("no-auto-start").pipe(
    Flag.withDescription(
      "Fail instead of auto-starting a local Tempo server when none is running.",
    ),
    Flag.withDefault(false),
  ),
}).pipe(
  Command.withShortDescription("Open the interactive Tempo CLI coding agent in your terminal."),
  Command.withDescription(
    "Open an interactive multi-provider coding agent in your terminal, connected to Tempo's orchestration server (auto-started if needed). Supports streaming Markdown, live tool/subagent status, approvals, Tab completion, /providers, /model, /delegate, /fanout, /wait, /agents, /switch, /diff, and /resume.",
  ),
  Command.withHandler((flags) => runCodeSession(flags).pipe(reportCodeErrors)),
);
