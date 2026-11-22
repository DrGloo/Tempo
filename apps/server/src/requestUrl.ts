import * as Option from "effect/Option";
import { HttpServerRequest } from "effect/http";

// Traefik forwards `wss` instead of `https` on WebSocket upgrades.
const SECURE_FORWARDED_PROTOS = new Set(["https", "wss"]);

/**
<<<<<<< tempo
 * `HttpServerRequest.toURL` that honors `X-Forwarded-Proto: https`. Effect 4.1
 * stopped reading it, but TLS-terminating proxies in front of the server
 * (Tailscale Serve, tunnels) rely on it for OAuth, DPoP and pairing URLs.
 * Traefik sends `wss` for a WebSocket upgrade, whose URL is still `https://`.
 */
<<<<<<< tempo
const TLS_FORWARDED_PROTOS = new Set(["https", "wss"]);

=======
>>>>>>> upstream
export const requestUrl = (request: HttpServerRequest.HttpServerRequest): Option.Option<URL> => {
  const forwardedProto = request.headers["x-forwarded-proto"];
  return HttpServerRequest.toURL(
    forwardedProto !== undefined &&
<<<<<<< tempo
      TLS_FORWARDED_PROTOS.has(forwardedProto) &&
      request.protocol !== "https"
      ? request.modify({ protocol: "https" })
      : request,
  );
=======
 * `HttpServerRequest.toURL` that honors `X-Forwarded-Proto: https` and
 * `X-Forwarded-Host`. Effect reads neither, but proxies in front of the server
 * (Tailscale Serve, tunnels) rely on them for OAuth, DPoP and pairing URLs.
 */
export const requestUrl = (request: HttpServerRequest.HttpServerRequest): Option.Option<URL> => {
  const url = HttpServerRequest.toURL(
    request.headers["x-forwarded-proto"] === "https" && request.protocol !== "https"
      ? request.modify({ protocol: "https" })
      : request,
  );
  const forwardedHost = request.headers["x-forwarded-host"]?.split(",")[0]?.trim();
  if (!forwardedHost || Option.isNone(url)) return url;
  const { protocol, pathname, search, hash } = url.value;
  try {
    // `.` keeps a pathname starting with `//` from replacing the host, as in `toURL`.
    return Option.some(new URL(`.${pathname}${search}${hash}`, `${protocol}//${forwardedHost}`));
  } catch {
    return Option.none();
  }
>>>>>>> upstream
=======
      SECURE_FORWARDED_PROTOS.has(forwardedProto) &&
      request.protocol !== "https"
      ? request.modify({ protocol: "https" })
      : request,
  );
>>>>>>> upstream
};
