import { describe, expect, it } from "@effect/vitest";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { HttpRouter } from "effect/http";
import { AuthOrchestrationOperateScope } from "@drgloo/contracts/auth";
import { AuthSessionId } from "@drgloo/contracts/baseSchemas";

import * as EnvironmentAuth from "./auth/EnvironmentAuth.ts";
import * as ServerConfig from "./config.ts";
import * as BrowserTraceCollector from "./observability/BrowserTraceCollector.ts";
import * as ServerHttp from "./http.ts";

describe("browser trace collection", () => {
  const authenticated = Layer.mock(EnvironmentAuth.EnvironmentAuth, {
    authenticateHttpRequest: () =>
      Effect.succeed({
        sessionId: AuthSessionId.make("otlp-test"),
        subject: "otlp-test",
        method: "bearer-access-token",
        scopes: [AuthOrchestrationOperateScope],
      }),
  });

  it.effect("records browser spans locally and does not export them", () =>
    Effect.gen(function* () {
      const names: Array<string> = [];
      const layer = ServerHttp.layerBrowserTracesRoute.pipe(
        Layer.provideMerge([
          ServerConfig.layerTest(process.cwd(), { prefix: "http-otlp-test-" }),
          authenticated,
          Layer.mock(BrowserTraceCollector.BrowserTraceCollector, {
            record: (records) =>
              Effect.sync(() => {
                for (const record of records) names.push(record.name);
              }),
          }),
        ]),
        Layer.provide(NodeServices.layer),
      );
      const { handler, dispose } = HttpRouter.toWebHandler(layer, { disableLogger: true });
      const json = JSON.stringify({
        resourceSpans: [
          {
            scopeSpans: [
              {
                spans: [{ name: "browser.work", startTimeUnixNano: "0", endTimeUnixNano: "1000" }],
              },
            ],
          },
        ],
      });
      const response = yield* Effect.promise(() =>
        handler(
          new Request("https://backend.example/api/observability/v1/traces", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: json,
          }),
        ),
      ).pipe(Effect.ensuring(Effect.promise(() => dispose())));
      expect(response.status).toBe(204);
      expect(names).toEqual(["browser.work"]);
    }),
  );
});
