import { type EnvironmentId } from "@drgloo/contracts/baseSchemas";
import { type EnvironmentMachineKind } from "@drgloo/contracts/environment";
import {
  resolveEnvironmentMachineKind,
  type ServerConfig,
  type ServerProvider,
} from "@drgloo/contracts/server";
import { Atom } from "effect/reactivity";

export type ThreadListProvider = Pick<
  ServerProvider,
  "instanceId" | "driver" | "enabled" | "displayName" | "accentColor" | "iconUrl"
>;

const capabilityKeys = ["threadAutoSettleOptOut"] as const;

function selectEnvironment(config: ServerConfig, isConnected: boolean) {
  return {
    isConnected,
    providers: config.providers.map(
      ({ instanceId, driver, enabled, displayName, accentColor, iconUrl }) => ({
        instanceId,
        driver,
        enabled,
        displayName,
        accentColor,
        iconUrl,
      }),
    ),
    machineKind: resolveEnvironmentMachineKind(config),
    capabilities: config.environment.capabilities,
    snoozePresets: config.settings.snoozePresets,
  };
}

type ListEnvironment = ReturnType<typeof selectEnvironment>;

function sameProviders(
  left: ReadonlyArray<ThreadListProvider>,
  right: ReadonlyArray<ThreadListProvider>,
) {
  return (
    left.length === right.length &&
    left.every((provider, index) => {
      const other = right[index]!;
      return (
        provider.instanceId === other.instanceId &&
        provider.driver === other.driver &&
        provider.enabled === other.enabled &&
        provider.displayName === other.displayName &&
        provider.accentColor === other.accentColor &&
        provider.iconUrl === other.iconUrl
      );
    })
  );
}

type Snapshot = ReadonlySet<EnvironmentId> | ReadonlyMap<EnvironmentId, unknown>;

/** Keeps the previous collection when its contents are unchanged. */
function keep<T extends Snapshot>(previous: T | undefined, next: T): T {
  if (previous === undefined || previous.size !== next.size) return next;
  if (previous instanceof Set) {
    for (const id of next.keys()) if (!previous.has(id)) return next;
    return previous;
  }
  for (const [id, value] of next as ReadonlyMap<EnvironmentId, unknown>) {
    if ((previous as ReadonlyMap<EnvironmentId, unknown>).get(id) !== value) return next;
  }
  return previous;
}

interface ListEnvironments {
  readonly providersByEnvironmentId: ReadonlyMap<EnvironmentId, ReadonlyArray<ThreadListProvider>>;
  readonly machineByEnvironmentId: ReadonlyMap<EnvironmentId, EnvironmentMachineKind>;
  readonly settlementEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly snoozeEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly pinningEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly autoSettleOptOutEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly pinReorderEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly activeReorderEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly titleRegenerationEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly snoozePresetsByEnvironmentId: ReadonlyMap<
    EnvironmentId,
    ListEnvironment["snoozePresets"]
  >;
}

function collectEnvironments(
  environments: ReadonlyMap<EnvironmentId, ListEnvironment>,
  previous?: ListEnvironments,
): ListEnvironments {
  const providersByEnvironmentId = new Map<EnvironmentId, ReadonlyArray<ThreadListProvider>>();
  const machineByEnvironmentId = new Map<EnvironmentId, EnvironmentMachineKind>();
  // Every protocol-2 server supports these thread actions; they only wait for its config.
  const loadedEnvironmentIds = new Set<EnvironmentId>();
  const autoSettleOptOutEnvironmentIds = new Set<EnvironmentId>();
  const reorderableEnvironmentIds = new Set<EnvironmentId>();
  const snoozePresetsByEnvironmentId = new Map<EnvironmentId, ListEnvironment["snoozePresets"]>();
  for (const [
    id,
    { providers, machineKind, capabilities, isConnected, snoozePresets },
  ] of environments) {
    providersByEnvironmentId.set(id, providers);
    snoozePresetsByEnvironmentId.set(id, snoozePresets);
    machineByEnvironmentId.set(id, machineKind);
    loadedEnvironmentIds.add(id);
    if (capabilities.threadAutoSettleOptOut === true) autoSettleOptOutEnvironmentIds.add(id);
    if (isConnected) reorderableEnvironmentIds.add(id);
  }
  // Another host connecting must not hand list layouts new collections with the same contents.
  const loaded = keep(previous?.settlementEnvironmentIds, loadedEnvironmentIds);
  const reorderable = keep(previous?.pinReorderEnvironmentIds, reorderableEnvironmentIds);
  return {
    providersByEnvironmentId: keep(previous?.providersByEnvironmentId, providersByEnvironmentId),
    machineByEnvironmentId: keep(previous?.machineByEnvironmentId, machineByEnvironmentId),
    settlementEnvironmentIds: loaded,
    snoozeEnvironmentIds: loaded,
    pinningEnvironmentIds: loaded,
    autoSettleOptOutEnvironmentIds: keep(
      previous?.autoSettleOptOutEnvironmentIds,
      autoSettleOptOutEnvironmentIds,
    ),
    pinReorderEnvironmentIds: reorderable,
    activeReorderEnvironmentIds: reorderable,
    titleRegenerationEnvironmentIds: loaded,
    snoozePresetsByEnvironmentId: keep(
      previous?.snoozePresetsByEnvironmentId,
      snoozePresetsByEnvironmentId,
    ),
  };
}

export function createThreadListEnvironmentsAtom(
  configsAtom: Atom.Atom<ReadonlyMap<EnvironmentId, ServerConfig>>,
  connectedEnvironmentIdsAtom: Atom.Atom<ReadonlyArray<EnvironmentId>>,
) {
  let previous = new Map<EnvironmentId, ListEnvironment>();
  let result = collectEnvironments(previous);
  return Atom.make((get) => {
    const configs = get(configsAtom);
    const connectedEnvironmentIds = new Set(get(connectedEnvironmentIdsAtom));
    const next = new Map<EnvironmentId, ListEnvironment>();
    let changed = configs.size !== previous.size;
    for (const [id, config] of configs) {
      const selected = selectEnvironment(config, connectedEnvironmentIds.has(id));
      const prior = previous.get(id);
      if (prior && sameProviders(prior.providers, selected.providers)) {
        selected.providers = prior.providers;
      }
      if (prior && JSON.stringify(prior.snoozePresets) === JSON.stringify(selected.snoozePresets)) {
        selected.snoozePresets = prior.snoozePresets;
      }
      const unchanged =
        prior &&
        prior.providers === selected.providers &&
        prior.machineKind === selected.machineKind &&
        prior.isConnected === selected.isConnected &&
        prior.snoozePresets === selected.snoozePresets &&
        capabilityKeys.every(
          (key) => (prior.capabilities[key] === true) === (selected.capabilities[key] === true),
        );
      next.set(id, unchanged ? prior : selected);
      if (!unchanged) changed = true;
    }
    if (changed) {
      previous = next;
      result = collectEnvironments(next, result);
    }
    return result;
  }).pipe(Atom.withLabel("thread-list-environments"));
}
