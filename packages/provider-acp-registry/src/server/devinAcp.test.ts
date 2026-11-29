import { assert, it } from "@effect/vitest";
import * as AcpErrors from "effect-acp/errors";

import { isDevinRetryablePromptError } from "./devinAcp.ts";

const rejected = (data?: unknown) =>
  new AcpErrors.AcpRequestError({ code: -32603, errorMessage: "Internal error", data });

it("reads cognition.ai/retryable from a rejected prompt's error data", () => {
  assert.isTrue(isDevinRetryablePromptError(rejected({ "cognition.ai/retryable": true })));
  assert.isTrue(
    isDevinRetryablePromptError(rejected({ _meta: { "cognition.ai/retryable": true } })),
  );
});

it("does not treat unmarked or non-ACP failures as retryable", () => {
  assert.isFalse(isDevinRetryablePromptError(rejected()));
  assert.isFalse(isDevinRetryablePromptError(rejected({ "cognition.ai/retryable": false })));
  assert.isFalse(isDevinRetryablePromptError(new Error("cognition.ai/retryable")));
});
