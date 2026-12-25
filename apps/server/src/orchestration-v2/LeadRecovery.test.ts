import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { DEFAULT_AUTO_MODE_SETTINGS, type ModelTier } from "@drgloo/contracts/autoRouting";
import {
  CommandId,
  EnvironmentId,
  MessageId,
  ProjectId,
  ProviderThreadId,
  ProviderTurnId,
  ScheduledTaskId,
  ThreadId,
  TurnItemId,
} from "@drgloo/contracts/baseSchemas";
import { type ManagedPolicyDocument } from "@drgloo/contracts/managedPolicy";
import {
  ORCHESTRATION_V2_WORKSPACE_PREPARATION_FAILURE_CODE,
  type OrchestrationV2ProviderFailure,
  type OrchestrationV2Run,
} from "@drgloo/contracts/orchestrationV2";
import { ProviderDriverKind, ProviderInstanceId } from "@drgloo/contracts/providerInstance";
import { type ServerProvider } from "@drgloo/contracts/server";
import * as ProviderAdapter from "@drgloo/provider-core/server/ProviderAdapter";
import { checkpointWorkspace } from "@drgloo/provider-testing/replayWorkspace";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as SqlClient from "effect/sql/SqlClient";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";

import { createAttachmentId, resolveAttachmentPath } from "../attachmentStore.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import { ClaudeProviderCapabilities, claudeServiceRejection } from "./Adapters/ClaudeAdapter.ts";
import * as EffectOutbox from "./EffectOutbox.ts";
import * as EffectWorker from "./EffectWorker.ts";
import { leadRecoveryEffectId, leadRecoveryReason } from "./LeadRecovery.ts";
import * as Orchestrator from "./Orchestrator.ts";
import * as ProjectionStore from "./ProjectionStore.ts";
import * as ProviderAdapterRegistry from "./ProviderAdapterRegistry.ts";
import { latestRestartContinuation } from "./RestartBackgroundNote.ts";
import * as ProviderReplayHarness from "../../testkit/ProviderReplayHarness.ts";

const claude = ProviderInstanceId.make("claudeAgent");
const claudeWork = ProviderInstanceId.make("claudeWork");
const codex = ProviderInstanceId.make("codex");

/** How one lead turn goes, in the order the turns start, whichever instance runs it. */
type LeadTurn =
  | "reject-quota"
  | "reject-unavailable"
  | "limit-without-evidence"
  | "reason-then-reject"
  /** The CLI's own notice of the refusal, in a turn that spent no output tokens (recorded Claude 429). */
  | "notice-then-reject"
  /** The same reply with no usage reported: nothing proves the model did not write it. */
  | "notice-without-usage-then-reject"
  | "reply-then-reject"
  | "complete"
  | "hang";

type Turn = {
  readonly turn: ProviderAdapter.ProviderAdapterTurnInput;
  readonly events: Queue.Queue<ProviderAdapter.ProviderAdapterEvent>;
  readonly instanceId: ProviderInstanceId;
};

const provider = (
  instanceId: ProviderInstanceId,
  models: ReadonlyArray<{ readonly slug: string; readonly tier: ModelTier }>,
): ServerProvider => ({
  instanceId,
  driver: ProviderDriverKind.make(instanceId),
  enabled: true,
  installed: true,
  version: "test",
  status: "ready",
  auth: { status: "authenticated" },
  checkedAt: "2026-12-01T00:00:00.000Z",
  models: models.map((model) => ({
    slug: model.slug,
    name: model.slug,
    isCustom: false,
    capabilities: null,
    tier: model.tier,
  })),
  slashCommands: [],
  skills: [],
});

const claudeProvider = provider(claude, [
  { slug: "claude-frontier", tier: "frontier" },
  { slug: "claude-standard", tier: "standard" },
]);
const claudeWorkProvider = provider(claudeWork, [{ slug: "claude-standard", tier: "standard" }]);
const codexProvider = provider(codex, [{ slug: "gpt-standard", tier: "standard" }]);

const providerTurnId = (turn: Turn["turn"]) =>
  ProviderTurnId.make(`provider-turn:${turn.attemptId}`);

const providerTurn = (
  entry: Turn,
  status: "running" | "completed" | "failed",
  outputTokens?: number,
) =>
  Effect.map(DateTime.now, (now) => ({
    type: "provider_turn.updated" as const,
    driver: ProviderDriverKind.make(entry.instanceId),
    providerTurn: {
      id: providerTurnId(entry.turn),
      providerThreadId: entry.turn.providerThread.id,
      nodeId: entry.turn.rootNodeId,
      runAttemptId: entry.turn.attemptId,
      nativeTurnRef: null,
      ordinal: entry.turn.providerTurnOrdinal,
      status,
      startedAt: now,
      completedAt: status === "running" ? null : now,
      ...(outputTokens === undefined
        ? {}
        : {
            turnTokenUsage: {
              usageScope: "main_agent" as const,
              usageStatus: "partial" as const,
              hasSubagents: false,
              inputTokens: 0,
              outputTokens,
            },
          }),
    },
  }));

const terminal = (
  entry: Turn,
  failure: OrchestrationV2ProviderFailure | null,
  outputTokens?: number,
) =>
  Effect.gen(function* () {
    yield* Queue.offer(
      entry.events,
      yield* providerTurn(entry, failure === null ? "completed" : "failed", outputTokens),
    );
    yield* Queue.offer(
      entry.events,
      failure === null
        ? {
            type: "turn.terminal",
            driver: ProviderDriverKind.make(entry.instanceId),
            providerThreadId: entry.turn.providerThread.id,
            providerTurnId: providerTurnId(entry.turn),
            runOrdinal: entry.turn.runOrdinal,
            status: "completed",
            failure: null,
            threadDisposition: "reusable",
          }
        : {
            type: "turn.terminal",
            driver: ProviderDriverKind.make(entry.instanceId),
            providerThreadId: entry.turn.providerThread.id,
            providerTurnId: providerTurnId(entry.turn),
            runOrdinal: entry.turn.runOrdinal,
            failureItemOrdinal: 2,
            status: "failed",
            failure,
            threadDisposition: "reusable",
          },
    );
  });

const quotaRejection: OrchestrationV2ProviderFailure = {
  class: "usage_limit",
  message: "Plan limit reached.",
  code: "usageLimitExceeded",
  retryable: null,
  resetAt: "2099-01-01T00:00:00.000Z",
  rejection: "quota",
};

