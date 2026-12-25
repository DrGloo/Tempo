import { managedRuntimeModeDenial } from "@drgloo/client-runtime/contract-labels";
import {
  clampManagedRuntimeMode,
  type ManagedPolicySummary,
} from "@drgloo/contracts/managedPolicy";
import type { EnvironmentId, ThreadId } from "@drgloo/contracts/baseSchemas";
import type { RuntimeMode } from "@drgloo/contracts/providerPolicy";
import { useGT, useMessages } from "gt-react-native";
import { View } from "react-native";

import { AppText } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { useThreadRuntimeModePick } from "../../state/use-thread-runtime-mode";
import { runtimeModeChoicesForSupportedModes } from "./thread-settings-options";

/**
 * Shown while a thread's mode is above its environment's managed ceiling, where the server
 * refuses every turn. Switching sets the thread's mode at once.
 */
export function ManagedRuntimeModeNotice(props: {
  readonly threadRef: { readonly environmentId: EnvironmentId; readonly threadId: ThreadId };
  readonly threadRuntimeMode: RuntimeMode;
  readonly supportedRuntimeModes: ReadonlyArray<RuntimeMode> | undefined;
  readonly policy: ManagedPolicySummary | undefined;
}) {
  const gt = useGT();
  const messages = useMessages();
  const pickRuntimeMode = useThreadRuntimeModePick(props.threadRef);
  const runtimeMode = props.threadRuntimeMode;
  const denial = managedRuntimeModeDenial(props.policy, runtimeMode, messages);
  if (denial === undefined) return null;
  const choices = runtimeModeChoicesForSupportedModes(props.supportedRuntimeModes);
  const target = clampManagedRuntimeMode(
    props.policy,
    runtimeMode,
    choices.map((choice) => choice.mode),
  );
  const targetLabel = choices.find((choice) => choice.mode === target)?.label;
  return (
    <View className="gap-2 px-4 pb-3">
      <AppText textRole="footnote" className="text-foreground-muted">
        {gt("{denial} Switch this thread's mode to continue.", { denial })}
      </AppText>
      {target === undefined || targetLabel === undefined ? null : (
        <Button
          label={gt("Switch to {mode}", { mode: messages(targetLabel) })}
          onPress={() => pickRuntimeMode(target)}
        />
      )}
    </View>
  );
}
