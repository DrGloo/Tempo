import { lastEntrySeq, mergeRoom } from "@drgloo/client-runtime/state/playground";
import { runAtomCommand, squashAtomCommandFailure } from "@drgloo/client-runtime/state/runtime";
import { type EnvironmentId } from "@drgloo/contracts/baseSchemas";
import { type PlaygroundRoom, type PlaygroundCommand } from "@drgloo/contracts/playground";
import { RegistryContext, useAtomValue } from "@effect/atom-react";
import {
  StackActions,
  type StaticScreenProps,
  useFocusEffect,
  useNavigation,
} from "@react-navigation/native";
import { useGT } from "gt-react-native";
import { useCallback, useContext, useRef, useState } from "react";
import { AppState, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppBar } from "../../components/ui/AppBar";
import { AppText as Text, AppTextInput as Input } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import * as Dialog from "../../components/ui/Dialog";
import { ScreenScrollView } from "../../components/ui/ScreenScrollView";
import { uuidv4 } from "../../lib/uuid";
import { useEnvironments } from "../../state/environments";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { ListFilterMenu } from "../layout/workspace/ListFilterMenu";
import { Checkout, PlaygroundSetup } from "./PlaygroundSetup";

type Params = { environmentId?: string | undefined; roomId?: string; setup?: boolean };
type Control = Extract<PlaygroundCommand, { roomId: string; version: number }>;

function isClosed(room: PlaygroundRoom) {
  return room.status === "completed" || room.status === "stopped" || room.status === "exhausted";
}

function Status({ room }: { room: PlaygroundRoom }) {
  const gt = useGT();
  const status = {
    running: gt("Running"),
    pausing: gt("Pausing"),
    paused: gt("Paused"),
    "needs-input": gt("Needs input"),
    synthesizing: gt("Summarizing"),
    stopping: gt("Stopping"),
    stopped: gt("Stopped"),
    completed: gt("Completed"),
    exhausted: gt("Turn limit reached"),
  }[room.status];
  return (
    <Text accessibilityLiveRegion="polite" className="font-tempo-medium text-sm text-primary">
      {gt("{status} · {used} of {limit} turns", {
        status,
        used: room.turnsUsed,
        limit: room.turnLimit,
      })}
    </Text>
  );
}

