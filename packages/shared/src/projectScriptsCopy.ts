import type { ProjectScript } from "@drgloo/contracts/project";
import { mFallback, msg } from "gt-i18n";
import { type MessageResolver } from "./messageResolver.ts";

/** @public */
export function projectScriptMenuLabel(
  script: ProjectScript,
  resolve: MessageResolver = mFallback,
): string {
  const name = script.name;
  if (script.runOnWorktreeCreate && script.runOnSettle) {
    return resolve(msg("{name} (setup, on settle)", { name }));
  }
  if (script.runOnWorktreeCreate) return resolve(msg("{name} (setup)", { name }));
  if (script.runOnSettle) return resolve(msg("{name} (on settle)", { name }));
  return name;
}
