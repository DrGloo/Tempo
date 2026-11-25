// Legal pages exist only when a build points at its own site; there is no hosted default.
function resolveMarketingSiteUrl(override: string | undefined): URL | null {
  if (!override?.trim()) return null;
  try {
    const url = new URL(override.trim());
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    url.search = "";
    url.hash = "";
    url.pathname = `${url.pathname.replace(/\/+$/, "")}/`;
    return url;
  } catch {
    return null;
  }
}

const MARKETING_SITE_URL = resolveMarketingSiteUrl(process.env.EXPO_PUBLIC_MARKETING_SITE_URL);

function marketingSiteDocumentUrl(path: string): string | null {
  return MARKETING_SITE_URL === null ? null : new URL(path, MARKETING_SITE_URL).toString();
}

const PRIVACY_POLICY_URL = marketingSiteDocumentUrl("privacy-policy");
const SECURITY_POLICY_URL = marketingSiteDocumentUrl("security-policy");
// The marketing site has no legal index or terms page; the privacy policy is the entry point.
export const LEGAL_URL = PRIVACY_POLICY_URL;

const ALLOWED_LEGAL_DOCUMENT_URLS = [PRIVACY_POLICY_URL, SECURITY_POLICY_URL].filter(
  (value): value is string => value !== null,
);

function webDocumentIdentity(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;

    const pathname = url.pathname.replace(/\/+$/, "") || "/";
    return `${url.origin}${pathname}`;
  } catch {
    return null;
  }
}

const ALLOWED_LEGAL_DOCUMENT_IDENTITIES = new Set(
  ALLOWED_LEGAL_DOCUMENT_URLS.map(webDocumentIdentity).filter(
    (value): value is string => value !== null,
  ),
);

export function isLegalDocumentUrl(value: string): boolean {
  const identity = webDocumentIdentity(value);
  return identity !== null && ALLOWED_LEGAL_DOCUMENT_IDENTITIES.has(identity);
}
