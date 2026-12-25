import { useNavigation } from "@react-navigation/native";
import { threadAwaitsAdoption } from "@drgloo/client-runtime/state/peerLinks";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@drgloo/client-runtime/state/runtime";
import type { EnvironmentThreadShell } from "@drgloo/client-runtime/state/shell";
import { useAtomValue } from "@effect/atom-react";
import { useGT } from "gt-react-native";
import { useState, type ReactNode } from "react";
import { Pressable, View } from "react-native";

import { AppText as Text } from "../../components/ui/AppText";
import { useEnvironments } from "../../state/environments";
import { threadHandoffEnvironment, useCanMoveThreads } from "../../state/threadHandoff";
import { useAtomCommand } from "../../state/use-atom-command";
import { useOpenLinkedThread, useOpenLinkedThreadRead } from "./useOpenLinkedThread";

/**
 * The notice for a thread's move to a linked machine: waiting, under way, moved or failed, and for
 * a thread moved here over a limited link, the way to make it a normal one.
 */
export function ThreadHandoffCard({ thread }: { readonly thread: EnvironmentThreadShell }) {
  const gt = useGT();
  const navigation = useNavigation();
  const openThread = useOpenLinkedThread();
  const openThreadRead = useOpenLinkedThreadRead();
  const { environments } = useEnvironments();
  const canMove = useCanMoveThreads(thread.environmentId);
  // Adopting is local to this machine, so it does not need linked environments switched on.
  const canAdopt = useAtomValue(
    threadHandoffEnvironment.adopt.permissionAtom(thread.environmentId),
  );
  const canCancel = useAtomValue(
    threadHandoffEnvironment.cancel.permissionAtom(thread.environmentId),
  );
  const cancel = useAtomCommand(threadHandoffEnvironment.cancel, { reportFailure: false });
  const adopt = useAtomCommand(threadHandoffEnvironment.adopt, { reportFailure: false });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const handoff = thread.handoff ?? null;
  const target = { environmentId: thread.environmentId, input: { threadId: thread.id } };

  const run = async (command: () => ReturnType<typeof cancel | typeof adopt>, fallback: string) => {
    setPending(true);
    setError(null);
    const result = await command();
    setPending(false);
    if (result._tag !== "Failure" || isAtomCommandInterrupted(result)) return;
    const failure = squashAtomCommandFailure(result);
    setError(failure instanceof Error ? failure.message : fallback);
  };

  if (handoff === null) {
    if (!threadAwaitsAdoption(thread)) return null;
    return (
      <HandoffNotice
        title={gt("This thread was moved here over a limited link")}
        description={gt(
          "Its agent can change only what {origin} started here and cannot use this machine's links, until you make it a normal thread.",
          { origin: thread.linkOrigin?.label ?? "" },
        )}
        error={error}
      >
        {canAdopt ? (
          <HandoffAction
            label={gt("Make it a normal thread")}
            disabled={pending}
            onPress={() => void run(() => adopt(target), gt("Could not make it a normal thread"))}
          />
        ) : null}
      </HandoffNotice>
    );
  }

  const machine = handoff.label;
  switch (handoff.state) {
    case "pending":
      return (
        <HandoffNotice
          title={gt("Moving to {machine} when this turn ends", { machine })}
          description={gt("Sending a message keeps it here instead.")}
          error={error}
        >
          {canCancel ? (
            <HandoffAction
              label={gt("Keep it here")}
              disabled={pending}
              onPress={() => void run(() => cancel(target), gt("Could not cancel the move"))}
            />
          ) : null}
        </HandoffNotice>
      );
    case "departing":
      return <HandoffNotice title={gt("Moving to {machine}…", { machine })} />;
    case "departed": {
      const there = { environmentId: handoff.environmentId, threadId: handoff.threadId };
      const connected = environments.some(
        (environment) =>
          environment.environmentId === handoff.environmentId &&
          environment.connection.phase === "connected",
      );
      return (
        <HandoffNotice
          title={gt("This thread continues on {machine}", { machine })}
          description={gt("This copy is read-only.")}
        >
          <HandoffAction
            label={gt("Open on {machine}", { machine })}
            onPress={() =>
              // Without a connection to that machine, this one reads the thread over its link.
              connected
                ? openThread(there)
                : openThreadRead(
                    there,
                    { viaEnvironmentId: thread.environmentId, label: machine },
                    thread.title,
                  )
            }
          />
        </HandoffNotice>
      );
    }
    case "failed":
      return (
        <HandoffNotice
          title={gt("Could not move to {machine}", { machine })}
          description={handoff.lastError}
          error={error}
        >
          {canMove ? (
            <HandoffAction
              label={gt("Try again")}
              disabled={pending}
              onPress={() =>
                navigation.navigate("ThreadHandoff", {
                  environmentId: thread.environmentId,
                  threadId: thread.id,
                })
              }
            />
          ) : null}
          {canCancel ? (
            <HandoffAction
              label={gt("Dismiss")}
              disabled={pending}
              onPress={() =>
                void run(
                  () =>
                    cancel({
                      ...target,
                      input: { threadId: thread.id, handoffId: handoff.handoffId },
                    }),
                  gt("Could not dismiss this notice"),
                )
              }
            />
          ) : null}
        </HandoffNotice>
      );
  }
}

function HandoffNotice(props: {
  readonly title: string;
  readonly description?: string | null | undefined;
  readonly error?: string | null;
  readonly children?: ReactNode;
}) {
  return (
    <View className="mx-3 mb-2 gap-1 rounded-xl border border-border bg-screen p-3">
      <Text className="font-tempo-medium text-sm text-foreground">{props.title}</Text>
      {props.description ? (
        <Text className="text-sm text-foreground-muted">{props.description}</Text>
      ) : null}
      {props.error ? (
        <Text accessibilityRole="alert" className="text-sm text-danger-foreground">
          {props.error}
        </Text>
      ) : null}
      {props.children ? (
        // The margins cancel the 44pt touch height.
        <View className="-mb-3 -mt-2 flex-row flex-wrap gap-x-4">{props.children}</View>
      ) : null}
    </View>
  );
}

function HandoffAction(props: {
  readonly label: string;
  readonly disabled?: boolean;
  readonly onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: props.disabled === true }}
      disabled={props.disabled === true}
      hitSlop={{ left: 8, right: 8 }}
      onPress={props.onPress}
      className="min-h-11 justify-center active:opacity-70"
    >
      <Text
        className={
          props.disabled
            ? "text-sm font-tempo-medium text-foreground-muted"
            : "text-sm font-tempo-medium text-primary"
        }
      >
        {props.label}
      </Text>
    </Pressable>
  );
}
