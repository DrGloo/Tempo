import { defineConfig } from "vite-plus";

// Astro reads astro.config.mjs. This file only configures `vp run` tasks.
export default defineConfig({
  run: {
    tasks: {
      build: {
        command:
          "node scripts/stage-install-scripts.mjs && astro build && node scripts/copy-docs.mjs",
        dependsOn: ["@drgloo/docs#build"],
      },
      // `astro check` regenerates .astro/*.d.ts and then reads them, which
      // keeps a task out of the cache. Its real inputs are tracked as usual.
      typecheck: {
        command: "cross-env ASTRO_TELEMETRY_DISABLED=1 astro check",
        cache: { input: [{ auto: true }, "!.astro/**"] },
      },
    },
  },
});
