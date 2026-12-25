import type { EnvironmentId } from "@drgloo/contracts/baseSchemas";
import type { ToolActivityIcon } from "@drgloo/contracts/providerRuntime";
import { createContext, type ReactNode, use } from "react";

const McpServerIconsCtx = createContext<ReadonlyMap<string, ToolActivityIcon>>(new Map());

/** MCP gateway icons are not available in this fork; tool rows use default presentation. */
export function McpServerIconsProvider({
  children,
}: {
  readonly environmentId: EnvironmentId;
  readonly children: ReactNode;
}) {
  return <McpServerIconsCtx value={new Map()}>{children}</McpServerIconsCtx>;
}

export function useMcpServerIcon(sourceKey: string | undefined): ToolActivityIcon | undefined {
  const icons = use(McpServerIconsCtx);
  return sourceKey?.startsWith("mcp:") ? icons.get(sourceKey.slice(4)) : undefined;
}
