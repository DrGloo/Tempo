import { describe, expect, it } from "vite-plus/test";

import { cbc, ecb } from "./aesCipher";

const RAW = { disablePadding: true } as const;

function bytes(hex: string) {
  return Uint8Array.from(hex.match(/../g)!.map((byte) => Number.parseInt(byte, 16)));
}

describe("aesCipher", () => {
  it("decrypts the FIPS-197 AES-128 and AES-256 blocks", () => {
    const plain = bytes("00112233445566778899aabbccddeeff");
    expect(
      ecb(bytes("000102030405060708090a0b0c0d0e0f"), RAW).decrypt(
        bytes("69c4e0d86a7b0430d8cdb78070b4c55a"),
      ),
    ).toEqual(plain);
    expect(
      ecb(bytes("000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f"), RAW).decrypt(
        bytes("8ea2b7ca516745bfeafc49904b496089"),
      ),
    ).toEqual(plain);
  });

  it("decrypts the NIST SP 800-38A AES-CBC vector into the caller buffer", () => {
    const key = bytes("2b7e151628aed2a6abf7158809cf4f3c");
    const iv = bytes("000102030405060708090a0b0c0d0e0f");
    const cipher = bytes(
      "7649abac8119b246cee98e9b12e9197d5086cb9b507219ee95db113a917678b273bed6b8e3c1743b7116e69e222295163ff1caa1681fac09120eca307586e1a7",
    );
    const destination = new Uint8Array(cipher.length);
    cbc(key, iv, RAW).decrypt(cipher, destination);
    expect(destination).toEqual(
      bytes(
        "6bc1bee22e409f96e93d7e117393172aae2d8a571e03ac9c9eb76fac45af8e5130c81c46a35ce411e5fbc1191a0a52eff69f2445df4f9b17ad2b417be66c3710",
      ),
    );
  });
});
