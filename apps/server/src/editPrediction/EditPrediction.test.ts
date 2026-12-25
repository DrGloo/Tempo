import { it } from "@effect/vitest";
import { type EditPredictionInput } from "@drgloo/contracts/editPrediction";
import { ProviderInstanceId } from "@drgloo/contracts/providerInstance";
import { type ServerSettings, type TextGeneratorConfig } from "@drgloo/contracts/settings";
import * as SecretResolver from "@drgloo/secret-provider-core/server/SecretResolver";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Logger from "effect/Logger";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import { expect, vi } from "vite-plus/test";

import * as ServerSettingsService from "../serverSettings.ts";
import * as TextGenerators from "../textGeneration/TextGenerators.ts";
import * as EditPrediction from "./EditPrediction.ts";

const GEN_ID = ProviderInstanceId.make("openai");

const sampleInput: EditPredictionInput = {
  path: "src/app.ts",
  excerptText: "const greeting = 'hel\n",
  cursorOffsetInExcerpt: 21,
  editableRange: { start: 0, end: 21 },
  editHistory: [],
};

const makeLayer = (settings: Partial<ServerSettings>, generator?: Partial<TextGeneratorConfig>) =>
  EditPrediction.layer.pipe(
    Layer.provideMerge(Layer.effect(TextGenerators.TextGenerators, TextGenerators.make)),
    Layer.provideMerge(
      ServerSettingsService.layerTest({
        inlineSuggestionsEnabled: true,
        inlineSuggestionsModelSelection: { instanceId: GEN_ID, model: "gpt-4.1-mini" },
        textGenerators: generator
          ? {
              [GEN_ID]: {
                kind: "openaiCompatible",
                baseUrl: "https://api.test/v1",
                apiKey: "secret-key",
                enabled: true,
                ...generator,
              },
            }
          : {
              [GEN_ID]: {
                kind: "openaiCompatible",
                baseUrl: "https://api.test/v1",
                apiKey: "secret-key",
                enabled: true,
              },
            },
        ...settings,
      }),
    ),
    Layer.provide(FetchHttpClient.layer),
    Layer.provide(Layer.mock(SecretResolver.SecretResolver)({})),
  );

it.effect("rejects predictions when disabled without calling any model", () =>
  Effect.gen(function* () {
    const upstream = vi.fn<typeof fetch>();
    const service = yield* EditPrediction.EditPrediction.pipe(
      Effect.provide(makeLayer({ inlineSuggestionsEnabled: false })),
    );
    const error = yield* Effect.flip(
      service.predict(sampleInput).pipe(Effect.provideService(FetchHttpClient.Fetch, upstream)),
    );
    expect(error.reason).toBe("disabled");
    expect(upstream).not.toHaveBeenCalled();
  }),
);

it.effect("rejects predictions when no model is selected or selection is a CLI provider", () =>
  Effect.gen(function* () {
    const upstream = vi.fn<typeof fetch>();
    const noModel = yield* EditPrediction.EditPrediction.pipe(
      Effect.provide(makeLayer({ inlineSuggestionsModelSelection: null })),
    );
    const err1 = yield* Effect.flip(
      noModel.predict(sampleInput).pipe(Effect.provideService(FetchHttpClient.Fetch, upstream)),
    );
    expect(err1.reason).toBe("no_model");

    const cliSelection = yield* EditPrediction.EditPrediction.pipe(
      Effect.provide(
        makeLayer({
          inlineSuggestionsModelSelection: {
            instanceId: ProviderInstanceId.make("codex"),
            model: "gpt-5",
          },
        }),
      ),
    );
    const err2 = yield* Effect.flip(
      cliSelection
        .predict(sampleInput)
        .pipe(Effect.provideService(FetchHttpClient.Fetch, upstream)),
    );
    expect(err2.reason).toBe("unsupported_provider");
    expect(upstream).not.toHaveBeenCalled();
  }),
);

it.effect("refuses sensitive file paths on the server without calling any model", () =>
  Effect.gen(function* () {
    const upstream = vi.fn<typeof fetch>();
    const service = yield* EditPrediction.EditPrediction.pipe(Effect.provide(makeLayer({})));
    const error = yield* Effect.flip(
      service
        .predict({ ...sampleInput, path: "apps/server/.env.production" })
        .pipe(Effect.provideService(FetchHttpClient.Fetch, upstream)),
    );
    expect(error.reason).toBe("sensitive_path");
    expect(upstream).not.toHaveBeenCalled();
  }),
);

it.effect("retries once without predicted output on HTTP 400 and remembers it per generator", () =>
  Effect.gen(function* () {
    const bodies: Array<Record<string, unknown>> = [];
    const upstream = vi.fn<typeof fetch>(async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      bodies.push(body);
      if ("prediction" in body) {
        return Response.json({ error: { message: "Unknown field: prediction" } }, { status: 400 });
      }
      return Response.json({
        choices: [
          {
            finish_reason: "stop",
            message: { content: "<EDIT>\nconst greeting = 'hello';\n</EDIT>" },
          },
        ],
      });
    });

    const service = yield* EditPrediction.EditPrediction.pipe(Effect.provide(makeLayer({})));
    const first = yield* service
      .predict(sampleInput)
      .pipe(Effect.provideService(FetchHttpClient.Fetch, upstream));
    expect(first).toEqual({ replacement: "const greeting = 'hello';" });
    expect(bodies).toHaveLength(2);
    expect(bodies[0]).toHaveProperty("prediction");
    expect(bodies[1]).not.toHaveProperty("prediction");

    const second = yield* service
      .predict(sampleInput)
      .pipe(Effect.provideService(FetchHttpClient.Fetch, upstream));
    expect(second).toEqual({ replacement: "const greeting = 'hello';" });
    expect(bodies).toHaveLength(3);
    expect(bodies[2]).not.toHaveProperty("prediction");
  }),
);

it.effect("returns null replacement on malformed model output and logs no excerpt content", () =>
  Effect.gen(function* () {
    const logged: string[] = [];
    const captureLogger = Logger.make(({ message }) => {
      logged.push(String(message));
    });
    const upstream = vi.fn<typeof fetch>(async () =>
      Response.json({
        choices: [
          {
            finish_reason: "stop",
            message: { content: "I think you should finish the string." },
          },
        ],
      }),
    );

    const service = yield* EditPrediction.EditPrediction.pipe(Effect.provide(makeLayer({})));
    const result = yield* service
      .predict(sampleInput)
      .pipe(
        Effect.provideService(FetchHttpClient.Fetch, upstream),
        Effect.provide(Logger.layer([captureLogger])),
      );
    expect(result).toEqual({ replacement: null });
    expect(logged.join("\n")).not.toContain("greeting");
  }),
);

it.effect("aborts the upstream HTTP fetch when the prediction fiber is interrupted", () =>
  Effect.gen(function* () {
    let aborted = false;
    let startedResolve: (() => void) | undefined;
    const started = new Promise<void>((resolve) => {
      startedResolve = resolve;
    });

    const upstream = vi.fn<typeof fetch>((_url, init) => {
      startedResolve?.();
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          aborted = true;
          reject(new DOMException("Aborted", "AbortError"));
        });
      });
    });

    const service = yield* EditPrediction.EditPrediction.pipe(Effect.provide(makeLayer({})));
    const fiber = yield* Effect.forkChild(
      service.predict(sampleInput).pipe(Effect.provideService(FetchHttpClient.Fetch, upstream)),
    );
    yield* Effect.promise(() => started);
    yield* Fiber.interrupt(fiber);
    expect(aborted).toBe(true);
  }),
);
