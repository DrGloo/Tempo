import { CLOUD_SPEECH_PROVIDER_NAMES, type CloudSpeechProvider } from "@drgloo/contracts";
import { msg } from "gt-i18n";
import type { MessageResolver } from "./messageResolver.ts";
import { bridgeResolver } from "./resolveMarked.ts";

/** @public */
export function cloudSpeechDisclosure(
  provider: CloudSpeechProvider,
  environment: string,
  resolve: MessageResolver = bridgeResolver(),
) {
  resolve = bridgeResolver(resolve);
  return provider === "openrouter"
    ? resolve(
        msg`After you stop, ${{ environment }} sends the recording to OpenRouter. OpenRouter chooses who runs your model. Tempo requests zero data retention; your OpenRouter account may allow safety retention.`,
      )
    : resolve(
        msg`After you stop, ${{ environment }} sends your recording and vocabulary hints, including project names, to ${{ provider: CLOUD_SPEECH_PROVIDER_NAMES[provider] }}.`,
      );
}
