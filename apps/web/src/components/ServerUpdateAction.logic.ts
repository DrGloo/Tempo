import {
  AuthEnvironmentMaintainScope,
  type AuthSessionState,
  sessionGrantsScope,
} from "@drgloo/contracts";
import { msg } from "gt-react";
import type { AsyncResult } from "effect/reactivity";

import { m, type MessageResolver } from "../i18n/messages";

/** Why a signed-in session may not update its server; sessions paired before the scope existed lack it. */
export function serverUpdatePermissionDenial(
  result: AsyncResult.AsyncResult<AuthSessionState, unknown>,
  serverLabel: string,
  resolve: MessageResolver = m,
): string | undefined {
  if (result._tag !== "Success" || !result.value.authenticated) return undefined;
  if (sessionGrantsScope(result.value, AuthEnvironmentMaintainScope)) return undefined;
  return resolve(
    msg(
      "This device's connection to {serverLabel} can't update it. Pair this device with it again to allow updates.",
      { serverLabel },
    ),
  );
}