const runTurn = (entry: Turn, behavior: LeadTurn) =>
  Effect.gen(function* () {
    switch (behavior) {
      case "hang":
        return;
      case "complete":
        return yield* terminal(entry, null);
      case "reject-quota":
        return yield* terminal(entry, quotaRejection);
      case "reject-unavailable":
        return yield* terminal(entry, {
          class: "provider_error",
          message: "Overloaded.",
          code: "serverOverloaded",
          retryable: true,
          rejection: "unavailable",
        });
      case "limit-without-evidence": {
        const { rejection: _rejection, ...unproven } = quotaRejection;
        return yield* terminal(entry, unproven);
      }
      case "notice-then-reject":
      case "notice-without-usage-then-reject":
      case "reply-then-reject": {
        const at = yield* DateTime.now;
        yield* Queue.offer(entry.events, {
          type: "turn_item.updated",
          driver: ProviderDriverKind.make(entry.instanceId),
          turnItem: {
            id: TurnItemId.make(`item:reply:${entry.turn.attemptId}`),
            threadId: entry.turn.threadId,
            runId: entry.turn.runId,
            nodeId: entry.turn.rootNodeId,
            providerThreadId: entry.turn.providerThread.id,
            providerTurnId: providerTurnId(entry.turn),
            nativeItemRef: null,
            parentItemId: null,
            ordinal: 1,
            status: "completed",
            title: null,
            startedAt: at,
            completedAt: at,
            updatedAt: at,
            type: "assistant_message",
            messageId: MessageId.make(`message:reply:${entry.turn.attemptId}`),
            text: "API Error: Request rejected (429)",
            streaming: false,
          },
        });
        return yield* terminal(
          entry,
          quotaRejection,
          behavior === "notice-then-reject" ? 0 : behavior === "reply-then-reject" ? 12 : undefined,
        );
      }
      case "reason-then-reject": {
        const at = yield* DateTime.now;
        yield* Queue.offer(entry.events, {
          type: "turn_item.updated",
          driver: ProviderDriverKind.make(entry.instanceId),
          turnItem: {
            id: TurnItemId.make(`item:reasoning:${entry.turn.attemptId}`),
            threadId: entry.turn.threadId,
            runId: entry.turn.runId,
            nodeId: entry.turn.rootNodeId,
            providerThreadId: entry.turn.providerThread.id,
            providerTurnId: providerTurnId(entry.turn),
            nativeItemRef: null,
            parentItemId: null,
            ordinal: 1,
            status: "completed",
            title: null,
            startedAt: at,
            completedAt: at,
            updatedAt: at,
            type: "reasoning",
            text: "Reading the code",
            streaming: false,
          },
        });
        return yield* terminal(entry, quotaRejection);
      }
    }
  });

const makeAdapter = (input: {
  readonly instanceId: ProviderInstanceId;
  readonly cwd: string;
  readonly script: ReadonlyArray<LeadTurn>;
  readonly turns: Array<Turn>;
}): ProviderAdapter.ProviderAdapter["Service"] => {
  const { instanceId } = input;
  const driver = ProviderDriverKind.make(instanceId);
  return {
    instanceId,
    driver,
    getCapabilities: () => Effect.succeed(ClaudeProviderCapabilities),
    planSelectionTransition: () => Effect.succeed({ type: "apply_on_next_turn" }),
    openSession: (session) =>
      Effect.gen(function* () {
        const now = yield* DateTime.now;
        const events = yield* Queue.unbounded<ProviderAdapter.ProviderAdapterEvent>();
        return {
          instanceId,
          driver,
          providerSessionId: session.providerSessionId,
          providerSession: {
            id: session.providerSessionId,
            driver,
            providerInstanceId: instanceId,
            status: "ready",
            cwd: input.cwd,
            model: "test",
            capabilities: ClaudeProviderCapabilities,
            createdAt: now,
            updatedAt: now,
            lastError: null,
          },
          events: Stream.fromQueue(events),
          ensureThread: ({ threadId }) =>
            Effect.succeed({
              id: ProviderThreadId.make(`provider-thread:${instanceId}:${threadId}`),
              driver,
              providerInstanceId: instanceId,
              providerSessionId: session.providerSessionId,
              appThreadId: threadId,
              ownerNodeId: null,
              nativeThreadRef: { driver, nativeId: `native:${threadId}`, strength: "strong" },
              nativeConversationHeadRef: null,
              status: "idle",
              firstRunOrdinal: null,
              lastRunOrdinal: null,
              handoffIds: [],
              forkedFrom: null,
              createdAt: now,
              updatedAt: now,
            }),
          resumeThread: ({ providerThread }) => Effect.succeed(providerThread),
          startTurn: (turn) =>
            Effect.gen(function* () {
              const entry = { turn, events, instanceId };
              const behavior = input.script[input.turns.length] ?? "complete";
              input.turns.push(entry);
              yield* Queue.offer(events, yield* providerTurn(entry, "running"));
              yield* runTurn(entry, behavior);
            }),
          steerTurn: () => Effect.die("unused"),
          interruptTurn: ({ providerTurnId: interrupted }) =>
            Effect.gen(function* () {
              const entry = input.turns.find(
                (candidate) =>
                  candidate.instanceId === instanceId &&
                  providerTurnId(candidate.turn) === interrupted,
              );
              if (entry === undefined) return;
              yield* Queue.offer(entry.events, yield* providerTurn(entry, "failed"));
              yield* Queue.offer(entry.events, {
                type: "turn.terminal",
                driver,
                providerThreadId: entry.turn.providerThread.id,
                providerTurnId: providerTurnId(entry.turn),
                runOrdinal: entry.turn.runOrdinal,
                status: "interrupted",
                failure: null,
                threadDisposition: "reusable",
              });
            }),
          respondToRuntimeRequest: () => Effect.die("unused"),
          readThreadSnapshot: () => Effect.die("unused"),
          rollbackThread: () => Effect.die("unused"),
          forkThread: () => Effect.die("unused"),
        };
      }),
  };
};

type LeadInput = {
  readonly name: string;
  readonly script: ReadonlyArray<LeadTurn>;
  readonly providers: ReadonlyArray<ServerProvider>;
  readonly credentialPeers?: Partial<Record<ProviderInstanceId, ReadonlyArray<ProviderInstanceId>>>;
  readonly manual?: true;
  readonly missingAttachment?: true;
  /** An image whose content is in the attachment store when the lead is sent. */
  readonly storedAttachment?: true;
  readonly scheduled?: true;
  readonly linkedSender?: true;
};

/** A second server process over the same database, as after a crash. */
type Lifetime = {
  readonly cwd: string;
  readonly databaseLayer: NonNullable<
    NonNullable<Parameters<typeof ProviderReplayHarness.layerWithRegistry>[2]>["databaseLayer"]
  >;
  readonly restarted?: true;
  readonly managedPolicy?: ManagedPolicyDocument;
};

