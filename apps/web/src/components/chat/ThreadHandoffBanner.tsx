import type { ChatMessage } from "../../types";
import { useAtomValue } from "@effect/atom-react";
import { m } from "~/i18n/messages";
import { scopeThreadRef } from "@drgloo/client-runtime/environment";
import { environmentTurnedOff } from "@drgloo/client-runtime/state/connections";
import {
  threadHandoffClosesComposer,
  threadAwaitsAdoption,
} from "@drgloo/client-runtime/state/peerLinks";
import type { EnvironmentThreadShell } from "@drgloo/client-runtime/state/shell";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@drgloo/client-runtime/state/runtime";

import { Navigate, useNavigate } from "@tanstack/react-router";
import { ArrowUpRightIcon, MonitorUpIcon, TriangleAlertIcon } from "lucide-react";
import { useState } from "react";
import { msg, useGT } from "gt-react";

import { environmentCatalog } from "~/connection/catalog";

import { appAtomRegistry } from "~/rpc/atomRegistry";
import { useConnectedEnvironmentIds } from "~/state/environments";
import { dismissedThreadHandoffsAtom, openThreadHandoffDialog } from "../../state/threadHandoff";
import { threadHandoffEnvironment } from "../../state/threadHandoffRpc";
import { useAtomCommand } from "../../state/use-atom-command";
import { linkedThreadRouteParams } from "../../linkedThreadSurface";
import { buildThreadRouteParams } from "../../threadRoutes";
import { Button } from "../ui/button";
import { stackedThreadToast, toastManager } from "../ui/toast";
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

/**
 * Takes the client to where a moved thread continues, so the conversation reads as one thread:
 * its own connection to that machine when it has one, else a view over the link that pairs
 * with the machine by itself. A machine the user switched off is not followed: this copy stays.
 */
export function ThreadHandoffFollower({
  shell,
}: {
  readonly shell: EnvironmentThreadShell | null | undefined;
}) {
  const connected = useConnectedEnvironmentIds();
  const catalog = useAtomValue(environmentCatalog.catalogValueAtom);
  const handoff = shell?.handoff;
  if (shell == null || handoff?.state !== "departed") return null;
  if (environmentTurnedOff(catalog, handoff.environmentId)) return null;
  const there = scopeThreadRef(handoff.environmentId, handoff.threadId);
  return connected.includes(handoff.environmentId) ? (
    <Navigate to="/$environmentId/$threadId" params={buildThreadRouteParams(there)} replace />
  ) : (
    <Navigate
      to="/linked/$viaEnvironmentId/$linkedEnvironmentId/$linkedThreadId"
      params={linkedThreadRouteParams({ viaEnvironmentId: shell.environmentId, ...there })}
      search={{ connect: true }}
      replace
    />
  );
}

/**
 * The notice for a thread's move to a linked machine: waiting (with a way to keep it here),
 * under way, moved (with a way to open it there), or failed (with a way to try again).
 */
