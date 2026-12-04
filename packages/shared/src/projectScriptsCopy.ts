import type { ProjectScript } from "@drgloo/contracts";
import { msg } from "gt-i18n";
import type { MessageResolver } from "./messageResolver.ts";
import { bridgeResolver } from "./resolveMarked.ts";

/** @public */
export function projectScriptMenuLabel(
  script: ProjectScript,
  resolve: MessageResolver = bridgeResolver(),
): string {
  resolve = bridgeResolver(resolve);
  const name = script.name;
  if (script.runOnWorktreeCreate && script.runOnSettle) {
    return resolve(msg`${{ name }} (setup, on settle)`);
  }
  if (script.runOnWorktreeCreate) return resolve(msg`${{ name }} (setup)`);
  if (script.runOnSettle) return resolve(msg`${{ name }} (on settle)`);
  return name;
}
