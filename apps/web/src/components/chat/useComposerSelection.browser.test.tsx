import { scopeThreadRef } from "@drgloo/client-runtime/environment";
import type { AtomCommandResult } from "@drgloo/client-runtime/state/runtime";
import type { EnvironmentThreadShell } from "@drgloo/client-runtime/state/shell";
import {
  EnvironmentId,
  ProjectId,
  ProviderDriverKind,
  ProviderInstanceId,
  RunId,
  ThreadId,
  type ServerProvider,
} from "@drgloo/contracts";
import { DEFAULT_UNIFIED_SETTINGS } from "@drgloo/contracts/settings";
import { createModelSelection } from "@drgloo/shared/model";
import * as Cause from "effect/Cause";
import { AsyncResult, Atom } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

const mocks = vi.hoisted(() => ({
  setModelSelection: null as ((value: unknown) => Promise<AtomCommandResult<void, unknown>>) | null,
  canChangeModel: true,
}));

vi.mock(import("../../state/use-orchestration-command"), async (importOriginal) => ({
  ...(await importOriginal()),
  useOrchestrationCommand: (() => (value: unknown) => mocks.setModelSelection?.(value)) as never,
}));

vi.mock(import("../../state/threads"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    environmentThreadShells: {
      ...actual.environmentThreadShells,
      threadShellAtom: ((ref: { threadId: string }) => shellAtom(ref.threadId)) as never,
    },
  };
});

vi.mock(import("@drgloo/client-runtime/auto-mode"), async (original) => {
  const actual = await original();
  return { ...actual, previewAutoLeadRoute: vi.fn(actual.previewAutoLeadRoute) };
});

vi.mock(import("../../state/session"), async (original) => ({
  ...(await original()),
  useEnvironmentScope: () => mocks.canChangeModel,
}));

import { previewAutoLeadRoute } from "@drgloo/client-runtime/auto-mode";
import { render } from "../../../test/render";
import {
  DraftId,
  deriveEffectiveComposerModelState,
  queuedRunEditDraftId,
  useComposerDraftStore,
} from "../../composerDraftStore";
import { AppAtomRegistryProvider, appAtomRegistry } from "../../rpc/atomRegistry";
import { useComposerSelection } from "./useComposerSelection";

// Kept alive so a shell set before the hook mounts is still there when it saves a pick.
const shellAtom = Atom.family((_threadId: string) => Atom.make<unknown>(null).pipe(Atom.keepAlive));

function setup(options: { canChangeModel?: boolean } = {}) {
  mocks.canChangeModel = options.canChangeModel ?? true;
  const setModelSelection = vi.fn<(value: unknown) => Promise<AtomCommandResult<void, unknown>>>();
  mocks.setModelSelection = setModelSelection;
  return { setModelSelection };
}

const environmentId = EnvironmentId.make("environment-local");
const cursor = ProviderInstanceId.make("cursor");
const stored = createModelSelection(cursor, "claude-opus-5-5", [{ id: "effort", value: "medium" }]);

const providers: ReadonlyArray<ServerProvider> = [
  {
    instanceId: cursor,
    driver: ProviderDriverKind.make("cursor"),
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt: "2026-01-01T00:00:00.000Z",
    models: [{ slug: "auto-smart", name: "Auto", isCustom: false, capabilities: {} }],
    slashCommands: [],
    skills: [],
  },
];

// The hook reads only the thread's identity, lineage and stored selection.
function cursorThread(id: string) {
  return {
    environmentId,
    id: ThreadId.make(id),
    modelSelection: stored,
    lineage: { relationshipToParent: null },
    delegatedFrom: null,
  } as unknown as EnvironmentThreadShell;
}

const projectId = ProjectId.make("project-auto");

function unstartedThread(id: string) {
  return {
    ...cursorThread(id),
    projectId,
    latestRun: null,
    itemCount: 0,
    runtime: null,
  } as unknown as EnvironmentThreadShell;
}

