import { supportsPlaygroundMode } from "@drgloo/contracts/playground";
import { repositorySectionSummary } from "@drgloo/client-runtime/state/thread-repositories";
import { type EnvironmentId } from "@drgloo/contracts/baseSchemas";
import { type PlaygroundCommand } from "@drgloo/contracts/playground";
import { type RuntimeMode } from "@drgloo/contracts/providerPolicy";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { View } from "react-native";
import { AppText as Text, AppTextInput as Input } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { buildModelOptions, serverConfigForCwd } from "../../lib/modelOptions";
import { uuidv4 } from "../../lib/uuid";
import { useProjects, useServerConfigs } from "../../state/entities";
import { useEnvironmentQuery } from "../../state/query";
import { vcsEnvironment } from "../../state/vcs";
import { ListFilterMenu } from "../layout/workspace/ListFilterMenu";

export function Checkout({ environmentId, cwd }: { environmentId: EnvironmentId; cwd: string }) {
  const gt = useGT();
  const status = useEnvironmentQuery(
    vcsEnvironment.status({ environmentId, input: { cwd, includeRemote: false } }),
  );
  const summary = repositorySectionSummary(status.data);
  return (
    <View className="gap-1">
      <Text selectable className="text-sm text-foreground-secondary">
        {cwd}
      </Text>
      {summary?.isRepository ? (
        <Text className="text-sm text-foreground-muted">
          {gt(
            "{branch} · {count, plural, one {{count} changed file} other {{count} changed files}}",
            { branch: summary.branch ?? gt("Detached HEAD"), count: summary.changedFiles },
          )}
        </Text>
      ) : null}
    </View>
  );
}