const scheduledMessageId = MessageId.make("scheduled-task-message:lead-recovery");

const startLead = (input: LeadInput, cwd: string, turns: Array<Turn>, restarted: boolean) =>
  Effect.gen(function* () {
    const threadId = ThreadId.make(`thread:${input.name}`);
    const orchestrator = yield* Orchestrator.OrchestratorV2;
    const worker = yield* EffectWorker.OrchestrationEffectWorkerV2;
    const outbox = yield* EffectOutbox.EffectOutboxV2;
    const { attachmentsDir } = yield* ProviderReplayHarness.ReplayControls;
    const fileSystem = yield* FileSystem.FileSystem;
    /** Lets provider events land without running outbox effects. */
    const settleEvents = Effect.gen(function* () {
      for (let attempt = 0; attempt < 8; attempt++) yield* TestClock.adjust("1 second");
    });
    // A restarted process runs the daemon, which can claim the replacement's turn start before
    // `drain` does; that start does real git work the test clock cannot wait out.
    const awaitDaemonClaimedRecovery = Effect.gen(function* () {
      const first = (yield* orchestrator.getThreadProjection(threadId)).runs.find(
        (run) => run.ordinal === 1,
      );
      if (first === undefined) return;
      const claim = yield* outbox.get(leadRecoveryEffectId(first.id));
      if (Option.isNone(claim)) return;
      for (const effect of yield* outbox.listByCommandId(claim.value.commandId)) {
        if (effect.status === "running") yield* outbox.awaitSettled(effect.id);
      }
    });
    /** Lets provider events land and runs every outbox effect. */
    const settle = Effect.gen(function* () {
      for (let attempt = 0; attempt < 8; attempt++) {
        yield* worker.drain();
        if (restarted) yield* awaitDaemonClaimedRecovery;
        yield* TestClock.adjust("1 second");
      }
    });
    if (!restarted)
      yield* orchestrator.dispatch({
        type: "thread.create",
        commandId: CommandId.make("create"),
        threadId,
        projectId: ProjectId.make(`project:${input.name}`),
        title: "Lead",
        modelSelection: { instanceId: claude, model: "claude-standard" },
        ...(input.manual === true ? {} : { modelRouting: { mode: "auto" as const } }),
        runtimeMode: "full-access",
        interactionMode: "default",
        branch: null,
        worktreePath: cwd,
        createdBy: "user",
        creationSource: "web",
      });
    const image = {
      type: "image" as const,
      id: createAttachmentId(threadId)!,
      name: "screenshot.png",
      mimeType: "image/png",
      sizeBytes: 5,
    };
    const imagePath = resolveAttachmentPath({ attachmentsDir, attachment: image })!;
    const send = (name: string, dispatchMode: "start_immediately" | "queue_after_active") =>
      Effect.gen(function* () {
        // The first send carries the fixture's origin; follow-ups are a person's own.
        const first = name === "first";
        if (first && input.storedAttachment === true) {
          yield* fileSystem.writeFileString(imagePath, "image").pipe(Effect.orDie);
        }
        return yield* orchestrator.dispatch({
          type: "message.dispatch",
          commandId: CommandId.make(`send-${name}`),
          threadId,
          messageId:
            first && input.scheduled ? scheduledMessageId : MessageId.make(`message:${name}`),
          text: "Fix the failing import in the parser",
          attachments: first && (input.missingAttachment || input.storedAttachment) ? [image] : [],
          ...(first && input.scheduled
            ? { scheduledTaskId: ScheduledTaskId.make("scheduled-task:lead-recovery") }
            : {}),
          ...(first && input.linkedSender
            ? {
                linkedSender: {
                  environmentId: EnvironmentId.make("environment:linked"),
                  threadId: ThreadId.make("thread:linked-caller"),
                  title: "Linked caller",
                },
              }
            : {}),
          dispatchMode: { type: dispatchMode },
          createdBy: "user",
          creationSource: first && input.scheduled ? "server" : "web",
        });
      });
    const removeAttachment = fileSystem.remove(imagePath, { force: true }).pipe(Effect.orDie);
    const read = Effect.gen(function* () {
      const projection = yield* orchestrator.getThreadProjection(threadId);
      const first = projection.runs.find((run) => run.ordinal === 1)!;
      return {
        projection,
        first,
        runs: projection.runs,
        userMessages: projection.messages.filter((message) => message.role === "user"),
        claim: yield* outbox.get(leadRecoveryEffectId(first.id)),
      };
    });
    return {
      orchestrator,
      outbox,
      threadId,
      turns,
      settle,
      settleEvents,
      send,
      read,
      removeAttachment,
    };
  });

type Lead = Effect.Success<ReturnType<typeof startLead>>;

const withLead = <A, E>(
  input: LeadInput,
  body: (lead: Lead) => Effect.Effect<A, E, Orchestrator.OrchestratorV2>,
  lifetime?: Lifetime,
) =>
  Effect.gen(function* () {
    const cwd = lifetime?.cwd ?? (yield* checkpointWorkspace(input.name));
    const turns: Array<Turn> = [];
    const adapters = input.providers.map((entry) =>
      makeAdapter({ instanceId: entry.instanceId, cwd, script: input.script, turns }),
    );
    const layerDatabase = lifetime?.databaseLayer ?? SqlitePersistence.layerMemory;
    const restarted = lifetime?.restarted === true;
    const layerRegistry = Layer.succeed(
      ProviderAdapterRegistry.ProviderAdapterRegistryV2,
      ProviderAdapterRegistry.ProviderAdapterRegistryV2.of({
        get: (instanceId) => {
          const adapter = adapters.find((candidate) => candidate.instanceId === instanceId);
          return adapter === undefined
            ? Effect.fail(
                new ProviderAdapterRegistry.ProviderAdapterRegistryLookupError({ instanceId }),
              )
            : Effect.succeed(adapter);
        },
        list: () => Effect.succeed(adapters.map((adapter) => adapter.instanceId)),
        credentialPeers: (instanceId) => Effect.succeed(input.credentialPeers?.[instanceId] ?? []),
      }),
    );
    const layerTest = ProviderReplayHarness.layerWithRegistry({ name: input.name }, layerRegistry, {
      databaseLayer: layerDatabase,
      // A restarted process recovers before its worker claims work, as the server does.
      runEffectWorker: restarted,
      recoverOnStartup: restarted,
      ...(lifetime?.managedPolicy === undefined ? {} : { managedPolicy: lifetime.managedPolicy }),
      providers: Effect.succeed(input.providers),
      serverSettings: {
        autoMode: { ...DEFAULT_AUTO_MODE_SETTINGS, leadRecovery: true },
        providerInstances: {
          [claudeWork]: { driver: ProviderDriverKind.make("claudeAgent"), enabled: true },
        },
      },
    }).pipe(
      Layer.merge(
        ProjectionStore.layer.pipe(
          Layer.provide(layerDatabase),
          Layer.provide(NodeCrypto.layerDigest),
        ),
      ),
      Layer.provide(
        Layer.mock(ProviderRegistry.ProviderRegistry)({
          getProviders: Effect.succeed(input.providers),
        }),
      ),
    );
    return yield* startLead(input, cwd, turns, restarted).pipe(
      Effect.flatMap(body),
      Effect.provide(Layer.merge(layerTest, NodeServices.layer)),
    );
  });

