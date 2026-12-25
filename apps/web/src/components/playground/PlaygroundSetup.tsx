import { resolveProvidersForCwd } from "@drgloo/client-runtime/providerSkills";
import { type EnvironmentId, type ProjectId } from "@drgloo/contracts/baseSchemas";
import { supportsPlaygroundMode } from "@drgloo/contracts/playground";
import { type ProviderInstanceId } from "@drgloo/contracts/providerInstance";
import { type RuntimeMode } from "@drgloo/contracts/providerPolicy";
import { thrownErrorMessage } from "@drgloo/client-runtime/errors";
import { ArrowDownIcon, ArrowUpIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { T, useGT } from "gt-react";
import { useRef, useState } from "react";

import { useEnvironmentSettings } from "../../hooks/useSettings";
import { useMessages } from "../../i18n/messages";
import { randomUUID } from "../../lib/utils";
import { getCustomModelOptionsByInstance } from "../../modelSelection";
import {
  isProviderInstancePickerReady,
  providerInstanceEntriesFor,
  resolveProjectDefaultProviderModelSelection,
} from "../../providerInstances";
import { useProjects } from "../../state/entities";
import { useEnvironmentProvidersIgnoringCheckedAt } from "../../state/environments";
import { EMPTY_SERVER_PROVIDERS } from "../../state/server";
import { ProviderModelPicker } from "../chat/ProviderModelPicker";
import { runtimeModeConfig, runtimeModeOptions } from "../chat/runtimeModeConfig";
import { Alert, AlertDescription, AlertTitle } from "../ui/alert";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Textarea } from "../ui/textarea";
import { toastManager } from "../ui/toast";
import {
  clampTurnLimit,
  defaultTurnLimit,
  PLAYGROUND_MAX_SEATS,
  PLAYGROUND_MIN_SEATS,
  planTurns,
  plannedRunsBySeat,
  turnLimitBounds,
} from "./playground.logic";
import { useProviderInstanceNames } from "./playgroundPresentation";
import { usePlaygroundStore, sendPlaygroundCommand } from "./playgroundStore";

interface SeatDraft {
  readonly key: string;
  readonly name: string;
  readonly role: string;
  readonly selection: { instanceId: ProviderInstanceId; model: string } | null;
}

const newSeat = (name: string, role: string): SeatDraft => ({
  key: randomUUID(),
  name,
  role,
  selection: null,
});

