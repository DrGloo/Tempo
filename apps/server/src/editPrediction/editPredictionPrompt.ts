import { type EditPredictionInput } from "@drgloo/contracts/editPrediction";

export const EDIT_PREDICTION_TAGS = {
  cursor: "<|cursor|>",
  editWindowStart: "<|code_to_edit|>",
  editWindowEnd: "<|/code_to_edit|>",
  currentFileStart: "<|current_file_excerpt|>",
  currentFileEnd: "<|/current_file_excerpt|>",
  editHistoryStart: "<|edit_diff_history|>",
  editHistoryEnd: "<|/edit_diff_history|>",
  editStart: "<EDIT>",
  editEnd: "</EDIT>",
  noChange: "<NO_CHANGE>",
} as const;

const FORBIDDEN_OUTPUT_MARKERS = [
  EDIT_PREDICTION_TAGS.cursor,
  EDIT_PREDICTION_TAGS.editWindowStart,
  EDIT_PREDICTION_TAGS.editWindowEnd,
  EDIT_PREDICTION_TAGS.currentFileStart,
  EDIT_PREDICTION_TAGS.currentFileEnd,
  EDIT_PREDICTION_TAGS.editHistoryStart,
  EDIT_PREDICTION_TAGS.editHistoryEnd,
] as const;

const MIN_PREDICT_MAX_TOKENS = 192;
const MAX_PREDICT_MAX_TOKENS = 1024;
const MAX_REPLACEMENT_GROWTH_CHARS = 2048;

const EDIT_PREDICTION_SYSTEM_PROMPT = `You are a fast inline code edit predictor inside a code editor.
Your job is to predict the developer's next edit inside the section marked by ${EDIT_PREDICTION_TAGS.editWindowStart} and ${EDIT_PREDICTION_TAGS.editWindowEnd}.

You receive:
- ${EDIT_PREDICTION_TAGS.editHistoryStart}...${EDIT_PREDICTION_TAGS.editHistoryEnd}: recent unified diffs showing the developer's edit trajectory (oldest to newest; may include other files).
- ${EDIT_PREDICTION_TAGS.currentFileStart}...${EDIT_PREDICTION_TAGS.currentFileEnd}: an excerpt of the active file containing ${EDIT_PREDICTION_TAGS.editWindowStart}...${EDIT_PREDICTION_TAGS.editWindowEnd} and the caret marked with ${EDIT_PREDICTION_TAGS.cursor}.

Rules:
1. Predict only high-confidence completions at ${EDIT_PREDICTION_TAGS.cursor} or immediate follow-up edits inside ${EDIT_PREDICTION_TAGS.editWindowStart}...${EDIT_PREDICTION_TAGS.editWindowEnd} that continue the developer's intent.
2. Preserve existing indentation, formatting, and surrounding unchanged lines inside ${EDIT_PREDICTION_TAGS.editWindowStart}...${EDIT_PREDICTION_TAGS.editWindowEnd}.
3. Never undo the developer's recent edits unless there is an obvious typo.
4. Never include ${EDIT_PREDICTION_TAGS.cursor}, ${EDIT_PREDICTION_TAGS.editWindowStart}, ${EDIT_PREDICTION_TAGS.editWindowEnd}, or any prose explanation in your answer.

Output format (strict):
- If no edit is warranted, reply with exactly: ${EDIT_PREDICTION_TAGS.noChange}
- Otherwise, reply with ONLY ${EDIT_PREDICTION_TAGS.editStart}, followed by the complete rewritten contents of the ${EDIT_PREDICTION_TAGS.editWindowStart} section, followed by ${EDIT_PREDICTION_TAGS.editEnd}.`;

export interface BuiltEditPredictionPrompt {
  readonly systemPrompt: string;
  readonly userPrompt: string;
  readonly editableText: string;
  readonly maxTokens: number;
}

