// Which project the open thread belongs to, so the header, cwd and diff follow it.
import type { ProjectId } from "@drgloo/contracts";
import * as Effect from "effect/Effect";

import * as ProcessRunner from "../../processRunner.ts";
import type { CodeServerConnection } from "../codeClient.ts";
import { CodeCliError, detectGitBranch } from "../codeSession.ts";
import { readShellSnapshot, type ShellSnapshot } from "../codeThreads.ts";

export const findProject = Effect.fn("cli.code.tui.findProject")(function* (
  connection: CodeServerConnection,
  cached: ShellSnapshot | undefined,
  projectId: ProjectId,
) {
  const found =
    cached?.projects.find((entry) => entry.id === projectId) ??
    (yield* readShellSnapshot(connection)).projects.find((entry) => entry.id === projectId);
  if (found === undefined) {
    return yield* new CodeCliError({ detail: "That thread's project is no longer available." });
  }
  return found;
});

export const branchOf = (directory: string) =>
  detectGitBranch(directory).pipe(Effect.provide(ProcessRunner.layer));

export function describeDiff(
  files: ReadonlyArray<{ readonly code: string; readonly path: string }> | undefined,
): string {
  if (files === undefined) return "Not a git repository.";
  if (files.length === 0) return "Working tree is clean.";
  return `Changed files (${files.length}): ${files.map((file) => `${file.code.trim()} ${file.path}`).join(", ")}`;
}
