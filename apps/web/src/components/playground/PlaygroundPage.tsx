import { EnvironmentId } from "@drgloo/contracts/baseSchemas";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { PlusIcon, UsersIcon } from "lucide-react";

import { isElectron } from "~/env";
import { workspaceAreaProps } from "../../lib/workspaceFocus";
import { useEnvironments, usePrimaryEnvironmentId } from "../../state/environments";
import { PageEmptyState } from "../PageEmptyState";
import { RelativeTime } from "../RelativeTime";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { SidebarInset } from "../ui/sidebar";
import {
  WorkspaceBreadcrumb,
  WorkspaceBreadcrumbItem,
  WorkspaceBreadcrumbSeparator,
  WorkspaceBreadcrumbText,
} from "../WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { isLiveStatus } from "./playground.logic";
import { usePlaygroundStatusPresentation } from "./playgroundPresentation";
import { PlaygroundRoomView } from "./PlaygroundRoomView";
import { PlaygroundSetup } from "./PlaygroundSetup";
import {
  usePlaygroundEnvironments,
  usePlaygroundEnvironment,
  usePlaygroundListSync,
  usePlaygroundRoomSync,
} from "./usePlayground";

export interface PlaygroundSearch {
  readonly env?: string | undefined;
  readonly room?: string | undefined;
  /** Opens the setup form instead of the room list. */
  readonly new?: true;
  readonly project?: string | undefined;
}

