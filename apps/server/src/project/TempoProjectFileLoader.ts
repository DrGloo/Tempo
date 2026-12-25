import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import { TEMPO_PROJECT_FILE_NAME, type TempoProjectFile } from "@drgloo/contracts/tempoProjectFile";
import { TempoProjectFileFromJson } from "@drgloo/shared/tempoProjectFile";

const decodeTempoProjectFileJson = Schema.decodeEffect(TempoProjectFileFromJson);

export class TempoProjectFileLoadError extends Schema.TaggedError<TempoProjectFileLoadError>()(
  "TempoProjectFileLoadError",
  {
    operation: Schema.Literals(["read", "decode"]),
    workspaceRoot: Schema.String,
    filePath: Schema.String,
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return `Failed to ${this.operation} ${TEMPO_PROJECT_FILE_NAME} at ${this.filePath}.`;
  }
}

export class TempoProjectFileLoader extends Context.Service<
  TempoProjectFileLoader,
  {
    /** Never fails; missing/unreadable/invalid files return none, with warnings for invalid files. */
    readonly load: (workspaceRoot: string) => Effect.Effect<Option.Option<TempoProjectFile>>;
  }
>()("@drgloo/tempo/project/TempoProjectFileLoader") {}

const logTempoProjectFileLoadError = (error: TempoProjectFileLoadError) =>
  Effect.logWarning(error).pipe(
    Effect.annotateLogs({
      operation: error.operation,
      workspaceRoot: error.workspaceRoot,
      filePath: error.filePath,
      errorTag: error._tag,
    }),
  );

/** @public */
export const make = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  const load: TempoProjectFileLoader["Service"]["load"] = Effect.fn("TempoProjectFileLoader.load")(
    function* (workspaceRoot) {
      const filePath = path.join(workspaceRoot, TEMPO_PROJECT_FILE_NAME);
      const raw = yield* fileSystem.readFileString(filePath).pipe(
        Effect.asSome,
        Effect.catchTags({
          PlatformError: (error) =>
            error.reason._tag === "NotFound"
              ? Effect.succeed(Option.none<string>())
              : logTempoProjectFileLoadError(
                  new TempoProjectFileLoadError({
                    operation: "read",
                    workspaceRoot,
                    filePath,
                    cause: error,
                  }),
                ).pipe(Effect.as(Option.none<string>())),
        }),
      );
      if (Option.isNone(raw)) {
        return Option.none<TempoProjectFile>();
      }
      return yield* decodeTempoProjectFileJson(raw.value).pipe(
        Effect.asSome,
        Effect.catchTags({
          SchemaError: (error) =>
            logTempoProjectFileLoadError(
              new TempoProjectFileLoadError({
                operation: "decode",
                workspaceRoot,
                filePath,
                cause: error,
              }),
            ).pipe(Effect.as(Option.none<TempoProjectFile>())),
        }),
      );
    },
  );

  return TempoProjectFileLoader.of({ load });
});

export const layer = Layer.effect(TempoProjectFileLoader, make);
