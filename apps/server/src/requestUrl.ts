import * as Option from "effect/Option";
import * as HttpServerRequest from "effect/http/HttpServerRequest";

// Traefik forwards `wss` instead of `https` on WebSocket upgrades.
const SECURE_FORWARDED_PROTOS = new Set(["https", "wss"]);

/** Effect's `toURL` ignores `X-Forwarded-Proto` / `X-Forwarded-Host`; proxies need both for OAuth and pairing URLs. */
export const requestUrl = (request: HttpServerRequest.HttpServerRequest): Option.Option<URL> => {
  const forwardedProto = request.headers["x-forwarded-proto"];
  const url = HttpServerRequest.toURL(
    forwardedProto !== undefined &&
      SECURE_FORWARDED_PROTOS.has(forwardedProto) &&
      request.protocol !== "https"
      ? request.modify({ protocol: "https" })
      : request,
  );
  const forwardedHost = request.headers["x-forwarded-host"]?.split(",")[0]?.trim();
  if (!forwardedHost || Option.isNone(url)) return url;
  const forwarded = URL.parse(`${url.value.protocol}//${forwardedHost}`);
  if (forwarded) {
    url.value.hostname = forwarded.hostname;
    url.value.port = forwarded.port;
  }
  return url;
};
