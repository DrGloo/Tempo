import { EnvironmentId } from "@drgloo/contracts/baseSchemas";
import { ProviderDriverKind, ProviderInstanceId } from "@drgloo/contracts/providerInstance";
import { type ServerProvider } from "@drgloo/contracts/server";
import { DEFAULT_UNIFIED_SETTINGS, type UnifiedSettings } from "@drgloo/contracts/settings";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "../../index.css";
import { render } from "../../../test/render";

const environmentId = EnvironmentId.make("laptop");
const claude = ProviderInstanceId.make("claude");
const providers: ServerProvider[] = [
  {
    instanceId: claude,
    driver: ProviderDriverKind.make("claudeAgent"),
    displayName: "Claude",
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt: "2026-11-25T00:00:00.000Z",
    models: [
      { slug: "opus", name: "Claude Opus", isCustom: false, capabilities: null, tier: "frontier" },
      { slug: "sonnet", name: "Claude Sonnet", isCustom: false, capabilities: null },
    ],
    slashCommands: [],
    skills: [],
  },
];

const state = vi.hoisted(() => ({
  settings: null as unknown as UnifiedSettings,
  updateSettings: vi.fn(),
  autoMode: true as boolean | undefined,
}));

vi.mock(import("@tanstack/react-router"), async (original) => ({
  ...(await original()),
  useNavigate: (() => vi.fn()) as never,
}));
vi.mock(import("./useScopedSettings"), async (original) => ({
  ...(await original()),
  useScopedSettings: (() => state.settings) as never,
  useScopedSettingsMixed: () => false,
  useScopedSettingSource: () => "environment",
  useUpdateScopedSettings: () => state.updateSettings,
}));
vi.mock(import("./SettingsScopeContext"), async (original) => ({
  ...(await original()),
  useSettingsScope: (() => {
    const target = { environmentId, projectId: null, settings: state.settings };
    return {
      scope: { kind: "all", environmentIds: [environmentId] },
      target,
      targets: [target],
      connectedEnvironments: [{ environmentId }],
    };
  }) as never,
}));
vi.mock(import("../../state/environments"), async (original) => ({
  ...(await original()),
  useEnvironments: (() => ({
    environments: [
      {
        environmentId,
        label: "Laptop",
        serverConfig: state.autoMode === undefined ? {} : { autoMode: state.autoMode },
      },
    ],
  })) as never,
  useEnvironmentProviders: (() => new Map([[environmentId, providers]])) as never,
  useEnvironmentProvidersIgnoringCheckedAt: (() => new Map([[environmentId, providers]])) as never,
}));
vi.mock(import("./AutoModeSettings"), () => ({ AutoModeSettingsRows: (() => null) as never }));
vi.mock(import("./settingsLayout"), async (original) => ({
  ...(await original()),
  SettingsRow: ({ title, control, resetAction }) => (
    <div>
      <h3>{title}</h3>
      {control}
      {resetAction}
    </div>
  ),
  SettingsSection: (({ children }: { children: ReactNode }) => children) as never,
}));

import { ProjectDefaultsSettings } from "./ProjectDefaultsSettings";

function setup(settings: Partial<UnifiedSettings> = {}, autoMode: boolean | null = true) {
  state.autoMode = autoMode ?? undefined;
  state.settings = {
    ...DEFAULT_UNIFIED_SETTINGS,
    providerInstances: { [claude]: { driver: ProviderDriverKind.make("claudeAgent") } },
    defaultModelSelection: { instanceId: claude, model: "sonnet" },
    ...settings,
  };
  state.updateSettings.mockReset();
}

describe("default model Auto choice", () => {
  it("makes Auto the default for new threads", async () => {
    setup();
    await using _screen = await render(<ProjectDefaultsSettings category="general" />);
    await page.getByRole("button", { name: "Default model: Claude Sonnet" }).click();
    await page.getByRole("option", { name: /^Auto/ }).click();
    expect(state.updateSettings).toHaveBeenLastCalledWith({
      defaultModelRouting: { mode: "auto" },
    });
  });

  it("shows Auto's pick and leaves Auto when a model is chosen", async () => {
    setup({ defaultModelRouting: { mode: "auto" } });
    await using _screen = await render(<ProjectDefaultsSettings category="general" />);
    await page.getByRole("button", { name: "Default model: Auto · Claude Opus" }).click();
    await page.getByRole("option", { name: /^Claude Sonnet/ }).click();
    expect(state.updateSettings).toHaveBeenLastCalledWith({
      defaultModelSelection: { instanceId: claude, model: "sonnet" },
      defaultModelRouting: null,
    });
  });

  it("keeps a manual pick's write unchanged", async () => {
    setup();
    await using _screen = await render(<ProjectDefaultsSettings category="general" />);
    await page.getByRole("button", { name: "Default model: Claude Sonnet" }).click();
    await page.getByRole("option", { name: /^Claude Opus/ }).click();
    expect(state.updateSettings).toHaveBeenLastCalledWith({
      defaultModelSelection: { instanceId: claude, model: "opus" },
    });
  });

  it("offers no Auto on a host that does not advertise it, and shows the manual model", async () => {
    setup({ defaultModelRouting: { mode: "auto" } }, null);
    await using _screen = await render(<ProjectDefaultsSettings category="general" />);
    await page.getByRole("button", { name: "Default model: Claude Sonnet" }).click();
    await expect.element(page.getByRole("option", { name: /^Claude Opus/ })).toBeVisible();
    expect(page.getByRole("option", { name: /^Auto/ }).elements()).toHaveLength(0);
  });
});