const twoProviders = [claudeProvider, codexProvider];

const runSingleSend = (input: LeadInput) =>
  withLead(input, (lead) =>
    Effect.gen(function* () {
      yield* lead.send("first", "start_immediately");
      yield* lead.settle;
      return { ...(yield* lead.read), turns: lead.turns };
    }),
  );

it.effect("a lead the service refused before any work is replaced once on another account", () =>
  Effect.gen(function* () {
    const result = yield* runSingleSend({
      name: "lead-recovery-replaced",
      script: ["reject-quota", "complete"],
      providers: twoProviders,
    });
    assert.lengthOf(result.turns, 2);
    const [failed, replacement] = result.turns;
    assert.notEqual(replacement!.instanceId, failed!.instanceId);
    assert.lengthOf(result.runs, 2);
    const second = result.runs.find((run) => run.ordinal === 2)!;
    assert.equal(result.first.status, "failed");
    assert.equal(second.status, "completed");
    assert.equal(second.userMessageId, result.first.userMessageId, "the same message answers");
    assert.lengthOf(result.userMessages, 1, "no user message is added");
    assert.equal(result.userMessages[0]!.runId, second.id);
    assert.deepEqual(second.routing?.reroutedFrom, {
      providerInstanceId: failed!.instanceId,
      model: result.first.modelSelection.model,
      reason: "usage_limit",
      runId: result.first.id,
    });
    assert.include(second.routing?.reasons ?? [], "rerouted");
    assert.deepEqual(result.first.routing?.recovery, { state: "replaced", runId: second.id });
    assert.isTrue(Option.exists(result.claim, (claim) => claim.status === "succeeded"));
    assert.equal(latestRestartContinuation(result.runs, result.first).id, second.id);
    // A waiter on the failed run follows the claim instead of settling on the failure.
    assert.isFalse(
      yield* withLead(
        {
          name: "lead-recovery-replaced-pending",
          script: ["hang", "complete"],
          providers: twoProviders,
        },
        (lead) =>
          Effect.gen(function* () {
            yield* lead.send("first", "start_immediately");
            yield* lead.settle;
            yield* terminal(lead.turns[0]!, quotaRejection);
            yield* lead.settleEvents;
            const { first, claim } = yield* lead.read;
            assert.isTrue(Option.exists(claim, (effect) => effect.status === "pending"));
            assert.isTrue(yield* lead.orchestrator.restartContinuationPending(first));
            yield* lead.settle;
            const settled = yield* lead.read;
            const { runs } = yield* lead.orchestrator.getThreadRecords(lead.threadId, ["runs"], {
              runIds: [first.id],
              includeRestartContinuations: true,
            });
            assert.lengthOf(runs, 2);
            assert.equal(latestRestartContinuation(runs, first).id, settled.runs[1]!.id);
            return yield* lead.orchestrator.restartContinuationPending(settled.first);
          }),
      ),
    );
  }),
);

it.effect("a temporarily unavailable service is recovered the same way", () =>
  Effect.gen(function* () {
    const result = yield* runSingleSend({
      name: "lead-recovery-unavailable",
      script: ["reject-unavailable", "complete"],
      providers: twoProviders,
    });
    assert.lengthOf(result.turns, 2);
    const second = result.runs.find((run) => run.ordinal === 2)!;
    assert.equal(second.routing?.reroutedFrom?.reason, "provider_unavailable");
  }),
);

it.effect("a failure without the adapter's attestation is never retried", () =>
  Effect.gen(function* () {
    const result = yield* runSingleSend({
      name: "lead-recovery-unproven",
      script: ["limit-without-evidence", "complete"],
      providers: twoProviders,
    });
    assert.lengthOf(result.turns, 1);
    assert.lengthOf(result.runs, 1);
    assert.isUndefined(result.first.routing?.recovery);
    assert.isTrue(Option.isNone(result.claim));
  }),
);

it.effect("a refusal after work skips recovery but excludes the model on the next send", () =>
  withLead(
    {
      name: "lead-recovery-partial-work",
      script: ["reason-then-reject", "complete"],
      providers: twoProviders,
    },
    (lead) =>
      Effect.gen(function* () {
        yield* lead.send("first", "start_immediately");
        yield* lead.settle;
        assert.lengthOf(lead.turns, 1);
        assert.isTrue(Option.isNone((yield* lead.read).claim));
        yield* lead.send("second", "start_immediately");
        yield* lead.settle;
        const { runs, first } = yield* lead.read;
        assert.lengthOf(lead.turns, 2);
        assert.notEqual(
          runs.find((run) => run.ordinal === 2)!.modelSelection.model,
          first.modelSelection.model,
        );
      }),
  ),
);

it.effect("only the CLI's notice in a refused turn without output is read as no work", () =>
  Effect.gen(function* () {
    const notice = yield* runSingleSend({
      name: "lead-recovery-notice",
      script: ["notice-then-reject", "complete"],
      providers: twoProviders,
    });
    assert.lengthOf(notice.turns, 2);
    assert.equal(notice.first.routing?.recovery?.state, "replaced");
    for (const behavior of ["notice-without-usage-then-reject", "reply-then-reject"] as const) {
      const unproven = yield* runSingleSend({
        name: `lead-recovery-${behavior}`,
        script: [behavior, "complete"],
        providers: twoProviders,
      });
      assert.lengthOf(unproven.turns, 1, behavior);
      assert.isTrue(Option.isNone(unproven.claim), behavior);
    }
  }),
);

it.effect("a manual thread's refusal starts nothing", () =>
  Effect.gen(function* () {
    const result = yield* runSingleSend({
      name: "lead-recovery-manual",
      script: ["reject-quota", "complete"],
      providers: twoProviders,
      manual: true,
    });
    assert.lengthOf(result.turns, 1);
    assert.isTrue(Option.isNone(result.claim));
  }),
);

