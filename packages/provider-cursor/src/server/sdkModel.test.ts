import { ProviderInstanceId } from "@drgloo/contracts";
import { describe, expect, it } from "vite-plus/test";

import { cursorContextWindowTokens, cursorSdkModelSelection } from "./sdkModel.ts";
import { buildCursorDiscoveredModelsFromSdk } from "./status.ts";

const instanceId = ProviderInstanceId.make("cursor");
const models = buildCursorDiscoveredModelsFromSdk([
  {
    id: "grok-4.5",
    displayName: "Grok 4.5",
    parameters: [
      {
        id: "effort",
        displayName: "Effort",
        values: [{ value: "low" }, { value: "medium" }, { value: "high" }],
      },
      { id: "fast", displayName: "Fast", values: [{ value: "false" }, { value: "true" }] },
    ],
    variants: [
      {
        displayName: "Grok 4.5 High Fast",
        isDefault: true,
        params: [
          { id: "effort", value: "high" },
          { id: "fast", value: "true" },
        ],
      },
    ],
  },
]);

describe("cursorSdkModelSelection", () => {
  it.each([
    {
      name: "fills unset catalog parameters and keeps Fast off",
      options: undefined,
      params: [
        { id: "effort", value: "high" },
        { id: "fast", value: "false" },
      ],
    },
    {
      name: "keeps explicit options",
      options: [
        { id: "effort", value: "low" },
        { id: "fastMode", value: true },
      ],
      params: [
        { id: "effort", value: "low" },
        { id: "fast", value: "true" },
      ],
    },
  ])("$name", ({ options, params }) => {
    const selection = cursorSdkModelSelection(
      { instanceId, model: "grok-4.5", ...(options === undefined ? {} : { options }) },
      models,
    );
    expect({
      ...selection,
      params: selection.params?.toSorted((a, b) => a.id.localeCompare(b.id)),
    }).toEqual({
      id: "grok-4.5",
      params,
    });
  });

  it.each([
    { context: undefined, maxMode: true },
    { context: "1m", maxMode: true },
    { context: "300k", maxMode: undefined },
  ])("sets Max Mode from the catalog for context $context", ({ context, maxMode }) => {
    const sdkModels = [
      {
        id: "gemini-4-neon",
        displayName: "Gemini 4 Neon",
        parameters: [{ id: "context", values: [{ value: "300k" }, { value: "1m" }] }],
        variants: [
          { displayName: "300K", params: [{ id: "context", value: "300k" }] },
          {
            displayName: "1M",
            isDefault: true,
            isMaxMode: true,
            params: [{ id: "context", value: "1m" }],
          },
        ],
      },
    ];
    const selection = cursorSdkModelSelection(
      {
        instanceId,
        model: "gemini-4-neon",
        ...(context === undefined ? {} : { options: [{ id: "contextWindow", value: context }] }),
      },
      buildCursorDiscoveredModelsFromSdk(sdkModels),
      sdkModels,
    );
    expect(selection.maxMode).toBe(maxMode);
  });

  it("sends no parameters for a model missing from the catalog", () => {
    expect(cursorSdkModelSelection({ instanceId, model: "auto" }, models)).toEqual({
      id: "default",
    });
  });

  it.each(["composer-2", "composer"] as const)("remaps %s to composer-2.5", (model) => {
    expect(cursorSdkModelSelection({ instanceId, model })).toEqual({
      id: "composer-2.5",
    });
  });

  it("prefers remapped catalog parameters over a stale composer-2 row", () => {
    const sdkModels = [
      {
        id: "composer-2",
        displayName: "Composer 2",
        parameters: [
          { id: "fast", values: [{ value: "false" }, { value: "true" }] },
          { id: "context", values: [{ value: "200k" }] },
        ],
        variants: [
          {
            displayName: "Composer 2",
            isDefault: true,
            params: [
              { id: "fast", value: "false" },
              { id: "context", value: "200k" },
            ],
          },
        ],
      },
      {
        id: "composer-2.5",
        displayName: "Composer 2.5",
        aliases: ["composer-2", "composer"],
        parameters: [
          { id: "fast", values: [{ value: "false" }, { value: "true" }] },
          { id: "context", values: [{ value: "200k" }, { value: "1m" }] },
        ],
        variants: [
          {
            displayName: "Composer 2.5",
            isDefault: true,
            isMaxMode: true,
            params: [
              { id: "fast", value: "false" },
              { id: "context", value: "1m" },
            ],
          },
        ],
      },
    ];
    const catalog = buildCursorDiscoveredModelsFromSdk(sdkModels);
    const selection = cursorSdkModelSelection(
      { instanceId, model: "composer-2" },
      catalog,
      sdkModels,
    );
    expect({
      ...selection,
      params: selection.params?.toSorted((a, b) => a.id.localeCompare(b.id)),
    }).toEqual({
      id: "composer-2.5",
      params: [
        { id: "context", value: "1m" },
        { id: "fast", value: "false" },
      ],
      maxMode: true,
    });
    expect(cursorContextWindowTokens({ instanceId, model: "composer-2" }, catalog)).toBe(1_000_000);
  });
});
