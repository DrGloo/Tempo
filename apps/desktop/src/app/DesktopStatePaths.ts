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
  return Option.getOrElse(normalizeConfiguredBaseDir(input.tempoHome), () =>
    input.joinPath(input.homeDirectory, ".tempo"),
  );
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
