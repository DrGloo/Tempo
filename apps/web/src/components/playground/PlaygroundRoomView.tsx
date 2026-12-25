import { type EnvironmentId } from "@drgloo/contracts/baseSchemas";
import { type PlaygroundRoom, type PlaygroundSeat } from "@drgloo/contracts/playground";
import { scopeThreadRef } from "@drgloo/client-runtime/environment";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import {
  FileDiffIcon,
  FlagIcon,
  MessageSquareIcon,
  PauseIcon,
  PlayIcon,
  SquareIcon,
} from "lucide-react";
import { lazy, Suspense, useState } from "react";

import { requestConfirmDialog } from "~/confirmDialog";
import { useRightPanelStore } from "../../rightPanelStore";
import { buildThreadRouteParams } from "../../threadRoutes";
import { Alert, AlertDescription, AlertTitle } from "../ui/alert";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Textarea } from "../ui/textarea";
import { RelativeTime } from "../RelativeTime";
import {
  finalReport,
  isClosedStatus,
  playgroundActions,
  seatForEntry,
  upcomingTurns,
} from "./playground.logic";
import {
  seatSummary,
  usePlaygroundStatusPresentation,
  useProviderInstanceNames,
} from "./playgroundPresentation";
import { usePlaygroundCommands } from "./usePlaygroundCommands";

// Markdown brings the highlighter and diagram code; a quiet room should not load it.
const ChatMarkdown = lazy(() => import("../ChatMarkdown"));

function EntryText({
  text,
  cwd,
  environmentId,
}: {
  text: string;
  cwd: string;
  environmentId: EnvironmentId;
}) {
  return (
    <Suspense fallback={<p className="whitespace-pre-wrap text-sm">{text}</p>}>
      <ChatMarkdown text={text} cwd={cwd} environmentId={environmentId} />
    </Suspense>
  );
}

