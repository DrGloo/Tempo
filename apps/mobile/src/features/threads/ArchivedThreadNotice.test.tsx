import type { EnvironmentThreadShell } from "@drgloo/client-runtime/state/shell";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";

const harness = vi.hoisted(() => ({ unarchived: [] as unknown[] }));

type Children = { children?: ReactNode };

vi.mock("react-native", () => ({
  View: ({ children }: Children) => <div>{children}</div>,
}));
vi.mock("../../components/ui/Notice", () => ({
  Notice: (props: { message: string }) => <p>{props.message}</p>,
}));
vi.mock("../../components/ui/Button", () => ({
  Button: (props: { label: string; onPress: () => void }) => (
    <button type="button" onClick={props.onPress}>
      {props.label}
    </button>
  ),
}));
vi.mock("../home/useThreadListActions", () => ({
  useArchivedThreadListActions: () => ({
    unarchiveThread: (thread: unknown) => harness.unarchived.push(thread),
  }),
}));

import { ArchivedThreadNotice, archivedThreadSendBlockReason } from "./ArchivedThreadNotice";

const thread = (archivedAt: string | null) =>
  ({ id: "thread-1", archivedAt }) as unknown as EnvironmentThreadShell;

function mount(element: ReactNode) {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement("div");
  const root = createRoot(container);
  act(() => root.render(element));
  return {
    container,
    [Symbol.dispose]: () => act(() => root.unmount()),
  };
}

it("names an archived thread and unarchives it", () => {
  harness.unarchived = [];
  const archived = thread("2026-01-01T00:00:00.000Z");
  using screen = mount(<ArchivedThreadNotice thread={archived} canOperateThread />);

  expect(screen.container.textContent).toContain("This thread is archived");
  act(() => screen.container.querySelector("button")!.click());
  expect(harness.unarchived).toEqual([archived]);
});

it("explains without an Unarchive button on a connection that cannot change threads", () => {
  using screen = mount(
    <ArchivedThreadNotice thread={thread("2026-01-01T00:00:00.000Z")} canOperateThread={false} />,
  );
  expect(screen.container.textContent).toContain("This thread is archived");
  expect(screen.container.querySelector("button")).toBeNull();
});

it("blocks sending only while the thread is archived", () => {
  expect(archivedThreadSendBlockReason(thread(null))).toBeNull();
  expect(archivedThreadSendBlockReason(thread("2026-01-01T00:00:00.000Z"))).toBe(
    "Unarchive this thread to send messages",
  );
  using screen = mount(<ArchivedThreadNotice thread={thread(null)} canOperateThread />);
  expect(screen.container.textContent).toBe("");
});
