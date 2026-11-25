import { getPairingTokenFromUrl } from "@drgloo/shared/remote";

/** A `/pair?host=…#token=…` link: pair the environment at `host`, not this page's own origin. */
export interface PairingRequest {
  readonly host: string;
  readonly token: string;
  readonly label: string;
}

export function readPairingRequest(url: URL = new URL(window.location.href)) {
  const host = url.searchParams.get("host")?.trim() ?? "";
  const token = getPairingTokenFromUrl(url)?.trim() ?? "";
  const label = url.searchParams.get("label")?.trim() ?? "";

  if (!host || !token) {
    return null;
  }

  return {
    host,
    token,
    label,
  } satisfies PairingRequest;
}

export function hasPairingRequest(url: URL = new URL(window.location.href)): boolean {
  return readPairingRequest(url) !== null;
}
