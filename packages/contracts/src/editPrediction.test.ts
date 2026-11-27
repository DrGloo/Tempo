import { describe, expect, it } from "vite-plus/test";
import * as Schema from "effect/Schema";
import {
  AuthFilesystemWriteScope,
  CLIENT_GUARDED_RPC_SCOPES,
  DEFAULT_SERVER_SETTINGS,
  EDIT_PREDICTION_MAX_EXCERPT_LENGTH,
  EDIT_PREDICTION_MAX_HISTORY_ENTRIES,
  EditPredictionInput,
  ServerSettings,
  WS_METHODS,
} from "./index.ts";

const decodeServerSettings = Schema.decodeSync(ServerSettings);
const decodeEditPredictionInput = Schema.decodeUnknownSync(EditPredictionInput);

describe("edit prediction contracts", () => {
  it("defaults inlineSuggestionsEnabled to false and inlineSuggestionsModelSelection to null", () => {
    const decoded = decodeServerSettings({});
    expect(decoded.inlineSuggestionsEnabled).toBe(false);
    expect(decoded.inlineSuggestionsModelSelection).toBeNull();
    expect(DEFAULT_SERVER_SETTINGS.inlineSuggestionsEnabled).toBe(false);
    expect(DEFAULT_SERVER_SETTINGS.inlineSuggestionsModelSelection).toBeNull();
  });

  it("guards projects.predictEdit with workspace file write scope", () => {
    expect(CLIENT_GUARDED_RPC_SCOPES[WS_METHODS.projectsPredictEdit]).toBe(
      AuthFilesystemWriteScope,
    );
  });

  it("validates EditPredictionInput bounds and range consistency", () => {
    expect(
      decodeEditPredictionInput({
        path: "src/app.ts",
        excerptText: "const x = 1;\n",
        cursorOffsetInExcerpt: 12,
        editableRange: { start: 0, end: 12 },
        editHistory: [{ diff: "--- a/src/app.ts\n+++ b/src/app.ts\n", source: "user" }],
      }).path,
    ).toBe("src/app.ts");

    expect(() =>
      decodeEditPredictionInput({
        path: "src/app.ts",
        excerptText: "x".repeat(EDIT_PREDICTION_MAX_EXCERPT_LENGTH + 1),
        cursorOffsetInExcerpt: 0,
        editableRange: { start: 0, end: 0 },
        editHistory: [],
      }),
    ).toThrow();

    expect(() =>
      decodeEditPredictionInput({
        path: "src/app.ts",
        excerptText: "const x = 1;",
        cursorOffsetInExcerpt: 99,
        editableRange: { start: 0, end: 5 },
        editHistory: [],
      }),
    ).toThrow();

    expect(() =>
      decodeEditPredictionInput({
        path: "src/app.ts",
        excerptText: "const x = 1;",
        cursorOffsetInExcerpt: 0,
        editableRange: { start: 5, end: 3 },
        editHistory: [],
      }),
    ).toThrow();

    expect(() =>
      decodeEditPredictionInput({
        path: "src/app.ts",
        excerptText: "const x = 1;",
        cursorOffsetInExcerpt: 0,
        editableRange: { start: 0, end: 5 },
        editHistory: Array.from({ length: EDIT_PREDICTION_MAX_HISTORY_ENTRIES + 1 }, () => ({
          diff: "+a",
          source: "user" as const,
        })),
      }),
    ).toThrow();
  });
});
