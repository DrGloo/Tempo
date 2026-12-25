import { type AutoRouteBlockedResult } from "@drgloo/contracts/autoRouting";
import { ProviderDriverKind, ProviderInstanceId } from "@drgloo/contracts/providerInstance";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";

import { render } from "../../../test/render";
import { autoRoutingBlockedBannerItem } from "./ComposerAutoRouting";
import { ComposerBannerStack } from "./ComposerBannerStack";

const claude = ProviderInstanceId.make("claude");
const codex = ProviderInstanceId.make("codex");

const blocked: AutoRouteBlockedResult = {
  status: "blocked",
  policy: "balanced",
  role: "lead",
  demand: "deep",
  reasons: ["no_qualifying_candidates"],
  consideredCount: 3,
  filteredCount: 3,
  filtered: [
    {
      providerInstanceId: claude,
      driver: ProviderDriverKind.make("claudeAgent"),
      model: "opus",
      reason: "exhausted",
    },
    {
      providerInstanceId: claude,
      driver: ProviderDriverKind.make("claudeAgent"),
      model: "sonnet",
      reason: "below_required_tier",
    },
    {
      providerInstanceId: codex,
      driver: ProviderDriverKind.make("codex"),
      reason: "unauthenticated",
    },
  ],
};

const providers = [
  { instanceId: claude, driver: ProviderDriverKind.make("claudeAgent"), displayName: "Claude" },
  { instanceId: codex, driver: ProviderDriverKind.make("codex") },
];

it("names each provider Auto could not use and why", async () => {
  const onDismiss = vi.fn();
  const onChooseModel = vi.fn();
  const onOpenProviderSettings = vi.fn();
  await using screen = await render(
    <ComposerBannerStack
      items={[
        autoRoutingBlockedBannerItem({
          blocked,
          providers,
          onChooseModel,
          onOpenProviderSettings,
          onDismiss,
        }),
      ]}
    />,
  );

  await expect.element(screen.getByText("Auto could not pick a model")).toBeVisible();
  await expect.element(screen.getByText("No model is currently usable")).toBeVisible();
  const rows = Array.from(
    screen.container.querySelectorAll("[data-auto-routing-blocked-reasons] li"),
    (row) => row.textContent,
  );
  expect(rows).toEqual([
    "ClaudeUsage limit reached · Not strong enough for this task",
    "CodexProvider is not signed in",
  ]);

  await page.getByRole("button", { name: "Choose a model" }).click();
  expect(onChooseModel).toHaveBeenCalledOnce();
  await page.getByRole("button", { name: "Provider settings" }).click();
  expect(onOpenProviderSettings).toHaveBeenCalledWith(claude);

  await page.getByRole("button", { name: "Dismiss Auto notice" }).click();
  expect(onDismiss).toHaveBeenCalledOnce();
});
