import { useLocation, useNavigate, useSearch } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { UsersIcon } from "lucide-react";
import { memo } from "react";

import { usePlaygroundEnvironments } from "../playground/usePlayground";
import { isLiveStatus, roomNeedsAttention } from "../playground/playground.logic";
import { usePlaygroundStatusPresentation } from "../playground/playgroundPresentation";
import { usePlaygroundListSync, usePlaygroundRoomRefs } from "../playground/usePlayground";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebarMobile } from "../ui/sidebar";

const MAX_ROOMS = 6;

/** One row per room under the search field. Nothing renders, or polls beyond a list, until one exists. */
export const SidebarPlaygroundRooms = memo(function SidebarPlaygroundRooms() {
  const gt = useGT();
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const connectedIds = usePlaygroundEnvironments();
  usePlaygroundListSync(connectedIds);
  const refs = usePlaygroundRoomRefs();
  const statusOf = usePlaygroundStatusPresentation();
  const onPlayground = useLocation({ select: (location) => location.pathname === "/playground" });
  const activeRoom = useSearch({
    strict: false,
    select: (search) => (search as { room?: string }).room,
  });
  if (refs.length === 0) return null;

  // Rooms that are live or need you come first, then the most recently active ones.
  const ordered = refs.toSorted(
    (left, right) =>
      Number(isLiveStatus(right.room.status)) - Number(isLiveStatus(left.room.status)),
  );
  const shown = ordered.slice(0, MAX_ROOMS);
  const open = (environmentId: string, room?: string) => {
    if (isMobile) setOpenMobile(false);
    void navigate({
      to: "/playground",
      search: { env: environmentId, ...(room === undefined ? {} : { room }) },
    });
  };

  return (
    <SidebarMenu aria-label={gt("Agents Playground rooms")} className="mt-1">
      {shown.map(({ environmentId, room }) => {
        const status = statusOf(room.status);
        const attention = roomNeedsAttention(room);
        return (
          <SidebarMenuItem key={`${environmentId}:${room.id}`}>
            <SidebarMenuButton
              isActive={onPlayground && activeRoom === room.id}
              aria-current={onPlayground && activeRoom === room.id ? "page" : undefined}
              onClick={() => open(environmentId, room.id)}
              size="lg"
            >
              <UsersIcon className="mt-0.5" />
              <span className="flex min-w-0 flex-1 flex-col text-left">
                <span className="truncate">{room.goal}</span>
                <span
                  className={
                    attention
                      ? "truncate text-xs text-warning-foreground"
                      : "truncate text-xs text-sidebar-muted-foreground"
                  }
                >
                  {gt("{status} · {used} of {limit} turns", {
                    status: status.label,
                    used: room.turnsUsed,
                    limit: room.turnLimit,
                  })}
                </span>
              </span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        );
      })}
      {ordered.length > shown.length ? (
        <SidebarMenuItem>
          <SidebarMenuButton onClick={() => open(ordered[0]!.environmentId)}>
            <span className="text-xs text-sidebar-muted-foreground">
              {gt("{count} more rooms", { count: ordered.length - shown.length })}
            </span>
          </SidebarMenuButton>
        </SidebarMenuItem>
      ) : null}
    </SidebarMenu>
  );
});
