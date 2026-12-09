// @effect-diagnostics-next-line nodeBuiltinImport:off - Effect's symlink has no type argument, and Windows needs a file link kind.
import * as NodeFSP from "node:fs/promises";

import type {
  AntigravityAuthMethod,
  ServerProviderModel,
  ServerProviderUsageLimits,
  ServerProviderUsageWindow,
} from "@drgloo/contracts";
import { collectUint8StreamText } from "@drgloo/provider-core/server/collectStreamText";
import {
  clampPercent,
  makeUnavailableUsageLimits,
  makeUsageLimits,
} from "@drgloo/provider-core/server/usageLimits";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

const PROBE_TIMEOUT = "45 seconds";
// The CLI's own limit, kept below ours so it can finish its output before we stop it.
const PRINT_TIMEOUT = "40s";
const MAX_OUTPUT_BYTES = 1024 * 1024;
/** The CLI exits with 2 when signed in with an API key, which has no account quota. */
const API_KEY_EXIT_CODE = 2;
const TOKEN_FILE = "antigravity-oauth-token";

const WINDOW_MINUTES: Readonly<Record<string, number>> = { weekly: 7 * 24 * 60, "5h": 5 * 60 };
const WINDOW_LABELS: Readonly<Record<string, string>> = { weekly: "Weekly", "5h": "5-hour" };
const THINKING_SUFFIX = /\s*\((?:minimal|low|medium|high|xhigh|max)\)$/i;

// Unknown fields and unknown `window` values are tolerated; a missing field fails the whole read.
const UsageBucket = Schema.Struct({
  id: Schema.optional(Schema.String),
  window: Schema.String,
  remaining_fraction: Schema.Number,
  reset_time: Schema.optional(Schema.String),
});
const UsageOutput = Schema.Struct({
  status: Schema.String,
  command: Schema.Struct({
    data: Schema.Struct({
      groups: Schema.Array(
        Schema.Struct({
          name: Schema.String,
          description: Schema.optional(Schema.String),
          buckets: Schema.Array(UsageBucket),
        }),
      ),
    }),
  }),
});
const decodeUsageOutput = Schema.decodeUnknownOption(Schema.fromJsonString(UsageOutput));

export interface AntigravityUsageReading {
  readonly limits: ServerProviderUsageLimits;
  /** Display names of the models each window covers, by window id. The CLI lists no model IDs. */
  readonly members: ReadonlyMap<string, ReadonlyArray<string>>;
}

const unavailable = (
  checkedAt: string,
  reason: "unsupported" | "probeFailed",
  message: string,
): AntigravityUsageReading => ({
  limits: makeUnavailableUsageLimits({ checkedAt, reason, message }),
  members: new Map(),
});

const modelKey = (name: string) => name.replace(THINKING_SUFFIX, "").trim().toLowerCase();

function groupMembers(description: string | undefined): ReadonlyArray<string> {
  const colon = description?.indexOf(":") ?? -1;
  if (description === undefined || colon < 0) return [];
  return description
    .slice(colon + 1)
    .split(",")
    .map((name) => modelKey(name))
    .filter((name) => name !== "");
}

/** The epoch means the window has not started, so there is nothing to reset. */
function resetsAt(value: string | undefined): string | undefined {
  const time = Date.parse(value ?? "");
  if (!Number.isFinite(time) || time <= 0) return undefined;
  return DateTime.formatIso(DateTime.makeUnsafe(time));
}

/** Maps the CLI's `/usage` JSON to limits; anything unexpected reads as a failed probe. */
export function parseAntigravityUsage(stdout: string, checkedAt: string): AntigravityUsageReading {
  const failed = (message: string) => unavailable(checkedAt, "probeFailed", message);
  const output = Option.getOrUndefined(decodeUsageOutput(stdout));
  if (output === undefined || output.status !== "SUCCESS") {
    return failed("Antigravity returned limits in a format Tempo does not read.");
  }
  const windows = new Map<string, ServerProviderUsageWindow>();
  const members = new Map<string, ReadonlyArray<string>>();
  for (const group of output.command.data.groups) {
    const groupName = group.name.trim();
    if (groupName === "") continue;
    for (const bucket of group.buckets) {
      const id =
        bucket.id?.trim() || `${modelKey(groupName).replace(/\W+/g, "-")}-${bucket.window}`;
      if (windows.has(id) || !Number.isFinite(bucket.remaining_fraction)) continue;
      const reset = resetsAt(bucket.reset_time);
      const duration = WINDOW_MINUTES[bucket.window];
      windows.set(id, {
        id,
        kind: bucket.window === "weekly" ? "weekly" : bucket.window === "5h" ? "session" : "other",
        label: `${groupName} · ${WINDOW_LABELS[bucket.window] ?? bucket.window}`,
        usedPercent: Math.round(clampPercent((1 - bucket.remaining_fraction) * 100) * 100) / 100,
        ...(reset === undefined ? {} : { resetsAt: reset }),
        ...(duration === undefined ? {} : { windowDurationMins: duration }),
      });
      members.set(id, groupMembers(group.description));
    }
  }
  if (windows.size === 0) return failed("Antigravity did not return usable limits.");
  return { limits: makeUsageLimits({ checkedAt, windows: windows.values() }), members };
}