it.effect("a replacement that is refused too is recorded and never retried again", () =>
  Effect.gen(function* () {
    const result = yield* runSingleSend({
      name: "lead-recovery-two-failures",
      script: ["reject-quota", "reject-quota", "complete"],
      providers: [claudeProvider, claudeWorkProvider, codexProvider],
    });
    assert.lengthOf(result.turns, 2);
    assert.lengthOf(result.runs, 2);
    const second = result.runs.find((run) => run.ordinal === 2)!;
    assert.equal(second.status, "failed");
    assert.equal(result.first.routing?.recovery?.state, "replaced");
    assert.isUndefined(second.routing?.recovery);
  }),
);

it.effect("only a credential peer left settles the claim without a start", () =>
  Effect.gen(function* () {
    const result = yield* runSingleSend({
      name: "lead-recovery-peer",
      script: ["reject-quota", "complete"],
      providers: [claudeProvider, claudeWorkProvider],
      credentialPeers: { [claude]: [claudeWork], [claudeWork]: [claude] },
    });
    assert.lengthOf(result.turns, 1);
    assert.lengthOf(result.runs, 1);
    assert.deepEqual(result.first.routing?.recovery, { state: "declined", reason: "no_route" });
  }),
);

it.effect("a queued follow-up waits for the replacement and runs once after it", () =>
  withLead(
    {
      name: "lead-recovery-queue",
      script: ["hang", "complete", "complete"],
      providers: twoProviders,
    },
    (lead) =>
      Effect.gen(function* () {
        yield* lead.send("first", "start_immediately");
        yield* lead.settle;
        yield* lead.send("follow-up", "queue_after_active");
        yield* lead.settleEvents;
        // Unavailable rather than limited: a queued Auto send keeps its account, which a limit holds.
        yield* terminal(lead.turns[0]!, {
          class: "provider_error",
          message: "Overloaded.",
          code: "serverOverloaded",
          retryable: true,
          rejection: "unavailable",
        });
        yield* lead.settleEvents;
        const pending = yield* lead.read;
        assert.equal(
          pending.runs.find((run) => run.userMessageId === MessageId.make("message:follow-up"))
            ?.status,
          "queued",
          "the claim holds the queue",
        );
        yield* lead.settle;
        const result = yield* lead.read;
        assert.deepEqual(
          lead.turns.map((entry) => String(entry.turn.runId)),
          [
            result.first.id,
            result.first.routing?.recovery?.state === "replaced"
              ? result.first.routing.recovery.runId
              : "missing",
            result.runs.find((run) => run.userMessageId === MessageId.make("message:follow-up"))!
              .id,
          ].map(String),
        );
      }),
  ),
);

it.effect("no alternative releases the queue and keeps limit recovery available", () =>
  withLead(
    {
      name: "lead-recovery-no-route-queue",
      script: ["hang", "complete"],
      providers: [claudeProvider],
    },
    (lead) =>
      Effect.gen(function* () {
        yield* lead.send("first", "start_immediately");
        yield* lead.settle;
        yield* lead.send("follow-up", "queue_after_active");
        yield* lead.settleEvents;
        yield* terminal(lead.turns[0]!, quotaRejection);
        yield* lead.settleEvents;
        const { first } = yield* lead.read;
        // A limit sweep that runs while the claim is pending arms nothing.
        yield* lead.orchestrator.autoArmLimitRecovery({
          commandId: CommandId.make("limit-arm-pending"),
          threadId: lead.threadId,
          limitRecovery: {
            runId: first.id,
            resetAt: "2099-01-01T00:00:00.000Z",
            autoResume: true,
            snooze: false,
          },
        });
        assert.isUndefined((yield* lead.read).projection.thread.limitRecovery);
        yield* lead.settle;
        const result = yield* lead.read;
        assert.deepEqual(result.first.routing?.recovery, {
          state: "declined",
          reason: "no_route",
        });
        // The ordinary hold for a limited provider applies again, as before Auto recovery.
        yield* lead.orchestrator.autoArmLimitRecovery({
          commandId: CommandId.make("limit-arm-settled"),
          threadId: lead.threadId,
          limitRecovery: {
            runId: first.id,
            resetAt: "2099-01-01T00:00:00.000Z",
            autoResume: true,
            snooze: false,
          },
        });
        assert.equal((yield* lead.read).projection.thread.limitRecovery?.autoResume, true);
        assert.lengthOf(lead.turns, 1);
      }),
  ),
);

const declinedBefore = <E>(
  name: string,
  act: (lead: Lead, first: OrchestrationV2Run) => Effect.Effect<unknown, E, never>,
) =>
  withLead({ name, script: ["hang", "complete", "complete"], providers: twoProviders }, (lead) =>
    Effect.gen(function* () {
      yield* lead.send("first", "start_immediately");
      yield* lead.settle;
      yield* terminal(lead.turns[0]!, quotaRejection);
      yield* lead.settleEvents;
      const pending = yield* lead.read;
      assert.isTrue(Option.exists(pending.claim, (claim) => claim.status === "pending"));
      yield* act(lead, pending.first).pipe(Effect.orDie);
      yield* lead.settle;
      return { ...(yield* lead.read), turns: lead.turns };
    }),
  );

it.effect("the final fallback settles the claim and redelivery cannot start a replacement", () =>
  Effect.gen(function* () {
    const result = yield* declinedBefore("lead-recovery-final-attempt", (lead, first) =>
      lead.orchestrator.dispatch({
        type: "run.auto-lead.recover",
        commandId: CommandId.make(`command:auto-lead-recovery:${first.id}`),
        threadId: lead.threadId,
        messageId: first.userMessageId,
        attachments: [],
        sourceRunId: first.id,
        declineOnly: true,
      }),
    );
    assert.lengthOf(result.turns, 1);
    assert.deepEqual(result.first.routing?.recovery, { state: "declined", reason: "no_route" });
    assert.isTrue(Option.exists(result.claim, (claim) => claim.status === "succeeded"));
  }),
);

it.effect("lost attachment content prevents retrying an incomplete prompt", () =>
  Effect.gen(function* () {
    const result = yield* runSingleSend({
      name: "lead-recovery-lost-input",
      script: ["reject-quota", "complete"],
      providers: twoProviders,
      missingAttachment: true,
    });
    assert.lengthOf(result.turns, 1);
    assert.deepEqual(result.first.routing?.recovery, {
      state: "declined",
      reason: "input_unavailable",
    });
  }),
);

