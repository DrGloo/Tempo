import { useEffect, type SVGProps } from "react";
import { useAtomValue } from "@effect/atom-react";
import { Atom } from "effect/reactivity";
import { environmentThreadShells } from "../state/threads";
import type { ScoutColor } from "@drgloo/contracts/settings";
import { scoutColors, scoutPath, type ScoutFace } from "@drgloo/shared/scout";
import { isMacPlatform } from "../lib/utils";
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

async function desktopScoutPng(palette: ScoutColor, expression: ScoutFace) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 512;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas unavailable");
  const { background, ink } = scoutColors[palette];
  // The macOS Dock expects the 824/1024 safe area used by the packaged icon.
  const inset = isMacPlatform(navigator.platform) ? 50 : 0;
  context.translate(inset, inset);
  const scale = (512 - 2 * inset) / 100;
  context.scale(scale, scale);
  context.fillStyle = background;
  context.beginPath();
  context.roundRect(0, 0, 100, 23);
  context.fill();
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
