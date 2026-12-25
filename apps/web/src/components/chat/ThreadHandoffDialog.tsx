import { m } from "../../i18n/messages";
import { errorDisplayMessage } from "@drgloo/client-runtime/errors";
import { defaultHandoffTarget } from "@drgloo/client-runtime/state/peerLinks";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@drgloo/client-runtime/state/runtime";
import type { EnvironmentId, ProjectId } from "@drgloo/contracts/baseSchemas";
import type { ScopedThreadRef } from "@drgloo/contracts/environment";
import { Link } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { useAtomValue } from "@effect/atom-react";
import { useState } from "react";

import { useOwnerWindow } from "~/lib/ownerWindow";

import { useEnvironmentQuery } from "~/state/query";
import { threadHandoffDialog, threadHandoffEnvironment } from "~/state/threadHandoff";
import { useAtomCommand } from "~/state/use-atom-command";
import { DialogWindow } from "../DialogWindow";

import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";

export function ThreadHandoffDialogHost() {
  const request = useAtomValue(threadHandoffDialog.atom);
  if (request === null) return null;
  const close = () => threadHandoffDialog.close(request);
  return (
    <DialogWindow key={request.id} onWindowClosed={close}>
      <ThreadHandoffDialog threadRef={request.threadRef} onClose={close} />
    </DialogWindow>
  );
}

function ThreadHandoffDialog({
  threadRef,
  onClose,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const view = useOwnerWindow();
  const { environmentId, threadId } = threadRef;

  const targets = useEnvironmentQuery(
    threadHandoffEnvironment.options({ environmentId, input: { threadId } }),
  );
  const start = useAtomCommand(threadHandoffEnvironment.start, { reportFailure: false });
  const [picked, setPicked] = useState<EnvironmentId>();
  const [starting, setStarting] = useState<EnvironmentId | null>(null);
  const [error, setError] = useState<string | null>(null);
  const options = targets.data?.options ?? [];
  const chosen = options.find((option) => option.environmentId === picked);
  const needsProject = chosen?.projectSelectionRequired === true;
  const projectChoices = chosen?.projectChoices ?? [];
  const [projectId, setProjectId] = useState<ProjectId | null>(null);

  const choose = async (target: EnvironmentId, selectedProjectId?: ProjectId) => {
    setStarting(target);
    setError(null);
    const result = await start({
      environmentId,
      input: {
        threadId,
        environmentId: target,
        ...(selectedProjectId === undefined ? {} : { projectId: selectedProjectId }),
      },
    });
    setStarting(null);
    if (result._tag === "Success") {
      onClose();
      return;
    }
    if (isAtomCommandInterrupted(result)) return;
    const failure = squashAtomCommandFailure(result);
    setError(errorDisplayMessage(failure, m) ?? gt("Could not move the thread."));
  };

  const preferred = defaultHandoffTarget(options, environmentId)?.environmentId;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPopup className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            <T>Continue on another machine</T>
          </DialogTitle>
          <DialogDescription>
            <T>The thread moves with its conversation and its code. This copy becomes read-only.</T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          {targets.data === null ? (
            <p className="text-sm text-muted-foreground">
              {targets.error ?? gt("Asking linked machines\u2026")}
            </p>
          ) : options.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              {gt("This machine has no linked machines.")}{" "}
              <Link
                to="/settings/connections"
                className="underline"
                onClick={() => {
                  if (view !== window) void window.desktopBridge?.revealWindow();
                  onClose();
                }}
              >
                {gt("Link one in Settings")}
              </Link>
            </p>
          ) : (
            <ul className="flex flex-col gap-1">
              {options.map((option) => {
                const disabled =
                  (option.reason !== null && !option.projectSelectionRequired) || starting !== null;
                return (
                  <li key={option.environmentId}>
                    <Button
                      variant="outline"
                      className="w-full justify-start"
                      disabled={disabled}
                      onClick={() => {
                        if (option.projectSelectionRequired) {
                          setPicked(option.environmentId);
                          setProjectId(null);
                        } else {
                          void choose(option.environmentId);
                        }
                      }}
                    >
                      {option.label}
                      {option.environmentId === preferred ? ` (${gt("suggested")})` : null}
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
          {needsProject ? (
            <ul className="flex flex-col gap-1 border-t border-border/60 pt-3">
              {projectChoices.map((choice) => (
                <li key={choice.id}>
                  <Button
                    variant={projectId === choice.id ? "default" : "outline"}
                    className="w-full justify-start"
                    disabled={starting !== null}
                    onClick={() => setProjectId(choice.id)}
                  >
                    {choice.title}
                  </Button>
                </li>
              ))}
              <Button
                disabled={picked === undefined || projectId === null || starting !== null}
                onClick={() =>
                  picked !== undefined && projectId !== null && void choose(picked, projectId)
                }
              >
                <T>Move thread</T>
              </Button>
            </ul>
          ) : null}
          {error ? (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          ) : null}
        </DialogPanel>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            <T>Cancel</T>
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
