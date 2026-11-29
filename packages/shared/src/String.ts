export function truncate(text: string, maxLength = 50): string {
  const trimmed = text.trim();
  const characters = Array.from(trimmed);
  if (characters.length <= maxLength) {
    return trimmed;
  }

  let end = Math.trunc(maxLength);
  while (end > 0 && /\p{M}/u.test(characters[end] ?? "")) {
    end -= 1;
  }
  // Regional indicators pair up from the start of their run, so an odd count
  // before the cut means it would split a flag.
  if (/\p{RI}/u.test(characters[end] ?? "")) {
    let pairedIndicators = 0;
    while (/\p{RI}/u.test(characters[end - 1 - pairedIndicators] ?? "")) {
      pairedIndicators += 1;
    }
    end -= pairedIndicators % 2;
  }

  return `${characters.slice(0, end).join("").trimEnd()}...`;
}

/**
 * Drop C0 controls and DEL that break Claude Code's JSON request body when paired with
 * escapes (anthropics/claude-code#94055). Keep tab and newline; they are normal in prompts.
 */
const MODEL_UNSAFE_CONTROLS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export function withoutModelUnsafeControls(text: string): string {
  return text.replace(MODEL_UNSAFE_CONTROLS, "");
}
