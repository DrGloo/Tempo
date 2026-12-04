import type { HostPressureAgent } from "@drgloo/contracts";
import type { useGT } from "gt-react-native";

import { formatBytes } from "../../lib/formatBytes";

/** Memory or cores, whichever the server ranked agents by. */
export function hostPressureAgentUsage(
  gt: ReturnType<typeof useGT>,
  agent: HostPressureAgent,
  rankedBy: "memory" | "cpu",
): string {
  return rankedBy === "memory" || agent.cpuCores === null
    ? formatBytes(agent.memoryBytes)
    : agent.cpuCores === 1
      ? gt("{count} core", { count: agent.cpuCores })
      : gt("{count} cores", { count: agent.cpuCores });
}
