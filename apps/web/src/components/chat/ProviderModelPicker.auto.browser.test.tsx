import { ProviderDriverKind, ProviderInstanceId } from "@drgloo/contracts";
import { useState } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";

import { render } from "../../../test/render";
import { deriveProviderInstanceEntries } from "../../providerInstances";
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

function Picker(props: { initialAuto: boolean; preview: string | null }) {
  const [auto, setAuto] = useState(props.initialAuto);
  const [model, setModel] = useState("sonnet");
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
      auto={{
        selected: auto,
        model: props.preview === null ? null : { instanceId, model: props.preview },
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
  await using screen = await render(<Picker initialAuto={false} preview="opus" />);
  await screen.getByRole("button", { name: "Claude Sonnet 5.5" }).click();
  await vi.waitFor(() => expect(optionTexts()[0]).toBe("AutoClaude Opus 5.5"));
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
