import type {
  ModelSelection as CursorSdkModelSelection,
  ModelParameterValue,
  SDKModel,
} from "@cursor/sdk";
import type { ModelSelection } from "@drgloo/contracts/modelSelection";
import { ProviderDriverKind } from "@drgloo/contracts/providerInstance";
import type { ServerProviderModel } from "@drgloo/contracts/server";
import {
  compatibleProviderOptionSelections,
  getProviderOptionCurrentValue,
  normalizeModelSlug,
} from "@drgloo/shared/model";

const CURSOR_DRIVER_KIND = ProviderDriverKind.make("cursor");

const CURSOR_SDK_PARAMETER_TO_PROVIDER_OPTION: Readonly<Record<string, string>> = {
  context: "contextWindow",
  fast: "fastMode",
};

const PROVIDER_OPTION_TO_CURSOR_SDK_PARAMETER: Readonly<Record<string, string>> = {
  contextWindow: "context",
  fastMode: "fast",
};

export function cursorSdkProviderOptionId(parameterId: string): string {
  return CURSOR_SDK_PARAMETER_TO_PROVIDER_OPTION[parameterId] ?? parameterId;
}

function cursorSdkParameterId(providerOptionId: string): string {
  return PROVIDER_OPTION_TO_CURSOR_SDK_PARAMETER[providerOptionId] ?? providerOptionId;
}

const CURSOR_SDK_EFFORT_PARAMETERS = new Set(["effort", "reasoning", "reasoning_effort"]);

export function cursorSdkParameterPriority(parameterId: string): number {
  if (CURSOR_SDK_EFFORT_PARAMETERS.has(parameterId)) return 0;
  switch (parameterId) {
    case "context":
      return 1;
    case "fast":
      return 2;
    case "thinking":
      return 3;
    default:
      return 4;
  }
}

function cursorSdkModelId(modelSelection: ModelSelection): string {
  return modelSelection.model === "auto"
    ? "default"
    : (normalizeModelSlug(modelSelection.model, CURSOR_DRIVER_KIND) ?? modelSelection.model);
}

function findBySlugOrAlias<
  T extends {
    readonly slug?: string | undefined;
    readonly id?: string | undefined;
    readonly aliases?: ReadonlyArray<string> | undefined;
  },
>(entries: ReadonlyArray<T>, key: string, getId: (entry: T) => string | undefined): T | undefined {
  return (
    entries.find((entry) => getId(entry) === key) ??
    entries.find((entry) => entry.aliases?.includes(key))
  );
}

/** Prefer the remapped SDK id; only fall back to the stored slug when that miss. */
function findCatalogEntry<T extends { readonly aliases?: ReadonlyArray<string> | undefined }>(
  entries: ReadonlyArray<T>,
  modelId: string,
  requestedModel: string,
  getId: (entry: T) => string | undefined,
): T | undefined {
  return (
    findBySlugOrAlias(entries, modelId, getId) ??
    (modelId === requestedModel ? undefined : findBySlugOrAlias(entries, requestedModel, getId))
  );
}

export function cursorContextWindowTokens(
  modelSelection: ModelSelection,
  models: ReadonlyArray<ServerProviderModel>,
): number | undefined {
  const descriptors =
    findCatalogEntry(
      models,
      cursorSdkModelId(modelSelection),
      modelSelection.model,
      (model) => model.slug,
    )?.capabilities?.optionDescriptors ?? [];
  // The SDK forwards explicit values even when the catalog does not list them.
  const explicit = compatibleProviderOptionSelections(
    descriptors,
    modelSelection.options ?? [],
  ).find((option) => option.id === "contextWindow");
  let value = explicit?.value;
  if (explicit === undefined) {
    const descriptor = descriptors.find((option) => option.id === "contextWindow");
    value = getProviderOptionCurrentValue(descriptor);
  }
  const match = /^(\d+)([km])$/i.exec(typeof value === "string" ? value.trim() : "");
  if (match === null) return undefined;
  const tokens = Number(match[1]) * (match[2]?.toLowerCase() === "m" ? 1_000_000 : 1_000);
  return Number.isSafeInteger(tokens) && tokens > 0 ? tokens : undefined;
}

// The SDK infers Max Mode from a model list it never refreshes, so pass it from Tempo's fresher catalog.
function cursorSdkMaxMode(
  sdkModel: SDKModel | undefined,
  params: ReadonlyArray<ModelParameterValue>,
): boolean {
  if (params.length === 0) return false;
  const variants = (sdkModel?.variants ?? []).filter((variant) =>
    params.every((param) =>
      variant.params.some(
        (candidate) =>
          candidate.id.trim() === param.id.trim() && candidate.value.trim() === param.value.trim(),
      ),
    ),
  );
  return variants.length > 0 && variants.every((variant) => variant.isMaxMode === true);
}

export function cursorSdkModelSelection(
  modelSelection: ModelSelection,
  models: ReadonlyArray<ServerProviderModel> = [],
  sdkModels: ReadonlyArray<SDKModel> = [],
): CursorSdkModelSelection {
  const modelId = cursorSdkModelId(modelSelection);
  const descriptors =
    findCatalogEntry(models, modelId, modelSelection.model, (model) => model.slug)?.capabilities
      ?.optionDescriptors ?? [];
  // Cursor rejects a combination it does not offer, or runs its default and drops every option.
  const explicit = compatibleProviderOptionSelections(descriptors, modelSelection.options ?? []);
  // Some Cursor plans reject runs that leave a catalog parameter unset; Tempo keeps Fast off until picked.
  const defaults = descriptors.flatMap((descriptor) => {
    if (explicit.some((option) => option.id === descriptor.id)) return [];
    const value = descriptor.id === "fastMode" ? false : getProviderOptionCurrentValue(descriptor);
    return value === undefined ? [] : [{ id: descriptor.id, value }];
  });
  const params = [...explicit, ...defaults].map((option): ModelParameterValue => ({
    id: cursorSdkParameterId(option.id),
    value: String(option.value),
  }));
  const sdkModel = findCatalogEntry(sdkModels, modelId, modelSelection.model, (model) => model.id);
  return {
    id: modelId,
    ...(params.length === 0 ? {} : { params }),
    ...(cursorSdkMaxMode(sdkModel, params) ? { maxMode: true } : {}),
  };
}

/** The effort level a run sends, under whichever name the model gives it. */
export function cursorSdkReasoningEffort(selection: CursorSdkModelSelection): string | undefined {
  return selection.params?.find((param) => CURSOR_SDK_EFFORT_PARAMETERS.has(param.id))?.value;
}
