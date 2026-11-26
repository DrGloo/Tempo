import { describe, expect, it } from "vite-plus/test";

import { resolveComposerModelRouting } from "./composerAutoMode";

const auto = { mode: "auto" } as const;

describe("resolveComposerModelRouting", () => {
  it("starts a new-thread draft from the project's default until the user picks", () => {
    const base = { isLocalDraftThread: true, autoModeSupported: true, threadModelRouting: null };
    expect(
      resolveComposerModelRouting({
        ...base,
        draftThread: {},
        projectDefaultModelRouting: auto,
      }),
    ).toEqual(auto);
    expect(
      resolveComposerModelRouting({
        ...base,
        draftThread: { modelRouting: null },
        projectDefaultModelRouting: auto,
      }),
    ).toBeNull();
    expect(
      resolveComposerModelRouting({
        ...base,
        draftThread: { modelRouting: auto },
        projectDefaultModelRouting: null,
      }),
    ).toEqual(auto);
  });

  it("reads a thread's own routing, ignoring defaults", () => {
    expect(
      resolveComposerModelRouting({
        isLocalDraftThread: false,
        autoModeSupported: true,
        draftThread: null,
        threadModelRouting: null,
        projectDefaultModelRouting: auto,
      }),
    ).toBeNull();
  });

  it("runs manual on a host without Auto, while several models are picked, or once a model is picked", () => {
    const thread = {
      isLocalDraftThread: false,
      autoModeSupported: true,
      draftThread: null,
      threadModelRouting: auto,
      projectDefaultModelRouting: null,
    };
    expect(resolveComposerModelRouting(thread)).toEqual(auto);
    expect(resolveComposerModelRouting({ ...thread, autoModeSupported: false })).toBeNull();
    expect(resolveComposerModelRouting({ ...thread, pendingModelPick: true })).toBeNull();
    expect(
      resolveComposerModelRouting({
        ...thread,
        isLocalDraftThread: true,
        draftThread: { modelRouting: auto },
        multipleModelsSelected: true,
      }),
    ).toBeNull();
  });
});
