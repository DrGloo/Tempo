import { type MessageResolver } from "../../../i18n/messages";
import { squashAtomCommandFailure } from "@drgloo/client-runtime/state/runtime";
import { msg } from "gt-react-native";

export const saveFailure = (
  result: Parameters<typeof squashAtomCommandFailure>[0],
  m: MessageResolver,
) => {
  const error = squashAtomCommandFailure(result);
  return error instanceof Error ? error.message : m(msg("The settings could not be saved."));
};
