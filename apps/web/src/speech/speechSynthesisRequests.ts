import type { PreparedConnection } from "@drgloo/client-runtime/connection";
import { executeAuthenticatedEnvironmentHttpRequest } from "@drgloo/client-runtime/state/environmentHttpAuth";
import { type SpeechSynthesisProvider } from "@drgloo/contracts/readAloud";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

const DOWNLOAD_OR_MODEL_LOAD_TIMEOUT_MS = 30 * 60_000;

export const getSpeechSynthesisModels = Effect.fn("web.speech.getSpeechSynthesisModels")(function* (
  prepared: PreparedConnection,
  provider: SpeechSynthesisProvider,
) {
  return yield* executeAuthenticatedEnvironmentHttpRequest({
    signer: Option.none(),
    group: "voice",
    prepared,
    method: "GET",
    url: (urls) => urls.synthesisModels({ params: { provider } }),
    timeoutMs: 30_000,
    requestInit: { redirect: "error" },
    request: ({ client, headers }) => client.synthesisModels({ headers, params: { provider } }),
  });
});

/**
 * Word timings of a started synthesis after the first `after`, and its loudness after the first
 * `levelsAfter` levels when given; the environment holds the request until there are some.
 */
export const getSpeechSynthesisTimings = Effect.fn("web.speech.getSpeechSynthesisTimings")(
  function* (prepared: PreparedConnection, token: string, after: number, levelsAfter?: number) {
    const payload = levelsAfter === undefined ? { token, after } : { token, after, levelsAfter };
    return yield* executeAuthenticatedEnvironmentHttpRequest({
      signer: Option.none(),
      group: "voice",
      prepared,
      method: "POST",
      url: (urls) => urls.synthesisTimings(),
      timeoutMs: 30_000,
      requestInit: { redirect: "error" },
      request: ({ client, headers }) => client.synthesisTimings({ headers, payload }),
    });
  },
);

/** Loads the environment's local model ahead of playback; an empty model is its default. */
export const prepareSpeechSynthesis = Effect.fn("web.speech.prepareSpeechSynthesis")(function* (
  prepared: PreparedConnection,
  model: string,
) {
  return yield* executeAuthenticatedEnvironmentHttpRequest({
    signer: Option.none(),
    group: "voice",
    prepared,
    method: "POST",
    url: (urls) => urls.prepareSynthesisModel(),
    timeoutMs: DOWNLOAD_OR_MODEL_LOAD_TIMEOUT_MS,
    requestInit: { redirect: "error" },
    request: ({ client, headers }) => client.prepareSynthesisModel({ headers, payload: { model } }),
  });
});

export const downloadSpeechSynthesisModel = Effect.fn("web.speech.downloadSpeechSynthesisModel")(
  function* (prepared: PreparedConnection, modelId: string) {
    return yield* executeAuthenticatedEnvironmentHttpRequest({
      signer: Option.none(),
      group: "voice",
      prepared,
      method: "POST",
      url: (urls) => urls.downloadSynthesisModel(),
      timeoutMs: DOWNLOAD_OR_MODEL_LOAD_TIMEOUT_MS,
      requestInit: { redirect: "error" },
      request: ({ client, headers }) =>
        client.downloadSynthesisModel({ headers, payload: { modelId } }),
    });
  },
);

export const cancelSpeechSynthesisModelDownload = Effect.fn(
  "web.speech.cancelSpeechSynthesisModelDownload",
)(function* (prepared: PreparedConnection, modelId: string) {
  return yield* executeAuthenticatedEnvironmentHttpRequest({
    signer: Option.none(),
    group: "voice",
    prepared,
    method: "POST",
    url: (urls) => urls.cancelSynthesisModel(),
    timeoutMs: 30_000,
    requestInit: { redirect: "error" },
    request: ({ client, headers }) =>
      client.cancelSynthesisModel({ headers, payload: { modelId } }),
  });
});

export const linkSpeechSynthesisModels = Effect.fn("web.speech.linkSpeechSynthesisModels")(
  function* (prepared: PreparedConnection, path: string) {
    return yield* executeAuthenticatedEnvironmentHttpRequest({
      signer: Option.none(),
      group: "voice",
      prepared,
      method: "POST",
      url: (urls) => urls.linkSynthesisModels(),
      timeoutMs: DOWNLOAD_OR_MODEL_LOAD_TIMEOUT_MS,
      requestInit: { redirect: "error" },
      request: ({ client, headers }) => client.linkSynthesisModels({ headers, payload: { path } }),
    });
  },
);

export const removeSpeechSynthesisModel = Effect.fn("web.speech.removeSpeechSynthesisModel")(
  function* (prepared: PreparedConnection, modelId: string) {
    return yield* executeAuthenticatedEnvironmentHttpRequest({
      signer: Option.none(),
      group: "voice",
      prepared,
      method: "POST",
      url: (urls) => urls.removeSynthesisModel(),
      timeoutMs: 30_000,
      requestInit: { redirect: "error" },
      request: ({ client, headers }) =>
        client.removeSynthesisModel({ headers, payload: { modelId } }),
    });
  },
);
