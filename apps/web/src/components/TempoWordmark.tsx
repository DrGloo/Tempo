import { useEffect, type CSSProperties, type SVGProps } from "react";
import { useAtomValue } from "@effect/atom-react";
import { Atom } from "effect/reactivity";
import { environmentThreadShells } from "../state/threads";
import type { ScoutColor } from "@drgloo/contracts/settings";
import {
  SCOUT_ICON_FACE_SCALE,
  scoutColors,
  scoutPath,
  type ScoutFace,
} from "@drgloo/shared/scout";
import { cn, isMacPlatform } from "../lib/utils";
import { useClientSettings, useClientSettingsHydrated } from "../hooks/useSettings";

export function ScoutIcon({
  palette,
  expression,
  ...props
}: SVGProps<SVGSVGElement> & { palette: ScoutColor; expression: ScoutFace }) {
  const { background, ink } = scoutColors[palette];
  return (
    <svg {...props} viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
      <rect width="100" height="100" rx="23" fill={background} />
      <path fill={ink} fillRule="evenodd" d={scoutPath(expression)} />
    </svg>
  );
}

const idle = Atom.make(null);
export function useScoutFace() {
  const automatic = useClientSettings((s) => s.scoutAuto);
  const selected = useClientSettings((s) => s.scoutExpression);
  const reaction = useAtomValue(automatic ? environmentThreadShells.scoutActivityAtom : idle);
  return reaction ?? selected;
}

export function TempoWordmark(props: SVGProps<SVGSVGElement>) {
  const palette = useClientSettings((s) => s.scoutColor);
  const expression = useScoutFace();
  return <ScoutIcon {...props} palette={palette} expression={expression} />;
}

// Has no tile, so glass, wallpapers, and theme colors show through behind the face.
export function TempoSidebarMark({
  onBackdrop = false,
  className,
  ...props
}: SVGProps<SVGSVGElement> & { onBackdrop?: boolean }) {
  const palette = useClientSettings((s) => s.scoutColor);
  const expression = useScoutFace();
  const { background, ink } = scoutColors[palette];
  const [light, dark] = palette === "midnight" ? [ink, background] : [background, ink];
  return (
    <svg
      {...props}
      viewBox="6 6 88 88"
      xmlns="http://www.w3.org/2000/svg"
      className={cn(
        onBackdrop ? "text-(--scout-light)" : "text-(--scout-dark) dark:text-(--scout-light)",
        className,
      )}
      style={{ "--scout-light": light, "--scout-dark": dark } as CSSProperties}
    >
      <path fill="currentColor" fillRule="evenodd" d={scoutPath(expression)} />
    </svg>
  );
}

// Apple's continuous corner, so drawn icons share the packaged icon's silhouette.
function iconBodyPath(size: number) {
  const r = size * 0.225;
  const corner = [
    [1.528665, 0],
    [1.08849, 0],
    [0.86841, 0],
    [0.63149, 0.07491],
    [0.37282, 0.16906],
    [0.16906, 0.37282],
    [0.07491, 0.63149],
    [0, 0.86841],
    [0, 1.08849],
    [0, 1.528665],
  ].map(([x = 0, y = 0]) => [size - x * r, y * r] as const);
  const sides = [0, 1, 2, 3].map((turns) => {
    const points = corner.map(([x, y]) => {
      let point = [x, y] as const;
      for (let turn = 0; turn < turns; turn++) point = [size - point[1], point[0]];
      return point.join(" ");
    });
    return `${points[0]}C${points.slice(1).join(" ")}`;
  });
  return new Path2D(`M${sides.join("L")}Z`);
}

async function desktopScoutPng(palette: ScoutColor, expression: ScoutFace) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 512;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas unavailable");
  const { background, ink } = scoutColors[palette];
  // The macOS Dock expects the 824/1024 safe area used by the packaged icon.
  const isMac = isMacPlatform(navigator.platform);
  const inset = isMac ? 50 : 0;
  const size = 512 - 2 * inset;
  context.translate(inset, inset);
  const body = iconBodyPath(size);

  // The shadow and edge light reproduce Icon Composer's finish on the packaged icon.
  context.save();
  if (isMac) {
    context.shadowColor = "rgb(0 0 0 / 25%)";
    context.shadowBlur = 16;
    context.shadowOffsetY = 4;
  }
  context.fillStyle = background;
  context.fill(body);
  context.restore();

  context.save();
  context.clip(body);
  const light = context.createLinearGradient(0, 0, size, size);
  light.addColorStop(0, "rgb(255 255 255 / 95%)");
  light.addColorStop(0.25, "rgb(255 255 255 / 60%)");
  light.addColorStop(0.5, "rgb(255 255 255 / 6%)");
  light.addColorStop(0.75, "rgb(255 255 255 / 36%)");
  light.addColorStop(1, "rgb(255 255 255 / 58%)");
  // Overlay tints the light on dark palettes; plain white reads as a grey rim there.
  context.globalCompositeOperation = "overlay";
  context.strokeStyle = light;
  context.lineWidth = 8;
  context.filter = "blur(3px)";
  context.stroke(body);
  context.restore();

  const scale = (size / 100) * SCOUT_ICON_FACE_SCALE;
  context.translate(size / 2, size / 2);
  context.scale(scale, scale);
  context.translate(-50, -50);
  context.fillStyle = ink;
  const face = new Path2D(scoutPath(expression));
  // oxlint-disable-next-line unicorn/no-array-fill-with-reference-type -- Canvas fill accepts a Path2D.
  context.fill(face, "evenodd");
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((value) => (value ? resolve(value) : reject(new Error("PNG unavailable")))),
  );
  return new Uint8Array(await blob.arrayBuffer());
}

export function ScoutFavicon() {
  const palette = useClientSettings((s) => s.scoutColor);
  const expression = useScoutFace();
  const hydrated = useClientSettingsHydrated();
  const original = palette === "mint" && expression === "classic";
  // oxlint-disable-next-line tempo/no-unreasoned-state-sync -- synchronize the native window or Dock after preferences load and on every change.
  useEffect(() => {
    const setIcon = window.desktopBridge?.setScoutIcon;
    if (!hydrated || !setIcon) return;
    let cancelled = false;
    const update = async () => {
      const png = original ? null : await desktopScoutPng(palette, expression);
      if (!cancelled) await setIcon(png);
    };
    void update().catch((error) => console.warn("Could not update Scout icon", error));
    return () => {
      cancelled = true;
    };
  }, [hydrated, original, palette, expression]);
  if (original) return null;
  const { background, ink } = scoutColors[palette];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="23" fill="${background}"/><path fill="${ink}" fill-rule="evenodd" d="${scoutPath(expression)}"/></svg>`;
  return (
    <link
      rel="icon"
      type="image/svg+xml"
      sizes="any"
      href={`data:image/svg+xml,${encodeURIComponent(svg)}`}
    />
  );
}
