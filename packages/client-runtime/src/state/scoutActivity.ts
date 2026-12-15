import type { EnvironmentId, RunId } from "@drgloo/contracts";
import * as Option from "effect/Option";
import { Atom } from "effect/reactivity";
import type { EnvironmentThreadShell } from "./models.ts";
import { threadRuntimeIsActive } from "./models.ts";
import { resolveThreadListStatus } from "./threadStatus.ts";

type ScoutActivity = "attention" | "prompt" | "sleepy" | "happy" | "failed" | null;
interface ActivitySnapshot {
  readonly active: ReadonlyMap<RunId, EnvironmentId>;
  readonly expression: ScoutActivity;
  readonly expiresAt: number | null;
}

export function createScoutActivityAtom(
  threads: Atom.Atom<readonly EnvironmentThreadShell[]>,
  connected: (get: Atom.AtomContext) => ReadonlySet<EnvironmentId>,
) {
  const snapshot = Atom.make((get): ActivitySnapshot => {
    const previous = Option.getOrUndefined(get.self<ActivitySnapshot>());
    const environments = connected(get);
    const active = new Map<RunId, EnvironmentId>();
    let attention = false;
    let working = false;
    let waiting = false;
    let finished: "happy" | "failed" | null = null;
    for (const thread of get(threads)) {
      if (thread.archivedAt || !environments.has(thread.environmentId)) continue;
      const run = thread.latestRun;
      if (run && threadRuntimeIsActive(thread.runtime)) {
        active.set(run.runId, thread.environmentId);
      } else if (run && previous?.active.get(run.runId) === thread.environmentId) {
        // Only celebrate an observed finish. History, cancellation and disconnects are quiet.
        if (run.status === "failed") finished = "failed";
        else if (run.status === "completed") finished ??= "happy";
      }
      const status = resolveThreadListStatus(thread);
      if (status === "input" || status === "approval" || status === "request") attention = true;
      else if (
        thread.blockedOnThreadWait ||
        thread.runtime?.status === "waiting" ||
        (status === "waiting" && thread.pendingBackgroundTasks.length > 0)
      )
        waiting = true;
      else if (status === "working" || status === "preparing") working = true;
    }
    const live = attention ? "attention" : working ? "prompt" : waiting ? "sleepy" : null;
    if (live) return { active, expression: live, expiresAt: null };
    // @effect-diagnostics-next-line globalDate:off - Client atom deadlines use wall time outside the Effect runtime.
    const now = Date.now();
    const expiresAt = finished ? now + 4000 : previous?.expiresAt;
    if (expiresAt && expiresAt > now) {
      // @effect-diagnostics-next-line globalTimers:off - The atom cancels this timer on invalidation.
      const timer = setTimeout(() => get.refreshSelf(), expiresAt - now);
      get.addFinalizer(() => clearTimeout(timer));
      return { active, expression: finished ?? previous?.expression ?? null, expiresAt };
    }
    return { active, expression: null, expiresAt: null };
  });
  return Atom.make((get) => get(snapshot).expression).pipe(Atom.withLabel("scout-activity"));
}
