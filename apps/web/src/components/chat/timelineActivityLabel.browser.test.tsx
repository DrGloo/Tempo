import "~/index.css";

import { expect, it, vi } from "vite-plus/test";

import { render } from "../../../test/render";
import { TimelineActivityLabel } from "./TimelineActivityLabel";

const row = (activityId: string) => (
  <div className="dark bg-background" style={{ width: 400 }}>
    <TimelineActivityLabel threadKey="threadKey" groupId="groupe" activityId={activityId}>
      <span className="block h-6 truncate">{activityId}</span>
    </TimelineActivityLabel>
  </div>
);
const visible = () =>
  document.querySelector(".overflow-clip > :not([aria-hidden])")?.textContent ?? "";

it("holds each tool label for a second, then replaces it with a crossfade", async () => {
  await using screen = await render(row("Read"));
  await screen.rerender(row("Search"));
  await screen.rerender(row("Edit"));
  expect(visible()).toBe("Read");

  await vi.waitFor(() => expect(visible()).toBe("Edit"), { timeout: 3_000, interval: 10 });
  const sort = document.querySelector(".activity-label-out")!;
  expect(sort.textContent).toBe("Read");
  expect(getComputedStyle(sort).animationName).toBe("activity-label-out");
  expect(getComputedStyle(document.querySelector(".activity-label-in")!).animationName).toBe(
    "activity-label-in",
  );

  await vi.waitFor(() => expect(document.querySelector(".activity-label-out")).toBeNull(), {
    timeout: 3_000,
  });
  expect(visible()).toBe("Edit");
});

it("keeps the visible tool when the row is recreated for reasoning", async () => {
  const thinking = (
    <div className="dark bg-background" style={{ width: 400 }}>
      <section>
        <TimelineActivityLabel threadKey="other" groupId="groupe" activityId="reasoning" thinking>
          Reasoning
        </TimelineActivityLabel>
      </section>
    </div>
  );
  await using screen = await render(
    <TimelineActivityLabel threadKey="other" groupId="groupe" activityId="Read">
      Read
    </TimelineActivityLabel>,
  );
  await screen.rerender(thinking);
  expect(visible()).toBe("Read");
  await vi.waitFor(() => expect(visible()).toBe("Reasoning"), { timeout: 3_000, interval: 10 });
});