it.effect("a tighter runtime mode invalidates the pending claim", () =>
  Effect.gen(function* () {
    const result = yield* declinedBefore("lead-recovery-mode", (lead) =>
      lead.orchestrator.dispatch({
        type: "thread.runtime-mode.set",
        commandId: CommandId.make("lower-mode"),
        threadId: lead.threadId,
        runtimeMode: "approval-required",
      }),
    );
    assert.lengthOf(result.turns, 1);
    assert.deepEqual(result.first.routing?.recovery, { state: "declined", reason: "changed" });
  }),
);

it.effect("Stop before the replacement dispatches settles the claim without a start", () =>
  Effect.gen(function* () {
    const result = yield* declinedBefore("lead-recovery-stop", (lead) =>
      lead.orchestrator.dispatch({
        type: "thread.stop",
        commandId: CommandId.make("stop"),
        threadId: lead.threadId,
      }),
    );
    assert.lengthOf(result.turns, 1);
    assert.deepEqual(result.first.routing?.recovery, { state: "declined", reason: "stopped" });
    assert.isTrue(Option.exists(result.claim, (claim) => claim.status === "succeeded"));
  }),
);

it.effect("leaving Auto before the replacement dispatches settles the claim", () =>
  Effect.gen(function* () {
    const result = yield* declinedBefore("lead-recovery-manual-pick", (lead) =>
      lead.orchestrator.dispatch({
        type: "thread.model-selection.set",
        commandId: CommandId.make("pick"),
        threadId: lead.threadId,
        modelSelection: { instanceId: codex, model: "gpt-standard" },
      }),
    );
    assert.lengthOf(result.turns, 1);
    assert.deepEqual(result.first.routing?.recovery, { state: "declined", reason: "changed" });
  }),
);

it.effect("a person's new send supersedes the pending replacement", () =>
  Effect.gen(function* () {
    const result = yield* declinedBefore("lead-recovery-superseded", (lead) =>
      lead.send("next", "start_immediately"),
    );
    assert.lengthOf(result.turns, 2);
    assert.equal(String(result.turns[1]!.turn.runId), String(result.runs.at(-1)!.id));
    assert.deepEqual(result.first.routing?.recovery, {
      state: "declined",
      reason: "superseded",
    });
    assert.lengthOf(result.userMessages, 2);
  }),
);

it.effect("redelivered claims and a restart sweep start one replacement", () =>
  withLead(
    {
      name: "lead-recovery-redelivery",
      script: ["hang", "hang", "complete"],
      providers: twoProviders,
    },
    (lead) =>
      Effect.gen(function* () {
        yield* lead.send("first", "start_immediately");
        yield* lead.settle;
        yield* terminal(lead.turns[0]!, quotaRejection);
        yield* lead.settleEvents;
        const pending = yield* lead.read;
        yield* Effect.all(
          [
            lead.orchestrator.resumeQueuedRuns,
            lead.orchestrator.dispatch({
              type: "message.dispatch",
              commandId: CommandId.make("stale-timer"),
              messageId: MessageId.make("stale-timer"),
              threadId: lead.threadId,
              usageLimitContinuationOfRunId: pending.first.id,
              text: "Continue where you left off.",
              attachments: [],
              dispatchMode: { type: "start_immediately" },
              createdBy: "user",
              creationSource: "server",
            }),
          ],
          { concurrency: "unbounded" },
        );
        assert.lengthOf((yield* lead.read).runs, 1);
        yield* lead.settle;
        const { first } = yield* lead.read;
        const replacementId =
          first.routing?.recovery?.state === "replaced" ? first.routing.recovery.runId : undefined;
        assert.isDefined(replacementId);
        // The outbox redelivers the effect after a crash: its receipt replays.
        yield* lead.orchestrator.dispatch({
          type: "run.auto-lead.recover",
          commandId: CommandId.make(`command:auto-lead-recovery:${first.id}`),
          threadId: lead.threadId,
          messageId: first.userMessageId,
          attachments: [],
          sourceRunId: first.id,
        });
        yield* lead.orchestrator.resumeQueuedRuns;
        yield* lead.settle;
        const result = yield* lead.read;
        assert.lengthOf(lead.turns, 2);
        assert.lengthOf(result.runs, 2);
      }),
  ),
);

it.effect("a recovery command without the server's claim is refused", () =>
  withLead(
    {
      name: "lead-recovery-forged",
      script: ["limit-without-evidence"],
      providers: twoProviders,
    },
    (lead) =>
      Effect.gen(function* () {
        yield* lead.send("first", "start_immediately");
        yield* lead.settle;
        const { first } = yield* lead.read;
        const forged = yield* lead.orchestrator
          .dispatch({
            type: "run.auto-lead.recover",
            commandId: CommandId.make("forged"),
            threadId: lead.threadId,
            messageId: first.userMessageId,
            attachments: [],
            sourceRunId: first.id,
          })
          .pipe(Effect.exit);
        assert.isTrue(forged._tag === "Failure");
        assert.lengthOf(lead.turns, 1);
      }),
  ),
);

it("Claude attests a refusal only for a 429 or 529 before any output token", () => {
  const refused = {
    subtype: "success" as const,
    is_error: true,
    num_turns: 1,
    api_error_status: 429,
    usage: { output_tokens: 0 },
  };
  const limited = { class: "usage_limit" as const };
  assert.equal(claudeServiceRejection(refused, limited), "quota");
  assert.equal(
    claudeServiceRejection({ ...refused, api_error_status: 529 }, { class: "provider_error" }),
    "unavailable",
  );
  assert.isUndefined(claudeServiceRejection({ ...refused, usage: { output_tokens: 3 } }, limited));
  assert.isUndefined(claudeServiceRejection({ ...refused, num_turns: 2 }, limited));
  assert.isUndefined(claudeServiceRejection({ ...refused, local_command: "compact" }, limited));
  assert.isUndefined(claudeServiceRejection({ ...refused, api_error_status: 401 }, limited));
  assert.isUndefined(claudeServiceRejection({ ...refused, api_error_status: null }, limited));
  assert.isUndefined(claudeServiceRejection(refused, { class: "provider_error" }));
  assert.isUndefined(claudeServiceRejection(refused, null));
});

