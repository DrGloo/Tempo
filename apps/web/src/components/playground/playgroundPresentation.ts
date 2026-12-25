import { type EnvironmentId } from "@drgloo/contracts/baseSchemas";
import { type PlaygroundSeat } from "@drgloo/contracts/playground";
import { useGT } from "gt-react";

import { deriveProviderInstanceEntries } from "../../providerInstances";
import { useEnvironmentProvidersIgnoringCheckedAt } from "../../state/environments";
import { EMPTY_SERVER_PROVIDERS } from "../../state/server";
import type { PlaygroundStatus } from "./playground.logic";

export type PlaygroundTone = "success" | "warning" | "info" | "error" | "secondary";

export function usePlaygroundStatusPresentation() {
  const gt = useGT();
  return (status: PlaygroundStatus): { label: string; tone: PlaygroundTone } => {
    switch (status) {
      case "running":
        return { label: gt("Running", { $context: "playground room status" }), tone: "info" };
      case "pausing":
        return {
          label: gt("Pausing after this turn", { $context: "playground room status" }),
          tone: "warning",
        };
      case "paused":
        return { label: gt("Paused", { $context: "playground room status" }), tone: "warning" };
      case "needs-input":
        return {
          label: gt("Needs your answer", { $context: "playground room status" }),
          tone: "warning",
        };
      case "synthesizing":
        return {
          label: gt("Writing the final report", { $context: "playground room status" }),
          tone: "info",
        };
      case "stopping":
        return { label: gt("Stopping", { $context: "playground room status" }), tone: "warning" };
      case "stopped":
        return { label: gt("Stopped", { $context: "playground room status" }), tone: "secondary" };
      case "completed":
        return {
          label: gt("Report delivered", { $context: "playground room status" }),
          tone: "success",
        };
      case "exhausted":
        return {
          label: gt("Turns used up", { $context: "playground room status" }),
          tone: "warning",
        };
    }
  };
}

/** Provider instance names for an environment, as the seats refer to them by instance id. */
export function useProviderInstanceNames(environmentId: EnvironmentId | null) {
  const providersByEnvironment = useEnvironmentProvidersIgnoringCheckedAt();
  const providers =
    (environmentId === null ? undefined : providersByEnvironment.get(environmentId)) ??
    EMPTY_SERVER_PROVIDERS;
  return new Map(
    deriveProviderInstanceEntries(providers).map((entry) => [
      entry.instanceId as string,
      entry.displayName,
    ]),
  );
}

export function seatSummary(
  seat: Pick<PlaygroundSeat, "providerInstanceId" | "model">,
  names: ReadonlyMap<string, string>,
): string {
  return `${names.get(seat.providerInstanceId) ?? seat.providerInstanceId} · ${seat.model}`;
}
