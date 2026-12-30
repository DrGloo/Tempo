import type { EnvironmentId } from "@drgloo/contracts/baseSchemas";
import type { ProviderInstanceId } from "@drgloo/contracts/providerInstance";
import {
  backgroundCompactionDescription,
  managedCapabilityDenial,
} from "@drgloo/client-runtime/contract-labels";
import { Link } from "@tanstack/react-router";
import { TriangleAlertIcon, XIcon } from "lucide-react";
import { hiddenSettingInUse, hiddenSettingsVisible } from "@drgloo/client-runtime/hidden-settings";
import { pickModelSelection } from "@drgloo/shared/model";
import { T, useGT } from "gt-react";
import { useMessages } from "~/i18n/messages";

import { getTextGenerationModelOptionsByInstance } from "../../modelSelection";
import { useTextGenerationTargets } from "../../textGenerators";
import { ProviderModelPicker } from "../chat/ProviderModelPicker";
import { isElectron } from "~/env";
import {
  updateClientSettings,
  useClientSettings,
  useClientSettingsHydrationStatus,
} from "~/hooks/useSettings";
import { isMacPlatform } from "~/lib/utils";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "../ui/alert";
import { Button } from "../ui/button";
import { Switch } from "../ui/switch";
import { ScopedSwitch } from "./ScopedSwitch";
import {
  SETTINGS_PICKER_TRIGGER_CLASSNAME,
  SettingsPageContainer,
  SettingsRow,
  SettingsSection,
} from "./settingsLayout";
import { useSearchableSetting, useSettingsSubsection } from "./settingsSearch";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";
import { useOptionalSettingsScope, useSettingsScope } from "./SettingsScopeContext";
import { firstManagedDenial, usePrimaryManagedPolicy } from "~/state/managedPolicy";
import { hasDesktopNotifications, hasNotificationSound } from "~/threadNotifications";
import { threadPopoutsSupported } from "~/threadPopoutStore";
import { useNotificationMode } from "./useNotificationMode";

export function LabsSettingsPanel() {
  const subsection = useSettingsSubsection();
  return (
    <SettingsPageContainer banner={<LabsNotice />}>
      <SettingsSection {...subsection("beta")}>
        <GuestLinksRow />
        <ThreadGroupsRow />
        <BroadcastModeRow />
        {threadPopoutsSupported ? <ThreadPopoutWindowsRow /> : null}
        <WorkflowsRow />
        <InlineSuggestionsRow />
        <BackgroundCompactionRow />
        {isElectron && !isMacPlatform(navigator.platform) ? <KeepRunningInTrayRow /> : null}
        <DeleteOldToolCallsRow />
      </SettingsSection>
      <HiddenSettingsSection />
    </SettingsPageContainer>
  );
}

function HiddenSettingsSection() {
  const subsection = useSettingsSubsection();
  const visible = useClientSettings(hiddenSettingsVisible);
  const canHide = useClientSettings((settings) => !hiddenSettingInUse(settings));
  if (!visible) return null;
  return (
    <SettingsSection
      {...subsection("hidden-settings")}
      headerAction={
        canHide ? (
          <Button
            size="xs"
            variant="ghost-muted"
            onClick={() => void updateClientSettings({ hiddenSettingsUnlocked: false })}
          >
            <T>Hide again</T>
          </Button>
        ) : null
      }
    >
      <FoldBackgroundUpdatesRow />
    </SettingsSection>
  );
}

function LabsNotice() {
  const gt = useGT();
  const hydrationStatus = useClientSettingsHydrationStatus();
  const dismissed = useClientSettings((settings) => settings.labsWarningAccepted);
  if (hydrationStatus === "pending" || dismissed) return null;
  return (
    <Alert variant="warning" controlAlignment="first-line">
      <TriangleAlertIcon />
      <AlertTitle>
        <T>These are EXPERIMENTAL features.</T>
      </AlertTitle>
      <AlertDescription>
        <T>Things here can break, change and disappear at any point</T>
      </AlertDescription>
      <AlertAction>
        <Button
          aria-label={gt("Dismiss")}
          onClick={() => void updateClientSettings({ labsWarningAccepted: true })}
          size="icon-xs"
          variant="ghost-muted"
        >
          <XIcon />
        </Button>
      </AlertAction>
    </Alert>
  );
}

function ThreadGroupsRow() {
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  return (
    <SettingsRow
      serverScoped
      {...searchableSetting("thread-groups")}
      settingKeys={["threadGroupsEnabled"]}
      description={gt("Group related threads together in the sidebar.")}
      control={
        <ScopedSwitch
          settingKeys={["threadGroupsEnabled"]}
          checked={settings.threadGroupsEnabled}
          onCheckedChange={(checked) => updateSettings({ threadGroupsEnabled: Boolean(checked) })}
          aria-label={gt("Thread groups")}
        />
      }
    />
  );
}

