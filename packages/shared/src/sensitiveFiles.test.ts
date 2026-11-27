import { describe, expect, it } from "vite-plus/test";
import { isSensitiveFilePath, SENSITIVE_FILE_EXCLUDE_PATTERNS } from "./sensitiveFiles.ts";

describe("sensitiveFiles", () => {
  const sensitivePaths = [
    ".env",
    ".env.local",
    ".env.production",
    "apps/web/.env.development",
    "certs/server.pem",
    "keys/private.key",
    "ios/cert.p12",
    "windows/cert.pfx",
    ".ssh/id_rsa",
    ".ssh/id_rsa.pub",
    ".ssh/id_ed25519",
    ".ssh/id_ed25519.pub",
    "config/credentials.json",
    "config/google-Credentials.yaml",
    "secrets/api_secret.txt",
    "apps\\server\\.env.local",
  ];

  const ordinaryPaths = [
    "src/index.ts",
    "apps/web/src/App.tsx",
    "package.json",
    "docs/env-guide.md",
    "src/components/KeybindingRow.tsx",
    "src/utils/pemParser.ts",
    "README.md",
  ];

  it.each(sensitivePaths)("flags %s as sensitive", (filePath) => {
    expect(isSensitiveFilePath(filePath)).toBe(true);
    expect(SENSITIVE_FILE_EXCLUDE_PATTERNS.some((pattern) => pattern.test(filePath))).toBe(true);
  });

  it.each(ordinaryPaths)("allows ordinary path %s", (filePath) => {
    expect(isSensitiveFilePath(filePath)).toBe(false);
    expect(SENSITIVE_FILE_EXCLUDE_PATTERNS.some((pattern) => pattern.test(filePath))).toBe(false);
  });
});
