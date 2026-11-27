const SENSITIVE_BASENAME_PATTERNS: ReadonlyArray<RegExp> = [
  /^\.env$/i,
  /^\.env\..+$/i,
  /\.pem$/i,
  /\.key$/i,
  /\.p12$/i,
  /\.pfx$/i,
  /^id_rsa(?:$|\.)/i,
  /^id_ed25519(?:$|\.)/i,
  /credentials/i,
  /secret/i,
];

/**
 * Exclude patterns suitable for `@pierre/diffs`'s `editPrediction.exclude` option.
 * Matches path basenames case-insensitively across POSIX and Windows separators.
 */
export const SENSITIVE_FILE_EXCLUDE_PATTERNS: ReadonlyArray<RegExp> = [
  /(?:^|[\\/])\.env$/i,
  /(?:^|[\\/])\.env\.[^\\/]+$/i,
  /\.pem$/i,
  /\.key$/i,
  /\.p12$/i,
  /\.pfx$/i,
  /(?:^|[\\/])id_rsa(?:$|\.[^\\/]+$)/i,
  /(?:^|[\\/])id_ed25519(?:$|\.[^\\/]+$)/i,
  /(?:^|[\\/])[^\\/]*credentials[^\\/]*$/i,
  /(?:^|[\\/])[^\\/]*secret[^\\/]*$/i,
];

function basenameOf(filePath: string): string {
  const normalized = filePath.replaceAll("\\", "/").replace(/\/+$/, "");
  const slash = normalized.lastIndexOf("/");
  return slash === -1 ? normalized : normalized.slice(slash + 1);
}

/** Whether a file path commonly holds secrets and must never be sent for edit prediction. */
export function isSensitiveFilePath(filePath: string): boolean {
  const name = basenameOf(filePath.trim());
  if (!name) return false;
  return SENSITIVE_BASENAME_PATTERNS.some((pattern) => pattern.test(name));
}
