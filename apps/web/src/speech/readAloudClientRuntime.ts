import type { ReadAloudSettings } from "@drgloo/contracts";
import type { ReadAloudPosition } from "@drgloo/shared/read-aloud";

export type SpokenWord = { readonly start: number; readonly end: number };

export type SpeechPlayback = {
  readonly play: () => Promise<void>;
  readonly pause: () => void;
  readonly stop: () => void;
  readonly finished: Promise<void>;
  readonly words: (listener: (word: SpokenWord | null) => void) => () => void;
  readonly seek?: (at: number) => boolean;
  readonly setSpeed?: (speed: number) => void;
  readonly levels?: (listener: (level: number) => void) => () => void;
};

export type ReadAloudHighlight = ReadAloudPosition & { readonly id: string };

export type ReadAloudState = {
  readonly id: string | null;
  readonly status: "idle" | "loading" | "playing" | "paused" | "error";
  readonly error?: string;
};

export function readAloudButtonAction(
  state: ReadAloudState,
  id: string,
): "read" | "stop" | "resume" | "cancel" {
  if (state.id !== id) return "read";
  if (state.status === "loading") return "cancel";
  if (state.status === "playing") return "stop";
  if (state.status === "paused") return "resume";
  return "read";
}

type Resolve = (key: string) => string;

export function createEnvironmentReadAloud(_options: {
  readonly connection: unknown;
  readonly run: unknown;
}) {
  return {
    warm: (_settings: ReadAloudSettings) => {},
    start: async (
      _text: string,
      _settings: ReadAloudSettings,
      _signal?: AbortSignal,
      _from?: number,
    ) => ({
      url: "",
      rate: (_speed: number) => 1,
      timedWords: () => ({
        subscribe: (_listener: (word: SpokenWord | null) => void) => () => {},
        followLevels: (_listener: (level: number) => void) => () => {},
        refresh: () => {},
        stop: () => {},
        secondsAt: (_at: number) => undefined as number | undefined,
      }),
      urlAt: (_seconds: number) => "",
    }),
  };
}

export function createReadAloudController(
  _play: (
    text: string,
    settings: ReadAloudSettings,
    signal: AbortSignal | undefined,
    from: number | undefined,
  ) => Promise<SpeechPlayback>,
  _resolve?: Resolve,
  _prepareMath?: unknown,
) {
  let state: ReadAloudState = { id: null, status: "idle" };
  const listeners = new Set<() => void>();
  const highlightListeners = new Set<() => void>();
  const publish = (next: ReadAloudState) => {
    state = next;
    for (const listener of listeners) listener();
  };
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => state,
    subscribeHighlight(listener: () => void) {
      highlightListeners.add(listener);
      return () => highlightListeners.delete(listener);
    },
    getHighlight: (): ReadAloudHighlight | null => null,
    isReading: (id: string) =>
      state.id === id && (state.status === "playing" || state.status === "loading"),
    stop() {
      publish({ id: null, status: "idle" });
    },
    async toggle(_id: string, _markdown: string, _settings: ReadAloudSettings) {},
    async start(_id: string, _markdown: string, _settings: ReadAloudSettings, _from?: number) {},
    jump(_id: string, _from: number) {
      return null as Promise<void> | null;
    },
    seek(_id: string, _from: number) {
      return null as Promise<void> | null;
    },
    async resume() {},
    setSpeed(_speed: number) {
      return null as Promise<void> | null;
    },
    subscribeLevel(_listener: (level: number) => void) {
      return () => {};
    },
  };
}
