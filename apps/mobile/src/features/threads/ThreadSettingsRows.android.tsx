import { RadioIndicator } from "../../components/ui/RadioIndicator";
import { ModelRowContent, type ModelRowProps } from "./ThreadSettingsRows.shared";

export function ModelRow(props: ModelRowProps) {
  return (
    <ModelRowContent
      {...props}
      subtitleNumberOfLines={2}
      minimumHeight={56}
      selectedClassName={props.selected ? "bg-secondary" : undefined}
      leadingSelection={<RadioIndicator selected={props.selected} />}
    />
  );
}