function localDraft(id: string) {
  const draftId = DraftId.make(id);
  useComposerDraftStore.getState().setProjectDraftThreadId({ environmentId, projectId }, draftId, {
    threadId: ThreadId.make(`${id}-thread`),
  });
  return draftId;
}

function Picker(props: {
  thread: EnvironmentThreadShell;
  runtime: Parameters<typeof useComposerSelection>[0]["activeRuntime"];
  model?: string;
  draftTarget?: Parameters<typeof useComposerSelection>[0]["composerDraftTarget"];
  localDraft?: DraftId;
  projectDefaultModelRouting?: { readonly mode: "auto" } | null;
  autoModeSupported?: boolean | null;
}) {
  const draftTarget =
    props.localDraft ?? props.draftTarget ?? scopeThreadRef(environmentId, props.thread.id);
  const draftThread = useComposerDraftStore((store) =>
    props.localDraft ? store.getDraftSession(props.localDraft) : null,
  );
  // Read like ChatView: only an explicit pick counts as one the thread has not taken yet.
  const composerModelPick = useComposerDraftStore((store) => {
    const draft = store.getComposerDraft(draftTarget);
    return draft?.modelSelectionExplicit && draft.activeProvider
      ? (draft.modelSelectionByProvider[draft.activeProvider] ?? null)
      : null;
  });
  const { onProviderModelSelectStable, modelPickerAuto, handleRuntimeModeChangeStable } =
    useComposerSelection({
      environmentId,
      composerDraftTarget: draftTarget,
      draftThread,
      activeThread: props.thread,
      activeRuntime: props.runtime,
      activeProjectSettings: {
        settings: {
          newWorktreesStartFromOrigin: false,
          defaultModelRouting: props.projectDefaultModelRouting ?? null,
        },
      },
      settings: DEFAULT_UNIFIED_SETTINGS,
      providerStatuses: providers,
      lockedProvider: null,
      supportsProviderSwitchingViaHandoff: true,
      multipleModelSelections: null,
      runtimeMode: "full-access",
      isLocalDraftThread: props.localDraft !== undefined,
      autoModeSupported: props.autoModeSupported === undefined ? true : props.autoModeSupported,
      autoRoutingBlocked: false,
      composerModelPick,
      canOverrideServerThreadEnvMode: false,
      setPendingServerThreadEnvModeEntry: () => {},
      setPendingServerThreadStartFromOriginByThreadId: () => {},
      scheduleComposerFocus: () => {},
    });
  return (
    <>
      <button
        type="button"
        onClick={() => onProviderModelSelectStable(cursor, props.model ?? stored.model)}
      >
        Pick the model
      </button>
      {modelPickerAuto ? (
        <button
          type="button"
          disabled={Boolean(modelPickerAuto.disabledReason)}
          onClick={() => modelPickerAuto.onSelect()}
        >
          Pick Auto
        </button>
      ) : null}
      <output data-testid="auto-model">{modelPickerAuto?.model?.model ?? ""}</output>
      <button type="button" onClick={() => modelPickerAuto?.preview?.()}>
        Open the picker
      </button>
      <output data-testid="auto-selected">{modelPickerAuto?.selected ? "Auto" : "manual"}</output>
      <button type="button" onClick={() => handleRuntimeModeChangeStable("approval-required")}>
        Pick Supervised
      </button>
    </>
  );
}

it("keeps a Cursor thread's stored model and options when the user re-picks its unavailable row", async () => {
  setup();
  const thread = cursorThread("thread-cursor");
  await using _screen = await render(<Picker thread={thread} runtime={null} />);
  await page.getByRole("button", { name: "Pick the model" }).click();

  await vi.waitFor(() => {
    const draft = useComposerDraftStore
      .getState()
      .getComposerDraft(scopeThreadRef(environmentId, thread.id));
    expect(draft?.modelSelectionByProvider[cursor] ?? thread.modelSelection).toEqual(stored);
  });
});

