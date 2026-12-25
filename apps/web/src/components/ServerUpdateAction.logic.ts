import {
  AuthEnvironmentMaintainScope,
  type AuthSessionState,
  sessionGrantsScope,
} from "@drgloo/contracts/auth";
import { msg } from "gt-react";
import type { AsyncResult } from "effect/reactivity";

import { m, type MessageResolver } from "../i18n/messages";

/** Why a signed-in session may not update its server: paired without update access, or before it existed. */
export function serverUpdatePermissionDenial(
  result: AsyncResult.AsyncResult<AuthSessionState, unknown>,
  serverLabel: string,
  resolve: MessageResolver = m,
): string | undefined {
  if (result._tag !== "Success" || !result.value.authenticated) return undefined;
  if (sessionGrantsScope(result.value, AuthEnvironmentMaintainScope)) return undefined;
  return resolve(
    msg(
      "This device's access to {serverLabel} doesn't include updating it. Update it from a device that can, or pair this one again with access that includes updates.",
      { serverLabel },
    ),
  );
}
