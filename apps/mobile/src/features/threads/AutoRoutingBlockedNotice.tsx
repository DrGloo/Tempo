import { type AutoRouteBlockedResult } from "@drgloo/contracts/autoRouting";
import { type ServerProvider } from "@drgloo/contracts/server";
import { AUTO_ROUTING_REASON_COPY } from "@drgloo/shared/autoRoutingCopy";
import { useGT, useMessages } from "gt-react-native";
import { View } from "react-native";

import { AppText } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { autoRoutingBlockedProviderRows } from "../../lib/autoMode";

/** One line per provider Auto could not use, naming why. */
export function AutoRoutingBlockedProviderLines(props: {
  readonly blocked: Pick<AutoRouteBlockedResult, "filtered">;
  readonly providers: ReadonlyArray<Pick<ServerProvider, "instanceId" | "displayName" | "driver">>;
}) {
  const gt = useGT();
  const messages = useMessages();
  return autoRoutingBlockedProviderRows(props.blocked, props.providers, messages).map((row) => (
    <AppText key={row.instanceId} textRole="footnote" className="text-foreground-muted">
      {gt("{provider}: {reasons}", {
        provider: row.name,
        reasons: row.reasons.join(" · "),
        $context: "a provider Auto could not use, then why",
      })}
    </AppText>
  ));
}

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
  return (
    <View className="gap-2 px-4 pb-3">
      <AppText textRole="footnote" className="font-tempo-medium text-foreground">
        {gt("Auto could not pick a model")}
      </AppText>
      <AppText textRole="footnote" className="text-foreground-muted">
        {reason ? messages(AUTO_ROUTING_REASON_COPY[reason]) : gt("No model is currently usable")}
      </AppText>
      <AutoRoutingBlockedProviderLines blocked={props.blocked} providers={props.providers} />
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
