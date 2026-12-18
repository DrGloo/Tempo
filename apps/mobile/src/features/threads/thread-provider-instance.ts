import { resolveThreadProviderInstance } from "@drgloo/client-runtime/state/thread-provider-instance";
import { createThreadRowProviderInstanceResolver } from "@drgloo/client-runtime/state/thread-provider-instance";
export { createThreadRowProviderInstanceResolver } from "@drgloo/client-runtime/state/thread-provider-instance";
import { useMemo } from "react";

import type { EnvironmentThreadShell } from "@drgloo/client-runtime/state/shell";

import type { EnvironmentId, ProviderDriverKind } from "@drgloo/contracts";

import type { ThreadListProvider } from "../../state/thread-list-environments";
export interface ThreadRowProviderInstance {
  readonly driverKind: ProviderDriverKind;
  readonly displayName: string;
  readonly accentColor?: string | undefined;
  readonly showBadge: boolean;
}

/** Scope by environment; default instance ids name different accounts on different servers. */
export { resolveThreadProviderInstance };

/** Cache per provider-list generation so fresh resolver objects cannot invalidate every memoized row. */

export function useThreadRowProviderInstanceResolver(
  providersByEnvironmentId: ReadonlyMap<EnvironmentId, ReadonlyArray<ThreadListProvider>>,
): (thread: EnvironmentThreadShell) => ThreadRowProviderInstance | null {
  return useMemo(
    () => createThreadRowProviderInstanceResolver(providersByEnvironmentId),
    [providersByEnvironmentId],
  );
}
