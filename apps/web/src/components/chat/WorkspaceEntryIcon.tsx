import type { EnvironmentId } from "@drgloo/contracts/baseSchemas";
import { useMessages } from "~/i18n/messages";
import { formatAttachmentSize } from "@drgloo/client-runtime/state/attachments";
import { useFormattingLocale } from "~/i18n/I18nProvider";

import { useFileMetadata } from "../../hooks/useFileMetadata";
import { TooltipPath } from "../ui/tooltip";
import { PierreEntryIcon } from "./PierreEntryIcon";

export function WorkspaceEntryIcon(props: {
  path: string;
  environmentId?: EnvironmentId | null | undefined;
  cwd?: string | undefined;
  theme: "light" | "dark";
}) {
  const metadata = useFileMetadata(props.environmentId, props.path, props.cwd);
  return (
    <PierreEntryIcon
      pathValue={props.path}
      kind={metadata?.kind === "directory" ? "directory" : "file"}
      mimeType={metadata?.mimeType}
      theme={props.theme}
    />
  );
}

export function WorkspaceEntryTooltip(props: {
  path: string;
  label?: string;
  environmentId?: EnvironmentId | null | undefined;
  cwd?: string | undefined;
}) {
  const metadata = useFileMetadata(props.environmentId, props.path, props.cwd);
  const messages = useMessages();
  const locale = useFormattingLocale();
  return (
    <>
      <TooltipPath>{props.label ?? props.path}</TooltipPath>
      {metadata?.byteLength === undefined
        ? null
        : ` · ${formatAttachmentSize(metadata.byteLength, messages, locale)}`}
    </>
  );
}