export function buildEditPredictionPrompt(input: EditPredictionInput): BuiltEditPredictionPrompt {
  const { excerptText, editableRange, cursorOffsetInExcerpt } = input;
  const editableText = excerptText.slice(editableRange.start, editableRange.end);

  const prefix = excerptText.slice(0, editableRange.start);
  const suffix = excerptText.slice(editableRange.end);

  const cursorInEditable =
    cursorOffsetInExcerpt >= editableRange.start && cursorOffsetInExcerpt <= editableRange.end;
  const taggedEditable = cursorInEditable
    ? editableText.slice(0, cursorOffsetInExcerpt - editableRange.start) +
      EDIT_PREDICTION_TAGS.cursor +
      editableText.slice(cursorOffsetInExcerpt - editableRange.start)
    : editableText;

  const taggedExcerpt = cursorInEditable
    ? `${prefix}${EDIT_PREDICTION_TAGS.editWindowStart}\n${taggedEditable}\n${EDIT_PREDICTION_TAGS.editWindowEnd}${suffix}`
    : (() => {
        const before = excerptText.slice(0, cursorOffsetInExcerpt);
        const after = excerptText.slice(cursorOffsetInExcerpt);
        const withCursor = `${before}${EDIT_PREDICTION_TAGS.cursor}${after}`;
        const shift =
          cursorOffsetInExcerpt <= editableRange.start ? EDIT_PREDICTION_TAGS.cursor.length : 0;
        const start = editableRange.start + shift;
        const end = editableRange.end + shift;
        return (
          withCursor.slice(0, start) +
          `${EDIT_PREDICTION_TAGS.editWindowStart}\n` +
          withCursor.slice(start, end) +
          `\n${EDIT_PREDICTION_TAGS.editWindowEnd}` +
          withCursor.slice(end)
        );
      })();

  const historyText =
    input.editHistory.length === 0
      ? ""
      : input.editHistory
          .map((entry) =>
            entry.path && !entry.diff.includes(entry.path)
              ? `File: ${entry.path}\n${entry.diff}`
              : entry.diff,
          )
          .join("\n\n");

  const sections: string[] = [];
  if (historyText.length > 0) {
    sections.push(
      `${EDIT_PREDICTION_TAGS.editHistoryStart}\n${historyText}\n${EDIT_PREDICTION_TAGS.editHistoryEnd}`,
    );
  }
  sections.push(
    `${EDIT_PREDICTION_TAGS.currentFileStart}\npath: ${input.path}\n${taggedExcerpt}\n${EDIT_PREDICTION_TAGS.currentFileEnd}`,
  );

  const estimatedEditableTokens = Math.ceil(editableText.length / 3);
  const maxTokens = Math.min(
    MAX_PREDICT_MAX_TOKENS,
    Math.max(MIN_PREDICT_MAX_TOKENS, estimatedEditableTokens + 192),
  );

  return {
    systemPrompt: EDIT_PREDICTION_SYSTEM_PROMPT,
    userPrompt: sections.join("\n\n"),
    editableText,
    maxTokens,
  };
}

function stripSingleEdgeNewlines(value: string): string {
  let result = value;
  if (result.startsWith("\r\n")) result = result.slice(2);
  else if (result.startsWith("\n")) result = result.slice(1);
  if (result.endsWith("\r\n")) result = result.slice(0, -2);
  else if (result.endsWith("\n")) result = result.slice(0, -1);
  return result;
}

function stripOptionalCodeFence(raw: string): string | null {
  const trimmed = raw.trim();
  const match = /^```[^\r\n]*\r?\n([\s\S]*?)\r?\n?```$/.exec(trimmed);
  if (!match) return null;
  return match[1] ?? "";
}

/**
 * Strictly parse a model's prediction reply into a replacement string for the editable region,
 * or `null` when no change is warranted or the reply is malformed.
 */
export function parseEditPredictionResponse(
  rawResponse: string,
  originalEditableText: string,
): string | null {
  const trimmed = rawResponse.trim();
  if (
    trimmed.length === 0 ||
    trimmed === EDIT_PREDICTION_TAGS.noChange ||
    trimmed === "<NO_EDIT>"
  ) {
    return null;
  }

  let candidate: string | null = null;
  const startIdx = rawResponse.indexOf(EDIT_PREDICTION_TAGS.editStart);
  const endIdx = rawResponse.lastIndexOf(EDIT_PREDICTION_TAGS.editEnd);
  if (startIdx !== -1 && endIdx > startIdx) {
    const before = rawResponse.slice(0, startIdx).trim();
    const after = rawResponse.slice(endIdx + EDIT_PREDICTION_TAGS.editEnd.length).trim();
    if (before.length > 0 || after.length > 0) return null;
    const inner = rawResponse.slice(startIdx + EDIT_PREDICTION_TAGS.editStart.length, endIdx);
    const fenced = stripOptionalCodeFence(inner);
    candidate = fenced !== null ? fenced : stripSingleEdgeNewlines(inner);
  } else {
    const fenced = stripOptionalCodeFence(rawResponse);
    if (fenced !== null) {
      candidate = fenced;
    } else {
      return null;
    }
  }

  if (FORBIDDEN_OUTPUT_MARKERS.some((marker) => candidate.includes(marker))) {
    return null;
  }
  if (
    candidate.includes(EDIT_PREDICTION_TAGS.editStart) ||
    candidate.includes(EDIT_PREDICTION_TAGS.editEnd) ||
    candidate.includes(EDIT_PREDICTION_TAGS.noChange)
  ) {
    return null;
  }

  const maxAllowedLength = Math.max(
    originalEditableText.length * 3 + 256,
    originalEditableText.length + MAX_REPLACEMENT_GROWTH_CHARS,
  );
  if (candidate.length > maxAllowedLength) {
    return null;
  }

  if (candidate === originalEditableText) {
    return null;
  }

  return candidate;
}
