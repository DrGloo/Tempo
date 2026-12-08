import { errorDisplayMessage } from "@drgloo/client-runtime/errors";
import {
  threadHandoffClosesComposer,
  threadAwaitsAdoption,
} from "@drgloo/client-runtime/state/peerLinks";
import type { EnvironmentThreadShell } from "@drgloo/client-runtime/state/shell";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@drgloo/client-runtime/state/runtime";
import { ArrowRightLeftIcon } from "lucide-react";
import { useEffect } from "react";
import { msg, useGT, useMessages } from "gt-react";

import type { ChatMessage } from "../../types";
import { m } from "../../i18n/messages";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { threadHandoffEnvironment } from "../../state/threadHandoffRpc";
import type { ComposerBannerStackItem } from "./ComposerBannerStack";

export function threadHandoffSendBlockReason(
  shell: EnvironmentThreadShell | null | undefined,
  _messages: ReadonlyArray<ChatMessage>,
): string | null {
  if (shell && threadHandoffClosesComposer(shell.handoff)) {
    return m(msg("Thread is moving to another machine"));
  }
  return null;
}

export function useThreadHandoffBannerItem(
  shell: EnvironmentThreadShell | null | undefined,
): ComposerBannerStackItem | null {
  const gt = useGT();
  const handoff = shell?.handoff;
  if (handoff == null) return null;
  if (handoff.state === "departed") return null;
  const title =
    handoff.state === "pending"
      ? gt("Moving to {{label}} when the current turn ends", { label: handoff.label })
      : handoff.state === "departing"
        ? gt("Moving to {{label}}", { label: handoff.label })
        : gt("Could not move to {{label}}", { label: handoff.label });
  const description =
    handoff.state === "failed"
      ? "lastError" in handoff
        ? handoff.lastError
        : null
      : handoff.state === "pending"
        ? gt("This copy stops taking new messages once the move starts.")
        : gt("This copy is read-only while the thread continues on the other machine.");
  return {
    id: `thread-handoff:${handoff.handoffId}`,
    variant: handoff.state === "failed" ? "warning" : "info",
    group: "environment",
    icon: <ArrowRightLeftIcon />,
    title,
    description,
  };
}

export function ThreadHandoffFollower({
  shell,
}: {
  readonly shell: EnvironmentThreadShell | null | undefined;
}) {
  const m = useMessages();
  const adopt = useOrchestrationCommand(threadHandoffEnvironment.adopt, { reportFailure: false });
  // oxlint-disable-next-line tempo/no-unreasoned-state-sync -- adopts a thread that arrived over a fenced link once the shell shows it awaits adoption
  useEffect(() => {
    if (shell === undefined || shell === null || !threadAwaitsAdoption(shell)) return;
    void adopt({
      environmentId: shell.environmentId,
      input: { threadId: shell.id },
    }).then((result) => {
      if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
        const failure = squashAtomCommandFailure(result);
        console.warn(errorDisplayMessage(failure, m) ?? "Could not adopt the moved thread.");
      }
    });
  }, [adopt, m, shell]);
  return null;
}