export function PlaygroundPage() {
  const search = useSearch({ from: "/_chat/playground" });
  const navigate = useNavigate();
  const gt = useGT();
  const statusOf = usePlaygroundStatusPresentation();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const connectedIds = usePlaygroundEnvironments();
  const { environments } = useEnvironments();
  const connected = environments.filter((environment) =>
    connectedIds.includes(environment.environmentId),
  );
  const asked = search.env === undefined ? null : EnvironmentId.make(search.env);
  // An environment the address names is kept while it is away: its room means nothing elsewhere.
  const environmentId =
    asked !== null
      ? (connected.find((environment) => environment.environmentId === asked)?.environmentId ??
        null)
      : (connected.find((environment) => environment.environmentId === primaryEnvironmentId)
          ?.environmentId ??
        connected[0]?.environmentId ??
        null);
  const state = usePlaygroundEnvironment(environmentId);
  usePlaygroundListSync(environmentId === null ? [] : [environmentId]);
  usePlaygroundRoomSync(environmentId, search.room ?? null);

  const pinned = environmentId ?? search.env;
  const env = pinned === undefined ? {} : { env: pinned };
  const room =
    search.room === undefined ? null : (state.rooms.find((r) => r.id === search.room) ?? null);
  const rooms = state.rooms.toSorted(
    (left, right) => Number(isLiveStatus(right.status)) - Number(isLiveStatus(left.status)),
  );
  const openSetup = () => void navigate({ to: "/playground", search: { ...env, new: true } });

  const body = (() => {
    if (environmentId === null) {
      return (
        <CenteredNote
          title={gt("Agents Playground is unavailable here")}
          description={
            asked === null
              ? gt("Connect to an environment to use Agents Playground.")
              : gt(
                  "The environment this room belongs to is not connected. Reconnect it to see the room.",
                )
          }
        />
      );
    }
    if (state.unavailable !== null && !state.loaded) {
      return (
        <CenteredNote
          title={gt("Agents Playground is unavailable here")}
          description={gt(
            "This environment's server does not support rooms yet. Update it to use Agents Playground. ({reason})",
            { reason: state.unavailable },
          )}
        />
      );
    }
    if (search.new === true) {
      return (
        <div className="min-h-0 flex-1 overflow-y-auto scrollbar-gutter-both">
          <PlaygroundSetup
            key={environmentId}
            environmentId={environmentId}
            initialProjectId={search.project}
            onCancel={() => void navigate({ to: "/playground", search: { ...env } })}
            onCreated={(roomId) =>
              void navigate({ to: "/playground", search: { ...env, room: roomId } })
            }
          />
        </div>
      );
    }
    if (search.room !== undefined) {
      if (room)
        return <PlaygroundRoomView key={room.id} environmentId={environmentId} room={room} />;
      return state.loaded ? (
        <CenteredNote
          title={gt("Room not found")}
          description={gt("It may have been removed, or it belongs to another environment.")}
        >
          <Button
            variant="outline"
            onClick={() => void navigate({ to: "/playground", search: { ...env } })}
          >
            <T>All rooms</T>
          </Button>
        </CenteredNote>
      ) : (
        <p className="p-6 text-sm text-muted-foreground" role="status">
          <T>Loading room…</T>
        </p>
      );
    }
    if (state.loaded && rooms.length === 0) {
      return (
        <div className="flex flex-1 items-center justify-center p-6">
          <PageEmptyState
            icon={<UsersIcon />}
            title={gt("Agents Playground")}
            description={gt(
              "Bring several agents into one checkout. They take turns to discuss, change and check the work, and stop at the turn limit you set.",
            )}
          >
            <Button onClick={openSetup}>
              <PlusIcon />
              <T>New room</T>
            </Button>
          </PageEmptyState>
        </div>
      );
    }
    return (
      <div className="min-h-0 flex-1 overflow-y-auto scrollbar-gutter-both">
        <ul
          aria-label={gt("Rooms")}
          className="mx-auto flex w-full max-w-3xl flex-col gap-2 px-(--workspace-gutter-start) py-6"
        >
          {rooms.map((candidate) => {
            const status = statusOf(candidate.status);
            return (
              <li key={candidate.id}>
                <Link
                  to="/playground"
                  search={{ ...env, room: candidate.id }}
                  className="flex flex-col gap-1 rounded-xl border border-border/60 bg-card/40 px-4 py-3 hover:bg-accent/40 focus-visible:outline-hidden focus-visible:ring-inset focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="line-clamp-1 text-sm font-medium">{candidate.goal}</span>
                    <Badge variant={status.tone}>{status.label}</Badge>
                  </span>
                  <span className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                    <span>{candidate.seats.map((seat) => seat.name).join(", ")}</span>
                    <span className="tabular-nums">
                      {gt("{used} of {limit} turns", {
                        used: candidate.turnsUsed,
                        limit: candidate.turnLimit,
                      })}
                    </span>
                    {candidate.entries.at(-1) ? (
                      <RelativeTime timestamp={candidate.entries.at(-1)!.createdAt} />
                    ) : null}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    );
  })();

  return (
    <SidebarInset
      {...workspaceAreaProps("playground", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        <WorkspacePageHeader electron={isElectron} className="border-b">
          <WorkspaceBreadcrumb ariaLabel={gt("Agents Playground breadcrumb")} className="flex-1">
            <WorkspaceBreadcrumbItem current={search.room === undefined && search.new !== true}>
              {search.room !== undefined || search.new === true ? (
                <Link
                  to="/playground"
                  search={{ ...env }}
                  className="inline-flex min-w-0 max-w-full items-center rounded-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-hidden focus-visible:ring-inset focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <WorkspaceBreadcrumbText>
                    <T>Agents Playground</T>
                  </WorkspaceBreadcrumbText>
                </Link>
              ) : (
                <h1 className="truncate">
                  <T>Agents Playground</T>
                </h1>
              )}
            </WorkspaceBreadcrumbItem>
            {search.new === true || room ? (
              <>
                <WorkspaceBreadcrumbSeparator>
                  <WorkspaceBreadcrumbText>/</WorkspaceBreadcrumbText>
                </WorkspaceBreadcrumbSeparator>
                <WorkspaceBreadcrumbItem current className="min-w-10 flex-1">
                  <h1 className="min-w-0">
                    <WorkspaceBreadcrumbText>
                      {search.new === true ? gt("New room") : room?.goal}
                    </WorkspaceBreadcrumbText>
                  </h1>
                </WorkspaceBreadcrumbItem>
              </>
            ) : null}
          </WorkspaceBreadcrumb>
          {connected.length > 1 && environmentId !== null && search.room === undefined ? (
            <Select
              value={environmentId}
              onValueChange={(value) => {
                if (value !== null)
                  void navigate({
                    to: "/playground",
                    search: { env: value, ...(search.new === true ? { new: true as const } : {}) },
                    replace: true,
                  });
              }}
            >
              <SelectTrigger
                size="sm"
                aria-label={gt("Environment", { $context: "a Tempo server to pick" })}
              >
                <SelectValue>
                  {connected.find((environment) => environment.environmentId === environmentId)
                    ?.label ?? environmentId}
                </SelectValue>
              </SelectTrigger>
              <SelectPopup>
                {connected.map((environment) => (
                  <SelectItem key={environment.environmentId} value={environment.environmentId}>
                    {environment.label}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          ) : null}
          {environmentId !== null &&
          search.new !== true &&
          search.room === undefined &&
          rooms.length > 0 ? (
            <Button size="compact" onClick={openSetup}>
              <PlusIcon />
              <T>New room</T>
            </Button>
          ) : null}
        </WorkspacePageHeader>
        {body}
      </div>
    </SidebarInset>
  );
}

function CenteredNote({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-1 items-center justify-center p-6">
      <PageEmptyState icon={<UsersIcon />} title={title} description={description}>
        {children}
      </PageEmptyState>
    </div>
  );
}
