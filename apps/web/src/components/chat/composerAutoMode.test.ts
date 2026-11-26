import { describe, expect, it } from "vite-plus/test";

import { resolveComposerModelRouting } from "./composerAutoMode";

const auto = { mode: "auto" } as const;

describe("resolveComposerModelRouting", () => {
  it("starts a new-thread draft from the project's default until the user picks", () => {
    const base = { isLocalDraftThread: true, threadModelRouting: null };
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
        draftThread: null,
        threadModelRouting: null,
        projectDefaultModelRouting: auto,
      }),
    ).toBeNull();
  });
});
