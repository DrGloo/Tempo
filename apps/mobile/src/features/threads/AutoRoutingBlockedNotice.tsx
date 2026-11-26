import type { AutoRouteBlockedResult, ServerProvider } from "@drgloo/contracts";
import { AUTO_ROUTING_REASON_COPY } from "@drgloo/shared/autoRoutingCopy";
import { useGT, useMessages } from "gt-react-native";
import { View } from "react-native";

import { AppText } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { autoRoutingBlockedProviderRows } from "../../lib/autoMode";

/**
 * Shown when Auto found no model for the thread's first send. Nothing reached a provider, so the
 * next send routes again; choosing a model leaves Auto.
 */
export function AutoRoutingBlockedNotice(props: {
  readonly blocked: AutoRouteBlockedResult;
  readonly providers: ReadonlyArray<Pick<ServerProvider, "instanceId" | "displayName" | "driver">>;
  readonly onChooseModel: () => void;
  readonly onOpenProviderSettings: () => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const [reason] = props.blocked.reasons;
  const rows = autoRoutingBlockedProviderRows(props.blocked, props.providers, messages);
  return (
    <View className="gap-2 px-4 pb-3">
      <AppText textRole="footnote" className="font-tempo-medium text-foreground">
        {gt("Auto could not pick a model")}
      </AppText>
      <AppText textRole="footnote" className="text-foreground-muted">
        {reason ? messages(AUTO_ROUTING_REASON_COPY[reason]) : gt("No model is currently usable")}
      </AppText>
      {rows.map((row) => (
        <AppText key={row.instanceId} textRole="footnote" className="text-foreground-muted">
          {`${row.name}: ${row.reasons.join(" · ")}`}
        </AppText>
      ))}
      <View className="flex-row flex-wrap gap-2">
        <Button size="compact" label={gt("Choose a model")} onPress={props.onChooseModel} />
        <Button
          size="compact"
          label={gt("Provider settings")}
          onPress={props.onOpenProviderSettings}
        />
      </View>
    </View>
  );
}