export function PlaygroundRoomView({
  environmentId,
  room,
}: {
  environmentId: EnvironmentId;
  room: PlaygroundRoom;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const statusOf = usePlaygroundStatusPresentation();
  const names = useProviderInstanceNames(environmentId);
  const { pending, run } = usePlaygroundCommands(environmentId, room);
  const actions = playgroundActions(room);
  const status = statusOf(room.status);
  const closed = isClosedStatus(room.status);
  const speaker = room.seats.find((seat) => seat.id === room.currentSeatId) ?? null;
  const upcoming = upcomingTurns(room);
  const nextTurn = upcoming[0];
  const nextSeat = nextTurn ? (room.seats[nextTurn.seatIndex] ?? null) : null;
  const report = finalReport(room);
  const remaining = Math.max(0, room.turnLimit - room.turnsUsed);
  const [guidance, setGuidance] = useState("");
  const [condensed, setCondensed] = useState("");
  const [inspectedId, setInspectedId] = useState<string | null>(null);
  const inspected = room.seats.find((seat) => seat.id === inspectedId) ?? null;

  const openThread = (seat: PlaygroundSeat, diff = false) => {
    if (seat.threadId === null) return;
    const ref = scopeThreadRef(environmentId, seat.threadId);
    if (diff) useRightPanelStore.getState().open(ref, "diff");
    void navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(ref) });
  };
  // The checkout is shared, so any seat's thread shows the same files; prefer the one working.
  const diffSeat = speaker?.threadId ? speaker : room.seats.find((seat) => seat.threadId !== null);

  const stop = async () => {
    const confirmed =
      (await requestConfirmDialog(
        gt(
          "Stop this room now? The running turn is interrupted and no final report is written. Files and history stay.",
        ),
        { variant: "destructive" },
      )) ?? true;
    if (confirmed) void run("stop");
  };

  const sendGuidance = async () => {
    const text = guidance.trim();
    if (text === "") return;
    if (await run("guide", text)) setGuidance("");
  };

  const announcement = [
    status.label,
    speaker && !closed ? gt("{participant} has the turn.", { participant: speaker.name }) : null,
    gt("{used} of {limit} turns used.", { used: room.turnsUsed, limit: room.turnLimit }),
    room.entries.length > 0
      ? gt("Latest reply from {participant}.", {
          participant:
            seatForEntry(room, room.entries.at(-1)!)?.name ??
            gt("you", { $context: "guidance author" }),
        })
      : null,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:overflow-hidden">
      <div role="status" aria-live="polite" className="sr-only">
        {announcement}
      </div>

      <section
        aria-label={gt("Room summary")}
        className="flex shrink-0 flex-col gap-3 border-b bg-background px-(--workspace-gutter-start) py-3"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 basis-full flex-col gap-1 sm:flex-1">
            <span className="text-xs font-medium text-muted-foreground">
              <T>Goal</T>
            </span>
            <p className="max-h-24 overflow-y-auto whitespace-pre-wrap wrap-anywhere text-sm">
              {room.goal}
            </p>
          </div>
          <div
            className="flex flex-wrap items-center gap-2"
            role="group"
            aria-label={gt("Room controls")}
          >
            {actions.pause ? (
              <Button
                size="compact"
                variant="outline"
                disabled={pending !== null}
                onClick={() => void run("pause")}
              >
                <PauseIcon />
                <T>Pause after turn</T>
              </Button>
            ) : null}
            {actions.resume ? (
              <Button size="compact" disabled={pending !== null} onClick={() => void run("resume")}>
                <PlayIcon />
                <T>Resume</T>
              </Button>
            ) : null}
            {actions.finish ? (
              <Button
                size="compact"
                variant="outline"
                disabled={pending !== null}
                onClick={() => void run("finish")}
              >
                <FlagIcon />
                <T>Finish now</T>
              </Button>
            ) : null}
            {actions.stop ? (
              <Button
                size="compact"
                variant="destructive-outline"
                disabled={pending === "stop"}
                onClick={() => void stop()}
              >
                <SquareIcon />
                <T>Stop</T>
              </Button>
            ) : null}
            {diffSeat ? (
              <Button size="compact" variant="ghost" onClick={() => openThread(diffSeat, true)}>
                <FileDiffIcon />
                <T>Workspace changes</T>
              </Button>
            ) : null}
          </div>
        </div>
        <dl className="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm">
          <div className="flex items-center gap-2">
            <dt className="sr-only">
              <T>Status</T>
            </dt>
            <dd>
              <Badge variant={status.tone}>{status.label}</Badge>
            </dd>
          </div>
          <div className="flex items-center gap-1.5">
            <dt className="text-muted-foreground">
              <T>Turns</T>
            </dt>
            <dd className="tabular-nums">
              {gt("{used} of {limit} used, {remaining} left", {
                used: room.turnsUsed,
                limit: room.turnLimit,
                remaining,
              })}
            </dd>
          </div>
          <div className="flex min-w-0 items-center gap-1.5">
            <dt className="text-muted-foreground">
              <T>Speaking</T>
            </dt>
            <dd className="min-w-0 truncate">
              {speaker && !closed
                ? `${speaker.name} · ${seatSummary(speaker, names)}`
                : gt("No one", { $context: "no participant is speaking" })}
            </dd>
          </div>
          {nextSeat && !closed ? (
            <div className="flex min-w-0 items-center gap-1.5">
              <dt className="text-muted-foreground">
                <T>Next</T>
              </dt>
              <dd className="min-w-0 truncate">
                {nextTurn?.kind === "synthesis"
                  ? gt("{participant} (final report)", { participant: nextSeat.name })
                  : nextSeat.name}
              </dd>
            </div>
          ) : null}
        </dl>
        <p className="text-xs text-muted-foreground">
          {gt(
            "Working in {workspace}. The diff lists every change in this checkout, including changes that are not from this room.",
            {
              workspace: room.workspace,
            },
          )}
        </p>
      </section>

      <div className="flex flex-none flex-col lg:grid lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,1fr)_20rem] lg:overflow-hidden">
        <div className="flex flex-col lg:min-h-0 lg:overflow-hidden">
          <div className="flex flex-col gap-4 px-(--workspace-gutter-start) py-4 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
            {room.status === "needs-input" ? (
              <Alert variant="warning">
                <AlertTitle>
                  <T>A participant needs your answer</T>
                </AlertTitle>
                <AlertDescription>
                  <p>
                    {room.reason ??
                      gt("{participant} is waiting on an approval or question in its own thread.", {
                        participant: speaker?.name ?? gt("A participant"),
                      })}
                  </p>
                  {speaker?.threadId ? (
                    <Button
                      size="compact"
                      variant="outline"
                      className="mt-2 w-fit"
                      onClick={() => openThread(speaker)}
                    >
                      <MessageSquareIcon />
                      {gt("Answer in {participant}'s thread", { participant: speaker.name })}
                    </Button>
                  ) : null}
                </AlertDescription>
              </Alert>
            ) : null}
            {room.status === "paused" ? (
              <Alert variant="warning">
                <AlertTitle>
                  <T>The room is paused</T>
                </AlertTitle>
                <AlertDescription>
                  <p>
                    {room.reason ??
                      gt("No turn will start until you resume, finish or stop the room.")}
                  </p>
                  {actions.condense ? (
                    <div className="mt-2 flex flex-col gap-2">
                      <label className="text-xs font-medium" htmlFor="playground-condensed">
                        <T>Condensed handoff, if the shared history is too long to send</T>
                      </label>
                      <Textarea
                        id="playground-condensed"
                        rows={3}
                        value={condensed}
                        onChange={(event) => setCondensed(event.currentTarget.value)}
                      />
                      <Button
                        size="compact"
                        variant="outline"
                        className="w-fit"
                        disabled={condensed.trim() === "" || pending !== null}
                        onClick={async () => {
                          if (await run("condense", condensed.trim())) setCondensed("");
                        }}
                      >
                        <T>Approve condensed handoff</T>
                      </Button>
                    </div>
                  ) : null}
                </AlertDescription>
              </Alert>
            ) : null}
            {room.status === "exhausted" ? (
              <Alert variant="warning">
                <AlertTitle>
                  <T>The turns ran out before a report was written</T>
                </AlertTitle>
                <AlertDescription>
                  <T>The partial results below and the files in the checkout are what remain.</T>
                </AlertDescription>
              </Alert>
            ) : null}
            {room.status === "stopped" ? (
              <Alert>
                <AlertTitle>
                  <T>The room was stopped</T>
                </AlertTitle>
                <AlertDescription>
                  <T>No final report was written. Files and history stay as they were.</T>
                </AlertDescription>
              </Alert>
            ) : null}
            {report ? (
              <section
                aria-labelledby="playground-report-heading"
                className="flex flex-col gap-2 rounded-xl border border-success/32 bg-success/4 p-4"
              >
                <h3 id="playground-report-heading" className="text-sm font-semibold">
                  <T>Final report</T>
                </h3>
                <EntryText text={report.text} cwd={room.workspace} environmentId={environmentId} />
                <p className="text-xs text-muted-foreground">
                  <T>
                    A delivered report does not mean the goal is met. Check the changes and the
                    checks yourself.
                  </T>
                </p>
              </section>
            ) : null}

            <h3 className="sr-only">
              <T>Timeline</T>
            </h3>
            {room.entries.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                <T>Nothing has been published yet. Replies appear here as each turn finishes.</T>
              </p>
            ) : (
              <ol aria-label={gt("Room timeline")} className="flex flex-col gap-4">
                {room.entries.map((entry) => {
                  if (entry.seq === report?.seq) return null;
                  const seat = seatForEntry(room, entry);
                  return (
                    <li key={entry.seq} className="flex flex-col gap-1">
                      <div className="flex flex-wrap items-baseline gap-x-2 text-xs">
                        <strong className="text-sm font-semibold text-foreground">
                          {seat?.name ?? gt("You", { $context: "guidance author" })}
                        </strong>
                        <span className="text-muted-foreground">
                          {seat ? `${seatSummary(seat, names)}` : gt("Guidance")}
                        </span>
                        <span className="text-muted-foreground">
                          <RelativeTime timestamp={entry.createdAt} />
                        </span>
                      </div>
                      <div
                        className={
                          seat
                            ? "text-sm"
                            : "rounded-lg border border-border bg-card/40 px-3 py-2 text-sm"
                        }
                      >
                        <EntryText
                          text={entry.text}
                          cwd={room.workspace}
                          environmentId={environmentId}
                        />
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>

          {actions.guide ? (
            <form
              className="flex shrink-0 flex-col gap-2 border-t bg-background px-(--workspace-gutter-start) py-3"
              onSubmit={(event) => {
                event.preventDefault();
                void sendGuidance();
              }}
            >
              <label htmlFor="playground-guidance" className="text-xs font-medium">
                <T>Guidance for the room</T>
              </label>
              <Textarea
                id="playground-guidance"
                rows={2}
                maxLength={16000}
                value={guidance}
                placeholder={gt(
                  "Reaches each participant on its next turn without interrupting the current one",
                )}
                onChange={(event) => setGuidance(event.currentTarget.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                    event.preventDefault();
                    void sendGuidance();
                  }
                }}
              />
              <div className="flex justify-end">
                <Button
                  type="submit"
                  size="compact"
                  disabled={guidance.trim() === "" || pending !== null}
                >
                  <T>Send guidance</T>
                </Button>
              </div>
            </form>
          ) : null}
        </div>

        <aside
          aria-label={gt("Participants")}
          className="flex flex-col gap-4 border-t px-(--workspace-gutter-start) py-4 lg:overflow-y-auto lg:border-l lg:border-t-0 lg:px-4"
        >
          <section className="flex flex-col gap-2" aria-labelledby="playground-roster-heading">
            <h3 id="playground-roster-heading" className="text-sm font-semibold">
              <T>Participants</T>
            </h3>
            <ol className="flex flex-col gap-1">
              {room.seats.map((seat, index) => {
                const speaking = !closed && seat.id === room.currentSeatId;
                const open = inspected?.id === seat.id;
                const posts = room.entries.filter((entry) => entry.seatId === seat.id).length;
                return (
                  <li key={seat.id} className="rounded-lg border border-border/60">
                    <button
                      type="button"
                      aria-expanded={open}
                      aria-controls={`playground-seat-${seat.id}`}
                      onClick={() => setInspectedId(open ? null : seat.id)}
                      className="flex w-full cursor-pointer flex-col gap-0.5 rounded-lg px-3 py-2 text-left hover:bg-accent/50 focus-visible:outline-hidden focus-visible:ring-inset focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span className="flex items-center justify-between gap-2 text-sm font-medium">
                        <span className="truncate">{`${index + 1}. ${seat.name}`}</span>
                        {speaking ? (
                          <Badge size="sm" variant="info">
                            <T>Speaking</T>
                          </Badge>
                        ) : null}
                      </span>
                      <span className="truncate text-xs text-muted-foreground">
                        {seatSummary(seat, names)}
                      </span>
                    </button>
                    {open ? (
                      <div
                        id={`playground-seat-${seat.id}`}
                        className="flex flex-col gap-2 border-t border-border/60 px-3 py-2 text-xs"
                      >
                        <p className="whitespace-pre-wrap text-muted-foreground">{seat.role}</p>
                        <p>
                          {gt(
                            "{count, plural, one {# reply published} other {# replies published}}",
                            { count: posts },
                          )}
                        </p>
                        {seat.threadId ? (
                          <div className="flex flex-wrap gap-2">
                            <Button
                              size="compact"
                              variant="outline"
                              onClick={() => openThread(seat)}
                            >
                              <MessageSquareIcon />
                              <T>Open thread</T>
                            </Button>
                            <Button
                              size="compact"
                              variant="ghost"
                              onClick={() => openThread(seat, true)}
                            >
                              <FileDiffIcon />
                              <T>Changes</T>
                            </Button>
                          </div>
                        ) : (
                          <p className="text-muted-foreground">
                            <T>Its thread starts with its first turn.</T>
                          </p>
                        )}
                        <p className="text-muted-foreground">
                          <T>
                            Send to the room, not to this thread. Direct messages to a participant
                            are refused.
                          </T>
                        </p>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ol>
          </section>

          {!closed && upcoming.length > 0 ? (
            <section className="flex flex-col gap-2" aria-labelledby="playground-upcoming-heading">
              <h3 id="playground-upcoming-heading" className="text-sm font-semibold">
                <T>Upcoming turns</T>
              </h3>
              <ol className="flex flex-col gap-0.5 text-sm">
                {upcoming.map((turn) => (
                  <li key={turn.slot} className="tabular-nums">
                    {turn.kind === "synthesis"
                      ? gt("{turn}. {participant}, final report", {
                          turn: turn.slot + 1,
                          participant: room.seats[turn.seatIndex]?.name ?? "",
                        })
                      : gt("{turn}. {participant}", {
                          turn: turn.slot + 1,
                          participant: room.seats[turn.seatIndex]?.name ?? "",
                        })}
                  </li>
                ))}
              </ol>
            </section>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
