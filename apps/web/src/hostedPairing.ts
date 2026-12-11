import { readHostedPairingRequest } from "@drgloo/shared/remote";

import { hasPairingRequest } from "./pairingRequest";

/** A `/pair` link that targets a remote Tempo host, not this page's origin. */
export function hasHostedPairingRequest(url: URL = new URL(window.location.href)): boolean {
  return readHostedPairingRequest(url) !== null || hasPairingRequest(url);
}

/** Tempo ships as a local app; there is no hosted-only web shell in this fork. */
export function isHostedStaticApp(_url: URL = new URL(window.location.href)): boolean {
  return false;
}

/** Origin used when building shareable prompt and thread links. */
export function configuredHostedAppUrl(): string {
  return typeof window === "undefined" ? "" : window.location.origin;
}
