import { ProviderDriverKind, ProviderInstanceId } from "@drgloo/contracts/providerInstance";
import { useState } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";

import { render } from "../../../test/render";
import { deriveProviderInstanceEntries } from "../../providerInstances";
import { ComposerModelPicker } from "./ComposerFooterControls";
import { ProviderModelPicker } from "./ProviderModelPicker";

const instanceId = ProviderInstanceId.make("claude");
const entries = deriveProviderInstanceEntries([
  {
    instanceId,
    driver: ProviderDriverKind.make("claudeAgent"),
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
const options = new Map([
  [
    instanceId,
    [
      { slug: "opus", name: "Claude Opus 5.5", shortName: "Opus 5.5" },
      { slug: "sonnet", name: "Claude Sonnet 5.5", shortName: "Sonnet 5.5" },
    ],
  ],
]);

function Picker(props: { initialAuto: boolean; preview: string | null; onPreview?: () => void }) {
  const [auto, setAuto] = useState(props.initialAuto);
  const [model, setModel] = useState("sonnet");
  const pick = props.preview === null ? null : { instanceId, model: props.preview };
  return (
    <ProviderModelPicker
      environmentId={null}
      activeInstanceId={instanceId}
      model={model}
      lockedProvider={null}
      instanceEntries={entries}
      modelOptionsByInstance={options}
      onInstanceModelChange={(_, selected) => {
        setAuto(false);
        setModel(selected);
      }}
      // Like the composer: off Auto, the router's pick is only previewed on demand.
      auto={{
        selected: auto,
        model: auto ? pick : null,
        ...(auto
          ? {}
          : {
              preview: () => {
                props.onPreview?.();
                return pick;
              },
            }),
        onSelect: () => setAuto(true),
      }}
    />
  );
}

const triggerText = () =>
  document.querySelector("[data-chat-provider-model-picker-label]")?.textContent ?? null;
const optionTexts = () =>
  Array.from(document.querySelectorAll('[role="option"]'), (option) => option.textContent);

it("offers Auto as the first entry of the model list and shows it on the trigger once chosen", async () => {
  const onPreview = vi.fn();
  await using screen = await render(
    <Picker initialAuto={false} preview="opus" onPreview={onPreview} />,
  );
  // A closed picker on a manual thread never runs the router.
  expect(onPreview).not.toHaveBeenCalled();
  await screen.getByRole("button", { name: "Claude Sonnet 5.5" }).click();
  await vi.waitFor(() => expect(optionTexts()[0]).toBe("AutoClaude Opus 5.5"));
  expect(onPreview).toHaveBeenCalled();
  expect(optionTexts().slice(1)).toEqual([
    expect.stringContaining("Claude Opus 5.5"),
    expect.stringContaining("Claude Sonnet 5.5"),
  ]);

  await page.getByRole("option", { name: /^Auto/ }).click();
  await expect.element(page.getByPlaceholder("Search models...")).not.toBeInTheDocument();
  expect(triggerText()).toBe("Auto · Opus 5.5");
});

it("leaves Auto when a model is picked from the list", async () => {
  await using screen = await render(<Picker initialAuto preview="opus" />);
  await screen.getByRole("button", { name: "Auto · Claude Opus 5.5" }).click();
  await page.getByRole("option", { name: /^Claude Sonnet 5\.5/ }).click();
  await vi.waitFor(() => expect(triggerText()).toBe("Sonnet 5.5"));
});

it("finds Auto by search and picks it with the keyboard", async () => {
  await using screen = await render(<Picker initialAuto={false} preview="opus" />);
  await screen.getByRole("button", { name: "Claude Sonnet 5.5" }).click();
  await userEvent.keyboard("aut");
  await vi.waitFor(() => expect(optionTexts()[0]).toBe("AutoClaude Opus 5.5"));
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(triggerText()).toBe("Auto · Opus 5.5"));
});

it("hides Auto from a search that does not match it", async () => {
  await using screen = await render(<Picker initialAuto={false} preview="opus" />);
  await screen.getByRole("button", { name: "Claude Sonnet 5.5" }).click();
  await userEvent.keyboard("sonnet");
  await vi.waitFor(() => expect(optionTexts()).toEqual([expect.stringContaining("Sonnet 5.5")]));
});

it("says when Auto has no model to run on", async () => {
  await using screen = await render(<Picker initialAuto={false} preview={null} />);
  await screen.getByRole("button", { name: "Claude Sonnet 5.5" }).click();
  await vi.waitFor(() => expect(optionTexts()[0]).toBe("AutoNo model can run right now"));
});

function DockedPicker(props: { auto: boolean; resolved: boolean }) {
  return (
    <ProviderModelPicker
      environmentId={null}
      activeInstanceId={instanceId}
      model="sonnet"
      lockedProvider={null}
      instanceEntries={entries}
      modelOptionsByInstance={options}
      onInstanceModelChange={() => {}}
      triggerSuffix={<span data-testid="effort-suffix">High</span>}
      triggerDetail="High effort"
      triggerShortcuts="composer.effort composer.mode"
      effortColumn={<div data-testid="effort-column">Effort levels</div>}
      footer={<div data-testid="picker-footer">Permissions</div>}
      auto={{
        selected: props.auto,
        resolved: props.resolved,
        model: { instanceId, model: "opus" },
        onSelect: () => {},
      }}
    />
  );
}

const trigger = () =>
  document.querySelector<HTMLElement>("[data-chat-provider-model-picker]") ?? null;

it("shows no effort or options before Auto has routed the thread, and no effort shortcut", async () => {
  await using screen = await render(<DockedPicker auto resolved={false} />);
  expect(trigger()?.dataset.composerShortcut).toBe("composer.mode");
  expect(document.querySelector('[data-testid="effort-suffix"]')).toBeNull();
  await screen.getByRole("button", { name: "Auto · Claude Opus 5.5" }).click();
  await expect.element(screen.getByTestId("picker-footer")).toBeVisible();
  expect(document.querySelector('[data-testid="effort-column"]')).toBeNull();
});

it("shows effort once an Auto thread runs on its model", async () => {
  await using screen = await render(<DockedPicker auto resolved />);
  expect(trigger()?.dataset.composerShortcut).toBe("composer.effort composer.mode");
  await screen.getByRole("button", { name: "Auto · Claude Opus 5.5, High effort" }).click();
  await expect.element(screen.getByTestId("effort-column")).toBeVisible();
});

it("names the provider when Auto runs on a provider-side router model", async () => {
  const cursorId = ProviderInstanceId.make("cursor");
  const cursorEntries = deriveProviderInstanceEntries([
    {
      instanceId: cursorId,
      driver: ProviderDriverKind.make("cursor"),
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
  await using _screen = await render(
    <ProviderModelPicker
      environmentId={null}
      activeInstanceId={cursorId}
      model="auto"
      lockedProvider={null}
      instanceEntries={cursorEntries}
      modelOptionsByInstance={new Map([[cursorId, [{ slug: "auto", name: "Auto" }]]])}
      onInstanceModelChange={() => {}}
      auto={{ selected: true, model: { instanceId: cursorId, model: "auto" }, onSelect: () => {} }}
    />,
  );
  expect(triggerText()).toBe(`Auto · ${cursorEntries[0]?.displayName} Auto`);
});

it("names no model and no failure while providers are still loading", async () => {
  await using screen = await render(
    <ProviderModelPicker
      environmentId={null}
      activeInstanceId={instanceId}
      model="sonnet"
      lockedProvider={null}
      instanceEntries={entries}
      modelOptionsByInstance={options}
      onInstanceModelChange={() => {}}
      auto={{ selected: true, loading: true, model: null, onSelect: () => {} }}
    />,
  );
  expect(triggerText()).toBe("Auto");
  await screen.getByRole("button", { name: "Auto" }).click();
  await vi.waitFor(() => expect(optionTexts()[0]).toBe("Auto"));
});

function MultiPicker() {
  const [auto, setAuto] = useState(false);
  const [selections, setSelections] = useState<ReadonlyArray<{
    instanceId: typeof instanceId;
    model: string;
  }> | null>([
    { instanceId, model: "opus" },
    { instanceId, model: "sonnet" },
  ]);
  return (
    <ComposerModelPicker
      environmentId={null}
      activeInstanceId={instanceId}
      model="sonnet"
      lockedProvider={null}
      instanceEntries={entries}
      modelOptionsByInstance={options}
      multipleModelsEnabled
      multipleModelSelections={selections}
      onMultipleModelSelectionsChange={setSelections}
      selectedModelSelection={{ instanceId, model: "sonnet" }}
      onProviderModelSelect={() => setAuto(false)}
      auto={{
        selected: auto,
        model: { instanceId, model: "opus" },
        onSelect: () => setAuto(true),
      }}
    />
  );
}

it("replaces a multi-model pick with Auto, which is never one of several models", async () => {
  await using screen = await render(<MultiPicker />);
  await screen.getByRole("button", { name: /Claude Opus 5\.5, Claude Sonnet 5\.5/ }).click();
  await page.getByRole("option", { name: /^Auto/ }).click();
  await vi.waitFor(() => expect(triggerText()).toBe("Auto · Opus 5.5"));
});
