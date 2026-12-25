import {
  type AutoModePolicy,
  DEFAULT_AUTO_MODE_SETTINGS,
  MAX_AUTO_MODE_MAX_CONCURRENT_AGENTS,
  MIN_AUTO_MODE_MAX_CONCURRENT_AGENTS,
  type ModelTier,
} from "@drgloo/contracts/autoRouting";
import { type ProviderInstanceId } from "@drgloo/contracts/providerInstance";
import { AUTO_MODE_POLICY_COPY } from "@drgloo/shared/autoRoutingCopy";
import { msg, useGT } from "gt-react";
import { useMessages } from "../../i18n/messages";

import type { ProviderInstanceEntry } from "../../providerInstances";
import { Switch } from "../ui/switch";
import { Button } from "../ui/button";
import {
  Menu,
  MenuCheckboxItem,
  MenuGroup,
  MenuGroupLabel,
  MenuItemDetail,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "../ui/menu";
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

const UNRATED = "unrated";
const TIER_COPY = [
  {
    tier: "frontier",
    label: msg("Strongest"),
    description: msg("Hard design, debugging and risky changes"),
  },
  {
    tier: "standard",
    label: msg("Everyday"),
    description: msg("Typical implementation, tests and research"),
  },
  { tier: "fast", label: msg("Light"), description: msg("Lookups and mechanical edits") },
] as const satisfies ReadonlyArray<{ tier: ModelTier; label: string; description: string }>;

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
  const selectedPolicyLabel = (value: string | null) => {
    if (isPolicy(value)) return m(AUTO_MODE_POLICY_COPY[value].label);
    if (value === INHERIT) return inheritLabel;
    return gt("Mixed", { $context: "values differ across targets" });
  };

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
            <SelectValue>{selectedPolicyLabel}</SelectValue>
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
  const mixedLabel = gt("Mixed", { $context: "values differ across targets" });
  const excluded = new Set<ProviderInstanceId>(autoMode.excludedProviderInstanceIds);
  const excludedNames = entries
    .filter((entry) => excluded.has(entry.instanceId))
    .map((entry) => entry.displayName);
  const excludedSummary =
    excludedNames.length === 0
      ? gt("None", { $context: "no providers skipped by Auto" })
      : excludedNames.join(", ");
  const toggleExcluded = (instanceId: ProviderInstanceId) =>
    updateSettings({
      autoMode: {
        excludedProviderInstanceIds: excluded.has(instanceId)
          ? autoMode.excludedProviderInstanceIds.filter((id) => id !== instanceId)
          : [...autoMode.excludedProviderInstanceIds, instanceId],
      },
    });

  const modelPreferences = useScopedSettings((settings) => settings.providerModelPreferences);
  // Only models that report no tier can be rated; a reported tier always wins on the server.
  const rateableModelGroups = entries.flatMap((entry) => {
    const hiddenSlugs = modelPreferences?.[entry.instanceId]?.hiddenModels ?? [];
    const known = new Set(entry.models.map((model) => model.slug));
    // A folder's own config can list models the machine snapshot lacks; Auto routes on them too.
    const workspaceModels = (entry.snapshot.workspaceSnapshots ?? []).flatMap((snapshot) =>
      (snapshot.models ?? []).filter((model) => !known.has(model.slug) && known.add(model.slug)),
    );
    const models = [...entry.models, ...workspaceModels].filter(
      (model) =>
        model.tier === undefined &&
        !model.isLegacy &&
        (model.isCustom || !hiddenSlugs.includes(model.slug)),
    );
    return entry.enabled && models.length > 0 ? [{ entry, models }] : [];
  });
  const ratedTier = (instanceId: ProviderInstanceId, model: string) =>
    autoMode.modelTiers.find(
      (rating) => rating.providerInstanceId === instanceId && rating.model === model,
    )?.tier;
  const ratedCount = rateableModelGroups.reduce(
    (count, { entry, models }) =>
      count + models.filter((model) => ratedTier(entry.instanceId, model.slug)).length,
    0,
  );
  const setModelTier = (providerInstanceId: ProviderInstanceId, model: string, value: string) => {
    const tier = TIER_COPY.find((entry) => entry.tier === value)?.tier;
    const others = autoMode.modelTiers.filter(
      (rating) => !(rating.providerInstanceId === providerInstanceId && rating.model === model),
    );
    updateSettings({
      autoMode: {
        modelTiers: tier === undefined ? others : [...others, { providerInstanceId, model, tier }],
      },
    });
  };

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
                  isPolicy(value) ? m(AUTO_MODE_POLICY_COPY[value].label) : mixedLabel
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
              <SelectValue>{(value: string | null) => value ?? mixedLabel}</SelectValue>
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
        id="auto-mode-review"
        title={gt("Isolated Auto reviews")}
        description={gt(
          "Use up to two tool-free checks per turn with Balanced or Quality. Reviews use your connected accounts.",
        )}
        control={
          <Switch
            aria-label={gt("Isolated Auto reviews")}
            checked={autoMode.managedReview}
            onCheckedChange={(managedReview) => updateSettings({ autoMode: { managedReview } })}
          />
        }
      />
      <SettingsRow
        serverScoped
        settingKeys={["autoMode"]}
        mixed={mixed}
        id="auto-mode-recovery"
        title={gt("Retry rejected Auto turns")}
        description={gt(
          "Try another account once if the provider confirms it rejected the request before work began.",
        )}
        control={
          <Switch
            aria-label={gt("Retry rejected Auto turns")}
            checked={autoMode.leadRecovery}
            onCheckedChange={(leadRecovery) => updateSettings({ autoMode: { leadRecovery } })}
          />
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
                <span className="truncate">{mixed ? mixedLabel : excludedSummary}</span>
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
      <SettingsRow
        serverScoped
        settingKeys={["autoMode"]}
        mixed={mixed}
        id="auto-mode-model-strength"
        title={gt("Auto model strength")}
        description={gt(
          "Rate models whose strength Tempo does not know. Until you do, Auto never gives them its hardest tasks.",
        )}
        resetAction={
          autoMode.modelTiers.length > 0 ? (
            <SettingResetButton
              ariaLabel={gt("Reset Auto model strength to default")}
              onClick={() => updateSettings({ autoMode: { modelTiers: [] } })}
            />
          ) : null
        }
        control={
          rateableModelGroups.length === 0 ? (
            <span className="text-sm text-muted-foreground">{gt("No models need a rating")}</span>
          ) : (
            <Menu>
              <MenuTrigger
                render={<Button variant="outline" size="sm" className="max-w-56" />}
                aria-label={gt("Auto model strength")}
              >
                <span className="truncate">
                  {mixed
                    ? mixedLabel
                    : gt("{count, plural, =0 {None rated} other {{count} rated}}", {
                        count: ratedCount,
                      })}
                </span>
              </MenuTrigger>
              <MenuPopup align="end">
                {rateableModelGroups.map(({ entry, models }) => (
                  <MenuGroup key={entry.instanceId}>
                    <MenuGroupLabel>{entry.displayName}</MenuGroupLabel>
                    {models.map((model) => (
                      <ModelTierSubmenu
                        key={model.slug}
                        modelName={model.name}
                        tier={ratedTier(entry.instanceId, model.slug)}
                        onTierChange={(value) => setModelTier(entry.instanceId, model.slug, value)}
                      />
                    ))}
                  </MenuGroup>
                ))}
              </MenuPopup>
            </Menu>
          )
        }
      />
    </>
  );
}

function ModelTierSubmenu({
  modelName,
  tier,
  onTierChange,
}: {
  readonly modelName: string;
  readonly tier: ModelTier | undefined;
  readonly onTierChange: (value: string) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const notRatedLabel = gt("Not rated", { $context: "model strength" });
  const tierCopy = TIER_COPY.find((option) => option.tier === tier);
  return (
    <MenuSub>
      <MenuSubTrigger>
        <span className="truncate">{modelName}</span>
        <MenuItemDetail>{tierCopy ? m(tierCopy.label) : notRatedLabel}</MenuItemDetail>
      </MenuSubTrigger>
      <MenuSubPopup>
        <MenuRadioGroup value={tier ?? UNRATED} onValueChange={onTierChange}>
          <MenuRadioItem value={UNRATED}>{notRatedLabel}</MenuRadioItem>
          {TIER_COPY.map((option) => (
            <MenuRadioItem key={option.tier} value={option.tier}>
              <div className="grid gap-0.5">
                <span>{m(option.label)}</span>
                <span className="text-xs leading-4 text-muted-foreground">
                  {m(option.description)}
                </span>
              </div>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuSubPopup>
    </MenuSub>
  );
}
