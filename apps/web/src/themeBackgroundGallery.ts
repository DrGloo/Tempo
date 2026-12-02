import {
  THEME_BACKGROUND_LOOP_META,
  type ThemeBackgroundLoopMeta,
} from "@drgloo/theme-background-loops";

import auroraFile from "@drgloo/theme-background-loops/assets/aurora.mp4";
import auroraPoster from "@drgloo/theme-background-loops/assets/aurora.poster.png";
import duneFile from "@drgloo/theme-background-loops/assets/dune.mp4";
import dunePoster from "@drgloo/theme-background-loops/assets/dune.poster.png";
import mistFile from "@drgloo/theme-background-loops/assets/mist.mp4";
import mistPoster from "@drgloo/theme-background-loops/assets/mist.poster.png";
import pulseFile from "@drgloo/theme-background-loops/assets/pulse.mp4";
import pulsePoster from "@drgloo/theme-background-loops/assets/pulse.poster.png";

export type ThemeBackgroundLoop = ThemeBackgroundLoopMeta & {
  readonly fileUrl: string;
  readonly posterUrl: string;
};

const ASSET_URLS: Record<string, { readonly fileUrl: string; readonly posterUrl: string }> = {
  aurora: { fileUrl: auroraFile, posterUrl: auroraPoster },
  mist: { fileUrl: mistFile, posterUrl: mistPoster },
  pulse: { fileUrl: pulseFile, posterUrl: pulsePoster },
  dune: { fileUrl: duneFile, posterUrl: dunePoster },
};

export const THEME_BACKGROUND_LOOPS: ReadonlyArray<ThemeBackgroundLoop> =
  THEME_BACKGROUND_LOOP_META.map((meta) => {
    const assets = ASSET_URLS[meta.id];
    if (assets === undefined) {
      throw new Error(`Missing gallery assets for ${meta.id}`);
    }
    return { ...meta, ...assets };
  });

/** Fetches a bundled gallery loop as a File for the existing draft/upload paths. */
export async function themeBackgroundLoopAsFile(loop: ThemeBackgroundLoop): Promise<File> {
  const response = await fetch(loop.fileUrl);
  if (!response.ok) {
    throw new Error(`Failed to load gallery loop ${loop.id}: ${response.status}`);
  }
  const blob = await response.blob();
  return new File([blob], loop.fileName, { type: loop.mimeType });
}
