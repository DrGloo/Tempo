import * as Effect from "effect/Effect";
import * as HttpApiBuilder from "effect/http-api/HttpApiBuilder";
import {
  EnvironmentHttpApi,
  EnvironmentHttpForbiddenError,
} from "@drgloo/contracts/environmentHttp";

// The hosted relay is gone from this build; the routes stay only while the contract still lists them.
const unavailable = () =>
  Effect.fail(
    new EnvironmentHttpForbiddenError({
      message: "Remote linking is not available in this build.",
    }),
  );

export const layer = HttpApiBuilder.group(EnvironmentHttpApi, "connect", (handlers) =>
  handlers
    .handle("linkProof", unavailable)
    .handle("relayConfig", unavailable)
    .handle("linkState", unavailable)
    .handle("checkReachability", unavailable)
    .handle("unlink", unavailable)
    .handle("preferences", unavailable)
    .handle("liveActivityPreference", unavailable)
    .handle("health", unavailable)
    .handle("tempoMintCredential", unavailable),
);
