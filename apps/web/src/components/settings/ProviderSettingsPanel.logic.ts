import { type ProviderInstanceConfig } from "@drgloo/contracts/providerInstance";

import { readCodexSetupMode } from "./CodexSetupSection.logic";

/** What resetting a default instance restores; `undefined` means the slot is removed. */
export function defaultInstanceResetBaseline(
  instance: ProviderInstanceConfig | undefined,
): ProviderInstanceConfig | undefined {
  // Removing a managed Codex slot would drop setupMode and fall back to a CLI on PATH.
  if (instance?.driver !== "codex" || readCodexSetupMode(instance.config) !== "managed") {
    return undefined;
  }
  // The server folds config.enabled into `enabled`, so this is the stored onboarding shape.
  return { driver: instance.driver, enabled: true, config: { setupMode: "managed" } };
}
