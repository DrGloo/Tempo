import * as Cause from "effect/Cause";
import { describe, expect, it } from "vite-plus/test";

import { isUpdateFeedUnavailable } from "./updateFeedErrors.ts";

const httpError = (statusCode: number) =>
  Object.assign(new Error(`${statusCode}`), { name: "HttpError", statusCode });

describe("isUpdateFeedUnavailable", () => {
  it.each([
    ["404", httpError(404)],
    ["401", httpError(401)],
    ["403 rate limit", httpError(403)],
    ["503", httpError(503)],
    [
      "GitHub's wrapped 404",
      Object.assign(new Error('Unable to find latest version: HttpError: 404 "GET"'), {
        code: "ERR_UPDATER_LATEST_VERSION_NOT_FOUND",
      }),
    ],
    ["Chromium offline", new Error("net::ERR_INTERNET_DISCONNECTED")],
    ["DNS", Object.assign(new Error("getaddrinfo"), { code: "ENOTFOUND" })],
    ["nested cause", { message: "check failed", cause: httpError(404) }],
    ["Effect cause", Cause.fail(httpError(404))],
  ])("treats %s as an unavailable feed", (_name, cause) => {
    expect(isUpdateFeedUnavailable(cause)).toBe(true);
  });

  it.each([
    [
      "bad update info",
      Object.assign(new Error("bad yml"), { code: "ERR_UPDATER_INVALID_UPDATE_INFO" }),
    ],
    ["bad signature", Object.assign(new Error("sig"), { code: "ERR_UPDATER_INVALID_SIGNATURE" })],
    ["400", httpError(400)],
    ["plain error", new Error("background updater failure")],
    ["undefined", undefined],
  ])("keeps %s as a real update error", (_name, cause) => {
    expect(isUpdateFeedUnavailable(cause)).toBe(false);
  });
});