export function PlaygroundSetup({
  environmentId,
  initialProjectId,
  onCreated,
  onCancel,
}: {
  environmentId: EnvironmentId;
  initialProjectId?: string | undefined;
  onCreated: (roomId: string) => void;
  onCancel: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const settings = useEnvironmentSettings(environmentId);
  const providersByEnvironment = useEnvironmentProvidersIgnoringCheckedAt();
  const names = useProviderInstanceNames(environmentId);
  const projects = useProjects().filter(
    (project) => project.environmentId === environmentId && project.isScratch !== true,
  );

  const [projectId, setProjectId] = useState<string | null>(initialProjectId ?? null);
  const project = projects.find((candidate) => candidate.id === projectId) ?? projects[0] ?? null;
  const providers = resolveProvidersForCwd(
    providersByEnvironment.get(environmentId) ?? EMPTY_SERVER_PROVIDERS,
    project?.workspaceRoot,
  );
  const [goal, setGoal] = useState("");
  const [seats, setSeats] = useState<ReadonlyArray<SeatDraft>>(() => [
    newSeat(
      gt("Builder", { $context: "playground participant name" }),
      gt(
        "Inspect the code, make the changes the goal needs and run the checks. Publish what you changed and what you verified.",
      ),
    ),
    newSeat(
      gt("Reviewer", { $context: "playground participant name" }),
      gt(
        "Read the builder's changes critically and rerun the checks. Publish concrete problems, missing cases and remaining risks.",
      ),
    ),
  ]);
  const [runtimeMode, setRuntimeMode] = useState<RuntimeMode>("auto-accept-edits");
  const [turnLimitInput, setTurnLimitInput] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(randomUUID());

  const entries = providerInstanceEntriesFor(providers, settings, project?.id ?? null);
  const defaultSelection = resolveProjectDefaultProviderModelSelection(
    providers,
    settings,
    project?.id ?? null,
  );
  const resolved = seats.map((seat) => {
    const selection = seat.selection ?? defaultSelection;
    return selection ? { instanceId: selection.instanceId, model: selection.model } : null;
  });
  const turnLimit = clampTurnLimit(turnLimitInput ?? defaultTurnLimit(seats.length), seats.length);
  const bounds = turnLimitBounds(seats.length);
  const plan = planTurns(seats.length, turnLimit);
  const runs = plannedRunsBySeat(seats, turnLimit);

  const changeSeat = (key: string, patch: Partial<SeatDraft>) =>
    setSeats((current) => current.map((seat) => (seat.key === key ? { ...seat, ...patch } : seat)));
  const moveSeat = (index: number, by: -1 | 1) =>
    setSeats((current) => {
      const target = index + by;
      if (target < 0 || target >= current.length) return current;
      const next = [...current];
      [next[index], next[target]] = [next[target]!, next[index]!];
      return next;
    });

  const seatNames = seats.map((seat) => seat.name.trim().toLowerCase());
  const problems: string[] = [];
  if (project === null) problems.push(gt("Choose a project on this environment."));
  const permits = (mode: RuntimeMode) =>
    resolved.every((selection) =>
      supportsPlaygroundMode(
        entries.find((entry) => entry.instanceId === selection?.instanceId)?.snapshot
          .supportedRuntimeModes,
        mode,
      ),
    );
  if (!permits(runtimeMode))
    problems.push(gt("Provider does not offer the requested permission mode"));
  if (goal.trim() === "") problems.push(gt("Write the goal for the room."));
  seats.forEach((seat, index) => {
    const label = seat.name.trim() || gt("Participant {number}", { number: index + 1 });
    if (seat.name.trim() === "")
      problems.push(gt("{participant} needs a name.", { participant: label }));
    else if (seatNames.indexOf(seatNames[index]!) !== index)
      problems.push(
        gt("{participant} shares a name with another participant. Names tell them apart.", {
          participant: label,
        }),
      );
    if (seat.role.trim() === "")
      problems.push(gt("{participant} needs a role.", { participant: label }));
    const selection = resolved[index];
    const entry = selection
      ? entries.find((candidate) => candidate.instanceId === selection.instanceId)
      : undefined;
    if (!selection || !entry || !isProviderInstancePickerReady(entry)) {
      problems.push(
        gt("{participant} has no usable model. Pick one that is installed and signed in.", {
          participant: label,
        }),
      );
    }
  });

  const start = async () => {
    if (submitting || problems.length > 0 || project === null) return;
    const seatInputs = seats.flatMap((seat, index) => {
      const selection = resolved[index];
      return selection
        ? [
            {
              name: seat.name.trim(),
              role: seat.role.trim(),
              providerInstanceId: selection.instanceId,
              model: selection.model,
            },
          ]
        : [];
    });
    setSubmitting(true);
    setError(null);
    const known = new Set(
      (usePlaygroundStore.getState().byEnvironment[environmentId]?.rooms ?? []).map(
        (room) => room.id,
      ),
    );
    try {
      const rooms = await sendPlaygroundCommand(environmentId, {
        action: "create",
        requestId: requestId.current,
        projectId: project.id as ProjectId,
        goal: goal.trim(),
        runtimeMode,
        turnLimit,
        seats: seatInputs,
      });
      const created = rooms.find((room) => !known.has(room.id)) ?? rooms.at(-1);
      if (created) onCreated(created.id);
    } catch (cause) {
      // The server says why a model cannot honor the room's controls; nothing is substituted.
      requestId.current = randomUUID();
      const message = thrownErrorMessage(cause);
      setError(message);
      toastManager.add({
        type: "error",
        title: gt("Could not start the room"),
        description: message,
      });
    }
    setSubmitting(false);
  };

  const seatLabel = (index: number) =>
    seats[index]?.name.trim() || gt("Participant {number}", { number: index + 1 });
  const providerOf = (index: number) => {
    const selection = resolved[index];
    return selection
      ? `${names.get(selection.instanceId) ?? selection.instanceId} · ${selection.model}`
      : gt("No model");
  };

  return (
    <form
      className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-(--workspace-gutter-start) py-6"
      onSubmit={(event) => {
        event.preventDefault();
        void start();
      }}
    >
      <header className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold">
          <T>New Agents Playground</T>
        </h2>
        <p className="text-sm text-muted-foreground">
          <T>
            Agents take turns in one checkout, discuss and verify each other's work, and stop at the
            turn limit you set.
          </T>
        </p>
      </header>

      <section className="flex flex-col gap-3" aria-labelledby="playground-goal-heading">
        <h3 id="playground-goal-heading" className="text-sm font-medium">
          <T>Goal and checkout</T>
        </h3>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="playground-goal">
            <T>Goal</T>
          </Label>
          <Textarea
            id="playground-goal"
            rows={3}
            maxLength={16000}
            value={goal}
            placeholder={gt("Fix rounding and prove the regression is covered")}
            onChange={(event) => setGoal(event.currentTarget.value)}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label>
            <T>Project</T>
          </Label>
          <Select
            value={project?.id ?? null}
            onValueChange={(value) => {
              if (value !== null) setProjectId(value);
            }}
          >
            <SelectTrigger aria-label={gt("Project")}>
              <SelectValue>{project?.title ?? gt("No projects on this environment")}</SelectValue>
            </SelectTrigger>
            <SelectPopup>
              {projects.map((candidate) => (
                <SelectItem key={candidate.id} value={candidate.id}>
                  {candidate.title}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
          {project ? (
            <p className="break-all font-mono text-xs text-muted-foreground">
              {project.workspaceRoot}
            </p>
          ) : null}
        </div>
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="playground-seats-heading">
        <div className="flex items-center justify-between gap-2">
          <h3 id="playground-seats-heading" className="text-sm font-medium">
            <T>Participants, in speaking order</T>
          </h3>
          <Button
            type="button"
            size="compact"
            variant="outline"
            disabled={seats.length >= PLAYGROUND_MAX_SEATS}
            onClick={() =>
              setSeats((current) => [
                ...current,
                newSeat(gt("Participant {number}", { number: current.length + 1 }), ""),
              ])
            }
          >
            <PlusIcon />
            <T>Add participant</T>
          </Button>
        </div>
        <ol className="flex flex-col gap-3">
          {seats.map((seat, index) => {
            const selection = resolved[index];
            return (
              <li
                key={seat.key}
                className="flex flex-col gap-2 rounded-xl border border-border/60 bg-card/40 p-3"
              >
                <div className="flex items-center gap-2">
                  <span className="w-5 shrink-0 text-xs tabular-nums text-muted-foreground">
                    {index + 1}.
                  </span>
                  <Input
                    aria-label={gt("Name of participant {number}", { number: index + 1 })}
                    value={seat.name}
                    maxLength={256}
                    onChange={(event) => changeSeat(seat.key, { name: event.currentTarget.value })}
                  />
                  {selection ? (
                    <ProviderModelPicker
                      environmentId={environmentId}
                      activeInstanceId={selection.instanceId}
                      model={selection.model}
                      lockedProvider={null}
                      instanceEntries={entries}
                      modelOptionsByInstance={getCustomModelOptionsByInstance(
                        settings,
                        providers,
                        selection.instanceId,
                        selection.model,
                      )}
                      triggerAriaLabel={gt("Model of {participant}", {
                        participant: seatLabel(index),
                      })}
                      onInstanceModelChange={(instanceId, model) =>
                        changeSeat(seat.key, { selection: { instanceId, model } })
                      }
                    />
                  ) : (
                    <span className="shrink-0 text-xs text-muted-foreground">
                      <T>No model available</T>
                    </span>
                  )}
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost-muted"
                    aria-label={gt("Move {participant} earlier", { participant: seatLabel(index) })}
                    disabled={index === 0}
                    onClick={() => moveSeat(index, -1)}
                  >
                    <ArrowUpIcon />
                  </Button>
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost-muted"
                    aria-label={gt("Move {participant} later", { participant: seatLabel(index) })}
                    disabled={index === seats.length - 1}
                    onClick={() => moveSeat(index, 1)}
                  >
                    <ArrowDownIcon />
                  </Button>
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost-destructive"
                    aria-label={gt("Remove {participant}", { participant: seatLabel(index) })}
                    disabled={seats.length <= PLAYGROUND_MIN_SEATS}
                    onClick={() =>
                      setSeats((current) =>
                        current.filter((candidate) => candidate.key !== seat.key),
                      )
                    }
                  >
                    <Trash2Icon />
                  </Button>
                </div>
                <Textarea
                  rows={2}
                  maxLength={16000}
                  aria-label={gt("Role of {participant}", { participant: seatLabel(index) })}
                  placeholder={gt("What should this participant do?")}
                  value={seat.role}
                  onChange={(event) => changeSeat(seat.key, { role: event.currentTarget.value })}
                />
              </li>
            );
          })}
        </ol>
        <p className="text-xs text-muted-foreground">
          <T>
            Roles guide each participant; they do not limit what it may do. The same model can take
            several seats, and each keeps its own conversation.
          </T>
        </p>
      </section>

      <section className="grid gap-4 sm:grid-cols-2" aria-labelledby="playground-limits-heading">
        <h3 id="playground-limits-heading" className="text-sm font-medium sm:col-span-2">
          <T>Permissions and turns</T>
        </h3>
        <div className="flex flex-col gap-1.5">
          <Label>
            <T>Permission ceiling</T>
          </Label>
          <Select
            value={runtimeMode}
            onValueChange={(value) => {
              if (value !== null) setRuntimeMode(value as RuntimeMode);
            }}
          >
            <SelectTrigger aria-label={gt("Permission ceiling")}>
              <SelectValue>{m(runtimeModeConfig[runtimeMode].label)}</SelectValue>
            </SelectTrigger>
            <SelectPopup>
              {runtimeModeOptions.map((mode) => (
                <SelectItem key={mode} value={mode} disabled={!permits(mode)}>
                  {m(runtimeModeConfig[mode].label)}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
          <p className="text-xs text-muted-foreground">
            {m(runtimeModeConfig[runtimeMode].description)}
          </p>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="playground-turns">
            <T>Turn limit</T>
          </Label>
          <Input
            id="playground-turns"
            type="number"
            inputMode="numeric"
            min={bounds.min}
            max={bounds.max}
            value={turnLimit}
            onChange={(event) => {
              const next = event.currentTarget.valueAsNumber;
              setTurnLimitInput(Number.isNaN(next) ? null : next);
            }}
          />
          <p className="text-xs text-muted-foreground">
            {gt("{min} to {max} turns, counting the final report. Retries use turns too.", {
              min: bounds.min,
              max: bounds.max,
            })}
          </p>
        </div>
      </section>

      <section
        className="flex flex-col gap-3 rounded-xl border border-border bg-card/40 p-4"
        aria-labelledby="playground-review-heading"
      >
        <h3 id="playground-review-heading" className="text-sm font-medium">
          <T>Before you start</T>
        </h3>
        <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[8rem_1fr]">
          <dt className="text-muted-foreground">
            <T>Receives the conversation</T>
          </dt>
          <dd>
            <ul className="flex flex-col gap-0.5">
              {seats.map((seat, index) => (
                <li key={seat.key}>
                  {gt("{participant}: {provider}", {
                    participant: seatLabel(index),
                    provider: providerOf(index),
                  })}
                </li>
              ))}
            </ul>
            <p className="mt-1 text-xs text-muted-foreground">
              <T>
                Replies that participants publish, and your guidance, go to every provider above.
                Private tool output and reasoning are not shared.
              </T>
            </p>
          </dd>
          <dt className="text-muted-foreground">
            <T>Working directory</T>
          </dt>
          <dd>
            <span className="break-all font-mono text-xs">{project?.workspaceRoot ?? ""}</span>
            <p className="mt-1 text-xs text-muted-foreground">
              <T>
                Participants edit this checkout directly, one at a time, alongside any changes it
                already has. Nothing is rolled back automatically.
              </T>
            </p>
          </dd>
          <dt className="text-muted-foreground">
            <T>Order</T>
          </dt>
          <dd>
            <ol className="flex flex-col gap-0.5 text-sm">
              {plan.map((turn) => (
                <li key={turn.slot} className="tabular-nums">
                  {turn.kind === "synthesis"
                    ? gt("{turn}. {participant} writes the final report", {
                        turn: turn.slot + 1,
                        participant: seatLabel(turn.seatIndex),
                      })
                    : gt("{turn}. {participant}", {
                        turn: turn.slot + 1,
                        participant: seatLabel(turn.seatIndex),
                      })}
                </li>
              ))}
            </ol>
          </dd>
          <dt className="text-muted-foreground">
            <T>Quota</T>
          </dt>
          <dd>
            <p>
              {gt(
                "Up to {total, plural, one {# provider run} other {# provider runs}}: {breakdown}.",
                {
                  total: turnLimit,
                  breakdown: seats
                    .map((_, index) =>
                      gt("{participant} {count}", {
                        participant: seatLabel(index),
                        count: runs[index],
                      }),
                    )
                    .join(", "),
                },
              )}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              <T>
                The limit counts runs, not cost. One long run can use a lot of a provider's
                allowance. You can finish early or stop at any time.
              </T>
            </p>
          </dd>
        </dl>
      </section>

      {problems.length > 0 ? (
        <ul
          className="flex flex-col gap-1 text-sm text-muted-foreground"
          aria-label={gt("Fix before starting")}
        >
          {problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      ) : null}
      {error ? (
        <Alert variant="error">
          <AlertTitle>
            <T>The room could not start</T>
          </AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      <div className="flex items-center justify-end gap-2">
        <Button type="button" variant="outline" onClick={onCancel}>
          <T>Cancel</T>
        </Button>
        <Button type="submit" disabled={problems.length > 0 || submitting}>
          {submitting ? <T>Starting…</T> : <T>Start Playground</T>}
        </Button>
      </div>
    </form>
  );
}