export function useThreadHandoffBannerItem(
  shell: EnvironmentThreadShell | null | undefined,
): ComposerBannerStackItem | null {
  const gt = useGT();
  const navigate = useNavigate();
  const cancel = useAtomCommand(threadHandoffEnvironment.cancel, { reportFailure: false });
  const adopt = useAtomCommand(threadHandoffEnvironment.adopt, { reportFailure: false });
  const [adopting, setAdopting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const connected = useConnectedEnvironmentIds();
  const dismissed = useAtomValue(dismissedThreadHandoffsAtom);
  const canMove = useAtomValue(
    threadHandoffEnvironment.start.permissionAtom(shell?.environmentId ?? null),
  );
  // Adopting is local to this machine, so it does not need linked environments switched on.
  const canAdopt = useAtomValue(
    threadHandoffEnvironment.adopt.permissionAtom(shell?.environmentId ?? null),
  );
  const handoff = shell?.handoff ?? null;
  if (shell != null && handoff === null && threadAwaitsAdoption(shell)) {
    const origin = shell.linkOrigin?.label ?? "";
    return {
      id: `thread-handoff:${shell.id}:adopt`,
      variant: "info",
      icon: <MonitorUpIcon />,
      title: gt("This thread was moved here over a limited link"),
      description: gt(
        "Its agent can change only what {origin} started here and cannot use this machine's links, until you make it a normal thread.",
        { origin },
      ),
      ...(canAdopt
        ? {
            actions: (
              <Button
                size="xs"
                variant="ghost"
                disabled={adopting}
                onClick={() => {
                  setAdopting(true);
                  void adopt({
                    environmentId: shell.environmentId,
                    input: { threadId: shell.id },
                  }).then((result) => {
                    setAdopting(false);
                    if (result._tag !== "Failure" || isAtomCommandInterrupted(result)) return;
                    const error = squashAtomCommandFailure(result);
                    toastManager.add(
                      stackedThreadToast({
                        type: "error",
                        title: gt("Could not make it a normal thread"),
                        ...(error instanceof Error ? { description: error.message } : {}),
                      }),
                    );
                  });
                }}
              >
                {gt("Make it a normal thread")}
              </Button>
            ),
          }
        : {}),
    };
  }
  if (shell == null || handoff === null) return null;
  const id = `thread-handoff:${shell.id}:${handoff.handoffId}:${handoff.state}`;
  const icon = <MonitorUpIcon />;
  const machine = handoff.label;
  switch (handoff.state) {
    case "pending":
      return {
        id,
        variant: "info",
        icon,
        title: gt("Moving to {machine} when this turn ends", { machine }),
        description: gt("Sending a message keeps it here instead."),
        actions: (
          <Button
            size="xs"
            variant="ghost"
            disabled={cancelling || !canMove}
            onClick={() => {
              setCancelling(true);
              void cancel({
                environmentId: shell.environmentId,
                input: { threadId: shell.id },
              }).then((result) => {
                setCancelling(false);
                if (result._tag !== "Failure" || isAtomCommandInterrupted(result)) return;
                const error = squashAtomCommandFailure(result);
                toastManager.add(
                  stackedThreadToast({
                    type: "error",
                    title: gt("Could not cancel the move"),
                    ...(error instanceof Error ? { description: error.message } : {}),
                  }),
                );
              });
            }}
          >
            {gt("Keep it here")}
          </Button>
        ),
      };
    case "departing":
      return { id, variant: "info", icon, title: gt("Moving to {machine}…", { machine }) };
    case "departed": {
      const there = scopeThreadRef(handoff.environmentId, handoff.threadId);
      return {
        id,
        variant: "info",
        icon,
        title: gt("This thread continues on {machine}", { machine }),
        description: gt("This copy is read-only."),
        actions: (
          <Button
            size="xs"
            variant="ghost"
            onClick={() =>
              // Without a connection to that machine, this one reads the thread over its link.
              void (connected.includes(handoff.environmentId)
                ? navigate({
                    to: "/$environmentId/$threadId",
                    params: buildThreadRouteParams(there),
                  })
                : navigate({
                    to: "/linked/$viaEnvironmentId/$linkedEnvironmentId/$linkedThreadId",
                    params: linkedThreadRouteParams({
                      viaEnvironmentId: shell.environmentId,
                      ...there,
                    }),
                  }))
            }
          >
            {gt("Open on {machine}", { machine })}
            <ArrowUpRightIcon />
          </Button>
        ),
      };
    }
    case "failed":
      if (dismissed.has(handoff.handoffId)) return null;
      return {
        id,
        variant: "error",
        icon: <TriangleAlertIcon />,
        title: gt("Could not move to {machine}", { machine }),
        description: handoff.lastError,
        ...(canMove
          ? {
              actions: (
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() =>
                    openThreadHandoffDialog(scopeThreadRef(shell.environmentId, shell.id))
                  }
                >
                  {gt("Try again")}
                </Button>
              ),
            }
          : {}),
        dismissLabel: gt("Dismiss"),
        onDismiss: () => {
          // Hidden here at once; clearing it on the environment closes it on every client.
          appAtomRegistry.set(
            dismissedThreadHandoffsAtom,
            new Set([...dismissed, handoff.handoffId]),
          );
          void cancel({
            environmentId: shell.environmentId,
            input: { threadId: shell.id, handoffId: handoff.handoffId },
          });
        },
      };
  }
}
