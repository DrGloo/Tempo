import * as Crypto from "expo-crypto";

export const uuidv4 = () => Crypto.randomUUID();

export function randomHex(length: number) {
  return Array.from(Crypto.getRandomBytes(length), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}
