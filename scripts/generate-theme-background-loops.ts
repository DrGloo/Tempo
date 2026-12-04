#!/usr/bin/env node

/**
 * Renders seamless abstract H.264 MP4 loops (1920×1080, 30 fps, ~8–12 s, ~1 MB)
 * plus a PNG poster per loop for the built-in background gallery.
 *
 * Requires `ffmpeg` on PATH. Output defaults to `packages/theme-background-loops/assets`.
 */

import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { Command, Flag } from "effect/cli";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

export class FfmpegExitError extends Schema.TaggedError<FfmpegExitError>()("FfmpegExitError", {
  exitCode: Schema.Number,
  detail: Schema.String,
}) {
  override get message(): string {
    return `ffmpeg exited with ${this.exitCode}: ${this.detail}`;
  }
}

export type LoopCandidate = {
  readonly id: string;
  readonly label: string;
  /** ffmpeg lavfi source that produces a seamless abstract loop. */
  readonly filter: string;
  readonly seconds: number;
};

/**
 * Six first-party candidates; the maintainer keeps at least four after review.
 * Filters render at 480×270 then scale to 1920×1080 so geq stays fast (~1 MB/loop).
 */
export const LOOP_CANDIDATES: ReadonlyArray<LoopCandidate> = [
  {
    id: "aurora",
    label: "Aurora",
    seconds: 10,
    filter:
      "nullsrc=s=480x270:r=30,format=gbrp,geq=r='90+80*sin(2*PI*(X/480+T/10))':g='110+70*sin(2*PI*(Y/270+T/10+0.33))':b='160+70*sin(2*PI*((X+Y)/800+T/10+0.66))',scale=1920:1080:flags=bicubic,format=yuv420p",
  },
  {
    id: "tide",
    label: "Tide",
    seconds: 12,
    filter:
      "nullsrc=s=480x270:r=30,format=gbrp,geq=r='30+35*sin(2*PI*(Y/270*2+T/12))':g='70+45*sin(2*PI*(Y/270*2+T/12+0.25))':b='130+55*sin(2*PI*(Y/270*2+T/12+0.5))',scale=1920:1080:flags=bicubic,format=yuv420p",
  },
  {
    id: "ember",
    label: "Ember",
    seconds: 10,
    filter:
      "nullsrc=s=480x270:r=30,format=gbrp,geq=r='170+50*sin(2*PI*(hypot(X-240,Y-135)/220+T/10))':g='55+35*sin(2*PI*(hypot(X-240,Y-135)/220+T/10+0.2))':b='25+20*sin(2*PI*(hypot(X-240,Y-135)/220+T/10+0.4))',scale=1920:1080:flags=bicubic,format=yuv420p",
  },
  {
    id: "mist",
    label: "Mist",
    seconds: 10,
    filter:
      "nullsrc=s=480x270:r=30,format=gbrp,geq=r='155+30*sin(2*PI*(X/150+T/10))+20*sin(2*PI*(Y/100-T/10))':g='165+25*sin(2*PI*(X/175+T/10))':b='185+20*sin(2*PI*(Y/125+T/10))',scale=1920:1080:flags=bicubic,format=yuv420p",
  },
  {
    id: "pulse",
    label: "Pulse",
    seconds: 8,
    filter:
      "nullsrc=s=480x270:r=30,format=gbrp,geq=r='15+20*sin(2*PI*T/8)':g='35+75*sin(2*PI*(hypot(X-240,Y-135)/175-T/8))':b='110+75*sin(2*PI*(hypot(X-240,Y-135)/175-T/8+0.5))',scale=1920:1080:flags=bicubic,format=yuv420p",
  },
  {
    id: "dune",
    label: "Dune",
    seconds: 12,
    filter:
      "nullsrc=s=480x270:r=30,format=gbrp,geq=r='190+30*sin(2*PI*(X/100+T/12))':g='130+40*sin(2*PI*(X/100+T/12+0.15))':b='60+30*sin(2*PI*(X/125+T/12+0.3))',scale=1920:1080:flags=bicubic,format=yuv420p",
  },
];

const runFfmpeg = Effect.fn("generateThemeBackgroundLoops.ffmpeg")(function* (
  args: ReadonlyArray<string>,
) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  yield* Effect.scoped(
    Effect.gen(function* () {
      const handle = yield* spawner.spawn(
        ChildProcess.make("ffmpeg", ["-hide_banner", "-loglevel", "error", ...args]),
      );
      const [, stderr, code] = yield* Effect.all(
        [
          Stream.runDrain(handle.stdout),
          handle.stderr.pipe(
            Stream.decodeText(),
            Stream.runFold(
              () => "",
              (acc, chunk) => acc + chunk,
            ),
          ),
          handle.exitCode.pipe(Effect.map(Number)),
        ],
        { concurrency: "unbounded" },
      );
      if (code !== 0) {
        return yield* new FfmpegExitError({
          exitCode: code,
          detail: stderr.trim() || args.join(" "),
        });
      }
    }),
  );
});

export const renderLoopCandidate = Effect.fn("generateThemeBackgroundLoops.render")(function* (
  candidate: LoopCandidate,
  outputDir: string,
) {
  const path = yield* Path.Path;
  const fs = yield* FileSystem.FileSystem;
  yield* fs.makeDirectory(outputDir, { recursive: true });
  const mp4Path = path.join(outputDir, `${candidate.id}.mp4`);
  const posterPath = path.join(outputDir, `${candidate.id}.poster.png`);
  yield* runFfmpeg([
    "-y",
    "-f",
    "lavfi",
    "-i",
    candidate.filter,
    "-t",
    String(candidate.seconds),
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-profile:v",
    "main",
    "-level",
    "4.0",
    "-crf",
    "28",
    "-movflags",
    "+faststart",
    "-an",
    mp4Path,
  ]);
  yield* runFfmpeg(["-y", "-ss", "0", "-i", mp4Path, "-frames:v", "1", posterPath]);
  return { id: candidate.id, mp4Path, posterPath } as const;
});

export const renderAllLoopCandidates = Effect.fn("generateThemeBackgroundLoops.renderAll")(
  function* (outputDir: string) {
    const results = [];
    for (const candidate of LOOP_CANDIDATES) {
      yield* Console.log(`Rendering ${candidate.id} (${candidate.label})…`);
      results.push(yield* renderLoopCandidate(candidate, outputDir));
    }
    return results;
  },
);

const command = Command.make("generate-theme-background-loops", {
  out: Flag.String("out").pipe(
    Flag.withDescription("Directory for mp4 and poster outputs"),
    Flag.withDefault("packages/theme-background-loops/candidates"),
  ),
}).pipe(
  Command.withDescription("Render candidate theme background video loops"),
  Command.withHandler(({ out }) =>
    Effect.gen(function* () {
      const path = yield* Path.Path;
      const outputDir = path.resolve(out);
      const results = yield* renderAllLoopCandidates(outputDir);
      yield* Console.log(`Wrote ${results.length} loops to ${outputDir}`);
      for (const result of results) {
        yield* Console.log(`  ${result.id}: ${result.mp4Path}`);
      }
    }),
  ),
);

if (import.meta.main) {
  Command.run(command, { version: "0.0.0" }).pipe(
    Effect.provide(NodeServices.layer),
    NodeRuntime.runMain,
  );
}
