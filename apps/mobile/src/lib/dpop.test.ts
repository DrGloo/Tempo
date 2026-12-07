/// <reference types="node" />

import * as NodeCrypto from "node:crypto";

import { vi } from "vite-plus/test";
import { describe, expect, it } from "@effect/vitest";
import { DpopProof } from "@drgloo/client-runtime/relay";
import { verifyDpopProof } from "@drgloo/shared/dpop";
import * as Effect from "effect/Effect";

import {
  loadOrCreateDpopProofKeyPair,
  loadOrCreateProofKey,
  loadOrCreateProofKeyWithMetadata,
} from "./dpop";
import * as Dpop from "./dpop";

const expoCryptoDigestSpy = vi.hoisted(() =>
  vi.fn((algorithm: string, data: unknown) => {
    if (!(data instanceof Uint8Array)) {
      return Promise.reject(new TypeError("expo-crypto digest data must be a typed array."));
    }
    return Promise.resolve(
      new Uint8Array(NodeCrypto.createHash(algorithm).update(data).digest()).buffer,
    );
  }),
);

vi.mock("expo-crypto", () => ({
  CryptoDigestAlgorithm: {
    SHA1: "SHA-1",
    SHA256: "SHA-256",
    SHA384: "SHA-384",
    SHA512: "SHA-512",
  },
  getRandomBytes: (byteCount: number) => new Uint8Array(NodeCrypto.randomBytes(byteCount)),
  getRandomBytesAsync: (byteCount: number) =>
    Promise.resolve(new Uint8Array(NodeCrypto.randomBytes(byteCount))),
  digest: expoCryptoDigestSpy,
}));

const secureStore = new Map<string, string>();
vi.mock("expo-secure-store", () => ({
  getItem: (key: string) => secureStore.get(key) ?? null,
  setItemAsync: (key: string, value: string) => {
    secureStore.set(key, value);
    return Promise.resolve();
  },
}));

// An older native build has only the async functions.
const nativeBuild = vi.hoisted(() => ({
  sync: true,
  keyMatchesCalls: 0,
  signSyncCalls: 0,
  signAsyncCalls: 0,
}));
vi.mock("expo", async () => {
  const { createNodeDpopKeysModule } = await import("./dpop.testing");
  const { dpopKeyMatchesSync, signDpopSync, dpopKeyMatches, signDpop, ...rest } =
    createNodeDpopKeysModule();
  const dpopKeys = {
    ...rest,
    dpopKeyMatches: (privateKey: Uint8Array, publicKey: Uint8Array) => {
      nativeBuild.keyMatchesCalls += 1;
      return dpopKeyMatches(privateKey, publicKey);
    },
    signDpop: (privateKey: Uint8Array, signingInput: Uint8Array) => {
      nativeBuild.signAsyncCalls += 1;
      return signDpop(privateKey, signingInput);
    },
    get dpopKeyMatchesSync() {
      return nativeBuild.sync
        ? (privateKey: Uint8Array, publicKey: Uint8Array) => {
            nativeBuild.keyMatchesCalls += 1;
            return dpopKeyMatchesSync(privateKey, publicKey);
          }
        : undefined;
    },
    get signDpopSync() {
      return nativeBuild.sync
        ? (privateKey: Uint8Array, signingInput: Uint8Array) => {
            nativeBuild.signSyncCalls += 1;
            return signDpopSync(privateKey, signingInput);
          }
        : undefined;
    },
  };
  return { requireNativeModule: () => dpopKeys };
});

const nativeBuilds = [
  { build: "sync", sync: true },
  { build: "async-only", sync: false },
];

describe("mobile DPoP", () => {
  it.effect("persists and reuses the installation proof key", () =>
    Effect.gen(function* () {
      nativeBuild.sync = true;
      nativeBuild.keyMatchesCalls = 0;
      secureStore.clear();

      const loaded = yield* loadOrCreateProofKeyWithMetadata();
      expect(loaded.cachedThumbprint).toBeUndefined();
      const thumbprint = yield* DpopProof.thumbprint(loaded.key.publicJwk);
      loaded.persistMetadata(thumbprint);

      // Next cold load gets the cached thumbprint synchronously and skips key matching.
      const reloaded = yield* loadOrCreateProofKeyWithMetadata();
      expect(reloaded.cachedThumbprint).toBe(thumbprint);
      expect(nativeBuild.keyMatchesCalls).toBe(0);
    }).pipe(Effect.provide(Dpop.layer)),
  );

  it.effect("uses the key read at launch, and creates one on first use when none was stored", () =>
    Effect.gen(function* () {
      secureStore.clear();
      Dpop.prewarmDpopProofKeyPair();
      const created = yield* loadOrCreateDpopProofKeyPair();
      expect(secureStore.has("tempo.cloud.dpop-proof-key")).toBe(true);

      Dpop.prewarmDpopProofKeyPair();
      yield* Effect.promise(() => Promise.resolve());
      // The launch read already holds the key, so the load does not read storage again.
      secureStore.clear();
      const reused = yield* loadOrCreateDpopProofKeyPair();
      expect(reused.privateJwk).toEqual(created.privateJwk);
    }).pipe(Effect.provide(Dpop.layer)),
  );

  it.effect.each(nativeBuilds)(
    "signs proofs that the relay's verifier accepts ($build)",
    ({ sync }) =>
      Effect.gen(function* () {
        nativeBuild.sync = sync;
        nativeBuild.signSyncCalls = 0;
        nativeBuild.signAsyncCalls = 0;
        secureStore.clear();
        const key = yield* loadOrCreateProofKey();
        const url = "https://relay.tempo.example/v1/environments";
        const proof = yield* DpopProof.createProof({
          method: "GET",
          url,
          accessToken: "access-token",
          key,
        });

        expect(sync ? nativeBuild.signSyncCalls : nativeBuild.signAsyncCalls).toBe(1);
        // The proof's `iat` comes from the TestClock, which starts at 0.
        expect(
          verifyDpopProof({
            proof,
            method: "GET",
            url,
            nowEpochSeconds: 0,
            expectedAccessToken: "access-token",
          }),
        ).toMatchObject({ ok: true });
      }).pipe(Effect.provide(Dpop.layer)),
  );
});
