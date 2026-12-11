import { lazy, Suspense, useEffect } from "react";

import { finishCustomSnooze, useCustomSnoozeRequest } from "./customSnoozeDialogStore";

const LazyCustomSnoozeDialog = lazy(() =>
  import("./CustomSnoozeDialog").then((module) => ({ default: module.CustomSnoozeDialog })),
);
const LazyUseInAnotherAppDialogHost = lazy(() =>
  import("./mcp/UseInAnotherAppDialog").then((module) => ({
    default: module.UseInAnotherAppDialogHost,
  })),
);

export function CustomSnoozeDialogHost() {
  const request = useCustomSnoozeRequest((state) => state.request);
  // oxlint-disable-next-line tempo/no-unreasoned-state-sync -- resolves any pending snooze request promise with null when the dialog host unmounts
  useEffect(() => () => finishCustomSnooze(null), []);
  if (!request) return null;
  return (
    <Suspense fallback={null}>
      <LazyCustomSnoozeDialog />
    </Suspense>
  );
}

/** Hosted once at the root, so Cmd-K and Settings can open it from anywhere. */
export function UseInAnotherAppDialogHost() {
  return (
    <Suspense fallback={null}>
      <LazyUseInAnotherAppDialogHost />
    </Suspense>
  );
}
