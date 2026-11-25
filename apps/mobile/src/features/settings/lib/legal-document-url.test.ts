import { describe, expect, it } from "vite-plus/test";

import { isLegalDocumentUrl, LEGAL_URL } from "./legal-document-url";

describe("isLegalDocumentUrl", () => {
  it.each(["https://example.com/legal", "javascript:alert(1)"])(
    "rejects a URL outside the legal-document allowlist: %s",
    (url) => {
      expect(isLegalDocumentUrl(url)).toBe(false);
    },
  );

  it("has no hosted default when no site is configured", () => {
    expect(LEGAL_URL).toBeNull();
    expect(isLegalDocumentUrl("https://tempo.example/privacy-policy")).toBe(false);
  });
});
