import { describe, expect, it } from "vite-plus/test";

import { hasPairingRequest, readPairingRequest } from "./pairingRequest";

describe("pairingRequest", () => {
  it("reads the host and query token parameters", () => {
    const url = new URL("http://192.168.1.44:3773/pair?host=100.64.1.2:3773&token=ABCD1234");

    expect(readPairingRequest(url)).toEqual({
      host: "100.64.1.2:3773",
      token: "ABCD1234",
      label: "",
    });
    expect(hasPairingRequest(url)).toBe(true);
  });

  it("reads hash tokens and labels", () => {
    const url = new URL(
      "http://192.168.1.44:3773/pair?host=https%3A%2F%2Fbackend.example.com%3A3773&label=Workstation#token=pairing-token",
    );

    expect(readPairingRequest(url)).toEqual({
      host: "https://backend.example.com:3773",
      token: "pairing-token",
      label: "Workstation",
    });
  });

  it("ignores a direct pairing link, which pairs the page's own origin", () => {
    expect(hasPairingRequest(new URL("http://192.168.1.44:3773/pair#token=PAIRCODE"))).toBe(false);
  });
});
