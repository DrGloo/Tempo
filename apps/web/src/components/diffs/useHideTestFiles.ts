import * as Schema from "effect/Schema";

import { useLocalStorage } from "~/hooks/useLocalStorage";

const HIDE_TEST_FILES_STORAGE_KEY = "tempo.diffHideTestFiles";

export function useHideTestFiles() {
  return useLocalStorage(HIDE_TEST_FILES_STORAGE_KEY, false, Schema.Boolean);
}
