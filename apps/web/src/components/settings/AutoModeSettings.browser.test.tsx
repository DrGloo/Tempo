import { ProjectId } from "@drgloo/contracts/baseSchemas";
import { ProviderDriverKind, ProviderInstanceId } from "@drgloo/contracts/providerInstance";
import {
  DEFAULT_SERVER_SETTINGS,
  DEFAULT_UNIFIED_SETTINGS,
  type ServerSettings,
} from "@drgloo/contracts/settings";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "../../index.css";
import { render } from "../../../test/render";
import { deriveProviderInstanceEntries } from "../../providerInstances";

const projectId = ProjectId.make("project");
const state = vi.hoisted(() => ({
  project: false,
  settings: null as unknown as ServerSettings,
  updateSettings: vi.fn(),
  setProjectPolicy: vi.fn(),
}));

vi.mock(import("./useScopedSettings"), async (original) => ({
  ...(await original()),
  useScopedSettings: ((selector?: (settings: unknown) => unknown) => {
    const settings = { ...DEFAULT_UNIFIED_SETTINGS, ...state.settings };
    return selector ? selector(settings) : settings;
  }) as never,
  useScopedSettingsMixed: () => false,
  useUpdateScopedSettings: () => state.updateSettings,
  useSetProjectAutoModePolicy: () => state.setProjectPolicy,
}));
vi.mock(import("./SettingsScopeContext"), async (original) => ({
  ...(await original()),
  useSettingsScope: (() => ({
    scope: state.project ? { kind: "project", members: [] } : { kind: "all", environmentIds: [] },
    targets: [{ projectId: state.project ? projectId : null, settings: state.settings }],
  })) as never,
}));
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

import { AutoModeSettingsRows } from "./AutoModeSettings";

const claude = ProviderInstanceId.make("claude");
const entries = deriveProviderInstanceEntries([
  {
    instanceId: claude,
    driver: ProviderDriverKind.make("claudeAgent"),
    displayName: "Claude",
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt: "2026-01-01T00:00:00.000Z",
    models: [],
    slashCommands: [],
    skills: [],
  },
]);

function setup(options: { project?: boolean; settings?: Partial<ServerSettings> } = {}) {
  state.project = options.project ?? false;
  state.settings = { ...DEFAULT_SERVER_SETTINGS, ...options.settings };
  state.updateSettings.mockReset();
  state.setProjectPolicy.mockReset();
}

