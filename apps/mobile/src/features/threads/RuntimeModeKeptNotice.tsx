import { type ScopedThreadRef } from "@drgloo/contracts/environment";
import { type RuntimeMode } from "@drgloo/contracts/providerPolicy";
import { useGT, useMessages } from "gt-react-native";
import { View } from "react-native";

import { Button } from "../../components/ui/Button";
import { Notice } from "../../components/ui/Notice";
import { useQuietThreadStructure } from "../../state/use-thread-detail";
import { runtimeModeKeptMessage } from "./thread-settings-options";

/** Shown while the running turn started in a mode other than the thread's. */
export function RuntimeModeKeptNotice(props: {
  /** The thread's detail ref, null until a thread being created is acknowledged. */
  readonly detailRef: ScopedThreadRef | null;
  readonly threadRuntimeMode: RuntimeMode;
  /** Null when the viewer cannot stop the turn. */
  readonly onStopTurn: (() => void) | null;
}) {
  const gt = useGT();
  const messages = useMessages();
  const structure = useQuietThreadStructure(props.detailRef);
  const message = runtimeModeKeptMessage(structure?.projection, props.threadRuntimeMode, messages);
  if (message === null) return null;
  return (
    <View className="gap-2 px-4 pb-3">
      <Notice message={message} icon="exclamationmark.shield" floating />
      {props.onStopTurn === null ? null : (
        <Button
          label={gt("Stop turn", { $context: "verb, interrupts the running agent turn" })}
          onPress={props.onStopTurn}
        />
      )}
    </View>
  );
}
