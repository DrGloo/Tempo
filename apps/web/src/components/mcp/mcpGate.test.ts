import { describe, expect, it } from "vite-plus/test";

import { resolveMcpGate } from "./mcpGate";

const open = {
  connected: true,
  approvalCodes: true,
  mcpUrl: "http://192.168.1.44:3773/mcp",
} satisfies Parameters<typeof resolveMcpGate>[0];

describe("resolveMcpGate", () => {
  it("opens on the environment's own MCP address", () => {
    expect(resolveMcpGate(open)).toEqual({ kind: "open", mcpUrl: "http://192.168.1.44:3773/mcp" });
  });

  it("asks to connect first while the environment is disconnected", () => {
    expect(resolveMcpGate({ ...open, connected: false })).toEqual({ kind: "disconnected" });
  });

  it("waits for the environment's config before judging its capabilities", () => {
    expect(resolveMcpGate({ ...open, approvalCodes: undefined })).toEqual({ kind: "checking" });
  });

  it("asks for an update when the environment cannot mint approval codes", () => {
    expect(resolveMcpGate({ ...open, approvalCodes: false })).toEqual({ kind: "update" });
  });

  it("explains when no saved route gives an address", () => {
    expect(resolveMcpGate({ ...open, mcpUrl: null })).toEqual({ kind: "no-address" });
  });
});
