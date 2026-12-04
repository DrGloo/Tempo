import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { ComposerAttachButton } from "./ComposerAttachmentStrip";

it("opens the file picker from the attach button", async () => {
  const onOpenPicker = vi.fn();
  await using _screen = await render(<ComposerAttachButton onOpenPicker={onOpenPicker} />);

  await userEvent.click(page.getByRole("button", { name: "Attach files" }));

  expect(onOpenPicker).toHaveBeenCalledOnce();
});
