// @effect-diagnostics anyUnknownInErrorContext:off - Effect CLI typing erases R/E through Command.run.
import type { OrchestrationV2UserInputQuestion } from "@drgloo/contracts";
import * as Option from "effect/Option";
import { describe, expect, it } from "vite-plus/test";

import { codeFlagsProblem } from "./code.ts";
import {
  applyDeltaFrame,
  isAgentFinished,
  matchAgentTarget,
  parseQuestionReply,
} from "./codeSession.ts";
import { createTerminalInputParser } from "./tui/inputParser.ts";
import { approvalKey, questionDraft, questionKey, REQUEST_ARM_DELAY_MS } from "./tui/requests.ts";

const question = (
  patch: Partial<OrchestrationV2UserInputQuestion> = {},
): OrchestrationV2UserInputQuestion => ({
  id: "q1",
  header: "Pick",
  question: "Which?",
  options: [
    { label: "Alpha", description: "first", value: "a-value" },
    { label: "Beta", description: "second" },
  ],
  ...patch,
});

describe("question answers", () => {
  it("sends the option value, falling back to its label", () => {
    expect(parseQuestionReply(question(), "1")).toEqual({ kind: "answer", value: "a-value" });
    expect(parseQuestionReply(question(), "2")).toEqual({ kind: "answer", value: "Beta" });
  });

  it("sends an array for multi-select", () => {
    expect(parseQuestionReply(question({ multiSelect: true }), "1, 2")).toEqual({
      kind: "answer",
      value: ["a-value", "Beta"],
    });
  });

  it("skips only optional questions and honors a closed option list", () => {
    expect(parseQuestionReply(question(), "").kind).toBe("invalid");
    expect(parseQuestionReply(question({ required: false }), "").kind).toBe("skip");
    expect(parseQuestionReply(question({ allowCustomAnswer: false }), "other").kind).toBe(
      "invalid",
    );
    expect(parseQuestionReply(question(), "other")).toEqual({ kind: "answer", value: "other" });
  });

  it("asks every question and keys answers by question id", () => {
    const questions = [question(), question({ id: "q2", multiSelect: true })];
    const enter = { kind: "key", name: "return" } as const;
    const first = questionKey(questions, questionDraft(questions), enter);
    if (first.kind !== "update") throw new Error(first.kind);
    const toggled = questionKey(questions, first.draft, { kind: "key", name: "char", str: " " });
    if (toggled.kind !== "update") throw new Error(toggled.kind);
    expect(questionKey(questions, toggled.draft, enter)).toEqual({
      kind: "submit",
      answers: { q1: "a-value", q2: ["a-value"] },
    });
  });
});

describe("approval keys", () => {
  const key = (name: "return" | "char", str?: string) => ({ kind: "key", name, str }) as const;

  it("never approves with a bare Enter", () => {
    expect(approvalKey(key("return"), -1, 5_000).kind).toBe("ignore");
  });

  it("ignores decisions typed as the request appears", () => {
    expect(approvalKey(key("char", "a"), -1, REQUEST_ARM_DELAY_MS - 1).kind).toBe("too-soon");
    expect(approvalKey(key("char", "a"), -1, REQUEST_ARM_DELAY_MS)).toEqual({
      kind: "respond",
      decision: "accept",
    });
  });
});

describe("terminal input chunking", () => {
  const feed = (...chunks: Array<Buffer | string>) => {
    const parser = createTerminalInputParser();
    return chunks.flatMap((chunk) => parser.push(chunk));
  };

  it("joins a bracketed paste split inside its body and end marker", () => {
    expect(feed("\x1b[20", "0~hello\r", "world\x1b[2", "01~")).toEqual([
      { kind: "paste", text: "hello\nworld" },
    ]);
  });

  it("joins split escape sequences without leaking text", () => {
    expect(feed("\x1b", "[", "A")).toEqual([{ kind: "key", name: "up" }]);
    expect(feed("\x1b[<64;4", "4;35M")).toEqual([
      { kind: "mouse", button: 64, x: 44, y: 35, release: false },
    ]);
  });

  it("joins a split UTF-8 character", () => {
    const bytes = Buffer.from("é");
    expect(feed(bytes.subarray(0, 1), bytes.subarray(1))).toEqual([
      { kind: "key", name: "char", str: "é" },
    ]);
  });

  it("reports a lone Escape once flushed", () => {
    const parser = createTerminalInputParser();
    expect(parser.push("\x1b")).toEqual([]);
    expect(parser.hasPendingEscape()).toBe(true);
    expect(parser.flush()).toEqual([{ kind: "key", name: "escape" }]);
  });
});

describe("session helpers", () => {
  it("treats only digits as an index and refuses ambiguous prefixes", () => {
    const entries = [{ threadId: "root" }, { threadId: "1abc" }, { threadId: "1abd" }];
    expect(matchAgentTarget(entries, "1")).toEqual({ match: entries[1] });
    expect(matchAgentTarget(entries, "1abd")).toEqual({ match: entries[2] });
    expect(matchAgentTarget(entries, "1ab")).toHaveProperty("error");
  });

  it("does not treat a run waiting on approval as finished", () => {
    expect(isAgentFinished("waiting")).toBe(false);
    expect(isAgentFinished("completed")).toBe(true);
  });

  it("applies overlapping deltas once and reports gaps", () => {
    const texts = new Map([["m1", "Hel"]]);
    const delta = (offset: number, chunk: string) =>
      applyDeltaFrame(texts, {
        kind: "text-delta",
        target: "message",
        id: "m1",
        offset,
        chunk,
      } as Parameters<typeof applyDeltaFrame>[1])?.result.kind;
    expect(delta(2, "llo")).toBe("append");
    expect(texts.get("m1")).toBe("Hello");
    expect(delta(0, "Hel")).toBe("duplicate");
    expect(delta(9, "!")).toBe("gap");
  });

  it("rejects flag combinations that would be ignored", () => {
    const none = Option.none<string>();
    const flags = {
      thread: none,
      provider: none,
      model: none,
      mode: none,
      worktree: none,
      branch: none,
      title: none,
      prompt: none,
      once: false,
    };
    expect(codeFlagsProblem(flags)).toBeUndefined();
    expect(codeFlagsProblem({ ...flags, once: true })).toContain("--prompt");
    expect(
      codeFlagsProblem({ ...flags, thread: Option.some("t"), model: Option.some("m") }),
    ).toContain("--model");
  });
});
