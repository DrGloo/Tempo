import { type MessageResolver } from "../../i18n/messages";
import {
  decodeThirdPartyLicenseManifest,
  type ThirdPartyLicenseManifest,
} from "@drgloo/shared/thirdPartyLicenses";

let cachedManifest: ThirdPartyLicenseManifest | undefined;

export function getMobileThirdPartyLicenses(m: MessageResolver): ThirdPartyLicenseManifest {
  if (cachedManifest) return cachedManifest;
  const generatedManifest: unknown = require("@drgloo/mobile-third-party-licenses");
  cachedManifest = decodeThirdPartyLicenseManifest(generatedManifest, m);
  return cachedManifest;
}
