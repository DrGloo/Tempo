import * as Clock from "effect/Clock";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schedule from "effect/Schedule";

import * as ServerConfig from "../config.ts";
import { forkParked } from "../serverActivation.ts";
import { DPOP_REPLAY_MARKER_PREFIX } from "./dpop.ts";

const REPLAY_MARKER_PREFIXES = [DPOP_REPLAY_MARKER_PREFIX];
/** Tempo Connect left links, keys, tokens, and replay markers under this prefix; nothing reads them. */
const LEGACY_CLOUD_SECRET_PREFIX = "cloud-";

/**
 * A marker only matters while its proof can pass the time check (about 10 minutes
 * for DPoP). After that, the time check rejects a replay by itself.
 */
export const REPLAY_MARKER_MAX_AGE = Duration.days(1);

/** Prunes only <marker prefix>*.bin, excluding other secrets and temporary files. */
export const pruneExpiredReplayMarkers = Effect.fn("replayMarkers.pruneExpired")(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const { secretsDir } = yield* ServerConfig.ServerConfig;
  const cutoff = (yield* Clock.currentTimeMillis) - Duration.toMillis(REPLAY_MARKER_MAX_AGE);
  const markers = (yield* fileSystem.readDirectory(secretsDir)).filter(
    (name) =>
      name.endsWith(".bin") && REPLAY_MARKER_PREFIXES.some((prefix) => name.startsWith(prefix)),
  );
  const [removed, failures] = yield* Effect.partition(markers, (name) => {
    const markerPath = path.join(secretsDir, name);
    return fileSystem.stat(markerPath).pipe(
      Effect.flatMap((info) =>
        Option.exists(info.mtime, (mtime) => mtime.getTime() < cutoff)
          ? fileSystem.remove(markerPath).pipe(Effect.as(true))
          : Effect.succeed(false),
      ),
      Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed(false)),
    );
  });
  yield* Effect.annotateCurrentSpan({
    "replay_markers.matched": markers.length,
    "replay_markers.removed": removed.filter(Boolean).length,
    "replay_markers.failed": failures.length,
  });
  if (failures.length > 0) {
    yield* Effect.logWarning("Failed to prune some replay markers", {
      failed: failures.length,
      cause: failures[0],
    });
  }
});

/** Removes every secret Tempo Connect stored, whatever its age. */
export const removeLegacyCloudSecrets = Effect.fn("replayMarkers.removeLegacyCloudSecrets")(
  function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const { secretsDir } = yield* ServerConfig.ServerConfig;
    const stale = (yield* fileSystem.readDirectory(secretsDir)).filter((name) =>
      name.startsWith(LEGACY_CLOUD_SECRET_PREFIX),
    );
    yield* Effect.forEach(
      stale,
      (name) => fileSystem.remove(path.join(secretsDir, name), { force: true }),
      { discard: true },
    );
    if (stale.length > 0) {
      yield* Effect.logInfo("Removed stored Tempo Connect secrets", { count: stale.length });
    }
  },
);

export const layer = Layer.effectDiscard(
  forkParked(
    removeLegacyCloudSecrets().pipe(
      Effect.catch((cause) =>
        Effect.logWarning("Failed to remove stored Tempo Connect secrets", { cause }),
      ),
      Effect.andThen(
        pruneExpiredReplayMarkers().pipe(
          Effect.catch((cause) =>
            Effect.logWarning("Failed to prune expired replay markers", { cause }),
          ),
          Effect.repeat(Schedule.spaced(Duration.hours(1))),
        ),
      ),
    ),
  ),
);
