import type { ColorValue } from "react-native";
import Svg, { Path } from "react-native-svg";
import { withUniwind } from "uniwind";

const ThemedPath = withUniwind(Path);

export function TempoWordmark(props: {
  readonly height: number;
  readonly color?: ColorValue;
  readonly colorClassName?: string;
}) {
  const aspectRatio = 94.3941 / 56.96;
  return (
    <Svg
      accessibilityLabel="Tempo"
      height={props.height}
      width={props.height * aspectRatio}
      viewBox="22 37 84 56"
    >
      <ThemedPath
        d="M22 37H106V51H22Z M58 51H76L58 93H40Z M87 86A7 7 0 1 1 73 86A7 7 0 1 1 87 86Z"
        color={props.color}
        colorClassName={props.colorClassName}
        fill="currentColor"
      />
    </Svg>
  );
}
