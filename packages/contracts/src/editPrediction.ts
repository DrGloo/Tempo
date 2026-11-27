import * as Schema from "effect/Schema";
import { NonNegativeInt, ProjectId, TrimmedNonEmptyString } from "./baseSchemas.ts";

const EDIT_PREDICTION_MAX_PATH_LENGTH = 1024;
export const EDIT_PREDICTION_MAX_EXCERPT_LENGTH = 32_768;
export const EDIT_PREDICTION_MAX_HISTORY_ENTRIES = 20;
const EDIT_PREDICTION_MAX_HISTORY_DIFF_LENGTH = 8192;

export const EditPredictionHistorySource = Schema.Literals(["user", "prediction"]);
export type EditPredictionHistorySource = typeof EditPredictionHistorySource.Type;

export const EditPredictionHistoryEntry = Schema.Struct({
  diff: Schema.String.check(Schema.isMaxLength(EDIT_PREDICTION_MAX_HISTORY_DIFF_LENGTH)),
  source: EditPredictionHistorySource,
  path: Schema.optionalKey(
    TrimmedNonEmptyString.check(Schema.isMaxLength(EDIT_PREDICTION_MAX_PATH_LENGTH)),
  ),
});
export type EditPredictionHistoryEntry = typeof EditPredictionHistoryEntry.Type;

export const EditPredictionEditableRange = Schema.Struct({
  start: NonNegativeInt,
  end: NonNegativeInt,
}).check(
  Schema.makeFilter(
    (range) => range.end >= range.start || "Editable range end must be at least start.",
  ),
);
export type EditPredictionEditableRange = typeof EditPredictionEditableRange.Type;

export const EditPredictionInput = Schema.Struct({
  path: TrimmedNonEmptyString.check(Schema.isMaxLength(EDIT_PREDICTION_MAX_PATH_LENGTH)),
  excerptText: Schema.String.check(Schema.isMaxLength(EDIT_PREDICTION_MAX_EXCERPT_LENGTH)),
  cursorOffsetInExcerpt: NonNegativeInt,
  editableRange: EditPredictionEditableRange,
  editHistory: Schema.Array(EditPredictionHistoryEntry).check(
    Schema.isMaxLength(EDIT_PREDICTION_MAX_HISTORY_ENTRIES),
  ),
  projectId: Schema.optionalKey(Schema.NullOr(ProjectId)),
}).check(
  Schema.makeFilter(
    (input) =>
      (input.cursorOffsetInExcerpt <= input.excerptText.length &&
        input.editableRange.end <= input.excerptText.length) ||
      "Cursor and editable range must lie within excerptText.",
  ),
);
export type EditPredictionInput = typeof EditPredictionInput.Type;

export const EditPredictionResult = Schema.Struct({
  replacement: Schema.NullOr(Schema.String),
});
export type EditPredictionResult = typeof EditPredictionResult.Type;

export const EditPredictionErrorReason = Schema.Literals([
  "disabled",
  "no_model",
  "unsupported_provider",
  "sensitive_path",
  "request_failed",
  "timeout",
]);
export type EditPredictionErrorReason = typeof EditPredictionErrorReason.Type;

export class EditPredictionError extends Schema.TaggedError<EditPredictionError>()(
  "EditPredictionError",
  {
    reason: EditPredictionErrorReason,
    detail: Schema.String,
    cause: Schema.optional(Schema.Defect()),
  },
) {
  override get message(): string {
    return this.detail;
  }
}
