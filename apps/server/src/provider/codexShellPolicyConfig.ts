// A targeted reader for one table of Codex's config.toml; the server has no TOML parser.
// It errs toward reporting a name as set, which only makes Tempo leave shells alone.

const SHELL_SET_PATH = ["shell_environment_policy", "set"];
const KEY_SEGMENT = String.raw`(?:"[^"]*"|'[^']*'|[A-Za-z0-9_-]+)`;
const KEY_PATH = String.raw`${KEY_SEGMENT}(?:\s*\.\s*${KEY_SEGMENT})*`;
const TABLE_HEADER = new RegExp(String.raw`^\[\[?\s*(${KEY_PATH})\s*\]\]?$`);
const KEY_VALUE = new RegExp(String.raw`^(${KEY_PATH})\s*=\s*(.*)$`);
const INLINE_KEY = new RegExp(String.raw`(?:^|[{,])\s*(${KEY_PATH})\s*=`, "g");
const SEGMENT = new RegExp(KEY_SEGMENT, "g");

function keySegments(keyPath: string): ReadonlyArray<string> {
  return (keyPath.match(SEGMENT) ?? []).map((segment) =>
    segment.startsWith('"') || segment.startsWith("'") ? segment.slice(1, -1) : segment,
  );
}

function withoutComment(line: string): string {
  let quote: string | undefined;
  for (let index = 0; index < line.length; index++) {
    const character = line[index];
    if (quote !== undefined) {
      if (character === "\\" && quote === '"') index++;
      else if (character === quote) quote = undefined;
    } else if (character === '"' || character === "'") {
      quote = character;
    } else if (character === "#") {
      return line.slice(0, index);
    }
  }
  return line;
}

const startsWith = (path: ReadonlyArray<string>, prefix: ReadonlyArray<string>) =>
  prefix.every((segment, index) => path[index] === segment);

// A profile may be the one Codex runs with, so its shell settings count too.
const withoutProfile = (path: ReadonlyArray<string>) =>
  path[0] === "profiles" && path.length > 2 ? path.slice(2) : path;

function inlineTableKeyNames(value: string): ReadonlyArray<string> {
  return [...value.matchAll(INLINE_KEY)].flatMap((match) => keySegments(match[1] ?? "").slice(-1));
}

/** Names that `shell_environment_policy.set` in a Codex config.toml assigns. */
export function codexShellSetVariableNames(configToml: string): ReadonlySet<string> {
  const names = new Set<string>();
  let table: ReadonlyArray<string> = [];
  for (const rawLine of configToml.split(/\r?\n/)) {
    const line = withoutComment(rawLine).trim();
    if (line === "") continue;
    const header = TABLE_HEADER.exec(line);
    if (header !== null) {
      table = keySegments(header[1] ?? "");
      continue;
    }
    const assignment = KEY_VALUE.exec(line);
    if (assignment === null) continue;
    const path = withoutProfile([...table, ...keySegments(assignment[1] ?? "")]);
    const value = (assignment[2] ?? "").trim();
    if (path.length > SHELL_SET_PATH.length && startsWith(path, SHELL_SET_PATH)) {
      names.add(path[SHELL_SET_PATH.length]!);
    } else if (startsWith(SHELL_SET_PATH, path) && value.startsWith("{")) {
      for (const name of inlineTableKeyNames(value)) names.add(name);
    }
  }
  return names;
}
