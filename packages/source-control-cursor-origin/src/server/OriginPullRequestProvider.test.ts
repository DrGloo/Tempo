import { assert, describe, it } from "@effect/vitest";
<<<<<<< tempo
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
=======
import { Effect, Schema } from "effect";
import { TestClock } from "effect/testing";
>>>>>>> upstream

import { OriginCli } from "./OriginCli.ts";
import { make } from "./OriginPullRequestProvider.ts";

<<<<<<< tempo
const createdAt = "2026-01-01T00:00:00.000Z";

const responseFor = (path: string, comments: ReadonlyArray<unknown>) => {
  if (path.includes("/comments")) return { comments };
  if (path.includes("/reviews")) return { reviews: [] };
  if (path.includes("/commits")) return { commits: [] };
  return {
    number: 1,
    title: "Fixture",
    webUrl: "https://cursor.com/codebase/acme/repo/pull/1",
    head: { ref: "feature", sha: "a".repeat(40) },
    base: { ref: "main", sha: "b".repeat(40) },
  };
};

const fakeCli = (comments: ReadonlyArray<unknown>) =>
  OriginCli.of({
    api: (input, schema) =>
      Schema.decodeEffect(schema)(responseFor(input.path, comments)).pipe(Effect.orDie),
    execute: () => Effect.succeed("{}"),
    viewer: () => Effect.succeed("viewer"),
    personalNamespace: () => Effect.succeed("viewer"),
    resolveRepository: () => Effect.succeed("acme/repo"),
  });

describe("getChangeRequestActivity", () => {
  it.effect("anchors review threads to Origin's line range", () =>
    Effect.gen(function* () {
      const provider = yield* make;
      const activity = yield* provider.getChangeRequestActivity({
        cwd: "/repo",
        repository: "acme/repo",
        host: "origin.cursor.com",
        number: 1,
      });
      const lines = Object.fromEntries(
        activity.reviewThreads.map((reviewThread) => [reviewThread.id, reviewThread.line]),
      );
      // Origin sends endLine 0 for a single-line thread.
      assert.deepStrictEqual(lines, { single: 12, range: 14 });
    }).pipe(
      Effect.provideService(
        OriginCli,
        fakeCli([
          {
            id: "comment-single",
            thread: { id: "single", path: "file.ts", side: "right", startLine: 12, endLine: 0 },
            body: "single",
            createdAt,
          },
          {
            id: "comment-range",
            thread: { id: "range", path: "file.ts", side: "right", startLine: 12, endLine: 14 },
            body: "range",
            createdAt,
          },
        ]),
      ),
      Effect.scoped,
    ),
=======
const head = "a".repeat(40);
const baseB = "b".repeat(40);
const baseC = "c".repeat(40);
const preparedBase = "d".repeat(40);

describe("OriginPullRequestProvider.getChangeRequest", () => {
  it.effect("does not keep a verdict Origin gave for a base other than the tip read", () =>
    Effect.gen(function* () {
      const verdicts = [
        { verdict: "blocked", baseSha: baseC, blockers: [{ kind: "merge_conflict" }] },
        { verdict: "mergeable", baseSha: baseB, blockers: [] },
      ];
      let mergeabilityReads = 0;
      const cli = OriginCli.of({
        api: (input, schema) =>
          Effect.suspend(() => {
            const data: unknown =
              input.operation === "getPullRequest"
                ? {
                    number: 1,
                    state: "open",
                    title: "Fixture",
                    webUrl: "https://cursor.com/codebase/fixture/repo/pull/1",
                    head: { ref: "feature", sha: head },
                    base: { ref: "main", sha: preparedBase },
                    version: {
                      headSha: head,
                      baseSha: preparedBase,
                      potentialMergeCommit: { state: "prepared", baseSha: preparedBase },
                    },
                  }
                : input.operation === "getRepository"
                  ? { name: "repo" }
                  : input.operation === "listChecks"
                    ? { checkRuns: [] }
                    : input.operation === "getBaseTip"
                      ? { object: { sha: baseB } }
                      : input.operation === "getMergeability"
                        ? { headSha: head, baseRef: "main", ...verdicts[mergeabilityReads++] }
                        : undefined;
            return data === undefined
              ? Effect.die(new Error(`unexpected operation ${input.operation}`))
              : Schema.decodeEffect(schema)(data).pipe(Effect.orDie);
          }),
        execute: () => Effect.succeed("{}"),
        viewer: () => Effect.succeed("fixture"),
        personalNamespace: () => Effect.succeed("fixture"),
        resolveRepository: () => Effect.succeed("fixture/repo"),
      });

      const provider = yield* make.pipe(Effect.provideService(OriginCli, cli));
      const input = { cwd: "/fixture", host: "cursor.com", repository: "fixture/repo", number: 1 };
      // Origin evaluated the head against C, a base pushed after the tip B was read.
      yield* provider.getChangeRequest(input);
      // Past every short-lived read cache; the base's tip is B again.
      yield* TestClock.adjust("3 seconds");
      const detail = yield* provider.getChangeRequest(input);

      assert.strictEqual(detail.mergeability, "mergeable");
    }),
>>>>>>> upstream
  );
});
