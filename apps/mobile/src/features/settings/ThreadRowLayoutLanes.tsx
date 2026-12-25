import {
  moveSidebarRowToken,
  SIDEBAR_ROW_ITEMS,
  type SidebarRowLayout,
  type SidebarRowLine,
  type SidebarRowToken,
} from "@drgloo/client-runtime/thread-row-layout";
import { useGT, useMessages } from "gt-react-native";
import { Pressable, View } from "react-native";

import { AppText as Text } from "../../components/ui/AppText";
import { Menu } from "../../components/ui/Menu";
import type { ThreadRowItemContent } from "../threads/thread-list-items";
import { threadRowItemNode } from "../threads/thread-list-items";

const LINES: ReadonlyArray<SidebarRowLine> = ["top", "middle", "bottom", "hidden"];

export function ThreadRowLayoutLanes(props: {
  readonly layout: SidebarRowLayout;
  readonly disabled: boolean;
  readonly edit: (change: (current: SidebarRowLayout) => SidebarRowLayout) => void;
  readonly sample: ThreadRowItemContent;
  readonly onDragActiveChange: (active: boolean) => void;
  readonly onChooseForm: (token: SidebarRowToken) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const lineLabel = (line: SidebarRowLine) => {
    switch (line) {
      case "top":
        return gt("Top");
      case "middle":
        return gt("Middle");
      case "bottom":
        return gt("Bottom");
      case "hidden":
        return gt("Hidden");
    }
  };
  const itemLabel = (token: SidebarRowToken) =>
    m(SIDEBAR_ROW_ITEMS.find((item) => item.id === token.id)?.label ?? SIDEBAR_ROW_ITEMS[0].label);

  return (
    <View className="gap-3 px-2 py-2">
      {LINES.map((line) => (
        <View key={line} className="gap-2">
          <Text textRole="footnote" className="font-tempo-medium text-foreground-muted">
            {lineLabel(line)}
          </Text>
          <View className="flex-row flex-wrap gap-2">
            {props.layout[line].map((token, index) => (
              <Menu
                key={token.key}
                title={itemLabel(token)}
                actions={[
                  { id: "form", title: gt("Change how it shows") },
                  { id: "left", title: gt("Move left") },
                  { id: "right", title: gt("Move right") },
                  ...LINES.filter((candidate) => candidate !== line).map((candidate) => ({
                    id: `line:${candidate}`,
                    title: lineLabel(candidate),
                  })),
                ]}
                onPressAction={({ nativeEvent }) => {
                  const action = nativeEvent.event;
                  if (action === "form") {
                    props.onChooseForm(token);
                    return;
                  }
                  props.edit((current) => {
                    if (action === "left")
                      return moveSidebarRowToken(current, token.key, line, Math.max(0, index - 1));
                    if (action === "right")
                      return moveSidebarRowToken(current, token.key, line, index + 1);
                    if (action.startsWith("line:")) {
                      const nextLine = action.slice("line:".length) as SidebarRowLine;
                      return moveSidebarRowToken(
                        current,
                        token.key,
                        nextLine,
                        current[nextLine].length,
                      );
                    }
                    return current;
                  });
                }}
              >
                <Pressable
                  disabled={props.disabled}
                  onPress={() => props.onChooseForm(token)}
                  onPressIn={() => props.onDragActiveChange(false)}
                  className="rounded-full bg-grouped-card px-3 py-2 active:opacity-60"
                >
                  {threadRowItemNode(token, props.sample, m) ?? (
                    <Text className="text-sm text-foreground">{itemLabel(token)}</Text>
                  )}
                </Pressable>
              </Menu>
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}