export function PlaygroundSetup({
  environmentId,
  busy,
  start,
}: {
  environmentId: EnvironmentId;
  busy: boolean;
  start: (input: Extract<PlaygroundCommand, { action: "create" }>) => void;
}) {
  const gt = useGT();
  const projects = useProjects().filter(
    (p) => p.environmentId === environmentId && !p.archivedAt && !p.isScratch,
  );
  const config = useServerConfigs().get(environmentId);
  const [selected, setSelected] = useState(projects[0]?.id);
  const project = projects.find((p) => p.id === selected);
  const models = buildModelOptions(
    serverConfigForCwd(config, project?.workspaceRoot ?? null),
    null,
    undefined,
    selected ?? null,
  ).filter((m) => !m.isHidden && !m.isUnavailable && !m.isRetired);
  const [goal, setGoal] = useState("");
  const [runtimeMode, setMode] = useState<RuntimeMode>("approval-required");
  const modes = [
    { id: "approval-required", title: gt("Ask for approval") },
    { id: "auto-accept-edits", title: gt("Auto-accept edits") },
    { id: "auto", title: gt("Auto") },
    { id: "full-access", title: gt("Full access") },
  ] as const;
  const [roster, setRoster] = useState(() => [
    {
      id: "builder",
      name: gt("Builder"),
      role: gt("Implement the goal and respond to review."),
      key: models[0]?.key,
    },
    {
      id: "reviewer",
      name: gt("Reviewer"),
      role: gt("Check the changes and verify the result."),
      key: (models.find((m) => m.providerKey !== models[0]?.providerKey) ?? models[0])?.key,
    },
  ]);
  const [limit, setLimit] = useState<number | null>(null);
  const turnLimit = limit ?? roster.length * 2 + 1;
  const seats = roster.flatMap((s) => {
    const model = models.find((m) => m.key === s.key);
    if (
      !model ||
      !s.role.trim() ||
      !s.name.trim() ||
      !supportsPlaygroundMode(model.supportedRuntimeModes, runtimeMode)
    )
      return [];
    return [
      {
        name: s.name.trim(),
        role: s.role.trim(),
        providerInstanceId: model.selection.instanceId,
        model: model.selection.model,
      },
    ];
  });
  const move = (index: number, offset: -1 | 1) => {
    const next = [...roster];
    const target = index + offset;
    [next[index], next[target]] = [next[target]!, next[index]!];
    setRoster(next);
  };
  const unique = new Set(roster.map((s) => s.name.trim().toLowerCase())).size === roster.length;
  return (
    <>
      <Text className="font-tempo-medium text-lg text-foreground">{gt("Shared goal")}</Text>
      <Input
        className="min-h-24 rounded-xl bg-subtle p-3 text-base text-foreground"
        accessibilityLabel={gt("Shared goal")}
        multiline
        maxLength={16000}
        value={goal}
        onChangeText={setGoal}
        placeholder={gt("What should the agents accomplish?")}
      />
      <View className="flex-row flex-wrap gap-2">
        <ListFilterMenu
          label={project?.title ?? gt("Select project")}
          accessibilityLabel={gt("Select project")}
          actions={projects.map((p) => ({ id: p.id, title: p.title }))}
          onSelect={(id) => setSelected(projects.find((p) => p.id === id)?.id)}
        />
        <ListFilterMenu
          label={modes.find((m) => m.id === runtimeMode)?.title ?? runtimeMode}
          accessibilityLabel={gt("Permissions")}
          actions={modes.map((mode) => ({
            ...mode,
            attributes: {
              disabled: roster.some(
                (seat) =>
                  !supportsPlaygroundMode(
                    models.find((m) => m.key === seat.key)?.supportedRuntimeModes,
                    mode.id,
                  ),
              ),
            },
          }))}
          onSelect={(id) => {
            const mode = modes.find((m) => m.id === id);
            if (mode) setMode(mode.id);
          }}
        />
      </View>
      {project ? (
        <Checkout environmentId={environmentId} cwd={project.workspaceRoot} />
      ) : (
        <Text className="text-warning-foreground">{gt("Choose an open project to continue.")}</Text>
      )}
      <Text className="font-tempo-medium text-lg text-foreground">{gt("Speaking order")}</Text>
      {roster.map((seat, i) => {
        const update = (patch: Partial<typeof seat>) =>
          setRoster(roster.map((s, index) => (index === i ? { ...s, ...patch } : s)));
        const model = models.find((m) => m.key === seat.key);
        return (
          <View key={seat.id} className="gap-3 rounded-2xl border border-border-subtle p-3">
            <View className="flex-row items-center gap-2">
              <Text className="font-tempo-bold text-primary">{i + 1}</Text>
              <Input
                accessibilityLabel={gt("Agent name")}
                className="min-h-11 flex-1 rounded-xl bg-subtle px-3 font-tempo-medium text-foreground"
                maxLength={256}
                value={seat.name}
                onChangeText={(name) => update({ name })}
              />
            </View>
            <View className="flex-row flex-wrap gap-2">
              {i > 0 ? (
                <Button
                  size="compact"
                  tone="text"
                  label={gt("Move up")}
                  onPress={() => move(i, -1)}
                />
              ) : null}
              {i < roster.length - 1 ? (
                <Button
                  size="compact"
                  tone="text"
                  label={gt("Move down")}
                  onPress={() => move(i, 1)}
                />
              ) : null}
              {roster.length > 2 ? (
                <Button
                  size="compact"
                  tone="text"
                  label={gt("Remove")}
                  onPress={() => {
                    setRoster(roster.filter((_, index) => index !== i));
                    setLimit(null);
                  }}
                />
              ) : null}
            </View>
            <ListFilterMenu
              label={model ? model.providerLabel + " · " + model.label : gt("Choose model")}
              accessibilityLabel={gt("Choose model")}
              actions={models.map((m) => ({
                id: m.key,
                title: m.providerLabel + " · " + m.label,
                state: m.key === seat.key ? "on" : "off",
              }))}
              onSelect={(key) => update({ key })}
            />
            {!model || !supportsPlaygroundMode(model.supportedRuntimeModes, runtimeMode) ? (
              <Text className="text-warning-foreground">
                {gt("Choose an available model that supports these permissions.")}
              </Text>
            ) : null}
            <Input
              accessibilityLabel={gt("Role")}
              placeholder={gt("Describe this agent’s role")}
              multiline
              maxLength={16000}
              className="min-h-12 rounded-xl bg-subtle p-3 text-foreground"
              value={seat.role}
              onChangeText={(role) => update({ role })}
            />
          </View>
        );
      })}
      {!unique ? (
        <Text className="text-warning-foreground">{gt("Give each agent a different name.")}</Text>
      ) : null}
      <View className="flex-row flex-wrap items-center gap-2">
        {roster.length < 4 ? (
          <Button
            label={gt("Add agent")}
            onPress={() => {
              setRoster([
                ...roster,
                {
                  id: uuidv4(),
                  name: gt("Agent {number}", { number: roster.length + 1 }),
                  role: "",
                  key: models[0]?.key,
                },
              ]);
              setLimit(null);
            }}
          />
        ) : null}
        <ListFilterMenu
          label={gt("{count} turns", { count: turnLimit })}
          accessibilityLabel={gt("Turn limit")}
          actions={Array.from({ length: 20 - roster.length }, (_, i) => ({
            id: String(i + roster.length + 1),
            title: String(i + roster.length + 1),
          }))}
          onSelect={(id) => setLimit(Number(id))}
        />
      </View>
      <Text className="text-sm text-foreground-secondary">
        {gt(
          "Agents take turns in this checkout. The first agent uses the final turn to summarize. Each provider receives public replies and guidance and may charge for usage.",
        )}
      </Text>
      <Button
        label={gt("Start Playground")}
        tone="primary"
        fullWidth
        loading={busy}
        disabled={busy || !unique || seats.length !== roster.length || !project || !goal.trim()}
        onPress={() => {
          if (project)
            start({
              action: "create",
              requestId: uuidv4(),
              goal: goal.trim(),
              projectId: project.id,
              runtimeMode,
              turnLimit,
              seats,
            });
        }}
      />
    </>
  );
}
