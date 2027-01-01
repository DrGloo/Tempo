import { ProjectId } from "@drgloo/contracts/baseSchemas";
import { ProviderInstanceId } from "@drgloo/contracts/providerInstance";
import { DEFAULT_SERVER_SETTINGS } from "@drgloo/contracts/settings";
import { applyServerSettingsPatch } from "@drgloo/shared/serverSettings";
import { expect, it } from "vite-plus/test";

import { droppedSettingKeys } from "./settingsSaveQueue.ts";

it("reports a tool approval revoke only when the server kept the approval", () => {
  const approval = {
    projectId: ProjectId.make("project"),
    instanceId: ProviderInstanceId.make("codex"),
    server: "tempo" as const,
    tool: "read_file",
  };
  const previous = { ...DEFAULT_SERVER_SETTINGS, codexMcpToolApprovals: [approval] };
  const patch = { revokeCodexMcpToolApprovals: [approval] };

  expect(
    droppedSettingKeys({ previous, patch }, applyServerSettingsPatch(previous, patch)),
  ).toEqual([]);
  expect(droppedSettingKeys({ previous, patch }, previous)).toEqual([
    "revokeCodexMcpToolApprovals",
  ]);
});
