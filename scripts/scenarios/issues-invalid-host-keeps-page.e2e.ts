import { expect } from "e2e";

import { test, WEB } from "./tempo.ts";

test("An invalid host filter keeps the Issues page open", WEB, async ({ tempo, app, browser }) => {
  await tempo.project("demo");
  await tempo.open("/issues?host=true");

  await app.screenshot("issues-invalid-host");
  await expect(browser.locator("h1")).toHaveText("Issues");
});
