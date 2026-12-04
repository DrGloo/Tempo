import { describe, expect, it } from "vite-plus/test";

import { hasCloudPublicConfig, resolveCloudPublicConfig } from "./publicConfig";

describe("publicConfig", () => {
  it("keeps hosted Connect/Clerk/observability keys null in this fork build", () => {
    const config = resolveCloudPublicConfig();
    expect(config.clerk.publishableKey).toBeNull();
    expect(config.clerk.jwtTemplate).toBeNull();
    expect(config.relay.url).toBeNull();
    expect(config.observability.tracesUrl).toBeNull();
    expect(config.observability.tracesDataset).toBeNull();
    expect(config.observability.tracesToken).toBeNull();
    expect(hasCloudPublicConfig()).toBe(false);
  });
});
