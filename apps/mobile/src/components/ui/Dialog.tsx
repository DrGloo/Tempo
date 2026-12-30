import { msg } from "gt-react-native";
import { m } from "../../i18n/messages";
import { Alert, type AlertButton } from "react-native";

import type { ConfirmDialogRequest, TextInputDialogRequest } from "./Dialog.types";
import { setPromptOpen } from "./openPrompt";

export type { ConfirmDialogRequest, TextInputDialogRequest } from "./Dialog.types";

export function alert(...args: Parameters<typeof Alert.alert>): void {
  Alert.alert(...args);
}

export async function choose(title: string, choices: readonly AlertButton[]): Promise<void> {
  Alert.alert(title, undefined, [...choices, { text: m(msg("Cancel")), style: "cancel" }]);
}

export async function confirm(request: ConfirmDialogRequest): Promise<void> {
  Alert.alert(request.title, request.message, [
    { text: request.cancelText ?? m(msg("Cancel")), style: "cancel", onPress: request.onCancel },
    {
      text: request.confirmText,
      style: request.destructive ? "destructive" : "default",
      onPress: request.onConfirm,
    },
  ]);
}

export async function prompt(request: TextInputDialogRequest): Promise<void> {
  setPromptOpen(true);
  Alert.prompt(
    request.title,
    request.message,
    [
      {
        text: request.cancelText ?? m(msg("Cancel")),
        style: "cancel",
        onPress: () => {
          setPromptOpen(false);
          request.onCancel?.();
        },
      },
      {
        text: request.confirmText,
        onPress: (value) => {
          setPromptOpen(false);
          request.onConfirm(value ?? "");
        },
      },
    ],
    "plain-text",
    request.initialValue,
  );
}

export function Host() {
  return null;
}
