// @effect-diagnostics nodeBuiltinImport:off
// Line input for the plain REPL: history, completion, multiline, and Ctrl+C routing.
import * as NodeReadlinePromises from "node:readline/promises";

import type { ServerProvider } from "@drgloo/contracts";
import * as Effect from "effect/Effect";

import { completeCodeInput } from "./codeFormatting.ts";

export function createPromptReader(
  input: NodeJS.ReadableStream,
  output: NodeJS.WritableStream,
  getProviders: () => ReadonlyArray<ServerProvider>,
) {
  let history: Array<string> = [];
  let closed = false;
  let suspended = false;
  let pending: AbortController | undefined;
  let interrupt: (() => void) | undefined;

  const makeInterface = () => {
    const instance = NodeReadlinePromises.createInterface({
      input,
      output,
      history,
      completer: (line: string): [Array<string>, string] => {
        const [hits, target] = completeCodeInput(line, getProviders());
        return [[...hits], target];
      },
    });
    // In raw mode Ctrl+C arrives here, not as a process signal.
    instance.on("SIGINT", () => {
      if (interrupt !== undefined) interrupt();
      else pending?.abort();
    });
    instance.once("close", () => {
      const saved = (instance as unknown as { history?: Array<string> }).history;
      if (Array.isArray(saved)) history = [...saved];
      if (!suspended) {
        closed = true;
        pending?.abort();
      }
    });
    return instance;
  };
  let readline = makeInterface();

  const ask = async (promptText: string) => {
    if (closed) return null;
    pending = new AbortController();
    try {
      return await readline.question(promptText, { signal: pending.signal });
    } catch {
      return null;
    }
  };

  return {
    /** `discardTyped` drops input typed before the question appeared. */
    question: (promptText: string, options?: { readonly discardTyped: boolean }) =>
      Effect.promise(() => {
        if (options?.discardTyped === true && !closed) {
          readline.write(null, { ctrl: true, name: "e" });
          readline.write(null, { ctrl: true, name: "u" });
        }
        return ask(promptText);
      }),
    /** A trailing backslash continues the line. */
    readMultiline: (promptText: string, continuationPrompt: string) =>
      Effect.promise(async () => {
        const lines: Array<string> = [];
        let next = await ask(promptText);
        while (next !== null && next.endsWith("\\")) {
          lines.push(next.slice(0, -1));
          next = await ask(continuationPrompt);
        }
        return next === null ? null : [...lines, next].join("\n");
      }),
    /** Routes Ctrl+C to `handler` until the returned function restores the previous one. */
    onInterrupt: (handler: () => void) => {
      const previous = interrupt;
      interrupt = handler;
      return () => {
        interrupt = previous;
      };
    },
    abortQuestion: () => pending?.abort(),
    withSuspended: <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
      Effect.acquireUseRelease(
        Effect.sync(() => {
          suspended = true;
          readline.close();
        }),
        () => effect,
        () =>
          Effect.sync(() => {
            suspended = false;
            if (!closed) readline = makeInterface();
          }),
      ),
    close: () => {
      if (!closed) {
        closed = true;
        readline.close();
      }
    },
  };
}

export type PromptReader = ReturnType<typeof createPromptReader>;
