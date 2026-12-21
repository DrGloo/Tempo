import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import { Command, Flag } from "effect/cli";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { cases, promptFor } from "./cases.ts";

const encode = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));
const previousRows = Schema.decodeUnknownEffect(
  Schema.fromJsonString(
    Schema.Array(
      Schema.Struct({ id: Schema.String, model: Schema.String, passed: Schema.Boolean }),
    ),
  ),
);
const usage = Schema.Struct({
  input_tokens: Schema.Number,
  output_tokens: Schema.Number,
  cache_creation_input_tokens: Schema.optional(Schema.Number),
  cache_read_input_tokens: Schema.optional(Schema.Number),
});
const parseClaude = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      result: Schema.String,
      is_error: Schema.Boolean,
      usage,
      total_cost_usd: Schema.optional(Schema.Number),
    }),
  ),
);
const parseEvent = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      type: Schema.String,
      item: Schema.optional(
        Schema.Struct({ type: Schema.String, text: Schema.optional(Schema.String) }),
      ),
      usage: Schema.optional(usage),
    }),
  ),
);
export function response(raw: string, claude: boolean) {
  if (claude) {
    const r = parseClaude(raw);
    if (r.is_error) throw new Error("Claude failed");
    return {
      text: r.result,
      input:
        r.usage.input_tokens +
        (r.usage.cache_creation_input_tokens ?? 0) +
        (r.usage.cache_read_input_tokens ?? 0),
      output: r.usage.output_tokens,
      usd: r.total_cost_usd,
    };
  }
  const events = raw
    .trim()
    .split("\n")
    .map((line) => parseEvent(line));
  const u = events.find((e) => e.type === "turn.completed")?.usage;
  const text = events.findLast((e) => e.item?.type === "agent_message")?.item?.text;
  if (!u || !text) throw new Error("No completed Codex response");
  return { text, input: u.input_tokens, output: u.output_tokens };
}
const command = Command.make(
  "auto-handoff",
  {
    model: Flag.String("model"),
    out: Flag.String("out"),
    baseline: Flag.String("baseline").pipe(Flag.withDefault("")),
    fixture: Flag.Literals("case", ["all", ...cases.map((c) => c.id)]).pipe(
      Flag.withDefault("all"),
    ),
    samples: Flag.Int("samples").pipe(Flag.withDefault(3)),
  },
  Effect.fn("autoHandoff.eval")(function* ({ model, out, baseline, fixture, samples }) {
    if (samples < 1) throw new Error("Expected positive sample count");
    const claude = model.startsWith("claude-");
    if (!claude && !model.startsWith("gpt-")) throw new Error("Use a claude- or gpt- model");
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const cwd = yield* fs.makeTempDirectoryScoped();
    const prior = baseline
      ? yield* fs.readFileString(baseline).pipe(Effect.flatMap(previousRows))
      : [];
    const selected = cases.filter((test) => fixture === "all" || test.id === fixture);
    if (baseline) {
      const missing = selected.find(
        (test) => !prior.some((row) => row.id === test.id && row.model === model),
      );
      if (missing) throw new Error("Missing baseline for " + missing.id);
    }
    const rows = [];
    const summary = [];
    yield* fs.makeDirectory(out, { recursive: true });
    for (const test of selected) {
      const before = prior.filter((r) => r.id === test.id && r.model === model);
      const prompt = promptFor(test);
      const args = claude
        ? [
            "-p",
            "--tools",
            "",
            "--strict-mcp-config",
            "--no-session-persistence",
            "--output-format",
            "json",
            "--model",
            model,
            prompt,
          ]
        : [
            "exec",
            "--ignore-user-config",
            "--ephemeral",
            "--skip-git-repo-check",
            "-s",
            "read-only",
            "--json",
            "-m",
            model,
            prompt,
          ];
      let passed = 0;
      let elapsedMs = 0;
      let inputTokens = 0;
      let outputTokens = 0;
      let estimatedUsd: number | undefined;
      for (let sample = 1; sample <= samples; sample++) {
        const start = performance.now();
        const raw = yield* spawner
          .string(
            ChildProcess.make(claude ? "claude" : "codex", args, {
              cwd,
              stdin: "ignore",
              stderr: "inherit",
            }),
          )
          .pipe(Effect.timeout("90 seconds"));
        const result = response(raw, claude);
        const ms = Math.round(performance.now() - start);
        elapsedMs += ms;
        inputTokens += result.input;
        outputTokens += result.output;
        if (result.usd !== undefined) estimatedUsd = (estimatedUsd ?? 0) + result.usd;
        const ok = result.text.trim() === test.answer;
        if (ok) passed++;
        rows.push({
          model,
          id: test.id,
          sample,
          passed: ok,
          ms,
          ...result,
        });
        yield* fs.writeFileString(path.join(out, "results.json"), yield* encode(rows));
      }
      summary.push({
        id: test.id,
        passed,
        samples,
        elapsedMs,
        inputTokens,
        outputTokens,
        estimatedUsd,
        baselinePassed: before.filter((r) => r.passed).length,
        baselineSamples: before.length,
      });
    }
    yield* fs.writeFileString(path.join(out, "summary.json"), yield* encode(summary));
    yield* Effect.log(summary);
    if (summary.some((r) => r.passed * 2 <= r.samples))
      throw new Error("Handoff evaluation failed");
  }, Effect.scoped),
);
if (import.meta.main)
  Command.run(command, { version: "1.0.0" }).pipe(
    Effect.provide(NodeServices.layer),
    NodeRuntime.runMain,
  );
