import { errorDisplayMessage } from "@drgloo/client-runtime/errors";
import { scopeProjectRef } from "@drgloo/client-runtime/environment";
import { threadCanStartHandoff } from "@drgloo/client-runtime/state/peerLinks";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@drgloo/client-runtime/state/runtime";
import type { ProjectId, ScopedThreadRef } from "@drgloo/contracts";
import { foldSearchText } from "@drgloo/shared/path";
import { useAtomValue } from "@effect/atom-react";
import { Link } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { SearchIcon } from "lucide-react";
import { useRef, useState } from "react";
import { useMessages } from "../../i18n/messages";

import {
  closeThreadWorkspaceDialog,
  openThreadWorkspaceDialog,
  threadWorkspaceDialogAtom,
} from "../../state/threadWorkspace";
import { useProject, useProjects, useThreadShell } from "../../state/entities";
import { projectEnvironment } from "../../state/projects";
import { useAtomCommand } from "../../state/use-atom-command";
import { canMoveThreadWorkspaceAtom } from "../../state/threadWorkspace";
import { Button } from "../ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../ui/input-group";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";

export function ThreadWorkspaceDialogHost() {
  const request = useAtomValue(threadWorkspaceDialogAtom);
  if (request === null) return null;
  return (
    <ThreadWorkspaceDialog request={request} onClose={() => closeThreadWorkspaceDialog(request)} />
  );
}

function ThreadWorkspaceDialog({
  request,
  onClose,
}: {
  readonly request: import("../../state/threadWorkspace").ThreadWorkspaceDialogRequest;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { thread, mode } = request;
  const shell = useThreadShell(thread);
  const current = useProject(shell ? scopeProjectRef(thread.environmentId, shell.projectId) : null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState("");
  const query = foldSearchText(search.trim());
  const searchLabel = gt("Search projects...");
  const projects = useProjects().filter(
    (project) =>
      project.environmentId === thread.environmentId &&
      project.archivedAt == null &&
      !project.isScratch &&
      (project.id !== shell?.projectId || shell.worktreePath !== null) &&
      (query === "" ||
        foldSearchText(project.title).includes(query) ||
        foldSearchText(project.workspaceRoot).includes(query)),
  );
  const move = useAtomCommand(projectEnvironment.moveThreadWorkspace, { reportFailure: false });
  const [selection, setSelection] = useState<ProjectId | "scratch" | null>(
    request.projectId ?? null,
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const source = shell?.worktreePath ?? current?.workspaceRoot;
  const title = mode === "scratch" ? gt("Continue without project") : gt("Move thread to project");

  const submit = async () => {
    const target =
      mode === "scratch" || selection === "scratch"
        ? ({ type: "scratch" } as const)
        : selection === null
          ? null
          : ({ type: "project", projectId: selection } as const);
    if (target === null || pending) return;
    setPending(true);
    setError(null);
    const result = await move({
      environmentId: thread.environmentId,
      input: { threadId: thread.threadId, target },
    });
    setPending(false);
    if (result._tag === "Failure") {
      if (isAtomCommandInterrupted(result)) return;
      setError(
        errorDisplayMessage(squashAtomCommandFailure(result), m) ??
          gt("Could not change the workspace."),
      );
      return;
    }
    onClose();
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPopup className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {mode === "scratch" ? (
              <T>This thread will continue in an empty folder. Its conversation stays here.</T>
            ) : (
              <T>The conversation stays with the thread. Files stay in their current folder.</T>
            )}
          </DialogDescription>
          {mode === "project" ? (
            <InputGroup>
              <InputGroupAddon>
                <SearchIcon aria-hidden="true" />
              </InputGroupAddon>
              {/* Native search inputs clear on Escape even during IME composition. */}
              <InputGroupInput
                ref={searchInputRef}
                type="text"
                role="searchbox"
                enterKeyHint="search"
                aria-label={searchLabel}
                placeholder={searchLabel}
                value={search}
                onValueChange={setSearch}
                onKeyDown={(event) => {
                  if (event.key !== "Escape" || event.defaultPrevented) return;
                  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
                  const composing = event.nativeEvent.isComposing || event.keyCode === 229;
                  if (!composing && !search && !event.repeat) return;
                  event.stopPropagation();
                  if (composing) return;
                  event.preventDefault();
                  setSearch("");
                }}
                disabled={pending}
              />
            </InputGroup>
          ) : null}
        </DialogHeader>
        <DialogPanel>
          {mode === "project" && source ? (
            <p className="font-mono text-xs text-muted-foreground">{source}</p>
          ) : null}
          {mode === "project" ? (
            <ul className="flex max-h-48 flex-col gap-1 overflow-y-auto">
              {projects.map((project) => (
                <li key={project.id}>
                  <Button
                    variant={selection === project.id ? "default" : "outline"}
                    className="w-full justify-start"
                    disabled={pending}
                    onClick={() => setSelection(project.id)}
                  >
                    {project.title}
                  </Button>
                </li>
              ))}
              <li>
                <Button
                  variant={selection === "scratch" ? "default" : "outline"}
                  className="w-full justify-start"
                  disabled={pending}
                  onClick={() => setSelection("scratch")}
                >
                  <T>Continue without project</T>
                </Button>
              </li>
            </ul>
          ) : null}
          {error ? (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          ) : null}
        </DialogPanel>
        <DialogFooter className="">
          <Button variant="outline" onClick={onClose}>
            <T>Cancel</T>
          </Button>
          <Button
            disabled={pending || (mode === "project" && selection === null)}
            onClick={() => void submit()}
          >
            <T>Confirm</T>
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

function _MissingWorkspaceWarning({
  thread,
  path,
  changeProject,
  checking,
  onCheck,
}: {
  readonly thread: ScopedThreadRef;
  readonly path: string;
  readonly changeProject: boolean;
  readonly checking: boolean;
  readonly onCheck: () => void;
}) {
  const gt = useGT();
  const shell = useThreadShell(thread);
  const canMove = useAtomValue(canMoveThreadWorkspaceAtom(thread.environmentId));
  const movable =
    canMove &&
    shell !== null &&
    shell.archivedAt === null &&
    shell.lineage.relationshipToParent !== "subagent" &&
    threadCanStartHandoff(shell.handoff);

  return (
    <div className="mb-2 rounded-lg border border-border bg-warning/10 p-3 text-sm">
      <p className="font-medium text-warning-foreground">
        <T>Workspace folder missing</T>
      </p>
      <p className="mt-1 font-mono text-xs">{path}</p>
      {movable ? (
        <div className="mt-3 flex flex-wrap">
          {changeProject ? (
            <Button size="sm" render={<Link to="/settings/projects" />}>
              <T>Change project folder</T>
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="outline"
            onClick={() => openThreadWorkspaceDialog(thread, changeProject ? "project" : "scratch")}
          >
            {changeProject ? gt("Choose folder") : gt("Continue without project")}
          </Button>
        </div>
      ) : null}
      <Button size="sm" variant="ghost" className="mt-2" disabled={checking} onClick={onCheck}>
        {checking ? gt("Checking\u2026") : gt("Check again")}
      </Button>
    </div>
  );
}
