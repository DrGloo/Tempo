import { describe, it, expect } from "vite-plus/test";
import { cases, promptFor } from "./cases.ts";
import { response } from "./run.ts";

describe("Auto handoff evaluation", () => {
  it("keeps the decision, pending plan and failing check together", () => {
    const retry = cases.find((test) => test.id === "retry")!;
    const prompt = promptFor(retry);
    expect(prompt).toContain("37 ms");
    expect(prompt).toContain("2^attempt");
    expect(prompt).toContain("K84");
    expect(prompt).not.toContain(retry.answer);
  });
  it("counts cached input once and rejects partial output", () => {
    const usage = {
      input_tokens: 10,
      output_tokens: 2,
      cache_read_input_tokens: 5,
      cache_creation_input_tokens: 3,
    };
    expect(response(JSON.stringify({ result: "22 96", is_error: false, usage }), true).input).toBe(
      18,
    );
    const message = JSON.stringify({
      type: "item.completed",
      item: { type: "agent_message", text: "22 96" },
    });
    expect(() => response(message, false)).toThrow();
    expect(
      response(message + "\n" + JSON.stringify({ type: "turn.completed", usage }), false).input,
    ).toBe(10);
  });
});
