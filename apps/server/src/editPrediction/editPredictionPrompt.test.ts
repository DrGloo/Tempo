import { describe, expect, it } from "vite-plus/test";
import {
  buildEditPredictionPrompt,
  EDIT_PREDICTION_TAGS,
  parseEditPredictionResponse,
} from "./editPredictionPrompt.ts";

describe("editPredictionPrompt", () => {
  it("marks editable window, cursor position, and edit history", () => {
    const excerpt = "function add(a: number, b: number) {\n  return a + \n}\n";
    const editableStart = excerpt.indexOf("  return");
    const editableEnd = excerpt.indexOf("\n}");
    const cursorOffset = excerpt.indexOf("\n}");

    const built = buildEditPredictionPrompt({
      path: "src/math.ts",
      excerptText: excerpt,
      cursorOffsetInExcerpt: cursorOffset,
      editableRange: { start: editableStart, end: editableEnd },
      editHistory: [
        {
          diff: "--- a/src/math.ts\n+++ b/src/math.ts\n@@ -1 +1 @@\n-function sum\n+function add",
          source: "user",
        },
      ],
    });

    expect(built.editableText).toBe("  return a + ");
    expect(built.userPrompt).toContain(EDIT_PREDICTION_TAGS.editHistoryStart);
    expect(built.userPrompt).toContain(EDIT_PREDICTION_TAGS.editWindowStart);
    expect(built.userPrompt).toContain(`  return a + ${EDIT_PREDICTION_TAGS.cursor}`);
    expect(built.userPrompt).toContain("path: src/math.ts");
    expect(built.maxTokens).toBeGreaterThanOrEqual(192);
  });

  it("parses <EDIT> responses and strips single edge newlines", () => {
    const original = "  return a + ";
    expect(parseEditPredictionResponse("<EDIT>\n  return a + b;\n</EDIT>", original)).toBe(
      "  return a + b;",
    );
  });

  it("strips an optional code fence", () => {
    const original = "  return a + ";
    expect(parseEditPredictionResponse("```ts\n  return a + b;\n```", original)).toBe(
      "  return a + b;",
    );
  });

  it("returns null for <NO_CHANGE>, identical text, prose, leaked markers, or oversized output", () => {
    const original = "const x = 1;";
    expect(parseEditPredictionResponse("<NO_CHANGE>", original)).toBeNull();
    expect(parseEditPredictionResponse("<NO_EDIT>", original)).toBeNull();
    expect(parseEditPredictionResponse("<EDIT>\nconst x = 1;\n</EDIT>", original)).toBeNull();
    expect(
      parseEditPredictionResponse("Sure! Here is the updated code:\nconst x = 2;", original),
    ).toBeNull();
    expect(
      parseEditPredictionResponse("<EDIT>\nconst x = 1;<|cursor|>\n</EDIT>", original),
    ).toBeNull();
    expect(
      parseEditPredictionResponse(`<EDIT>\n${"x".repeat(5000)}\n</EDIT>`, original),
    ).toBeNull();
  });
});
