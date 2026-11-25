import { expect, it } from "@effect/vitest";
import * as Option from "effect/Option";
import { HttpServerRequest } from "effect/http";

import { requestUrl } from "./requestUrl.ts";

const urlFor = (forwardedProto: string | undefined) =>
  Option.getOrThrow(
    requestUrl(
      HttpServerRequest.fromWeb(
        new Request("http://127.0.0.1:3773/ws", {
          headers: {
            host: "box.example.com",
            ...(forwardedProto === undefined ? {} : { "x-forwarded-proto": forwardedProto }),
          },
        }),
      ),
    ),
  ).href;

it("rebuilds the URL a TLS-terminating proxy was reached on", () => {
  expect(urlFor(undefined)).toBe("http://box.example.com/ws");
  expect(urlFor("https")).toBe("https://box.example.com/ws");
  // Traefik forwards a WebSocket upgrade's scheme as wss.
  expect(urlFor("wss")).toBe("https://box.example.com/ws");
  expect(urlFor("http")).toBe("http://box.example.com/ws");
  expect(urlFor("ws")).toBe("http://box.example.com/ws");
  expect(urlFor("gopher")).toBe("http://box.example.com/ws");
});
