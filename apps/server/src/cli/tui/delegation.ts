// /delegate, /fanout and /wait for the full-screen TUI.
import { type ProjectId, type ThreadId } from "@drgloo/contracts/baseSchemas";
import { type RuntimeMode } from "@drgloo/contracts/providerPolicy";
import { type ServerProvider } from "@drgloo/contracts/server";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Result from "effect/Result";

import type { CodeServerConnection } from "../codeClient.ts";
import type { AgentListEntry, CodeSlashCommand } from "../codeFormatting.ts";
import {
  delegateTask,
  describeUnfinishedAgents,
  fanOutTask,
  waitForAgents,
  type CodeCliError,
} from "../codeSession.ts";
import type { createThreadView } from "./threadView.ts";

export function createDelegation(ui: {
  readonly connection: CodeServerConnection;
  readonly projectId: () => ProjectId;
  readonly view: ReturnType<typeof createThreadView>;
  readonly now: () => number;
  readonly providers: () => ReadonlyArray<ServerProvider>;
  readonly setProviders: (providers: ReadonlyArray<ServerProvider>) => void;
  readonly refreshProviders: () => Effect.Effect<void, CodeCliError>;
  readonly refreshAgents: () => Effect.Effect<ReadonlyArray<AgentListEntry>, CodeCliError>;
  readonly runtimeMode: () => RuntimeMode;
  readonly rootThreadId: () => ThreadId;
  /** The live list for this session; replaced on `/new` and `/resume`. */
  readonly delegatedIds: () => Array<ThreadId>;
  readonly onEnabling: (label: string) => void;
  readonly showToast: (text: string) => void;
  readonly appendEntry: (kind: "system" | "error", text: string) => void;
  readonly scrollToEnd: () => void;
}) {
  let waitFiber: Fiber.Fiber<unknown, unknown> | undefined;

  const launchContext = (worktree: string | undefined) => ({
    connection: ui.connection,
    projectId: ui.projectId(),
    runtimeMode: ui.runtimeMode(),
    providers: ui.providers(),
    worktree,
    onEnabling: ui.onEnabling,
  });

  const delegate = Effect.fn("cli.code.tui.delegate")(function* (
    command: Extract<CodeSlashCommand, { type: "delegate" }>,
  ) {
    yield* ui.refreshProviders();
    const delegatedIds = ui.delegatedIds();
    const launched = yield* delegateTask({
      ...launchContext(command.worktree),
      target: command.target,
      task: command.task,
    });
    ui.setProviders(launched.providers);
    delegatedIds.push(launched.threadId);
    ui.appendEntry(
      "system",
      `⚡ Delegated to ${launched.target.providerInstanceId}/${launched.target.model} (${launched.threadId.slice(0, 8)}): ${command.task}`,
    );
    yield* ui.refreshAgents();
  });

  const fanOut = Effect.fn("cli.code.tui.fanOut")(function* (
    command: Extract<CodeSlashCommand, { type: "fanout" }>,
  ) {
    yield* ui.refreshProviders();
    const delegatedIds = ui.delegatedIds();
    const result = yield* fanOutTask({
      ...launchContext(command.worktree),
      targets: command.targets,
      task: command.task,
    });
    ui.setProviders(result.providers);
    for (const launch of result.launches) {
      const label = `${launch.target.providerInstanceId}/${launch.target.model}`;
      if (Result.isSuccess(launch.result)) {
        delegatedIds.push(launch.result.success);
        ui.appendEntry("system", `⚡ Launched ${label} (${launch.result.success.slice(0, 8)})`);
      } else {
        ui.appendEntry("error", `${label}: ${launch.result.failure.message}`);
      }
    }
    yield* ui.refreshAgents();
  });

  const cancelWait = Effect.fn("cli.code.tui.cancelWait")(function* (options?: {
    readonly quiet: boolean;
  }) {
    const fiber = waitFiber;
    waitFiber = undefined;
    if (fiber === undefined) return;
    yield* Fiber.interrupt(fiber);
    if (options?.quiet !== true) ui.showToast("Stopped waiting. The agents keep running.");
  });

  const startWait = Effect.fn("cli.code.tui.startWait")(function* () {
    yield* cancelWait({ quiet: true });
    const rootThreadId = ui.rootThreadId();
    const agents = yield* ui.refreshAgents();
    if (agents.every((agent) => agent.threadId === rootThreadId)) {
      ui.showToast("No delegated agents in this session.");
      return;
    }
    ui.showToast("Waiting for delegated agents… (Esc stops waiting)");
    waitFiber = yield* waitForAgents({
      connection: ui.connection,
      rootThreadId,
      delegatedIds: ui.delegatedIds(),
      onProgress: (unfinished, total) => {
        ui.view.statusLabel = describeUnfinishedAgents(unfinished, total);
        ui.showToast(ui.view.statusLabel);
      },
    }).pipe(
      Effect.tap((results) =>
        Effect.sync(() => {
          waitFiber = undefined;
          for (const { entry, reply } of results) {
            ui.view.entries.push({
              id: `wait:${entry.threadId}:${ui.now()}`,
              kind: "assistant",
              header: `⚡ ${entry.provider}/${entry.model} [${entry.status}]`,
              text: reply?.trim() || "(no reply)",
            });
          }
          ui.scrollToEnd();
        }),
      ),
      Effect.catch((error) =>
        Effect.sync(() => {
          waitFiber = undefined;
          ui.appendEntry("error", error.message);
        }),
      ),
      Effect.forkScoped,
    );
  });

  return { delegate, fanOut, startWait, cancelWait, isWaiting: () => waitFiber !== undefined };
}
