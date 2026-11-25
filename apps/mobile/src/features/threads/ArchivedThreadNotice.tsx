import type { EnvironmentThreadShell } from "@drgloo/client-runtime/state/shell";
import { msg, useGT } from "gt-react-native";
import { View } from "react-native";

import { Button } from "../../components/ui/Button";
import { Notice } from "../../components/ui/Notice";
import { m, type MessageResolver } from "../../i18n/messages";
import { useArchivedThreadListActions } from "../home/useThreadListActions";

const ARCHIVED_SEND_BLOCK = msg("Unarchive this thread to send messages");

/** The server refuses messages to an archived thread, so the composer names the way out. */
export function archivedThreadSendBlockReason(
  thread: Pick<EnvironmentThreadShell, "archivedAt">,
  resolve: MessageResolver = m,
): string | null {
  return thread.archivedAt === null ? null : resolve(ARCHIVED_SEND_BLOCK);
}

const ignoreCompletion = () => {};

/** Without `canOperateThread` the notice only explains; the connection cannot change threads. */
export function ArchivedThreadNotice(props: {
  readonly thread: EnvironmentThreadShell;
  readonly canOperateThread: boolean;
}) {
  const gt = useGT();
  const { unarchiveThread } = useArchivedThreadListActions(ignoreCompletion);
  if (props.thread.archivedAt === null) return null;
  return (
    <View className="gap-2 px-4 pb-3">
      <Notice
        message={gt("This thread is archived. Unarchive it to send messages.")}
        icon="archivebox"
        floating
      />
      {props.canOperateThread ? (
        <Button
          label={gt("Unarchive", { $context: "verb, restores an archived thread" })}
          size="compact"
          onPress={() => unarchiveThread(props.thread)}
        />
      ) : null}
    </View>
  );
}
