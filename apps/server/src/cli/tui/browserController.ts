// Owns the thread browser's live subscription while it is open.
import type { OrchestrationV2ShellSnapshot, ProjectId, ThreadId } from "@drgloo/contracts";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import type * as Scope from "effect/Scope";

import type { CodeServerConnection } from "../codeClient.ts";
import { buildBrowserRows, followShell, type BrowserRow } from "../codeThreads.ts";
import {
  browserKey,
  BROWSER_CHROME_ROWS,
  moveSelection,
  renderBrowser,
  type BrowserState,
} from "./browser.ts";
import type { TuiInputEvent } from "./inputParser.ts";
import type { TuiTheme } from "./themes.ts";

/** Streaming runs update the list many times a second; one repaint per window is enough. */
const LIVE_RENDER_DELAY_MS = 150;

export function createThreadBrowser(ui: {
  readonly connection: CodeServerConnection;
  readonly render: () => void;
  readonly rows: () => number;
  readonly run: (task: Effect.Effect<void, never, Scope.Scope>) => void;
  readonly activeThreadId: () => ThreadId;
  readonly onOpen: (threadId: ThreadId) => void;
  readonly onCreate: (projectId: ProjectId) => void;
  readonly onQuit: () => void;
}) {
  let state: BrowserState | undefined;
  let snapshot: OrchestrationV2ShellSnapshot | undefined;
  let error: string | undefined;
  let fiber: Fiber.Fiber<void> | undefined;
  let renderTimer: ReturnType<typeof setTimeout> | undefined;
  let cache:
    | { snapshot: OrchestrationV2ShellSnapshot; query: string; rows: ReadonlyArray<BrowserRow> }
    | undefined;

  const items = (): ReadonlyArray<BrowserRow> => {
    if (snapshot === undefined || state === undefined) return [];
    if (cache?.snapshot !== snapshot || cache.query !== state.query) {
      cache = { snapshot, query: state.query, rows: buildBrowserRows(snapshot, state.query) };
    }
    return cache.rows;
  };

  const scheduleRender = () => {
    if (renderTimer !== undefined || state === undefined) return;
    // @effect-diagnostics-next-line globalTimers:off -- Cleared when the browser closes.
    renderTimer = setTimeout(() => {
      renderTimer = undefined;
      ui.render();
    }, LIVE_RENDER_DELAY_MS);
  };

  const stop = Effect.suspend(() => {
    if (renderTimer !== undefined) clearTimeout(renderTimer);
    renderTimer = undefined;
    const running = fiber;
    fiber = undefined;
    return running === undefined ? Effect.void : Fiber.interrupt(running);
  });

  const fail = (reason: string) => {
    error = `Lost the live thread list. ${reason}`;
    ui.render();
  };

  const subscribe = () => {
    error = undefined;
    ui.run(
      Effect.gen(function* () {
        yield* stop;
        if (state === undefined) return;
        fiber = yield* followShell(ui.connection, (next) => {
          const first = snapshot === undefined;
          snapshot = next;
          if (first) ui.render();
          else scheduleRender();
        }).pipe(
          Effect.matchCauseEffect({
            onSuccess: () => Effect.sync(() => fail("The server closed the stream.")),
            onFailure: (cause) =>
              Effect.sync(() => {
                if (!Cause.hasInterruptsOnly(cause)) fail(String(Cause.squash(cause)));
              }),
          }),
          Effect.forkScoped,
        );
      }),
    );
  };

  const open = () => {
    state = { query: "", selected: `t:${ui.activeThreadId()}` };
    subscribe();
    ui.render();
  };

  const close = () => {
    state = undefined;
    ui.run(stop);
    ui.render();
  };

  const handleKey = (event: Extract<TuiInputEvent, { kind: "key" }>) => {
    if (state === undefined) return;
    const result = browserKey(items(), state, event, Math.max(1, ui.rows() - BROWSER_CHROME_ROWS));
    switch (result.kind) {
      case "update":
        state = result.state;
        return ui.render();
      case "close":
        return close();
      case "quit":
        return ui.onQuit();
      case "retry":
        return subscribe();
      case "open":
        close();
        return ui.onOpen(result.threadId);
      case "create":
        close();
        return ui.onCreate(result.projectId);
    }
  };

  return {
    open,
    close,
    stop,
    handleKey,
    isOpen: () => state !== undefined,
    /** The last list received, so opening a thread need not fetch the projects again. */
    snapshot: () => snapshot,
    paste: (text: string) => {
      if (state === undefined) return;
      state = { query: `${state.query}${text}`, selected: undefined };
      ui.render();
    },
    scroll: (step: number) => {
      if (state === undefined) return;
      state = moveSelection(items(), state, step);
      ui.render();
    },
    frame: (size: { rows: number; cols: number }, theme: TuiTheme, notice: string | undefined) =>
      renderBrowser({
        ...size,
        theme,
        items: items(),
        state: state ?? { query: "", selected: undefined },
        activeThreadId: ui.activeThreadId(),
        loading: snapshot === undefined,
        error,
        notice,
      }),
  };
}
