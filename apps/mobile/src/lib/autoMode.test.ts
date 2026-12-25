import { ProjectId } from "@drgloo/contracts/baseSchemas";
import { ProviderDriverKind, ProviderInstanceId } from "@drgloo/contracts/providerInstance";
import { type ServerConfig } from "@drgloo/contracts/server";
import { describe, expect, it } from "vite-plus/test";

import {
  autoModelName,
  autoModelOptionName,
  autoRoutingBlockedProviderRows,
  resolveDraftModelRouting,
  resolveThreadAutoState,
} from "./autoMode";

const AUTO = { mode: "auto" } as const;
const codex = ProviderInstanceId.make("codex");
const selection = { instanceId: codex, model: "gpt-5.6-sol" };

describe("resolveDraftModelRouting", () => {
  it("lets the draft's own pick win over defaults and the last pick", () => {
    expect(
      resolveDraftModelRouting({
        draftRouting: null,
        draftHasModelPick: false,
        defaults: { configured: true, routing: AUTO },
        stickyRouting: AUTO,
      }),
    ).toBeNull();
    expect(
      resolveDraftModelRouting({
        draftRouting: AUTO,
        draftHasModelPick: false,
        defaults: { configured: true, routing: null },
        stickyRouting: null,
      }),
    ).toEqual(AUTO);
  });

  it("keeps a draft that picked a model before Auto existed manual", () => {
    expect(
      resolveDraftModelRouting({
        draftRouting: undefined,
        draftHasModelPick: true,
        defaults: { configured: true, routing: AUTO },
        stickyRouting: AUTO,
      }),
    ).toBeNull();
  });

  it("follows a settings level that set a model or Auto before the last pick", () => {
    expect(
      resolveDraftModelRouting({
        draftRouting: undefined,
        draftHasModelPick: false,
        defaults: { configured: true, routing: null },
        stickyRouting: AUTO,
      }),
    ).toBeNull();
    expect(
      resolveDraftModelRouting({
        draftRouting: undefined,
        draftHasModelPick: false,
        defaults: { configured: false, routing: null },
        stickyRouting: AUTO,
      }),
    ).toEqual(AUTO);
  });
});

describe("autoModelName", () => {
  it("names the provider beside a provider-side router model", () => {
    expect(autoModelName({ label: "Auto", providerLabel: "Cursor" }, "auto")).toBe("Cursor Auto");
    expect(autoModelName({ label: "GPT-5.6", shortName: "5.6", providerLabel: "Codex" }, "x")).toBe(
      "5.6",
    );
  });

  it("falls back to the slug for a model the picker does not list", () => {
    expect(autoModelOptionName([], selection)).toBe("gpt-5.6-sol");
    expect(autoModelOptionName([], null)).toBeNull();
  });
});

const lead = {
  projectId: ProjectId.make("project"),
  modelSelection: selection,
  modelRouting: AUTO,
  runtimeMode: "full-access" as const,
  latestRun: { runId: "run-1" },
  itemCount: 2,
  lineage: { relationshipToParent: null },
};
const config = { autoMode: true, providers: [], settings: {} } as unknown as ServerConfig;

describe("resolveThreadAutoState", () => {
  it("shows a routed thread in Auto on its own model", () => {
    expect(
      resolveThreadAutoState({
        thread: lead,
        draftModelSelection: undefined,
        config,
        blocked: false,
      }),
    ).toMatchObject({ offered: true, inAuto: true, resolved: true, model: selection });
  });

  it("leaves Auto as soon as another model is picked", () => {
    const state = resolveThreadAutoState({
      thread: lead,
      draftModelSelection: { instanceId: ProviderInstanceId.make("claude"), model: "opus" },
      config,
      blocked: false,
    });
    expect(state.inAuto).toBe(false);
    expect(
      resolveThreadAutoState({
        thread: lead,
        draftModelSelection: { ...selection, options: [{ id: "effort", value: "high" }] },
        config,
        blocked: false,
      }).inAuto,
    ).toBe(true);
  });

  it("keeps a blocked thread unresolved so it routes again", () => {
    expect(
      resolveThreadAutoState({
        thread: lead,
        draftModelSelection: undefined,
        config,
        blocked: true,
      }).resolved,
    ).toBe(false);
  });

  it("offers Auto only on a lead of a host that supports it", () => {
    const manual = { ...lead, modelRouting: null };
    expect(
      resolveThreadAutoState({
        thread: manual,
        draftModelSelection: undefined,
        config: { ...config, autoMode: undefined },
        blocked: false,
      }).offered,
    ).toBe(false);
    expect(
      resolveThreadAutoState({
        thread: { ...manual, lineage: { relationshipToParent: "subagent" } },
        draftModelSelection: undefined,
        config,
        blocked: false,
      }).offered,
    ).toBe(false);
  });
});

describe("autoRoutingBlockedProviderRows", () => {
  it("lists each provider once with each distinct reason", () => {
    const candidate = {
      providerInstanceId: codex,
      driver: ProviderDriverKind.make("codex"),
      model: "gpt-5.6-sol",
    };
    expect(
      autoRoutingBlockedProviderRows(
        {
          filtered: [
            { ...candidate, reason: "exhausted" },
            { ...candidate, model: "gpt-5.6-mini", reason: "exhausted" },
            { ...candidate, reason: "excluded" },
          ],
        } as never,
        [{ instanceId: codex, driver: ProviderDriverKind.make("codex"), displayName: "Codex" }],
      ),
    ).toEqual([
      { instanceId: codex, name: "Codex", reasons: ["Usage limit reached", "Excluded from Auto"] },
    ]);
  });
});
