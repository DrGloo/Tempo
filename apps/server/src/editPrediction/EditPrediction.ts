import {
  EditPredictionError,
  type EditPredictionInput,
  type EditPredictionResult,
} from "@drgloo/contracts/editPrediction";
import { textGeneratorForSelection } from "@drgloo/contracts/settings";
import { isSensitiveFilePath } from "@drgloo/shared/sensitiveFiles";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as ServerSettings from "../serverSettings.ts";
import * as TextGenerators from "../textGeneration/TextGenerators.ts";
import { buildEditPredictionPrompt, parseEditPredictionResponse } from "./editPredictionPrompt.ts";

export class EditPrediction extends Context.Service<
  EditPrediction,
  {
    readonly predict: (
      input: EditPredictionInput,
    ) => Effect.Effect<EditPredictionResult, EditPredictionError>;
  }
>()("@drgloo/tempo/editPrediction/EditPrediction") {}

/** @public */
export const make = Effect.gen(function* () {
  const serverSettings = yield* ServerSettings.ServerSettingsService;
  const textGenerators = yield* TextGenerators.TextGenerators;

  const predict = Effect.fn("EditPrediction.predict")(function* (input: EditPredictionInput) {
    const settings = yield* serverSettings.getSettings.pipe(
      Effect.mapError(
        (cause) =>
          new EditPredictionError({
            reason: "request_failed",
            detail: "Could not read environment settings.",
            cause,
          }),
      ),
    );

    if (!settings.inlineSuggestionsEnabled) {
      return yield* new EditPredictionError({
        reason: "disabled",
        detail: "Inline suggestions are turned off for this environment.",
      });
    }

    if (isSensitiveFilePath(input.path)) {
      return yield* new EditPredictionError({
        reason: "sensitive_path",
        detail: "Inline suggestions are not allowed for sensitive files.",
      });
    }

    const selection = settings.inlineSuggestionsModelSelection;
    if (selection === null) {
      return yield* new EditPredictionError({
        reason: "no_model",
        detail: "Choose a text generator model for inline suggestions first.",
      });
    }

    const generator = textGeneratorForSelection(settings, selection.instanceId);
    if (generator === undefined) {
      return yield* new EditPredictionError({
        reason: "unsupported_provider",
        detail: "Inline suggestions only run on configured text generators.",
      });
    }

    const prompt = buildEditPredictionPrompt(input);
    const raw = yield* textGenerators
      .predict({
        instanceId: selection.instanceId,
        model: selection.model,
        request: {
          systemPrompt: prompt.systemPrompt,
          userPrompt: prompt.userPrompt,
          predictedOutput: prompt.editableText,
          maxTokens: prompt.maxTokens,
        },
      })
      .pipe(
        Effect.mapError(
          (error) =>
            new EditPredictionError({
              reason: error.timedOut ? "timeout" : "request_failed",
              detail: error.detail,
              cause: error,
            }),
        ),
      );

    return {
      replacement: parseEditPredictionResponse(raw, prompt.editableText),
    } satisfies EditPredictionResult;
  });

  return EditPrediction.of({ predict });
});

export const layer = Layer.effect(EditPrediction, make);
