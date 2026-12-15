import { useAtomValue } from "@effect/atom-react";
import { Atom } from "effect/reactivity";
import { environmentThreadShells } from "../state/threads";
import type { ScoutColor } from "@drgloo/contracts/settings";
import { scoutColors, scoutPath, type ScoutFace } from "@drgloo/shared/scout";
import Svg, { Path, Rect } from "react-native-svg";
import { scoutAutoAtom, scoutColorAtom, scoutExpressionAtom } from "../state/preferences";

export function ScoutIcon({
  height,
  palette,
  expression,
}: {
  height: number;
  palette: ScoutColor;
  expression: ScoutFace;
}) {
  const { background, ink } = scoutColors[palette];
  return (
    <Svg height={height} width={height} viewBox="0 0 100 100" accessible={false}>
      <Rect width={100} height={100} rx={23} fill={background} />
      <Path fillRule="evenodd" fill={ink} d={scoutPath(expression)} />
    </Svg>
  );
}

const scoutFaceAtom = Atom.make(
  (get) =>
    (get(scoutAutoAtom) ? get(environmentThreadShells.scoutActivityAtom) : null) ??
    get(scoutExpressionAtom),
);
export function TempoWordmark({ height }: { height: number }) {
  const palette = useAtomValue(scoutColorAtom);
  const expression = useAtomValue(scoutFaceAtom);
  return <ScoutIcon height={height} palette={palette} expression={expression} />;
}
