import { WS_METHODS } from "@drgloo/contracts/rpc";
import type { Atom } from "effect/reactivity";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import { createEnvironmentRpcCommand } from "./runtime.ts";

export function createThemeBackgroundEnvironmentAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | R, E>,
) {
  return {
    createUploadUrl: createEnvironmentRpcCommand(runtime, {
      label: "environment-command:themes:create-background-upload-url",
      tag: WS_METHODS.themesCreateBackgroundUploadUrl,
    }),
    remove: createEnvironmentRpcCommand(runtime, {
      label: "environment-command:themes:delete-background",
      tag: WS_METHODS.themesDeleteBackground,
    }),
  };
}
