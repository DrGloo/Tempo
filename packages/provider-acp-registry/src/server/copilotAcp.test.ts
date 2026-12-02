import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import type * as AcpSchema from "effect-acp/compat";
import type { AcpAdapterV2ExtensionContext } from "@drgloo/provider-acp/server/adapter";

import { makeCopilotSubagentRouting } from "./copilotAcp.ts";

interface SessionEvent {
  readonly sessionId: string;
  readonly type: string;
  readonly agentId?: string;
  readonly data?: Record<string, unknown>;
}

const makeRouting = Effect.fnUntraced(function* () {
  const routing = makeCopilotSubagentRouting();
  let deliver: ((event: SessionEvent) => Effect.Effect<void>) | undefined;
  yield* routing.registerExtensions({
    runtime: {
      handleExtNotification: (_method: string, _schema: unknown, handler: typeof deliver) => {
        deliver = handler;
        return Effect.void;
      },
    },
    reportForegroundWork: () => Effect.void,
  } as unknown as AcpAdapterV2ExtensionContext);
  return {
    routing,
    send: (event: SessionEvent) =>
      deliver === undefined ? Effect.die("no deliver handler") : deliver(event),
  };
});

const toolUpdate = (agentId: string): AcpSchema.SessionNotification => ({
  sessionId: "session-1",
  update: {
    sessionUpdate: "tool_call",
    toolCallId: "view-a",
    title: "Viewing a.txt",
    kind: "read",
    status: "completed",
    _meta: { "github.com/copilot": { agentId } },
  },
});

it.effect(
  "routes a subagent's updates to its task from the turn_start that names the parent tool call",
  () =>
    Effect.gen(function* () {
      const { routing, send } = yield* makeRouting();
      yield* send({
        sessionId: "session-1",
        type: "assistant.turn_start",
        agentId: "agent-a",
        data: { parentToolCallId: "task-a" },
      });

      assert.strictEqual(
        routing.normalizeSessionUpdate(toolUpdate("agent-a")).sessionId,
        "copilot-task:task-a",
      );
    }),
);

it.effect("leaves updates on the parent session when no event names the agent's task", () =>
  Effect.gen(function* () {
    const { routing, send } = yield* makeRouting();
    yield* send({
      sessionId: "session-1",
      type: "assistant.turn_start",
      agentId: "agent-a",
      data: {},
    });

    assert.strictEqual(
      routing.normalizeSessionUpdate(toolUpdate("agent-a")).sessionId,
      "session-1",
    );
  }),
);