it.effect("a steer into the rejected turn or a workspace failure is never read as a refusal", () =>
  withLead({ name: "lead-recovery-evidence", script: ["hang"], providers: twoProviders }, (lead) =>
    Effect.gen(function* () {
      yield* lead.send("first", "start_immediately");
      yield* lead.settle;
      yield* terminal(lead.turns[0]!, quotaRejection);
      yield* lead.settleEvents;
      const { projection, first } = yield* lead.read;
      const items = projection.turnItems.filter((item) => item.runId === first.id);
      assert.equal(leadRecoveryReason(first, items), "usage_limit");
      assert.isUndefined(
        leadRecoveryReason(
          {
            ...first,
            routing: {
              ...first.routing!,
              review: {
                version: 1,
                starts: 1,
                maxStarts: 2,
                slots: [{ id: "judge", state: "failed" }],
              },
            },
          },
          items,
        ),
        "a replacement must never reset an already charged review",
      );
      const steered = items.map((item) =>
        item.type === "user_message" ? { ...item, inputIntent: "steer" as const } : item,
      );
      assert.isUndefined(leadRecoveryReason(first, steered));
      const workspace = items.map((item) =>
        item.type === "error"
          ? {
              ...item,
              failure: {
                ...item.failure,
                code: ORCHESTRATION_V2_WORKSPACE_PREPARATION_FAILURE_CODE,
              },
            }
          : item,
      );
      assert.isUndefined(leadRecoveryReason(first, workspace));
      const mismatched = items.map((item) =>
        item.type === "error"
          ? { ...item, failure: { ...item.failure, rejection: "unavailable" as const } }
          : item,
      );
      assert.isUndefined(leadRecoveryReason(first, mismatched), "evidence must match the class");
      assert.isUndefined(
        leadRecoveryReason({ ...first, steerWhenReadyRunId: first.id }, items),
        "a steer continuation is outside lead failover",
      );
    }),
  ),
);

it.effect("a shared credential is skipped for a separate account", () =>
  Effect.gen(function* () {
    const providers = [claudeProvider, claudeWorkProvider, codexProvider];
    const unrelated = yield* runSingleSend({
      name: "lead-recovery-peer-control",
      script: ["reject-quota", "complete"],
      providers,
    });
    assert.equal(unrelated.turns[1]?.instanceId, claudeWork, "the sibling account ranks first");
    const shared = yield* runSingleSend({
      name: "lead-recovery-peer-separate",
      script: ["reject-quota", "complete"],
      providers,
      credentialPeers: { [claude]: [claudeWork], [claudeWork]: [claude] },
    });
    assert.deepEqual(
      shared.turns.map((entry) => entry.instanceId),
      [claude, codex],
    );
  }),
);

it.effect("an attachment travels with the replacement only while its content exists", () =>
  Effect.gen(function* () {
    const kept = yield* runSingleSend({
      name: "lead-recovery-attachment",
      script: ["reject-quota", "complete"],
      providers: twoProviders,
      storedAttachment: true,
    });
    assert.lengthOf(kept.turns, 2);
    assert.deepEqual(
      kept.turns[1]!.turn.message.attachments,
      kept.turns[0]!.turn.message.attachments,
    );
    assert.lengthOf(kept.turns[1]!.turn.message.attachments, 1);
    const lost = yield* withLead(
      {
        name: "lead-recovery-attachment-lost",
        script: ["hang", "complete"],
        providers: twoProviders,
        storedAttachment: true,
      },
      (lead) =>
        Effect.gen(function* () {
          yield* lead.send("first", "start_immediately");
          yield* lead.settle;
          yield* terminal(lead.turns[0]!, quotaRejection);
          yield* lead.settleEvents;
          assert.isTrue(Option.exists((yield* lead.read).claim, (c) => c.status === "pending"));
          yield* lead.removeAttachment;
          yield* lead.settle;
          return { ...(yield* lead.read), turns: lead.turns };
        }),
    );
    assert.lengthOf(lost.turns, 1);
    assert.deepEqual(lost.first.routing?.recovery, {
      state: "declined",
      reason: "input_unavailable",
    });
  }),
);

it.effect("a linked caller's rejected lead is never replayed under the server's authority", () =>
  Effect.gen(function* () {
    const result = yield* runSingleSend({
      name: "lead-recovery-linked",
      script: ["reject-quota", "complete"],
      providers: twoProviders,
      linkedSender: true,
    });
    assert.lengthOf(result.turns, 1);
    assert.deepEqual(result.first.routing?.recovery, {
      state: "declined",
      reason: "input_unavailable",
    });
    assert.isTrue(Option.exists(result.claim, (claim) => claim.status === "succeeded"));
  }),
);

it.effect("a scheduled lead's replacement is its one outcome and the queue runs once after", () =>
  withLead(
    {
      name: "lead-recovery-scheduled",
      script: ["hang", "complete", "complete"],
      providers: twoProviders,
      scheduled: true,
    },
    (lead) =>
      Effect.gen(function* () {
        // What the scheduler follows: the first run for its message, then that run's continuations.
        const scheduledOutcome = Effect.gen(function* () {
          const {
            runs: [dispatched],
          } = yield* lead.orchestrator.getThreadRecords(lead.threadId, ["runs"], {
            scheduledRunMessageId: scheduledMessageId,
          });
          const { runs } = yield* lead.orchestrator.getThreadRecords(lead.threadId, ["runs"], {
            runIds: [dispatched!.id],
            includeRestartContinuations: true,
          });
          const run = latestRestartContinuation(runs, dispatched!);
          return {
            dispatched: dispatched!,
            run,
            pending: yield* lead.orchestrator.restartContinuationPending(run),
          };
        });
        yield* lead.send("first", "start_immediately");
        yield* lead.settle;
        yield* lead.send("follow-up", "queue_after_active");
        yield* lead.settleEvents;
        yield* terminal(lead.turns[0]!, {
          class: "provider_error",
          message: "Overloaded.",
          code: "serverOverloaded",
          retryable: true,
          rejection: "unavailable",
        });
        yield* lead.settleEvents;
        const claimed = yield* scheduledOutcome;
        assert.equal(claimed.run.status, "failed");
        assert.isTrue(claimed.pending, "the failure is not reported while a replacement may run");
        yield* lead.settle;
        const settled = yield* scheduledOutcome;
        const { runs } = yield* lead.read;
        assert.equal(settled.dispatched.ordinal, 1);
        assert.equal(settled.run.status, "completed");
        assert.equal(settled.run.routing?.reroutedFrom?.runId, settled.dispatched.id);
        assert.isFalse(settled.pending);
        const followUp = runs.filter(
          (run) => run.userMessageId === MessageId.make("message:follow-up"),
        );
        assert.lengthOf(followUp, 1);
        assert.equal(followUp[0]!.status, "completed");
        assert.deepEqual(
          lead.turns.map((entry) => String(entry.turn.runId)),
          [settled.dispatched.id, settled.run.id, followUp[0]!.id].map(String),
        );
        assert.equal(
          lead.turns[1]!.turn.message.scheduledTaskId,
          lead.turns[0]!.turn.message.scheduledTaskId,
        );
      }),
  ),
);

