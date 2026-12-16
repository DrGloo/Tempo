import { chatPetLayers } from "@drgloo/shared/chatPet";
import Svg, { G, Path } from "react-native-svg";
import { withUniwind } from "uniwind";

const ThemedSvg = withUniwind(Svg);

export function ChatPetArt({
  size,
  ...pet
}: Parameters<typeof chatPetLayers>[0] & { readonly size: number }) {
  const art = chatPetLayers(pet);
  return (
    <ThemedSvg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      // Fills the prop layer, which follows the theme.
      colorClassName="accent-foreground"
    >
      {art.body.map((layer) => (
        <Path key={layer.d} fill={layer.fill} d={layer.d} />
      ))}
      <G transform={`translate(${art.eyeShift} 0)`}>
        <Path fill={art.eyes.fill} fillRule="evenodd" d={art.eyes.d} />
      </G>
    </ThemedSvg>
  );
}