function PlaygroundDetail({
  environmentId,
  room,
  send,
  busy,
}: {
  environmentId: EnvironmentId;
  room: PlaygroundRoom;
  send: (input: Control) => Promise<boolean>;
  busy: boolean;
}) {
  const navigation = useNavigation();
  const gt = useGT();
  const [message, setMessage] = useState("");
  const [expanded, setExpanded] = useState(false);
  const current = room.seats.find((s) => s.id === room.currentSeatId);
  const threadId = current?.threadId ?? room.seats.find((s) => s.threadId)?.threadId;
  const canGuide =
    room.status === "running" || room.status === "paused" || room.status === "needs-input";
  const act = async (action: Control["action"], text?: string) => {
    const sent = await send({
      action,
      roomId: room.id,
      requestId: uuidv4(),
      version: room.version,
      ...(text ? { text } : {}),
    });
    if (sent && text) setMessage("");
  };
  const open = (id: string) =>
    navigation.dispatch(StackActions.push("Thread", { environmentId, threadId: id }));
  return (
    <>
      <Status room={room} />
      <Text selectable className="font-tempo-medium text-lg text-foreground">
        {room.goal}
      </Text>
      {current ? (
        <Text className="text-foreground-secondary">
          {gt("Current agent · {name}", { name: current.name })}
        </Text>
      ) : null}
      {room.reason ? (
        <Text selectable className="text-warning-foreground">
          {room.reason}
        </Text>
      ) : null}
      <View className="flex-row flex-wrap gap-2">
        {room.status === "needs-input" && current?.threadId ? (
          <Button
            tone="primary"
            label={gt("Open request")}
            onPress={() => {
              if (current.threadId) open(current.threadId);
            }}
          />
        ) : null}
        {room.status === "running" ? (
          <Button
            disabled={busy}
            label={gt("Pause after turn")}
            onPress={() => void act("pause")}
          />
        ) : null}
        {room.status === "paused" ? (
          <Button disabled={busy} label={gt("Resume")} onPress={() => void act("resume")} />
        ) : null}
        {room.status === "running" || room.status === "paused" ? (
          <Button disabled={busy} label={gt("Finish now")} onPress={() => void act("finish")} />
        ) : null}
        {!isClosed(room) && room.status !== "stopping" ? (
          <Button
            tone="danger"
            disabled={busy}
            label={gt("Stop")}
            onPress={() =>
              void Dialog.confirm({
                title: gt("Stop {label}?", { label: gt("Agents Playground") }),
                confirmText: gt("Stop"),
                destructive: true,
                onConfirm: () => void act("stop"),
              })
            }
          />
        ) : null}
      </View>
      <Checkout environmentId={environmentId} cwd={room.workspace} />
      <View className="flex-row flex-wrap gap-2">
        <Button
          size="compact"
          label={
            expanded ? gt("Hide agents") : gt("Agents ({count})", { count: room.seats.length })
          }
          onPress={() => setExpanded(!expanded)}
        />
        {threadId ? (
          <Button
            size="compact"
            label={gt("Review changes")}
            onPress={() => navigation.navigate("ThreadReview", { environmentId, threadId })}
          />
        ) : null}
      </View>
      {expanded
        ? room.seats.map((s, i) => (
            <Pressable
              accessibilityRole="button"
              key={s.id}
              disabled={!s.threadId}
              onPress={() => {
                if (s.threadId) open(s.threadId);
              }}
              className="gap-1 rounded-xl bg-subtle p-3 active:opacity-70"
            >
              <Text className="font-tempo-medium text-foreground">
                {i + 1} · {s.name}
              </Text>
              <Text className="text-sm text-foreground-muted">
                {s.providerInstanceId} · {s.model}
              </Text>
              <Text className="text-sm text-foreground-secondary">{s.role}</Text>
              {s.threadId ? (
                <Text className="text-sm text-primary">{gt("Open thread")}</Text>
              ) : null}
            </Pressable>
          ))
        : null}
      {canGuide ? (
        <View className="gap-2">
          <Input
            editable={!busy}
            className="min-h-12 rounded-xl bg-subtle p-3 text-base text-foreground"
            accessibilityLabel={gt("Guidance")}
            placeholder={gt("Guide the next turn…")}
            multiline
            maxLength={16000}
            value={message}
            onChangeText={setMessage}
          />
          <View className="flex-row flex-wrap gap-2">
            <Button
              label={gt("Send guidance")}
              disabled={!message.trim() || busy}
              onPress={() => void act("guide", message.trim())}
            />
            {room.status === "paused" && room.reason?.startsWith("Approve a shorter handoff") ? (
              <Button
                disabled={!message.trim() || busy}
                label={gt("Use as handoff summary")}
                onPress={() => void act("condense", message.trim())}
              />
            ) : null}
          </View>
        </View>
      ) : null}
      {room.entries.map((entry) => {
        const speaker = room.seats.find((s) => s.id === entry.seatId);
        return (
          <View key={entry.seq} className="gap-2 border-t border-border-subtle pt-3">
            <Text className="font-tempo-medium text-sm text-foreground-muted">
              {speaker ? speaker.name + " · " + speaker.model : gt("You")}
            </Text>
            <Text selectable className="text-base text-foreground">
              {entry.text}
            </Text>
          </View>
        );
      })}
    </>
  );
}

