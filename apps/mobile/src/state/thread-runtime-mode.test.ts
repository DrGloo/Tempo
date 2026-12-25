import { AsyncResult } from "effect/reactivity";
import { EnvironmentId, ThreadId } from "@drgloo/contracts/baseSchemas";
import { beforeEach, expect, it, vi } from "vite-plus/test";

const mocks = vi.hoisted(() => ({
  runAtomCommand: vi.fn(),
  alert: vi.fn(),
}));

vi.mock("@drgloo/client-runtime/state/runtime", async (original) => ({
  ...(await original()),
  runAtomCommand: mocks.runAtomCommand,
}));
vi.mock("../components/ui/Dialog", () => ({ alert: mocks.alert }));
vi.mock("./session", () => ({ readEnvironmentScope: () => true }));
vi.mock("./threads", () => ({ threadEnvironment: { setRuntimeMode: "setRuntimeMode" } }));
vi.mock("expo-file-system", () => ({
  Directory: class {
    create() {}
  },
  File: class {
    exists = false;
    create() {}
    write() {}
    moveSync() {}
  },
  Paths: { document: { uri: "file:///documents" } },
}));

import { scopedThreadKey } from "../lib/scopedEntities";
import type { PendingThreadCreation } from "./pending-thread-creation";
import { resolveThreadOnServer, setThreadRuntimeMode } from "./thread-runtime-mode";
import { getComposerDraftSnapshot, updateComposerDraftSettings } from "./use-composer-drafts";

const environmentId = EnvironmentId.make("env-runtime-mode");

beforeEach(() => {
  mocks.runAtomCommand.mockReset();
  mocks.alert.mockReset();
});

it("sets a picked permission mode on a started thread at once and drops the draft's mode", () => {
  mocks.runAtomCommand.mockResolvedValue(AsyncResult.success(undefined));
  const ref = { environmentId, threadId: ThreadId.make("thread-started") };
  const threadKey = scopedThreadKey(ref.environmentId, ref.threadId);
  updateComposerDraftSettings(threadKey, { runtimeMode: "full-access" });

  setThreadRuntimeMode(ref, "approval-required", { onServer: true });

  expect(mocks.runAtomCommand).toHaveBeenCalledWith(
    expect.anything(),
    "setRuntimeMode",
    { environmentId, input: { threadId: ref.threadId, runtimeMode: "approval-required" } },
    expect.anything(),
  );
  expect(getComposerDraftSnapshot(threadKey).runtimeMode).toBeUndefined();
});

it("refuses a pick on a thread still being created and writes no draft mode", () => {
  const ref = { environmentId, threadId: ThreadId.make("thread-creating") };

  setThreadRuntimeMode(ref, "approval-required", { onServer: false });

  expect(mocks.runAtomCommand).not.toHaveBeenCalled();
  expect(mocks.alert).toHaveBeenCalledOnce();
  expect(
    getComposerDraftSnapshot(scopedThreadKey(ref.environmentId, ref.threadId)).runtimeMode,
  ).toBeUndefined();
});

it("changes nothing for a thread nothing has loaded about yet", () => {
  const ref = { environmentId, threadId: ThreadId.make("thread-unknown") };

  setThreadRuntimeMode(ref, "approval-required", { onServer: null });

  expect(mocks.runAtomCommand).not.toHaveBeenCalled();
  expect(mocks.alert).not.toHaveBeenCalled();
  expect(
    getComposerDraftSnapshot(scopedThreadKey(ref.environmentId, ref.threadId)).runtimeMode,
  ).toBeUndefined();
});

it("decides from the thread, not from whether shells have loaded", () => {
  const creating = { message: {}, outcome: null } as unknown as PendingThreadCreation;
  const delivered = {
    message: {},
    outcome: { kind: "delivered" },
  } as unknown as PendingThreadCreation;
  // A shell can arrive before the creation is acknowledged.
  expect(resolveThreadOnServer({ thread: {}, projection: null, creation: creating })).toBe(false);
  expect(resolveThreadOnServer({ thread: null, projection: null, creation: delivered })).toBe(null);
  // Shells reload after a reconnect; the detail still says the thread exists.
  expect(resolveThreadOnServer({ thread: null, projection: {}, creation: null })).toBe(true);
  expect(resolveThreadOnServer({ thread: {}, projection: undefined, creation: null })).toBe(true);
  expect(resolveThreadOnServer({ thread: null, projection: undefined, creation: null })).toBe(null);
});
