import { ProviderDriverKind, ProviderInstanceId } from "@drgloo/contracts/providerInstance";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";

type ButtonProps = { label: string; onPress: () => void };

vi.mock("react-native", () => ({
  View: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock("../../components/ui/AppText", () => ({
  AppText: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}));
vi.mock("../../components/ui/Button", () => ({
  Button: ({ label, onPress }: ButtonProps) => (
    <button type="button" onClick={onPress}>
      {label}
    </button>
  ),
}));

import { AutoRoutingBlockedNotice } from "./AutoRoutingBlockedNotice";

it("names each blocked provider's reasons and offers both ways out", () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const codex = ProviderInstanceId.make("codex");
  const onChooseModel = vi.fn();
  const onOpenProviderSettings = vi.fn();
  const container = document.createElement("div");
  const root = createRoot(container);
  act(() =>
    root.render(
      <AutoRoutingBlockedNotice
        blocked={{
          status: "blocked",
          policy: "balanced",
          role: "lead",
          demand: "standard",
          reasons: ["no_qualifying_candidates"],
          consideredCount: 1,
          filteredCount: 1,
          filtered: [
            {
              providerInstanceId: codex,
              driver: ProviderDriverKind.make("codex"),
              model: "gpt-5.6-sol",
              reason: "unauthenticated",
            },
          ],
        }}
        providers={[
          { instanceId: codex, driver: ProviderDriverKind.make("codex"), displayName: "Codex" },
        ]}
        onChooseModel={onChooseModel}
        onOpenProviderSettings={onOpenProviderSettings}
      />,
    ),
  );
  expect(container.textContent).toContain("Auto could not pick a model");
  expect(container.textContent).toContain("No model is currently usable");
  expect(container.textContent).toContain("Codex: Provider is not signed in");
  const [choose, settings] = [...container.querySelectorAll("button")];
  act(() => choose!.click());
  act(() => settings!.click());
  expect(onChooseModel).toHaveBeenCalledOnce();
  expect(onOpenProviderSettings).toHaveBeenCalledOnce();
  act(() => root.unmount());
});
