import { expect, it } from "@effect/vitest";
import {
  EnvironmentId,
  type OrchestrationV2ThreadProjection,
  type OrchestrationV2ThreadShell,
  ProviderInstanceId,
  RunId,
  ThreadId,
} from "@drgloo/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "./McpInvocationContext.ts";
import { liveThreadShell, runsWithoutModes } from "./McpToolAccess.testkit.ts";
import { assertTargetWithinLimits, readCaller, readThread } from "./threadAccess.ts";

const bareId = ThreadId.make("5d0b4a3e-8c1f-4a52-9d37-2f6c7e1b9a04");
const claudeCode: McpInvocationContext.McpClientCaller = {
  sessionId: "thread-access",
  label: "Claude Code",
  access: "full-access",
};
const client: McpInvocationContext.McpInvocationScope = {
  environmentId: EnvironmentId.make("environment:thread-access"),
  requestNamespace: "client:thread-access",
  thread: undefined,
  client: claudeCode,
  capabilities: new Set(["orchestration"]),
  issuedAt: 1,
};

const linksHint =
  "Thread ids belong to one environment: for a thread on a linked one, find it with `tempo_environment_links` and pass its `environmentId` to a tool that takes one.";

const readBare = (
  existing: ReadonlyArray<OrchestrationV2ThreadShell | ThreadId>,
  scope: McpInvocationContext.McpInvocationScope = client,
  threadId: ThreadId = bareId,
) => {
  const shells = existing.map((shell) =>
    typeof shell === "string" ? liveThreadShell(shell) : shell,
  );
  return readThread(threadId).pipe(
    Effect.flip,
    Effect.provideService(McpInvocationContext.McpInvocationContext, scope),
    Effect.provide(
      Layer.mock(ThreadManagement.ThreadManagementService)({
        getThreadRecords: runsWithoutModes,
        getThreadShell: (threadId) =>
          Effect.succeed(shells.find((shell) => shell.id === threadId) ?? null),
      }),
    ),
  );
};

it.effect("points a bare uuid at the mcp: thread it belongs to", () =>
  Effect.gen(function* () {
    const error = yield* readBare([ThreadId.make(`mcp:${bareId}`)]);

    expect(error.code).toBe("thread_not_found");
    expect(error.message).toBe(
      `The thread was not found. Did you mean \`mcp:${bareId}\`? ${linksHint}`,
    );
  }),
);

it.effect("points an attached thread's thread_ context id at the thread it names", () =>
  Effect.gen(function* () {
    const error = yield* readBare([bareId], client, ThreadId.make(`thread_${bareId}`));

    expect(error.code).toBe("thread_not_found");
    expect(error.message).toBe(
      `The thread was not found. Did you mean \`${bareId}\`? ${linksHint}`,
    );
  }),
);

it.effect("identifies the target and effective caller ceiling when a thread write is refused", () =>
  Effect.gen(function* () {
    for (const [runtimeMode, interactionMode, code] of [
      ["approval-required", "default", "runtime_mode_escalation_denied"],
      ["full-access", "plan", "interaction_mode_escalation_denied"],
      ["approval-required", "plan", "runtime_mode_escalation_denied"],
    ] as const) {
      const target = liveThreadShell(bareId, { runtimeMode: "full-access" });
      const error = yield* assertTargetWithinLimits({ runtimeMode, interactionMode }, target).pipe(
        Effect.flip,
      );

      expect(error.code).toBe(code);
      expect(error.message).toContain(bareId);
      expect(error.message).toContain("full-access/default");
      expect(error.message).toContain(`${runtimeMode}/${interactionMode}`);
      expect(error.message).not.toMatch(/child|parent mode/i);
    }
  }),
);

const readCallerOfRun = (
  shell: Parameters<typeof liveThreadShell>[1],
  run: {
    readonly runtimeMode: "approval-required" | "full-access";
    readonly interactionMode: "plan" | "default";
  },
) => {
  const threadId = ThreadId.make("thread:caller-run-modes");
  const runId = RunId.make("run:caller-run-modes");
  return readCaller().pipe(
    Effect.provideService(McpInvocationContext.McpInvocationContext, {
      ...client,
      client: undefined,
      thread: {
        threadId,
        providerSessionId: `provider:${threadId}`,
        providerInstanceId: ProviderInstanceId.make("codex"),
      },
    }),
    Effect.provide(
      Layer.mock(ThreadManagement.ThreadManagementService)({
        getThreadShell: (id) =>
          Effect.succeed(liveThreadShell(id, { ...shell, activeRunId: runId })),
        getThreadRecords: () =>
          Effect.succeed({
            runs: [{ id: runId, ...run }],
          } as unknown as OrchestrationV2ThreadProjection),
      }),
    ),
  );
};

// regression: upstream #31290
it.effect("gives a thread caller the modes its active run executes in, not the thread's", () =>
  Effect.gen(function* () {
    const caller = yield* readCallerOfRun(
      {},
      { runtimeMode: "approval-required", interactionMode: "plan" },
    );
    expect(caller.limits).toEqual({ runtimeMode: "approval-required", interactionMode: "plan" });
  }),
);

it.effect("lowers a running caller's modes when its thread is lowered mid-run", () =>
  Effect.gen(function* () {
    // The user switched the thread to plan mode mid-turn: its agent may not dispatch default work.
    const caller = yield* readCallerOfRun(
      { runtimeMode: "approval-required", interactionMode: "plan" },
      { runtimeMode: "full-access", interactionMode: "default" },
    );
    expect(caller.limits).toEqual({ runtimeMode: "approval-required", interactionMode: "plan" });
  }),
);