function PlaygroundContent({
  environmentId,
  roomId,
  connected,
  setup,
}: {
  environmentId: EnvironmentId;
  roomId: string | undefined;
  connected: boolean;
  setup: boolean;
}) {
  const registry = useContext(RegistryContext);
  const gt = useGT();
  const navigation = useNavigation();
  const allowed = useAtomValue(serverEnvironment.playgroundAvailable(environmentId));
  const execute = useAtomCommand(serverEnvironment.playground, { reportFailure: false });
  const [rooms, setRooms] = useState<readonly PlaygroundRoom[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const refresh = useRef<(() => Promise<void>) | null>(null);
  const pending = useRef(false);
  const detail = useRef<PlaygroundRoom | undefined>(undefined);
  const reload = () => void refresh.current?.();
  useFocusEffect(
    useCallback(() => {
      if (!allowed || !connected || setup) return;
      const abort = new AbortController();
      let dirty = false;
      let latest = detail.current;
      let reading = false;
      const read = async () => {
        if (abort.signal.aborted || AppState.currentState !== "active") return;
        if (reading) {
          dirty = true;
          return;
        }
        dirty = false;
        reading = true;
        const after = lastEntrySeq(latest);
        const result = await runAtomCommand(
          registry,
          serverEnvironment.playground,
          {
            environmentId,
            input: roomId
              ? { action: "get", roomId, ...(after !== undefined ? { after } : {}) }
              : { action: "list" },
          },
          { signal: abort.signal, reportFailure: false },
        );
        reading = false;
        if (abort.signal.aborted) return;
        if (result._tag === "Failure") setError(String(squashAtomCommandFailure(result)));
        else {
          setError(null);
          const room = result.value.rooms[0];
          if (roomId && room) {
            if (!latest || room.version !== latest.version || room.entries.length) {
              latest = mergeRoom(latest, room);
              detail.current = latest;
              setRooms([latest]);
            }
            if (room.entries.length === 100) dirty = true;
            else if (isClosed(room)) return;
          } else setRooms(result.value.rooms);
        }
        if (dirty) void read();
      };
      refresh.current = read;
      const unsubscribe = registry.subscribe(
        serverEnvironment.playgroundChanges({ environmentId, input: {} }),
        (event) => {
          if (event._tag === "Success" && (!roomId || !event.value || event.value === roomId))
            void read();
        },
      );
      void read();
      const listener = AppState.addEventListener("change", (state) => {
        if (state === "active") void read();
      });
      return () => {
        abort.abort();
        refresh.current = null;
        unsubscribe();
        listener.remove();
      };
    }, [registry, environmentId, connected, allowed, roomId, setup]),
  );
  const send = async (input: PlaygroundCommand) => {
    if (!connected || pending.current) return false;
    pending.current = true;
    setBusy(true);
    const result = await execute({ environmentId, input });
    pending.current = false;
    setBusy(false);
    if (result._tag === "Failure") {
      Dialog.alert(gt("Could not update Playground"), String(squashAtomCommandFailure(result)));
      reload();
      return false;
    }
    const room = result.value.rooms[0];
    if (input.action === "create" && room)
      navigation.dispatch(StackActions.replace("Playground", { environmentId, roomId: room.id }));
    else reload();
    return true;
  };
  if (!connected && !setup && !rooms)
    return <Text className="text-foreground-muted">{gt("Reconnecting...")}</Text>;
  if (!allowed && connected)
    return (
      <Text className="text-foreground-muted">
        {gt("This connection does not allow Playground access.")}
      </Text>
    );
  if (setup)
    return (
      <PlaygroundSetup
        environmentId={environmentId}
        busy={busy || !connected}
        start={(input) => void send(input)}
      />
    );
  return (
    <>
      {!connected ? (
        <Text className="text-foreground-muted">{gt("Reconnecting...")}</Text>
      ) : error ? (
        <View className="gap-2">
          <Text selectable className="text-warning-foreground">
            {error}
          </Text>
          <Button label={gt("Retry")} onPress={reload} />
        </View>
      ) : null}
      {rooms === null ? (
        error ? null : (
          <Text className="text-foreground-muted">{gt("Loading…")}</Text>
        )
      ) : roomId ? (
        rooms[0] ? (
          <PlaygroundDetail
            environmentId={environmentId}
            room={rooms[0]}
            send={send}
            busy={busy || !connected}
          />
        ) : (
          <Text className="text-foreground-muted">{gt("Room unavailable")}</Text>
        )
      ) : (
        <>
          <Button
            tone="primary"
            label={gt("New Playground")}
            onPress={() =>
              navigation.dispatch(StackActions.push("Playground", { environmentId, setup: true }))
            }
          />
          {rooms.length === 0 ? (
            <Text className="text-foreground-muted">
              {gt("Choose a goal and let agents take turns in one workspace.")}
            </Text>
          ) : null}
          {rooms.map((room) => (
            <Pressable
              key={room.id}
              accessibilityRole="button"
              className="gap-2 rounded-2xl border border-border-subtle p-4 active:bg-subtle"
              onPress={() =>
                navigation.dispatch(
                  StackActions.push("Playground", { environmentId, roomId: room.id }),
                )
              }
            >
              <Status room={room} />
              <Text numberOfLines={3} className="font-tempo-medium text-base text-foreground">
                {room.goal}
              </Text>
              <Text className="text-sm text-foreground-muted">
                {room.seats.map((s) => s.name).join(" · ")}
              </Text>
            </Pressable>
          ))}
        </>
      )}
    </>
  );
}

export function PlaygroundRouteScreen({ route }: StaticScreenProps<Params>) {
  const navigation = useNavigation();
  const gt = useGT();
  const insets = useSafeAreaInsets();
  const { environments } = useEnvironments();
  const [selected, setSelected] = useState(route.params.environmentId);
  const environment = selected
    ? environments.find((e) => e.environmentId === selected)
    : environments[0];
  const { roomId, setup } = route.params;
  return (
    <View className="flex-1 bg-screen">
      <AppBar title={gt("Agents Playground")} onBack={() => navigation.goBack()} />
      <ScreenScrollView
        contentInsetAdjustmentBehavior="automatic"
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        contentContainerClassName="gap-3 px-4 pt-3"
        contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
      >
        {roomId || setup ? (
          <Text className="text-sm text-foreground-muted">{environment?.label}</Text>
        ) : (
          <ListFilterMenu
            label={environment?.label ?? gt("Select environment")}
            accessibilityLabel={gt("Select environment")}
            actions={environments.map((e) => ({ id: e.environmentId, title: e.label }))}
            onSelect={setSelected}
          />
        )}
        {environment ? (
          <PlaygroundContent
            key={JSON.stringify([environment.environmentId, roomId, setup])}
            connected={environment.connection.phase === "connected"}
            environmentId={environment.environmentId}
            roomId={roomId}
            setup={!!setup}
          />
        ) : (
          <Text className="text-foreground-muted">
            {gt("Connect to a machine to open Agents Playground.")}
          </Text>
        )}
      </ScreenScrollView>
    </View>
  );
}
