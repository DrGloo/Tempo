import { AuthSessionState } from "@drgloo/contracts/auth";
import * as Schema from "effect/Schema";
import { AsyncResult } from "effect/reactivity";
import { describe, expect, it } from "vite-plus/test";

import { serverUpdatePermissionDenial } from "./ServerUpdateAction.logic";

const auth = {
  policy: "remote-reachable",
  bootstrapMethods: ["one-time-token"],
  sessionMethods: ["bearer-access-token"],
  sessionCookieName: "tempo_session",
  serverUpdateScope: "environment:maintain",
} as const;
const decodeSessionState = Schema.decodeUnknownSync(AuthSessionState);
const session = (permissions: ReadonlyArray<string>) =>
  AsyncResult.success(
    decodeSessionState({
      authenticated: true,
      scopes: ["orchestration:read", "orchestration:operate"],
      permissions,
      auth,
    }),
  );

describe("serverUpdatePermissionDenial", () => {
  it("explains a session paired before servers could be updated", () => {
    expect(
      serverUpdatePermissionDenial(session(["orchestration:read", "orchestration:operate"]), "Box"),
    ).toContain("Box");
  });

  it("stays quiet while the session loads or when it may update", () => {
    expect(serverUpdatePermissionDenial(AsyncResult.initial(), "Box")).toBeUndefined();
    expect(
      serverUpdatePermissionDenial(session(["orchestration:read", "environment:maintain"]), "Box"),
    ).toBeUndefined();
  });
});