function BroadcastModeRow() {
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  return (
    <SettingsRow
      {...searchableSetting("broadcast-mode")}
      devicePreference
      description={gt("Mask emails, IP addresses, and API keys on screen.")}
      control={
        <Switch
          checked={settings.broadcastMode}
          onCheckedChange={(broadcastMode) => updateSettings({ broadcastMode })}
          aria-label={searchableSetting("broadcast-mode").title}
        />
      }
    />
  );
}

function KeepRunningInTrayRow() {
  const searchableSetting = useSearchableSetting();
  const { mode, setMode, requesting, permissionMessage } = useNotificationMode();
  const gt = useGT();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  return (
    <SettingsRow
      {...searchableSetting("keep-running-in-tray")}
      devicePreference
      description={
        navigator.platform.toLowerCase().includes("linux")
          ? gt("Keep Tempo in the system tray when closed. Quits normally if no tray exists.")
          : gt("Keep Tempo in the system tray when closed so agents stay active.")
      }
      status={permissionMessage}
      control={
        <>
          {settings.keepRunningInTray && !hasDesktopNotifications(mode) ? (
            <Button
              size="xs"
              variant="secondary"
              disabled={requesting}
              onClick={() =>
                void setMode(
                  hasNotificationSound(mode) ? "notifications-and-sound" : "notifications",
                )
              }
            >
              <T>Turn on notifications</T>
            </Button>
          ) : null}
          <Switch
            checked={settings.keepRunningInTray}
            onCheckedChange={(checked) => updateSettings({ keepRunningInTray: Boolean(checked) })}
            aria-label={gt("Keep running in tray")}
          />
        </>
      }
    />
  );
}

function ThreadPopoutWindowsRow() {
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  return (
    <SettingsRow
      {...searchableSetting("thread-popout-windows")}
      devicePreference
      description={gt("Open any thread in its own window from the header or right-click menu.")}
      control={
        <Switch
          checked={settings.threadPopoutWindowsEnabled}
          onCheckedChange={(checked) =>
            updateSettings({ threadPopoutWindowsEnabled: Boolean(checked) })
          }
          aria-label={gt("Thread pop-out windows")}
        />
      }
    />
  );
}

function FoldBackgroundUpdatesRow() {
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  return (
    <SettingsRow
      {...searchableSetting("fold-background-updates")}
      devicePreference
      description={gt("Collapse short subagent and PR updates once a newer reply arrives.")}
      control={
        <Switch
          checked={settings.foldBackgroundUpdates}
          onCheckedChange={(checked) => updateSettings({ foldBackgroundUpdates: Boolean(checked) })}
          aria-label={gt("Fold background updates")}
        />
      }
    />
  );
}

function GuestLinksRow() {
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  const messages = useMessages();
  const scope = useOptionalSettingsScope();
  const primaryPolicy = usePrimaryManagedPolicy();
  // The policy capability that covers remote access also covers guest links.
  const connectDenial = firstManagedDenial(
    scope
      ? scope.connectedEnvironments.map((environment) => environment.serverConfig?.managedPolicy)
      : [primaryPolicy],
    (policy) => managedCapabilityDenial(policy, "connect", messages),
  );
  return (
    <SettingsRow
      serverScoped
      {...searchableSetting("guest-links")}
      settingKeys={["guestSharingEnabled"]}
      // Turning guest links off stays possible under the policy.
      managed={settings.guestSharingEnabled ? undefined : connectDenial}
      description={gt(
        "Let guests watch and suggest messages. The guest must be able to reach this machine.",
      )}
      control={
        <ScopedSwitch
          settingKeys={["guestSharingEnabled"]}
          checked={settings.guestSharingEnabled}
          onCheckedChange={(checked) => updateSettings({ guestSharingEnabled: Boolean(checked) })}
          aria-label={gt("Guest links")}
        />
      }
    />
  );
}

function WorkflowsRow() {
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  return (
    <SettingsRow
      serverScoped
      {...searchableSetting("workflows-beta")}
      settingKeys={["workflowsEnabled"]}
      description={gt("Run workflows from this server's workflows folder via the command palette.")}
      control={
        <ScopedSwitch
          settingKeys={["workflowsEnabled"]}
          checked={settings.workflowsEnabled}
          onCheckedChange={(checked) => updateSettings({ workflowsEnabled: Boolean(checked) })}
          aria-label={gt("Workflows")}
        />
      }
    />
  );
}

