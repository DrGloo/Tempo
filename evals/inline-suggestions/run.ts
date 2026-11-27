import * as NodeUtil from "node:util";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import { buildEditPredictionPrompt } from "../../apps/server/src/editPrediction/editPredictionPrompt.ts";
import { TEXT_GENERATOR_DRIVERS } from "../../apps/server/src/textGeneration/textGeneratorDrivers.ts";
import { cases } from "./cases.ts";
import { gradeInlineSuggestion } from "./grade.ts";

const encodeRows = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

const { values } = NodeUtil.parseArgs({
  options: {
    out: { type: "string" },
    model: { type: "string" },
    baseUrl: { type: "string", default: "https://api.openai.com/v1" },
    kind: { type: "string", default: "openaiCompatible" },
    case: { type: "string" },
    samples: { type: "string", default: "3" },
  },
});

const out = values.out;
const model = values.model;
const samples = Number(values.samples);
const kind = values.kind === "anthropic" ? "anthropic" : "openaiCompatible";
const apiKey =
  kind === "anthropic" ? (process.env.ANTHROPIC_API_KEY ?? "") : (process.env.OPENAI_API_KEY ?? "");
const fixtures = cases.filter((fixture) => !values.case || fixture.id === values.case);

if (!out || !model || !fixtures.length || !Number.isSafeInteger(samples) || samples < 1) {
  throw new Error(
    "Use --out <dir> --model <id> [--baseUrl <url>] [--kind openaiCompatible|anthropic] [--case <id>] [--samples <count>].",
  );
}

await Effect.runPromise(
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const driver = TEXT_GENERATOR_DRIVERS[kind];
    const connection = { baseUrl: values.baseUrl, apiKey, label: kind };
    const rows = [];

    for (const fixture of fixtures) {
      const built = buildEditPredictionPrompt(fixture.input);
      for (let sample = 1; sample <= samples; sample += 1) {
        const raw = yield* driver.predict(connection, model, {
          systemPrompt: built.systemPrompt,
          userPrompt: built.userPrompt,
          predictedOutput: built.editableText,
          maxTokens: built.maxTokens,
        });
        const graded = gradeInlineSuggestion(fixture, raw);
        rows.push({ id: fixture.id, sample, ...graded });
      }
    }

    yield* fs.makeDirectory(out, { recursive: true });
    yield* fs.writeFileString(path.join(out, "results.json"), yield* encodeRows(rows));
  }).pipe(Effect.provide(Layer.merge(NodeServices.layer, FetchHttpClient.layer))),
);
