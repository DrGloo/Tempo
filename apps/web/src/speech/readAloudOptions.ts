import { type ReadAloudSettings } from "@drgloo/contracts/readAloud";

export const READ_ALOUD_LABELS = {
  off: "Off",
  system: "System voices",
  local: "Local model",
  xai: "Grok TTS",
  openrouter: "OpenRouter",
  elevenlabs: "ElevenLabs",
} as const satisfies Record<ReadAloudSettings["provider"], string>;

/** The speeds clients offer, within the settings' range. */
export const READ_ALOUD_SPEEDS = [0.75, 1, 1.25, 1.5] as const;
