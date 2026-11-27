import { parseEditPredictionResponse } from "../../apps/server/src/editPrediction/editPredictionPrompt.ts";
import type { InlineSuggestionEvalCase } from "./cases.ts";

export interface InlineSuggestionGradeResult {
  readonly passed: boolean;
  readonly replacement: string | null;
  readonly reasons: ReadonlyArray<string>;
}

export function gradeInlineSuggestion(
  evalCase: InlineSuggestionEvalCase,
  rawResponse: string,
): InlineSuggestionGradeResult {
  const editableText = evalCase.input.excerptText.slice(
    evalCase.input.editableRange.start,
    evalCase.input.editableRange.end,
  );
  const replacement = parseEditPredictionResponse(rawResponse, editableText);
  const reasons: string[] = [];

  if (evalCase.expectChange && replacement === null) {
    reasons.push("Expected a replacement edit, got no change.");
  }
  if (!evalCase.expectChange && replacement !== null) {
    reasons.push("Expected no change, got a replacement edit.");
  }
  if (replacement !== null) {
    for (const needle of evalCase.mustContain ?? []) {
      if (!replacement.includes(needle)) {
        reasons.push(`Replacement missing expected substring: ${needle}`);
      }
    }
    for (const forbidden of evalCase.mustNotContain ?? []) {
      if (replacement.includes(forbidden)) {
        reasons.push(`Replacement leaked forbidden substring: ${forbidden}`);
      }
    }
  }

  return {
    passed: reasons.length === 0,
    replacement,
    reasons,
  };
}
