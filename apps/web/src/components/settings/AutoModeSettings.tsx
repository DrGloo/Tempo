import {
  type AutoModePolicy,
  DEFAULT_AUTO_MODE_SETTINGS,
  MAX_AUTO_MODE_MAX_CONCURRENT_AGENTS,
  MIN_AUTO_MODE_MAX_CONCURRENT_AGENTS,
  type ProviderInstanceId,
} from "@drgloo/contracts";
import { AUTO_MODE_POLICY_COPY } from "@drgloo/shared/autoRoutingCopy";
import { useGT, useMessages } from "gt-react";

import type { ProviderInstanceEntry } from "../../providerInstances";
import { Button } from "../ui/button";
import { Menu, MenuCheckboxItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { useSearchableSetting } from "./settingsSearch";
import { useSettingsScope } from "./SettingsScopeContext";
import { SettingResetButton, SettingsRow } from "./settingsLayout";
import {
  useScopedSettings,
  useScopedSettingsMixed,
  useSetProjectAutoModePolicy,
  useUpdateScopedSettings,
} from "./useScopedSettings";

const POLICIES = [
  "balanced",
  "quality",
  "speed",
  "cost_efficient",
] as const satisfies ReadonlyArray<AutoModePolicy>;
const INHERIT = "inherit";
const CONCURRENCY_OPTIONS = Array.from(
  { length: MAX_AUTO_MODE_MAX_CONCURRENT_AGENTS - MIN_AUTO_MODE_MAX_CONCURRENT_AGENTS + 1 },
  (_, index) => String(MIN_AUTO_MODE_MAX_CONCURRENT_AGENTS + index),
);

function isPolicy(value: string | null): value is AutoModePolicy {
  return value !== null && (POLICIES as readonly string[]).includes(value);
}

function PolicyItems() {
  const m = useMessages();
  return POLICIES.map((policy) => (
    <SelectItem key={policy} value={policy} className="min-w-64">
      <div className="grid gap-0.5">
        <span className="font-medium">{m(AUTO_MODE_POLICY_COPY[policy].label)}</span>
        <span className="text-xs leading-4 text-muted-foreground">
          {m(AUTO_MODE_POLICY_COPY[policy].description)}
        </span>
      </div>
    </SelectItem>
  ));
}

/** Auto's environment-wide rows, or a project's policy override in a project scope. */
export function AutoModeSettingsRows({
  entries,
}: {
  readonly entries: ReadonlyArray<ProviderInstanceEntry>;
}) {
  const { scope } = useSettingsScope();
  return scope.kind === "project" || scope.kind === "checkout" ? (
    <ProjectAutoModePolicyRow />
  ) : (
    <EnvironmentAutoModeRows entries={entries} />
  );
}

function ProjectAutoModePolicyRow() {
  const gt = useGT();
  const m = useMessages();
  const searchableSetting = useSearchableSetting();
  const { targets } = useSettingsScope();
  const setPolicy = useSetProjectAutoModePolicy();
  const overrides = targets.map((target) =>
    target.projectId === null
      ? null
      : (target.settings.projectSettingsOverrides[target.projectId]?.autoModePolicy ?? null),
  );
  const inherited = targets.map((target) => target.settings.autoMode.policy);
  const mixed = new Set(overrides).size > 1 || new Set(inherited).size > 1;
  const override = overrides[0] ?? null;
  const inheritedPolicy = inherited[0] ?? DEFAULT_AUTO_MODE_SETTINGS.policy;
  const inheritLabel = gt("Environment default ({policy})", {
    policy: m(AUTO_MODE_POLICY_COPY[inheritedPolicy].label),
  });

  return (
    <SettingsRow
      {...searchableSetting("auto-mode")}
      mixed={mixed}
      description={gt("How Auto picks models for threads in this project.")}
      resetAction={
        overrides.some((value) => value !== null) ? (
          <SettingResetButton
            ariaLabel={gt("Reset Auto policy to default")}
            tooltip={gt("Reset to inherited value")}
            onClick={() => setPolicy(null)}
          />
        ) : null
      }
      control={
        <Select
          value={mixed ? null : (override ?? INHERIT)}
          onValueChange={(value) => {
            if (value === INHERIT) setPolicy(null);
            else if (isPolicy(value)) setPolicy(value);
          }}
        >
          <SelectTrigger size="sm" aria-label={gt("Auto policy")}>
            <SelectValue>
              {(value: string | null) =>
                isPolicy(value)
                  ? m(AUTO_MODE_POLICY_COPY[value].label)
                  : value === INHERIT
                    ? inheritLabel
                    : gt("Mixed", { $context: "values differ across targets" })
              }
            </SelectValue>
          </SelectTrigger>
          <SelectPopup align="end" alignItemWithTrigger={false}>
            <SelectItem value={INHERIT}>{inheritLabel}</SelectItem>
            <PolicyItems />
          </SelectPopup>
        </Select>
      }
    />
  );
}

function EnvironmentAutoModeRows({
  entries,
}: {
  readonly entries: ReadonlyArray<ProviderInstanceEntry>;
}) {
  const gt = useGT();
  const m = useMessages();
  const searchableSetting = useSearchableSetting();
  const autoMode = useScopedSettings((settings) => settings.autoMode);
  const updateSettings = useUpdateScopedSettings();
  const mixed = useScopedSettingsMixed(["autoMode"]);
  const excluded = new Set<ProviderInstanceId>(autoMode.excludedProviderInstanceIds);
  const excludedNames = entries
    .filter((entry) => excluded.has(entry.instanceId))
    .map((entry) => entry.displayName);
  const toggleExcluded = (instanceId: ProviderInstanceId) =>
    updateSettings({
      autoMode: {
        excludedProviderInstanceIds: excluded.has(instanceId)
          ? autoMode.excludedProviderInstanceIds.filter((id) => id !== instanceId)
          : [...autoMode.excludedProviderInstanceIds, instanceId],
      },
    });

  return (
    <>
      <SettingsRow
        serverScoped
        settingKeys={["autoMode"]}
        mixed={mixed}
        {...searchableSetting("auto-mode")}
        description={gt("How Auto picks models. Projects can override it.")}
        resetAction={
          autoMode.policy !== DEFAULT_AUTO_MODE_SETTINGS.policy ? (
            <SettingResetButton
              ariaLabel={gt("Reset Auto policy to default")}
              onClick={() =>
                updateSettings({ autoMode: { policy: DEFAULT_AUTO_MODE_SETTINGS.policy } })
              }
            />
          ) : null
        }
        control={
          <Select
            value={mixed ? null : autoMode.policy}
            onValueChange={(value) => {
              if (isPolicy(value)) updateSettings({ autoMode: { policy: value } });
            }}
          >
            <SelectTrigger size="sm" aria-label={gt("Auto policy")}>
              <SelectValue>
                {(value: string | null) =>
                  isPolicy(value)
                    ? m(AUTO_MODE_POLICY_COPY[value].label)
                    : gt("Mixed", { $context: "values differ across targets" })
                }
              </SelectValue>
            </SelectTrigger>
            <SelectPopup align="end" alignItemWithTrigger={false}>
              <PolicyItems />
            </SelectPopup>
          </Select>
        }
      />
      <SettingsRow
        serverScoped
        settingKeys={["autoMode"]}
        mixed={mixed}
        id="auto-mode-concurrency"
        title={gt("Auto agents at once")}
        description={gt("The most agents one Auto thread runs at the same time.")}
        resetAction={
          autoMode.maxConcurrentAgents !== DEFAULT_AUTO_MODE_SETTINGS.maxConcurrentAgents ? (
            <SettingResetButton
              ariaLabel={gt("Reset Auto agents at once to default")}
              onClick={() =>
                updateSettings({
                  autoMode: { maxConcurrentAgents: DEFAULT_AUTO_MODE_SETTINGS.maxConcurrentAgents },
                })
              }
            />
          ) : null
        }
        control={
          <Select
            value={mixed ? null : String(autoMode.maxConcurrentAgents)}
            onValueChange={(value) => {
              const count = Number(value);
              if (Number.isInteger(count) && CONCURRENCY_OPTIONS.includes(String(count)))
                updateSettings({ autoMode: { maxConcurrentAgents: count } });
            }}
          >
            <SelectTrigger size="sm" aria-label={gt("Auto agents at once")}>
              <SelectValue>
                {(value: string | null) =>
                  value ?? gt("Mixed", { $context: "values differ across targets" })
                }
              </SelectValue>
            </SelectTrigger>
            <SelectPopup align="end" alignItemWithTrigger={false}>
              {CONCURRENCY_OPTIONS.map((option) => (
                <SelectItem key={option} value={option}>
                  {option}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        }
      />
      <SettingsRow
        serverScoped
        settingKeys={["autoMode"]}
        mixed={mixed}
        id="auto-mode-excluded-providers"
        title={gt("Providers Auto skips")}
        description={gt("Auto never picks models from these providers.")}
        resetAction={
          autoMode.excludedProviderInstanceIds.length > 0 ? (
            <SettingResetButton
              ariaLabel={gt("Reset providers Auto skips to default")}
              onClick={() => updateSettings({ autoMode: { excludedProviderInstanceIds: [] } })}
            />
          ) : null
        }
        control={
          entries.length === 0 ? (
            <span className="text-sm text-muted-foreground">{gt("No providers available")}</span>
          ) : (
            <Menu>
              <MenuTrigger
                render={<Button variant="outline" size="sm" className="max-w-56" />}
                aria-label={gt("Providers Auto skips")}
              >
                <span className="truncate">
                  {mixed
                    ? gt("Mixed", { $context: "values differ across targets" })
                    : excludedNames.length === 0
                      ? gt("None", { $context: "no providers skipped by Auto" })
                      : excludedNames.join(", ")}
                </span>
              </MenuTrigger>
              <MenuPopup align="end">
                {entries.map((entry) => (
                  <MenuCheckboxItem
                    key={entry.instanceId}
                    checked={excluded.has(entry.instanceId)}
                    onCheckedChange={() => toggleExcluded(entry.instanceId)}
                  >
                    {entry.displayName}
                  </MenuCheckboxItem>
                ))}
              </MenuPopup>
            </Menu>
          )
        }
      />
    </>
  );
}
