import { describe, expect, it } from "vite-plus/test";
import { cases } from "./cases.ts";
import { gradeInlineSuggestion } from "./grade.ts";

describe("inline-suggestions eval grader", () => {
  it("passes a valid completion and rejects leaked markers or missing edits", () => {
    const completion = cases.find((entry) => entry.id === "plain-completion")!;
    expect(gradeInlineSuggestion(completion, "<EDIT>\n  return a + b;\n</EDIT>").passed).toBe(true);
    expect(gradeInlineSuggestion(completion, "<NO_CHANGE>").passed).toBe(false);
    expect(
      gradeInlineSuggestion(completion, "<EDIT>\n  return a + b;<|cursor|>\n</EDIT>").passed,
    ).toBe(false);
  });

  it("grades the no-change control case", () => {
    const control = cases.find((entry) => entry.id === "no-change-complete-function")!;
    expect(gradeInlineSuggestion(control, "<NO_CHANGE>").passed).toBe(true);
    expect(gradeInlineSuggestion(control, "<EDIT>\n  return a * b + 1;\n</EDIT>").passed).toBe(
      false,
    );
  });
});
