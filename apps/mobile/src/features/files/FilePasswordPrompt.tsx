import { useGT } from "gt-react-native";
import { useState } from "react";
import { View } from "react-native";

import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { SecretTextInput } from "../../components/ui/SecretTextInput";

export function FilePasswordPrompt(props: {
  readonly incorrect: boolean;
  readonly onSubmit: (password: string) => void;
}) {
  const gt = useGT();
  const [password, setPassword] = useState("");
  const submit = (value: string) => {
    if (value.length === 0) return;
    setPassword("");
    props.onSubmit(value);
  };
  return (
    <View className="flex-1 items-center justify-center gap-3 px-6">
      <Text
        accessibilityRole={props.incorrect ? "alert" : undefined}
        className="text-center text-sm text-foreground"
      >
        {props.incorrect
          ? gt("Incorrect password. Try again.")
          : gt("This file requires a password.")}
      </Text>
      <View className="w-full max-w-xs gap-3">
        <SecretTextInput
          accessibilityLabel={gt("File password")}
          placeholder={gt("File password")}
          value={password}
          onChangeText={setPassword}
          onSubmitEditing={submit}
          editable
        />
        <Button
          label={gt("Unlock")}
          tone="primary"
          fullWidth
          disabled={password.length === 0}
          onPress={() => submit(password)}
        />
      </View>
    </View>
  );
}
