export type ThemeBackgroundLoopMeta = {
  readonly id: string;
  /** English display name; translate at the call site. */
  readonly name: string;
  readonly fileName: string;
  readonly posterFileName: string;
  readonly mimeType: "video/mp4";
};

/**
 * Built-in gallery loop metadata. Apps resolve `fileName` / `posterFileName` from
 * `@drgloo/theme-background-loops/assets/*` for their bundler.
 */
export const THEME_BACKGROUND_LOOP_META: ReadonlyArray<ThemeBackgroundLoopMeta> = [
  {
    id: "aurora",
    name: "Aurora",
    fileName: "aurora.mp4",
    posterFileName: "aurora.poster.png",
    mimeType: "video/mp4",
  },
  {
    id: "mist",
    name: "Mist",
    fileName: "mist.mp4",
    posterFileName: "mist.poster.png",
    mimeType: "video/mp4",
  },
  {
    id: "pulse",
    name: "Pulse",
    fileName: "pulse.mp4",
    posterFileName: "pulse.poster.png",
    mimeType: "video/mp4",
  },
  {
    id: "dune",
    name: "Dune",
    fileName: "dune.mp4",
    posterFileName: "dune.poster.png",
    mimeType: "video/mp4",
  },
];

export function themeBackgroundLoopMetaById(id: string): ThemeBackgroundLoopMeta | undefined {
  return THEME_BACKGROUND_LOOP_META.find((loop) => loop.id === id);
}
