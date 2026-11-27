import type { SecretRequestItem } from "@drgloo/client-runtime/secret-request";
import { EnvironmentId } from "@drgloo/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

vi.mock(import("../../state/use-atom-command"), () => ({
  // The answer stays in flight, so the card stays in its submitting state.
  useAtomCommand: (() => () => new Promise(() => {})) as never,
}));

vi.mock(import("../../state/session"), async (original) => ({
  ...(await original()),
  useEnvironmentScope: () => false,
}));

import { render } from "../../../test/render";
import { SecretRequestCard } from "./SecretRequestCard";

const item = {
  type: "secret-request",
  id: "item-secret",
  threadId: "thread-secret",
  label: "API token",
  reason: "",
  secretStatus: "pending",
} as unknown as SecretRequestItem;

it("empties the secret field before it disables it on Save", async () => {
  await using screen = await render(
    <SecretRequestCard
      environmentId={EnvironmentId.make("environment-local")}
      item={item}
      visibility="local"
    />,
  );
  const field = screen.getByLabelText("API token");
  await userEvent.type(field, "touchbartest");
  const input = field.element() as HTMLInputElement;
  // macOS ends Secure Input when the focused password field is disabled; the text it still
  // holds then reaches QuickType.
  const valuesWhenDisabled: string[] = [];
  const setAttribute = input.setAttribute.bind(input);
  input.setAttribute = (name: string, value: string) => {
    if (name === "disabled") valuesWhenDisabled.push(input.value);
    setAttribute(name, value);
  };

  await page.getByRole("button", { name: "Save securely" }).click();

  await expect.element(field).toBeDisabled();
  expect(valuesWhenDisabled).toEqual([""]);
});
