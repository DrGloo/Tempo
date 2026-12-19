function quotaCode(text: string | undefined): boolean {
  if (!text?.includes("quota_exceeded")) return false;
  try {
    const payload: unknown = JSON.parse(text.replace(/^Payment Required:\s*/i, ""));
    if (!payload || typeof payload !== "object") return false;
    const error = "error" in payload ? payload.error : payload;
    return (
      !!error && typeof error === "object" && "code" in error && error.code === "quota_exceeded"
    );
  } catch {
    return false;
  }
}

export function paymentQuota(message: string | undefined, body: string | undefined) {
  if (quotaCode(body) || quotaCode(message)) return "confirmed";
  const wording = /\bexceeded your (?:current |monthly |weekly |daily )?quota\b/i;
  return wording.test(message ?? "") || wording.test(body ?? "") ? "reported" : undefined;
}

/** OpenCode stores `<none>` when it cannot read the provider body. */
export function readableProviderErrorMessage(
  message?: string,
  status?: number,
  body?: string,
): string | undefined {
  const text = message?.trim() ?? "";
  if (text && text.toLowerCase() !== "<none>") return text;
  const title = body
    ?.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1]
    ?.replace(/\s+/g, " ")
    .trim();
  if (title) return typeof status === "number" ? `${title} (HTTP ${status}).` : title;
  if (typeof status === "number") return `The model provider failed the request (HTTP ${status}).`;
  return text
    ? "The model provider failed the request and did not include an error message."
    : undefined;
}
