import { expect } from "e2e";

import { test, WEB } from "./tempo.ts";

test(
  "A seeded thread opens by its link and shows its history",
  WEB,
  async ({ tempo, app, screen }) => {
    const project = await tempo.project("demo");
    const thread = await tempo.thread({
      project,
      title: "Earlier work",
      messages: ["first", "second"],
    });
    await tempo.open(thread);

    await expect(screen.getByText("second fixture turn complete", { exact: false })).toBeVisible();
    await app.screenshot("thread");
  },
);
