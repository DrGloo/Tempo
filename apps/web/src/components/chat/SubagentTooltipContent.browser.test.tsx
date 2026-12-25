import { ProviderInstanceId } from "@drgloo/contracts/providerInstance";
import { expect, it } from "vite-plus/test";

import "~/index.css";

import { render } from "../../../test/render";
import { SubagentTooltipContent } from "./SubagentTooltipContent";

it("shows the role and routing reason of an agent Auto routed", async () => {
  await using screen = await render(
    <SubagentTooltipContent
      title="Reviewer"
      model="opus"
      providerInstanceId={ProviderInstanceId.make("claude")}
      origin="app_owned"
      routing={{
        policy: "balanced",
        role: "review",
        demand: "standard",
        reasons: ["review_independence"],
        consideredCount: 2,
        filteredCount: 0,
      }}
      status="running"
    />,
  );
  await expect
    .element(screen.getByText("Review · Reviewing with a different model than the author"))
    .toBeVisible();
});

it("shows no routing line for an agent given an explicit model", async () => {
  await using screen = await render(
    <SubagentTooltipContent
      title="Manual"
      model="opus"
      providerInstanceId={ProviderInstanceId.make("claude")}
      origin="app_owned"
      status="running"
    />,
  );
  expect(screen.container.querySelector("[data-subagent-routing]")).toBeNull();
});
