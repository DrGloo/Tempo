import { vi } from "vite-plus/test";

const testReleaseKey = vi.hoisted(() =>
  process.getBuiltinModule("node:crypto").generateKeyPairSync("ed25519"),
);

vi.mock("@drgloo/shared/releaseSignature", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../releaseSignature.ts")>()),
  releasePublicKey: testReleaseKey.publicKey.export({ format: "pem", type: "spki" }).toString(),
}));

export { testReleaseKey };
