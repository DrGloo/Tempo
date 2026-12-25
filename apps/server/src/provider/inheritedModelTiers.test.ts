import { ProviderDriverKind, ProviderInstanceId } from "@drgloo/contracts/providerInstance";
import { type ServerProvider } from "@drgloo/contracts/server";
import { assert, describe, it } from "@effect/vitest";

import {
  manifestTierIndex,
  openCodeModelId,
  withInheritedModelTiers,
} from "./inheritedModelTiers.ts";
import { BUNDLED_MODEL_MANIFEST, type ModelManifestData } from "./ModelManifest.ts";

const entry = (slug: string, tier?: "frontier" | "standard" | "fast", aliases?: string[]) => ({
  slug,
  name: slug,
  status: "current" as const,
  ...(tier === undefined ? {} : { tier }),
  ...(aliases === undefined ? {} : { aliases }),
});

const manifest = (providers: Record<string, ReturnType<typeof entry>[]>): ModelManifestData => ({
  version: 1,
  currentModels: {},
  providers: Object.fromEntries(
    Object.entries(providers).map(([driver, models]) => [driver, { profiles: {}, models }]),
  ),
});

const opencode = (slugs: string[], driver = "opencode"): ServerProvider => ({
  instanceId: ProviderInstanceId.make("opencode"),
  driver: ProviderDriverKind.make(driver),
  enabled: true,
  installed: true,
  version: "test",
  status: "ready",
  auth: { status: "authenticated" },
  checkedAt: "2026-11-25T11:59:00.000Z",
  models: slugs.map((slug) => ({ slug, name: slug, isCustom: false, capabilities: null })),
  slashCommands: [],
  skills: [],
});

const tiers = (provider: ServerProvider) =>
  Object.fromEntries(provider.models.map((model) => [model.slug, model.tier]));

describe("withInheritedModelTiers", () => {
  const index = manifestTierIndex(
    manifest({
      a: [entry("alpha-1-5", "standard", ["alpha-1.5"]), entry("beta", "fast")],
      b: [entry("gamma", "frontier"), entry("clash", "fast"), entry("unrated")],
      c: [entry("clash", "frontier"), entry("beta-x", undefined, ["alpha-1.5"])],
    }),
  );

  it("inherits by exact slug or declared alias of the last path segment", () => {
    const result = withInheritedModelTiers(
      opencode([
        "github-copilot/alpha-1.5",
        "openrouter/vendor/gamma",
        "beta",
        "zen/beta-free",
        "zen/beta-high",
        "zen/unrated",
        "zen/ALPHA-1.5",
        "zen/clash",
      ]),
      index,
    );
    assert.deepStrictEqual(tiers(result), {
      "github-copilot/alpha-1.5": "standard",
      "openrouter/vendor/gamma": "frontier",
      beta: "fast",
      "zen/beta-free": undefined,
      "zen/beta-high": undefined,
      "zen/unrated": undefined,
      "zen/ALPHA-1.5": undefined,
      "zen/clash": undefined,
    });
  });

  it("keeps a reported tier, other drivers, and workspace snapshots", () => {
    const base = opencode(["x/gamma"]);
    const reported = {
      ...base,
      models: base.models.map((model) => ({ ...model, tier: "fast" as const })),
    };
    assert.strictEqual(withInheritedModelTiers(reported, index), reported);
    const other = opencode(["x/gamma"], "cursor");
    assert.strictEqual(withInheritedModelTiers(other, index), other);

    const withWorkspace = {
      ...base,
      workspaceSnapshots: [
        {
          cwd: "/w",
          checkedAt: base.checkedAt,
          slashCommands: [],
          skills: [],
          models: base.models,
        },
      ],
    };
    const result = withInheritedModelTiers(withWorkspace, index);
    assert.equal(result.workspaceSnapshots?.[0]?.models?.[0]?.tier, "frontier");
  });

  it("rates the bundled manifest's models the way the user's OpenCode catalog reads", () => {
    const bundled = manifestTierIndex(BUNDLED_MODEL_MANIFEST);
    const result = withInheritedModelTiers(
      opencode([
        "github-copilot/claude-sonnet-5.5",
        "github-copilot/claude-haiku-5.5",
        "github-copilot/gpt-6-luna",
        "github-copilot/gemini-3.8-flash",
        "github-copilot/claude-sonnet-5",
        "github-copilot/gpt-6.1-terra",
        "opencode/big-pickle-free",
      ]),
      bundled,
    );
    assert.deepStrictEqual(tiers(result), {
      "github-copilot/claude-sonnet-5.5": "standard",
      "github-copilot/claude-haiku-5.5": "fast",
      "github-copilot/gpt-6-luna": "fast",
      "github-copilot/gemini-3.8-flash": "fast",
      "github-copilot/claude-sonnet-5": undefined,
      "github-copilot/gpt-6.1-terra": undefined,
      "opencode/big-pickle-free": undefined,
    });
  });

  it("reads the model id after the last slash", () => {
    assert.equal(openCodeModelId("openrouter/anthropic/claude-opus-5.5"), "claude-opus-5.5");
    assert.equal(openCodeModelId("plain"), "plain");
  });
});
