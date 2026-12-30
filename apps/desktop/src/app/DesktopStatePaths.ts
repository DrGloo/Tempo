import * as Option from "effect/Option";

export type JoinPath = (first: string, ...segments: string[]) => string;

function normalizeConfiguredBaseDir(tempoHome: Option.Option<string>): Option.Option<string> {
  if (Option.isNone(tempoHome)) {
    return Option.none();
  }
  const trimmed = tempoHome.value.trim();
  return trimmed.length > 0 ? Option.some(trimmed) : Option.none();
}

export function resolveDesktopBaseDir(input: {
  readonly homeDirectory: string;
  readonly joinPath: JoinPath;
  readonly tempoHome: Option.Option<string>;
}): string {
  const configured = normalizeConfiguredBaseDir(input.tempoHome);
  if (Option.isNone(configured)) return input.joinPath(input.homeDirectory, ".tempo");
  const baseDir = configured.value;
  // Same rule as the server's resolveBaseDir, or the two would keep their state in different folders.
  if (baseDir === "~") return input.homeDirectory;
  if (baseDir.startsWith("~/") || baseDir.startsWith("~\\")) {
    return input.joinPath(input.homeDirectory, baseDir.slice(2));
  }
  return baseDir;
}

export function resolveDesktopStateDir(input: {
  readonly baseDir: string;
  readonly isDevelopment: boolean;
  readonly joinPath: JoinPath;
  readonly tempoHome: Option.Option<string>;
}): string {
  const useDevSubdir =
    input.isDevelopment && Option.isNone(normalizeConfiguredBaseDir(input.tempoHome));
  return input.joinPath(input.baseDir, useDevSubdir ? "dev" : "userdata");
}