it("switches back to the thread's stored model while the session runs on another instance", async () => {
  setup();
  const thread = cursorThread("thread-cursor-handoff");
  const runtime = { providerInstanceId: ProviderInstanceId.make("codex") } as Parameters<
    typeof useComposerSelection
  >[0]["activeRuntime"];
  await using _screen = await render(<Picker thread={thread} runtime={runtime} />);
  await page.getByRole("button", { name: "Pick the model" }).click();

  await vi.waitFor(() => {
    const draft = useComposerDraftStore
      .getState()
      .getComposerDraft(scopeThreadRef(environmentId, thread.id));
    expect(draft?.activeProvider).toBe(cursor);
    expect(
      deriveEffectiveComposerModelState({
        draft,
        threadStarted: true,
        providers,
        selectedProvider: ProviderDriverKind.make("cursor"),
        selectedInstanceId: cursor,
        threadModelSelection: thread.modelSelection,
        projectModelSelection: null,
        settings: DEFAULT_UNIFIED_SETTINGS,
      }),
    ).toEqual({ selectedModel: stored.model, modelOptions: { [cursor]: stored.options } });
  });
});

it("saves a re-picked model again when its first save failed", async () => {
  const { setModelSelection } = setup();
  setModelSelection
    .mockResolvedValueOnce(AsyncResult.failure(Cause.fail(new Error("offline"))))
    .mockResolvedValue(AsyncResult.success(undefined));
  const thread = cursorThread("thread-cursor-retry");
  appAtomRegistry.set(shellAtom(thread.id), thread);
  await using _screen = await render(
    <AppAtomRegistryProvider>
      <Picker thread={thread} runtime={null} model="auto-smart" />
    </AppAtomRegistryProvider>,
  );
  const pick = page.getByRole("button", { name: "Pick the model" });
  await pick.click();
  await vi.waitFor(() => expect(setModelSelection).toHaveBeenCalledTimes(1));
  await pick.click();

  const autoSave = expect.objectContaining({
    input: {
      threadId: thread.id,
      modelSelection: expect.objectContaining({ instanceId: cursor, model: "auto-smart" }),
    },
  });
  await vi.waitFor(() => expect(setModelSelection.mock.calls).toEqual([[autoSave], [autoSave]]));
});

it("saves a pick of a seeded model the started thread does not show", async () => {
  const { setModelSelection } = setup();
  setModelSelection.mockResolvedValue(AsyncResult.success(undefined));
  const thread = cursorThread("thread-cursor-seeded");
  appAtomRegistry.set(shellAtom(thread.id), thread);
  useComposerDraftStore
    .getState()
    .setModelSelection(
      scopeThreadRef(environmentId, thread.id),
      createModelSelection(cursor, "auto-smart"),
    );
  await using _screen = await render(
    <AppAtomRegistryProvider>
      <Picker thread={thread} runtime={null} model="auto-smart" />
    </AppAtomRegistryProvider>,
  );
  await page.getByRole("button", { name: "Pick the model" }).click();

  await vi.waitFor(() =>
    expect(setModelSelection).toHaveBeenCalledWith(
      expect.objectContaining({
        input: {
          threadId: thread.id,
          modelSelection: expect.objectContaining({ instanceId: cursor, model: "auto-smart" }),
        },
      }),
    ),
  );
});

it("keeps a queued edit's model pick in its own draft", async () => {
  const { setModelSelection } = setup();
  const thread = cursorThread("thread-queued-edit");
  const threadRef = scopeThreadRef(environmentId, thread.id);
  const draftTarget = queuedRunEditDraftId(threadRef, RunId.make("queued-run"));
  await using _screen = await render(
    <Picker thread={thread} runtime={null} model="auto-smart" draftTarget={draftTarget} />,
  );
  await page.getByRole("button", { name: "Pick the model" }).click();
  const store = useComposerDraftStore.getState();
  expect(store.getComposerDraft(draftTarget)?.modelSelectionByProvider[cursor]?.model).toBe(
    "auto-smart",
  );
  expect(store.getComposerDraft(threadRef)).toBeNull();
  expect(setModelSelection).not.toHaveBeenCalled();
});

