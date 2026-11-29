import { describe, expect, it } from "vite-plus/test";
import type * as EffectAcpSchema from "effect-acp/compat";

import {
  makeAcpRegistryVariantOptionTracker,
  normalizeAcpRegistryLiveConfiguration,
} from "./probe.ts";

const modelOption = (current: string): EffectAcpSchema.SessionConfigOption => ({
  id: "model",
  name: "Model",
  category: "model",
  type: "select",
  currentValue: current,
  options: ["sonnet", "haiku"].map((value) => ({ value, name: value })),
});

const contextTier: EffectAcpSchema.SessionConfigOption = {
  id: "contextTier",
  name: "Context",
  type: "select",
  currentValue: "standard",
  options: [
    { value: "standard", name: "Standard" },
    { value: "extended", name: "Extended" },
  ],
};

describe("per-model options that appear after a model switch", () => {
  it("keeps an option the switch added, whatever its category", () => {
    const observe = makeAcpRegistryVariantOptionTracker();
    expect(observe([modelOption("haiku")], "haiku").size).toBe(0);
    const variant = observe([modelOption("sonnet"), contextTier], "sonnet");

    const configuration = normalizeAcpRegistryLiveConfiguration(
      [modelOption("sonnet"), contextTier],
      undefined,
      undefined,
      { variantOptionIds: variant },
    );

    expect(configuration.modelOptionIds).toEqual(["contextTier"]);
  });

  it("treats an option the switch removed as model-specific when a later model has it", () => {
    const observe = makeAcpRegistryVariantOptionTracker();
    observe([modelOption("sonnet"), contextTier], "sonnet");
    observe([modelOption("haiku")], "haiku");
    const variant = observe([modelOption("sonnet"), contextTier], "sonnet");

    expect([...variant]).toEqual(["contextTier"]);
  });

  it("ignores options that stay when the model does not change", () => {
    const observe = makeAcpRegistryVariantOptionTracker();
    observe([modelOption("sonnet")], "sonnet");

    expect(observe([modelOption("sonnet"), contextTier], "sonnet").size).toBe(0);
  });

  it("leaves a shared option global without a switch", () => {
    const configuration = normalizeAcpRegistryLiveConfiguration([
      modelOption("sonnet"),
      contextTier,
    ]);

    expect(configuration.modelOptionIds).toEqual([]);
  });
});