function InlineSuggestionsModelSubRow({
  environmentId,
}: {
  readonly environmentId: EnvironmentId;
}) {
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  const selection = settings.inlineSuggestionsModelSelection;
  const targets = useTextGenerationTargets({
    environmentId,
    settings,
    providers: [],
    projectId: null,
    selections: selection ? [selection] : [],
  });
  const firstEntry = targets.entries[0];
  const activeInstanceId = selection?.instanceId ?? firstEntry?.instanceId;
  const activeModel = selection?.model ?? "";

  if (targets.entries.length === 0 || activeInstanceId === undefined) {
    return null;
  }

  return (
    <SettingsRow
      serverScoped
      settingKeys={["inlineSuggestionsModelSelection"]}
      className="px-0 py-2 sm:px-0"
      title={gt("Model")}
      description={gt(
        "Only configured text generator models are offered so suggestions stay fast.",
      )}
      control={
        <div className="flex items-center gap-2">
          <ProviderModelPicker
            environmentId={environmentId}
            activeInstanceId={activeInstanceId}
            model={activeModel}
            lockedProvider={null}
            instanceEntries={targets.entries}
            modelOptionsByInstance={getTextGenerationModelOptionsByInstance(
              settings,
              targets.providers,
              activeInstanceId,
              activeModel,
            )}
            triggerClassName={SETTINGS_PICKER_TRIGGER_CLASSNAME}
            onInstanceModelChange={(instanceId, model) =>
              updateSettings({
                inlineSuggestionsModelSelection: pickModelSelection(
                  selection ?? { instanceId: instanceId as ProviderInstanceId, model },
                  instanceId,
                  model,
                ),
              })
            }
          />
          {selection !== null ? (
            <Button
              size="xs"
              variant="ghost"
              onClick={() => updateSettings({ inlineSuggestionsModelSelection: null })}
            >
              <T>Clear</T>
            </Button>
          ) : null}
        </div>
      }
    />
  );
}

function InlineSuggestionsRow() {
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const scope = useOptionalSettingsScope();
  const gt = useGT();
  const selection = settings.inlineSuggestionsModelSelection;
  const hasEnabledGenerator =
    selection !== null &&
    Object.hasOwn(settings.textGenerators, selection.instanceId) &&
    settings.textGenerators[selection.instanceId]?.enabled === true;
  const singleEnvironmentId =
    scope && scope.connectedEnvironments.length === 1
      ? scope.connectedEnvironments[0]?.environmentId
      : undefined;
  const needsModel = settings.inlineSuggestionsEnabled && !hasEnabledGenerator;

  return (
    <SettingsRow
      serverScoped
      {...searchableSetting("inline-suggestions-beta")}
      settingKeys={["inlineSuggestionsEnabled"]}
      description={
        needsModel ? (
          <T>
            Show inline completions and nearby edit suggestions in the file editor. Tab accepts,
            Escape dismisses. Choose a model in{" "}
            <Link
              to="/settings/providers"
              hash="text-generators"
              className="underline underline-offset-2"
            >
              Text Generators
            </Link>{" "}
            before suggestions can appear.
          </T>
        ) : (
          gt(
            "Show inline completions and nearby edit suggestions in the file editor. Tab accepts, Escape dismisses. Runs only on a configured text generator model and skips secret files.",
          )
        )
      }
      control={
        <ScopedSwitch
          settingKeys={["inlineSuggestionsEnabled"]}
          checked={settings.inlineSuggestionsEnabled}
          onCheckedChange={(checked) =>
            updateSettings({ inlineSuggestionsEnabled: Boolean(checked) })
          }
          aria-label={gt("Inline suggestions")}
        />
      }
    >
      {settings.inlineSuggestionsEnabled && singleEnvironmentId !== undefined ? (
        <div className="mt-2 mb-2 border-l-2 border-border/60 ps-3">
          <InlineSuggestionsModelSubRow environmentId={singleEnvironmentId} />
        </div>
      ) : null}
    </SettingsRow>
  );
}

function BackgroundCompactionRow() {
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  const m = useMessages();
  return (
    <SettingsRow
      serverScoped
      {...searchableSetting("background-compaction-beta")}
      settingKeys={["backgroundCompactionEnabled"]}
      description={m(backgroundCompactionDescription)}
      control={
        <ScopedSwitch
          settingKeys={["backgroundCompactionEnabled"]}
          checked={settings.backgroundCompactionEnabled}
          onCheckedChange={(checked) =>
            updateSettings({ backgroundCompactionEnabled: Boolean(checked) })
          }
          aria-label={gt("Background compaction")}
        />
      }
    />
  );
}

function DeleteOldToolCallsRow() {
  const searchableSetting = useSearchableSetting();
  const { scope, connectedEnvironments } = useSettingsScope();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  if (
    scope.kind === "project" ||
    scope.kind === "checkout" ||
    connectedEnvironments.length === 0 ||
    connectedEnvironments.some(
      (environment) =>
        environment.serverConfig?.environment.capabilities.deleteOldToolCalls !== true,
    )
  )
    return null;
  return (
    <SettingsRow
      serverScoped
      {...searchableSetting("delete-old-tool-calls")}
      settingKeys={["deleteOldToolCalls"]}
      description={gt("Permanently delete outdated tool calls from old threads.")}
      control={
        <ScopedSwitch
          settingKeys={["deleteOldToolCalls"]}
          checked={settings.deleteOldToolCalls}
          onCheckedChange={(checked) => updateSettings({ deleteOldToolCalls: Boolean(checked) })}
          aria-label={gt("Delete old tool calls")}
        />
      }
    />
  );
}