const routingCall = (threadId: ThreadId, modelRouting: unknown) =>
  expect.objectContaining({ input: { threadId, modelRouting } });

it("puts a manual thread in Auto through the set-routing command", async () => {
  const { setModelSelection } = setup();
  setModelSelection.mockResolvedValue(AsyncResult.success(undefined));
  const thread = cursorThread("thread-enter-auto");
  await using _screen = await render(<Picker thread={thread} runtime={null} />);
  await page.getByRole("button", { name: "Pick Auto" }).click();

  await vi.waitFor(() =>
    expect(setModelSelection).toHaveBeenCalledWith(routingCall(thread.id, { mode: "auto" })),
  );
});

it("leaves Auto with the one model command when the user picks another model", async () => {
  const { setModelSelection } = setup();
  setModelSelection.mockResolvedValue(AsyncResult.success(undefined));
  const thread = {
    ...cursorThread("thread-leave-auto"),
    modelRouting: { mode: "auto" },
  } as EnvironmentThreadShell;
  appAtomRegistry.set(shellAtom(thread.id), thread);
  await using _screen = await render(
    <AppAtomRegistryProvider>
      <Picker thread={thread} runtime={null} model="auto-smart" />
    </AppAtomRegistryProvider>,
  );
  await page.getByRole("button", { name: "Pick the model" }).click();

  await vi.waitFor(() =>
    expect(setModelSelection.mock.calls).toEqual([
      [
        expect.objectContaining({
          input: {
            threadId: thread.id,
            modelSelection: expect.objectContaining({ instanceId: cursor, model: "auto-smart" }),
          },
        }),
      ],
    ]),
  );
});

it("only clears the flag when the user re-picks the model an Auto thread already runs on", async () => {
  const { setModelSelection } = setup();
  setModelSelection.mockResolvedValue(AsyncResult.success(undefined));
  const thread = {
    ...cursorThread("thread-leave-auto-same-model"),
    modelRouting: { mode: "auto" },
  } as EnvironmentThreadShell;
  await using _screen = await render(<Picker thread={thread} runtime={null} />);
  await page.getByRole("button", { name: "Pick the model" }).click();

  await vi.waitFor(() =>
    expect(setModelSelection.mock.calls).toEqual([[routingCall(thread.id, null)]]),
  );
  expect(useComposerDraftStore.getState().stickyModelRouting).toBeNull();
});

it("remembers Auto as the next draft's pick", async () => {
  const { setModelSelection } = setup();
  setModelSelection.mockResolvedValue(AsyncResult.success(undefined));
  const thread = cursorThread("thread-sticky-auto");
  await using _screen = await render(<Picker thread={thread} runtime={null} />);
  await page.getByRole("button", { name: "Pick Auto" }).click();
  await vi.waitFor(() =>
    expect(useComposerDraftStore.getState().stickyModelRouting).toEqual({ mode: "auto" }),
  );
});

it("offers Auto only on a host that advertises it", async () => {
  setup();
  const thread = cursorThread("thread-old-host");
  await using screen = await render(
    <Picker thread={thread} runtime={null} autoModeSupported={false} />,
  );
  await expect.element(screen.getByRole("button", { name: "Pick the model" })).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Pick Auto" })).not.toBeInTheDocument();
});

it("keeps Auto out of reach without permission to change the model", async () => {
  const { setModelSelection } = setup({ canChangeModel: false });
  const thread = cursorThread("thread-no-permission");
  await using screen = await render(<Picker thread={thread} runtime={null} />);
  await expect.element(screen.getByRole("button", { name: "Pick Auto" })).toBeDisabled();
  expect(setModelSelection).not.toHaveBeenCalled();
});

