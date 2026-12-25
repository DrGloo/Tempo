import type { EnvironmentSpeechModel, SpeechBenchmarkTier } from "@drgloo/contracts/speech";
import { recommendSpeechModels } from "@drgloo/shared/speech";
import { foldSearchText } from "@drgloo/shared/path";
import { languageLabel } from "./SpeechLanguageSelect";

function speechModelMatchesSearch(
  model: Pick<EnvironmentSpeechModel, "name" | "description" | "languages">,
  search: string,
  locale: string,
): boolean {
  const query = foldSearchText(search.trim());
  if (!query) return true;
  return foldSearchText(
    [
      model.name,
      model.description,
      ...model.languages.flatMap((code) => [code, languageLabel(code, locale)]),
    ].join(" "),
  ).includes(query);
}

export type SpeechModelSort = "recommended" | "size" | "accuracy" | "speed";

const modelSortOrder = (model: EnvironmentSpeechModel) => {
  if (model.active) return 0;
  if (model.state === "installed") return 1;
  if (model.state === "downloading" || model.state === "verifying") return 2;
  return 3;
};

export function filterSpeechModels(
  models: readonly EnvironmentSpeechModel[],
  options: {
    readonly search: string;
    readonly locale: string;
    readonly languages: readonly string[];
    readonly downloadedOnly: boolean;
    readonly sort: SpeechModelSort;
    readonly accuracyLanguage: string;
    readonly benchmarkTier: SpeechBenchmarkTier | undefined;
  },
  recommendations = recommendSpeechModels(models, options.languages, options.benchmarkTier),
) {
  const ranks = new Map([...recommendations.keys()].map((id, index) => [id, index]));
  const score = (model: EnvironmentSpeechModel) => {
    switch (options.sort) {
      case "size":
        return model.size;
      case "accuracy":
        return model.benchmark?.accuracy[options.accuracyLanguage]?.errorPercent ?? Infinity;
      case "speed":
        return options.benchmarkTier === undefined
          ? Infinity
          : (model.benchmark?.secondsPer30s[options.benchmarkTier] ?? Infinity);
      case "recommended":
        return modelSortOrder(model) * 4 + (ranks.get(model.id) ?? 3);
    }
  };
  return models
    .filter(
      (model) =>
        options.languages.every((language) => model.languages.includes(language)) &&
        (!options.downloadedOnly || model.state === "installed") &&
        speechModelMatchesSearch(model, options.search, options.locale),
    )
    .toSorted(
      (left, right) => score(left) - score(right) || modelSortOrder(left) - modelSortOrder(right),
    );
}