describe("Auto settings", () => {
  it("saves the environment's policy, agents at once, and skipped providers", async () => {
    setup();
    await using _screen = await render(<AutoModeSettingsRows entries={entries} />);

    await page.getByRole("switch", { name: "Isolated Auto reviews" }).click();
    expect(state.updateSettings).toHaveBeenLastCalledWith({ autoMode: { managedReview: false } });
    await page.getByRole("switch", { name: "Retry rejected Auto turns" }).click();
    expect(state.updateSettings).toHaveBeenLastCalledWith({ autoMode: { leadRecovery: false } });
    await page.getByRole("combobox", { name: "Auto policy" }).click();
    await page.getByRole("option", { name: /^Quality/ }).click();
    expect(state.updateSettings).toHaveBeenLastCalledWith({ autoMode: { policy: "quality" } });

    await page.getByRole("combobox", { name: "Auto agents at once" }).click();
    await page.getByRole("option", { name: "8", exact: true }).click();
    expect(state.updateSettings).toHaveBeenLastCalledWith({ autoMode: { maxConcurrentAgents: 8 } });

    await page.getByRole("button", { name: "Providers Auto skips" }).click();
    await page.getByRole("menuitemcheckbox", { name: "Claude" }).click();
    expect(state.updateSettings).toHaveBeenLastCalledWith({
      autoMode: { excludedProviderInstanceIds: [claude] },
    });
  });

  it("shows skipped providers and resets each changed value", async () => {
    setup({
      settings: {
        autoMode: {
          ...DEFAULT_SERVER_SETTINGS.autoMode,
          policy: "speed",
          maxConcurrentAgents: 2,
          excludedProviderInstanceIds: [claude],
          modelTiers: [],
        },
      },
    });
    await using _screen = await render(<AutoModeSettingsRows entries={entries} />);

    await expect
      .element(page.getByRole("button", { name: "Providers Auto skips" }))
      .toHaveTextContent("Claude");
    await page.getByRole("button", { name: "Reset providers Auto skips to default" }).click();
    expect(state.updateSettings).toHaveBeenLastCalledWith({
      autoMode: { excludedProviderInstanceIds: [] },
    });
    await page.getByRole("button", { name: "Reset Auto policy to default" }).click();
    expect(state.updateSettings).toHaveBeenLastCalledWith({ autoMode: { policy: "balanced" } });
  });

  it("rates a model that reports no strength, and clears the rating", async () => {
    const cursor = ProviderInstanceId.make("cursor");
    const untiered = deriveProviderInstanceEntries([
      {
        ...entries[0]!.snapshot,
        instanceId: cursor,
        driver: ProviderDriverKind.make("cursor"),
        displayName: "Cursor",
        models: [
          { slug: "composer", name: "Composer", isCustom: false, capabilities: null },
          { slug: "rated", name: "Rated", isCustom: false, capabilities: null, tier: "fast" },
        ],
        workspaceSnapshots: [
          {
            cwd: "/work/app",
            checkedAt: "2026-01-01T00:00:00.000Z",
            slashCommands: [],
            skills: [],
            models: [
              { slug: "composer", name: "Composer", isCustom: false, capabilities: null },
              { slug: "project-only", name: "Project only", isCustom: false, capabilities: null },
            ],
          },
        ],
      },
    ]);
    setup();
    const screen = await render(<AutoModeSettingsRows entries={untiered} />);

    const trigger = page.getByRole("button", { name: "Auto model strength" });
    await expect.element(trigger).toHaveTextContent("None rated");
    await trigger.click();
    expect(page.getByRole("menuitem", { name: /Rated/ }).query()).toBeNull();
    expect(page.getByRole("menuitem", { name: /Project only/ }).query()).not.toBeNull();
    await page.getByRole("menuitem", { name: /Composer/ }).click();
    await page.getByRole("menuitemradio", { name: /^Strongest/ }).click();
    const rating = { providerInstanceId: cursor, model: "composer", tier: "frontier" as const };
    expect(state.updateSettings).toHaveBeenLastCalledWith({
      autoMode: { modelTiers: [rating] },
    });

    setup({
      settings: { autoMode: { ...DEFAULT_SERVER_SETTINGS.autoMode, modelTiers: [rating] } },
    });
    await screen[Symbol.asyncDispose]();
    await using _rated = await render(<AutoModeSettingsRows entries={untiered} />);
    await expect.element(trigger).toHaveTextContent("1 rated");
    await page.getByRole("button", { name: "Reset Auto model strength to default" }).click();
    expect(state.updateSettings).toHaveBeenLastCalledWith({ autoMode: { modelTiers: [] } });
  });

  it("overrides the policy for a project and returns it to the environment's", async () => {
    setup({ project: true, settings: { autoMode: { ...DEFAULT_SERVER_SETTINGS.autoMode } } });
    const screen = await render(<AutoModeSettingsRows entries={entries} />);

    expect(page.getByRole("combobox", { name: "Auto agents at once" }).query()).toBeNull();
    const policy = page.getByRole("combobox", { name: "Auto policy" });
    await expect.element(policy).toHaveTextContent("Environment default (Balanced)");
    await policy.click();
    await page.getByRole("option", { name: /^Speed/ }).click();
    expect(state.setProjectPolicy).toHaveBeenLastCalledWith("speed");

    setup({
      project: true,
      settings: { projectSettingsOverrides: { [projectId]: { autoModePolicy: "speed" } } },
    });
    await screen[Symbol.asyncDispose]();
    await using _overridden = await render(<AutoModeSettingsRows entries={entries} />);
    await expect.element(policy).toHaveTextContent("Speed");
    await page.getByRole("button", { name: "Reset Auto policy to default" }).click();
    expect(state.setProjectPolicy).toHaveBeenLastCalledWith(null);
  });
});