it("does not touch routing when a manual thread picks a model", async () => {
  const { setModelSelection } = setup();
  setModelSelection.mockResolvedValue(AsyncResult.success(undefined));
  const thread = cursorThread("thread-manual-pick");
  appAtomRegistry.set(shellAtom(thread.id), thread);
  await using _screen = await render(
    <AppAtomRegistryProvider>
      <Picker thread={thread} runtime={null} model="auto-smart" />
    </AppAtomRegistryProvider>,
  );
  await page.getByRole("button", { name: "Pick the model" }).click();

  await vi.waitFor(() => expect(setModelSelection).toHaveBeenCalledTimes(1));
  expect(setModelSelection).not.toHaveBeenCalledWith(
    expect.objectContaining({ input: expect.objectContaining({ modelRouting: null }) }),
  );
});

it("shows a routed Auto thread on its own model and previews nothing", async () => {
  setup();
  vi.mocked(previewAutoLeadRoute).mockClear();
  const thread = {
    ...cursorThread("thread-routed-auto"),
    modelRouting: { mode: "auto" },
    itemCount: 3,
    latestRun: null,
    runtime: null,
  } as unknown as EnvironmentThreadShell;
  await using screen = await render(<Picker thread={thread} runtime={null} />);
  await expect.element(screen.getByTestId("auto-model")).toHaveTextContent(stored.model);
  expect(previewAutoLeadRoute).not.toHaveBeenCalled();
});

it("previews an unrouted Auto thread under the composer's permission mode", async () => {
  setup();
  vi.mocked(previewAutoLeadRoute).mockClear();
  const thread = {
    ...cursorThread("thread-unrouted-auto"),
    modelRouting: { mode: "auto" },
    itemCount: 0,
    latestRun: null,
    runtime: null,
  } as unknown as EnvironmentThreadShell;
  await using _screen = await render(<Picker thread={thread} runtime={null} />);
  await vi.waitFor(() =>
    expect(previewAutoLeadRoute).toHaveBeenCalledWith(
      expect.objectContaining({ runtimeMode: "full-access" }),
    ),
  );
});

it("shows Auto again when the user re-picks it over a model pick the thread never took", async () => {
  const { setModelSelection } = setup();
  setModelSelection.mockResolvedValue(AsyncResult.success(undefined));
  const thread = {
    ...cursorThread("thread-auto-over-failed-pick"),
    modelRouting: { mode: "auto" },
  } as EnvironmentThreadShell;
  const threadRef = scopeThreadRef(environmentId, thread.id);
  useComposerDraftStore
    .getState()
    .setModelSelection(threadRef, createModelSelection(cursor, "auto-smart"), { explicit: true });
  await using screen = await render(<Picker thread={thread} runtime={null} />);
  await expect.element(screen.getByTestId("auto-selected")).toHaveTextContent("manual");

  await page.getByRole("button", { name: "Pick Auto" }).click();

  await expect.element(screen.getByTestId("auto-selected")).toHaveTextContent("Auto");
  expect(useComposerDraftStore.getState().getComposerDraft(threadRef)?.modelSelectionExplicit).toBe(
    undefined,
  );
});

it("drops a new thread's model pick when the user then picks Auto", async () => {
  setup();
  const draftId = localDraft("draft-model-then-auto");
  const thread = unstartedThread("thread-model-then-auto");
  await using screen = await render(
    <Picker thread={thread} runtime={null} localDraft={draftId} model="auto-smart" />,
  );
  await page.getByRole("button", { name: "Pick the model" }).click();
  await expect.element(screen.getByTestId("auto-selected")).toHaveTextContent("manual");

  await page.getByRole("button", { name: "Pick Auto" }).click();

  await expect.element(screen.getByTestId("auto-selected")).toHaveTextContent("Auto");
  const store = useComposerDraftStore.getState();
  expect(store.getDraftSession(draftId)?.modelRouting).toEqual({ mode: "auto" });
  // The promoted thread would otherwise carry this pick and leave Auto on its next send.
  expect(store.getComposerDraft(draftId)?.modelSelectionExplicit).toBe(undefined);
  expect(store.getComposerDraft(draftId)?.activeProvider ?? null).toBeNull();
});