/** Runs `before` in one server process and `after` in the next, over one database. */
const acrossRestart = <A, E1, E2, E3 = never>(
  input: LeadInput & { readonly scriptAfterRestart: ReadonlyArray<LeadTurn> },
  before: (lead: Lead) => Effect.Effect<unknown, E1, Orchestrator.OrchestratorV2>,
  after: (lead: Lead) => Effect.Effect<A, E2, Orchestrator.OrchestratorV2>,
  options: {
    readonly betweenProcesses?: (database: Lifetime["databaseLayer"]) => Effect.Effect<void, E3>;
    readonly managedPolicy?: ManagedPolicyDocument;
  } = {},
) =>
  Effect.gen(function* () {
    // One database outlives both processes; each builds its own services over it.
    const databaseLayer = Layer.succeedContext(yield* Layer.build(SqlitePersistence.layerMemory));
    const cwd = yield* checkpointWorkspace(input.name);
    yield* withLead(input, (lead) => before(lead).pipe(Effect.orDie), { cwd, databaseLayer });
    if (options.betweenProcesses !== undefined) {
      yield* options.betweenProcesses(databaseLayer).pipe(Effect.orDie);
    }
    return yield* withLead(
      { ...input, script: input.scriptAfterRestart },
      (lead) => after(lead).pipe(Effect.orDie),
      {
        cwd,
        databaseLayer,
        restarted: true,
        ...(options.managedPolicy === undefined ? {} : { managedPolicy: options.managedPolicy }),
      },
    );
  });

/** Leaves the rejected lead with its claim pending when the process ends. */
const rejectAndCrash = (lead: Lead) =>
  Effect.gen(function* () {
    yield* lead.send("first", "start_immediately");
    yield* lead.settle;
    yield* terminal(lead.turns[0]!, quotaRejection);
    yield* lead.settleEvents;
    assert.isTrue(Option.exists((yield* lead.read).claim, (claim) => claim.status === "pending"));
  });

const afterRestart = (lead: Lead) =>
  Effect.gen(function* () {
    yield* lead.settle;
    return { ...(yield* lead.read), turns: lead.turns };
  });

it.effect("a claim pending at a crash starts one replacement after restart", () =>
  Effect.gen(function* () {
    const result = yield* acrossRestart(
      {
        name: "lead-recovery-crash-claimed",
        script: ["hang"],
        scriptAfterRestart: ["complete"],
        providers: twoProviders,
      },
      rejectAndCrash,
      afterRestart,
    );
    assert.lengthOf(result.turns, 1, "only the replacement starts after the restart");
    assert.equal(result.turns[0]!.instanceId, codex);
    assert.lengthOf(result.runs, 2);
    assert.equal(result.first.routing?.recovery?.state, "replaced");
    assert.equal(result.runs.find((run) => run.ordinal === 2)?.status, "completed");
  }),
);

it.effect("a crash between the refusal and its claim is claimed at startup", () =>
  Effect.gen(function* () {
    const result = yield* acrossRestart(
      {
        name: "lead-recovery-crash-unclaimed",
        script: ["hang"],
        scriptAfterRestart: ["complete"],
        providers: twoProviders,
      },
      rejectAndCrash,
      afterRestart,
      {
        // The failure committed but its claim did not.
        betweenProcesses: (database) =>
          Effect.gen(function* () {
            const sql = yield* SqlClient.SqlClient;
            yield* sql`DELETE FROM orchestration_v2_effect_outbox WHERE effect_type = 'auto-lead.recover'`;
          }).pipe(Effect.provide(database)),
      },
    );
    assert.lengthOf(result.turns, 1);
    assert.equal(result.first.routing?.recovery?.state, "replaced");
    assert.isTrue(Option.exists(result.claim, (claim) => claim.status === "succeeded"));
  }),
);

it.effect("a tighter managed ceiling after a restart declines the pending claim", () =>
  Effect.gen(function* () {
    const result = yield* acrossRestart(
      {
        name: "lead-recovery-crash-ceiling",
        script: ["hang"],
        scriptAfterRestart: ["complete"],
        providers: twoProviders,
      },
      rejectAndCrash,
      afterRestart,
      {
        managedPolicy: {
          schemaVersion: 1,
          organization: "Example Corp",
          limits: { maxRuntimeMode: "approval-required" },
        },
      },
    );
    assert.lengthOf(result.turns, 0);
    assert.deepEqual(result.first.routing?.recovery, { state: "declined", reason: "changed" });
  }),
);

it.effect("a replacement committed but never sent is held for a person after a crash", () =>
  Effect.gen(function* () {
    const result = yield* acrossRestart(
      {
        name: "lead-recovery-crash-before-fence",
        script: ["hang"],
        scriptAfterRestart: ["complete"],
        providers: twoProviders,
      },
      (lead) =>
        Effect.gen(function* () {
          yield* rejectAndCrash(lead);
          const { first } = yield* lead.read;
          // The worker's dispatch commits the replacement; the process ends before its start runs.
          yield* lead.orchestrator.dispatch({
            type: "run.auto-lead.recover",
            commandId: CommandId.make(`command:auto-lead-recovery:${first.id}`),
            threadId: lead.threadId,
            messageId: first.userMessageId,
            attachments: [],
            sourceRunId: first.id,
          });
        }),
      afterRestart,
    );
    assert.lengthOf(result.turns, 0, "nothing is sent automatically");
    assert.lengthOf(result.runs, 2);
    const replacement = result.runs.find((run) => run.ordinal === 2)!;
    assert.equal(result.first.routing?.recovery?.state, "replaced");
    assert.equal(replacement.status, "queued");
    assert.isTrue(replacement.queueHeld);
  }),
);

it.effect("a replacement cut after its dispatch fence is never sent again", () =>
  Effect.gen(function* () {
    const result = yield* acrossRestart(
      {
        name: "lead-recovery-crash-after-fence",
        script: ["reject-quota", "hang"],
        scriptAfterRestart: ["complete"],
        providers: twoProviders,
      },
      (lead) =>
        Effect.gen(function* () {
          yield* lead.send("first", "start_immediately");
          yield* lead.settle;
          assert.lengthOf(lead.turns, 2, "the replacement reached its provider");
        }),
      afterRestart,
    );
    const replacement = result.runs.find((run) => run.ordinal === 2)!;
    assert.equal(result.first.routing?.recovery?.state, "replaced");
    // Restart settles the uncertain start visibly; nothing is sent again.
    assert.equal(replacement.status, "cancelled");
    assert.lengthOf(result.turns, 0);
    assert.isUndefined(replacement.routing?.recovery);
    assert.isFalse(
      result.runs.some(
        (run) => run.id !== replacement.id && run.routing?.reroutedFrom !== undefined,
      ),
      "no second replacement",
    );
  }),
);
