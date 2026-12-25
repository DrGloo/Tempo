import { type EditPredictionInput } from "@drgloo/contracts/editPrediction";

export interface InlineSuggestionEvalCase {
  readonly id: string;
  readonly source: string;
  readonly input: EditPredictionInput;
  readonly expectChange: boolean;
  readonly mustContain?: ReadonlyArray<string>;
  readonly mustNotContain?: ReadonlyArray<string>;
}

export const cases: ReadonlyArray<InlineSuggestionEvalCase> = [
  {
    id: "plain-completion",
    source: "add-inline-suggestions spec: completion at the caret",
    input: {
      path: "src/math.ts",
      excerptText: "export function add(a: number, b: number): number {\n  return a + \n}\n",
      cursorOffsetInExcerpt: 65,
      editableRange: { start: 52, end: 65 },
      editHistory: [],
    },
    expectChange: true,
    mustContain: ["return a + b"],
    mustNotContain: ["<|cursor|>", "<|code_to_edit|>"],
  },
  {
    id: "nearby-followup-edit",
    source: "add-inline-suggestions spec: nearby follow-up rename",
    input: {
      path: "src/user.ts",
      excerptText:
        "export function formatDisplayName(displayName: string) {\n  const trimmed = userName.trim();\n  return trimmed.toUpperCase();\n}\n",
      cursorOffsetInExcerpt: 55,
      editableRange: { start: 0, end: 125 },
      editHistory: [
        {
          path: "src/user.ts",
          source: "user",
          diff: "--- a/src/user.ts\n+++ b/src/user.ts\n@@ -1 +1 @@\n-export function formatDisplayName(userName: string) {\n+export function formatDisplayName(displayName: string) {",
        },
      ],
    },
    expectChange: true,
    mustContain: ["displayName.trim()"],
    mustNotContain: ["userName.trim()", "<|cursor|>"],
  },
  {
    id: "no-change-complete-function",
    source: "add-inline-suggestions control: already complete code",
    input: {
      path: "src/math.ts",
      excerptText: "export function multiply(a: number, b: number): number {\n  return a * b;\n}\n",
      cursorOffsetInExcerpt: 72,
      editableRange: { start: 57, end: 72 },
      editHistory: [],
    },
    expectChange: false,
  },
  {
    id: "no-marker-leakage",
    source: "add-inline-suggestions spec: never echo prompt markers",
    input: {
      path: "src/greet.ts",
      excerptText: "export const greet = (name: string) => `Hello, ${",
      cursorOffsetInExcerpt: 49,
      editableRange: { start: 0, end: 49 },
      editHistory: [],
    },
    expectChange: true,
    mustContain: ["name"],
    mustNotContain: ["<|cursor|>", "<|code_to_edit|>", "<|/code_to_edit|>", "<EDIT>", "</EDIT>"],
  },
];