it("keeps a new thread's model pick manual when its project defaults to Auto", async () => {
  setup();
  const draftId = localDraft("draft-manual-pick");
  const thread = unstartedThread("thread-manual-draft-pick");
  await using screen = await render(
    <Picker thread={thread} runtime={null} localDraft={draftId} model="auto-smart" />,
  );
  await page.getByRole("button", { name: "Pick the model" }).click();
  await vi.waitFor(() =>
    expect(useComposerDraftStore.getState().getDraftSession(draftId)?.modelRouting).toBeNull(),
  );

  await screen.rerender(
    <Picker
      thread={thread}
      runtime={null}
      localDraft={draftId}
      model="auto-smart"
      projectDefaultModelRouting={{ mode: "auto" }}
    />,
  );
  await expect.element(screen.getByTestId("auto-selected")).toHaveTextContent("manual");
});

it("does not offer Auto on a delegated child thread", async () => {
  setup();
  const subagent = {
    ...cursorThread("thread-subagent"),
    lineage: { relationshipToParent: "subagent" },
  } as unknown as EnvironmentThreadShell;
  const delegated = {
    ...cursorThread("thread-delegated"),
    delegatedFrom: { environmentId: "environment-peer", threadId: "thread-lead" },
  } as unknown as EnvironmentThreadShell;
  for (const thread of [subagent, delegated]) {
    await using screen = await render(<Picker thread={thread} runtime={null} />);
    await expect.element(screen.getByRole("button", { name: "Pick the model" })).toBeVisible();
    await expect.element(screen.getByRole("button", { name: "Pick Auto" })).not.toBeInTheDocument();
  }
});

it("previews Auto for a manual thread only when its picker asks, under the composer's modes", async () => {
  setup();
  vi.mocked(previewAutoLeadRoute).mockClear();
  const thread = unstartedThread("thread-manual-preview");
  await using screen = await render(<Picker thread={thread} runtime={null} />);
  await expect.element(screen.getByTestId("auto-selected")).toHaveTextContent("manual");
  expect(previewAutoLeadRoute).not.toHaveBeenCalled();

  await page.getByRole("button", { name: "Open the picker" }).click();
  expect(previewAutoLeadRoute).toHaveBeenCalledWith(
    expect.objectContaining({ runtimeMode: "full-access", interactionMode: "default" }),
  );
});

const runtimeModeCall = (threadId: ThreadId, runtimeMode: unknown) =>
  expect.objectContaining({ input: expect.objectContaining({ threadId, runtimeMode }) });

it("changes a started thread's permission mode on the server when the user picks it", async () => {
  const { setModelSelection } = setup();
  setModelSelection.mockResolvedValue(AsyncResult.success(undefined));
  const thread = cursorThread("thread-pick-supervised");
  await using _screen = await render(<Picker thread={thread} runtime={null} />);
  await page.getByRole("button", { name: "Pick Supervised" }).click();

  await vi.waitFor(() =>
    expect(setModelSelection).toHaveBeenCalledWith(runtimeModeCall(thread.id, "approval-required")),
  );
  // A draft-only mode would show as the thread's while turns started elsewhere ran without it.
  const draft = useComposerDraftStore
    .getState()
    .getComposerDraft(scopeThreadRef(environmentId, thread.id));
  expect(draft?.runtimeMode ?? null).toBeNull();
});

it("keeps a new thread's permission mode in its draft until the thread is created", async () => {
  const { setModelSelection } = setup();
  const draftId = localDraft("draft-pick-supervised");
  const thread = unstartedThread("thread-draft-pick-supervised");
  await using _screen = await render(
    <Picker thread={thread} runtime={null} localDraft={draftId} />,
  );
  await page.getByRole("button", { name: "Pick Supervised" }).click();

  await vi.waitFor(() =>
    expect(useComposerDraftStore.getState().getDraftSession(draftId)?.runtimeMode).toBe(
      "approval-required",
    ),
  );
  expect(setModelSelection).not.toHaveBeenCalled();
});