/**
 * Scopes each window to the models its group lists. A model no group lists gets no window, so it
 * is never held back by a limit that does not meter it. Before any models are known the windows
 * stay unscoped.
 */
export function scopeAntigravityUsageLimits(
  limits: ServerProviderUsageLimits,
  members: ReadonlyMap<string, ReadonlyArray<string>>,
  models: ReadonlyArray<Pick<ServerProviderModel, "slug" | "name">>,
): ServerProviderUsageLimits {
  if (models.length === 0 || members.size === 0) return limits;
  return {
    ...limits,
    windows: limits.windows.map((window) => {
      const names = members.get(window.id);
      if (names === undefined) return window;
      return {
        ...window,
        modelIds: models
          .filter((model) => names.includes(modelKey(model.name)))
          .map((model) => model.slug),
      };
    }),
  };
}

export interface AntigravityUsageProbeInput {
  readonly authMethod: AntigravityAuthMethod;
  readonly profileDirectory: string;
  /** Resolves the executable and the environment the instance's ACP sessions run with. */
  readonly prepare: Effect.Effect<
    { readonly command: string; readonly env: NodeJS.ProcessEnv },
    never,
    Scope.Scope
  >;
}

/**
 * Print mode ignores `--gemini-dir` and reads `$HOME/.gemini`, so this probe uses a throwaway home
 * that only links the instance sign-in file away from the live ACP profile.
 */
export const makeAntigravityUsageProbe = Effect.fn("AntigravityUsageProbe.make")(function* (
  input: AntigravityUsageProbeInput,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

  const run = Effect.fn("AntigravityUsageProbe.run")(function* (checkedAt: string) {
    if (input.authMethod !== "oauth-personal" && input.authMethod !== "oauth-business") {
      return unavailable(checkedAt, "unsupported", "Antigravity reports no limits for API keys.");
    }
    const authDirectory = path.join(input.profileDirectory, "antigravity-acp");
    const token = path.join(authDirectory, TOKEN_FILE);
    // oauth-business keeps its sign-in in the OS keyring, so only a personal one has a file.
    if (input.authMethod === "oauth-personal" && !(yield* fs.exists(token))) {
      return unavailable(
        checkedAt,
        "unsupported",
        "Sign in with Google to see Antigravity limits.",
      );
    }
    const { command, env } = yield* input.prepare;
    const directory = yield* fs.makeTempDirectoryScoped({ prefix: "tempo-antigravity-usage-" });
    const home = path.join(directory, "home");
    const cliDirectory = path.join(home, ".gemini", "antigravity-cli");
    yield* fs.makeDirectory(cliDirectory, { recursive: true });
    if (input.authMethod === "oauth-personal") {
      // Effect's symlink omits the Windows file-link kind this path needs.
      yield* Effect.promise(() =>
        NodeFSP.symlink(token, path.join(cliDirectory, TOKEN_FILE), "file"),
      );
    }
    const child = yield* spawner.spawn(
      ChildProcess.make(
        command,
        [
          "-p",
          "/usage",
          "--output-format",
          "json",
          "--print-timeout",
          PRINT_TIMEOUT,
          "--log-file",
          path.join(directory, "cli.log"),
        ],
        {
          cwd: directory,
          env: { ...env, HOME: home, USERPROFILE: home },
          extendEnv: false,
          shell: false,
          stdin: "ignore",
        },
      ),
    );
    const [stdout, exitCode] = yield* Effect.all(
      [
        collectUint8StreamText({ stream: child.stdout, maxBytes: MAX_OUTPUT_BYTES }),
        // Unread stderr can fill its pipe and stall the CLI.
        collectUint8StreamText({ stream: child.stderr, maxBytes: 4_096 }).pipe(
          Effect.andThen(child.exitCode),
        ),
      ],
      { concurrency: "unbounded" },
    );
    if (Number(exitCode) === API_KEY_EXIT_CODE) {
      return unavailable(checkedAt, "unsupported", "Antigravity reports no limits for API keys.");
    }
    if (Number(exitCode) !== 0 || stdout.truncated) {
      return unavailable(checkedAt, "probeFailed", "Could not read Antigravity limits.");
    }
    return parseAntigravityUsage(stdout.text, checkedAt);
  });

  return Effect.suspend(() => DateTime.now).pipe(
    Effect.map(DateTime.formatIso),
    Effect.flatMap((checkedAt) =>
      run(checkedAt).pipe(
        Effect.scoped,
        // The CLI can wait for a sign-in that never comes, so stop it ourselves.
        Effect.timeoutOrElse({
          duration: PROBE_TIMEOUT,
          orElse: () =>
            Effect.succeed(
              unavailable(checkedAt, "probeFailed", "Antigravity did not report limits in time."),
            ),
        }),
        Effect.catchCause(() =>
          Effect.succeed(
            unavailable(
              checkedAt,
              "probeFailed",
              "Could not read Antigravity limits. Refresh provider status to retry.",
            ),
          ),
        ),
      ),
    ),
  );
});
