import { runningTurnRuntimeMode } from "@drgloo/client-runtime/state/thread-workflows";
import { type RuntimeMode } from "@drgloo/contracts/providerPolicy";
import { msg } from "gt-react";
import { ShieldIcon } from "lucide-react";

import { m, type MessageResolver } from "../../i18n/messages";
import { Button } from "../ui/button";
import type { ComposerBannerStackItem } from "./ComposerBannerStack";
import { resolveRuntimeModeOption } from "./runtimeModeConfig";

/**
 * Shown while a turn runs in a mode other than the thread's. Every provider applies the thread's
 * mode in full from the next turn; how much of it reaches the running turn depends on the
 * provider, so the notice does not claim either way. Null when no turn runs or the modes match.
 */
export function runtimeModeKeptBannerItem(
  input: {
    readonly projection: Parameters<typeof runningTurnRuntimeMode>[0];
    readonly threadRuntimeMode: RuntimeMode | null;
    /** Null when the viewer cannot stop the turn. */
    readonly onStopTurn: (() => void) | null;
  },
  resolve: MessageResolver = m,
): ComposerBannerStackItem | null {
  const turnMode = runningTurnRuntimeMode(input.projection);
  if (turnMode === null || input.threadRuntimeMode === null) return null;
  if (turnMode === input.threadRuntimeMode) return null;
  return {
    id: "runtime-mode-kept",
    variant: "info",
    icon: <ShieldIcon />,
    title: resolve(
      msg("This turn started in {mode}.", {
        mode: resolveRuntimeModeOption(turnMode, resolve).label,
      }),
    ),
    description: resolve(
      msg("{mode} applies fully from the next turn.", {
        mode: resolveRuntimeModeOption(input.threadRuntimeMode, resolve).label,
      }),
    ),
    ...(input.onStopTurn === null
      ? {}
      : {
          actions: (
            <Button size="xs" variant="ghost" onClick={input.onStopTurn}>
              {resolve(msg("Stop turn", { $context: "verb, interrupts the running agent turn" }))}
            </Button>
          ),
        }),
  };
}
