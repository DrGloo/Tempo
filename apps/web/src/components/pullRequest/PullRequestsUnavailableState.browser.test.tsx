import { expect, it } from "vite-plus/test";

import { render } from "../../../test/render";
import { PullRequestsUnavailableState } from "./PullRequestsUnavailableState";

it("links to the host in a new tab", async () => {
  await using screen = await render(
    <PullRequestsUnavailableState
      error="Not found"
      host={{
        url: "https://github.com/owner/repo/pull/1",
        openLabel: "Open on GitHub",
      }}
    />,
  );
  const link = screen.getByRole("link", { name: "Open on GitHub" });
  await expect.element(link).toHaveAttribute("href", "https://github.com/owner/repo/pull/1");
  await expect.element(link).toHaveAttribute("target", "_blank");
});
