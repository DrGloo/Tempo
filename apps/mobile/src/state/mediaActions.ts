import { projectPanelPath } from "@drgloo/client-runtime/project-entry-path";
import { settlePromise, squashAtomCommandFailure } from "@drgloo/client-runtime/state/runtime";
import { errorDisplayMessage } from "@drgloo/client-runtime/errors";
import { useDeadlinePassed } from "../lib/clock";
import * as Dialog from "../components/ui/Dialog";
import type { AttachPreviewFile, MediaActionsSource } from "../lib/mediaActionsSource";
import { useNavigation } from "@react-navigation/native";
import { useMessages, msg, useGT } from "gt-react-native";

import {
  formatFilePathForClipboard,
  type MediaActionId as SharedMediaActionId,
} from "@drgloo/client-runtime/media-actions";

type MediaActionId = SharedMediaActionId | "save-image";
import {
  AuthFilesystemReadScope,
  sessionGrantsScope,
  type SessionGrantInput,
} from "@drgloo/contracts/auth";
import type { EnvironmentId } from "@drgloo/contracts/baseSchemas";
import { normalizeNativeMarkdownUrl } from "../lib/markdownLinks";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import type { VideoPlayer } from "expo-video";
import * as Haptics from "expo-haptics";
import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Platform, ToastAndroid } from "react-native";

import { useRefreshAssetUrl } from "./assets";
import { appAtomRegistry } from "./atom-registry";
import { useEnvironmentQuery } from "./query";
import { environmentSession } from "./session";
import {
  downloadAndShareAttachment,
  downloadAttachmentForPreview,
  shareLocalAttachment,
} from "../lib/attachmentDownload";
import { copyVideoFrame } from "../lib/copyVideoFrame";
import { copyTextWithHaptic } from "../lib/copyTextWithHaptic";
import { loadLocalAttachmentPreview } from "../lib/localAttachmentPreview";
import { canSaveImageToLibrary, saveImageToLibrary } from "../lib/saveImageToLibrary";

function allowsHostMedia(session: SessionGrantInput | null) {
  return session === null || sessionGrantsScope(session, AuthFilesystemReadScope);
}

function canReadHostMedia(environmentId: EnvironmentId | null): boolean {
  if (environmentId === null) return true;
  const result = appAtomRegistry.get(environmentSession.sessionStateAtom(environmentId));
  return result._tag !== "Failure" && allowsHostMedia(AsyncResult.getOrElse(result, () => null));
}

export function useMediaActions(
  source: MediaActionsSource | undefined,
  onOpenFile?: () => void,
  options?: {
    readonly getSaveImageSignal?: () => AbortSignal;
    /** Lets a started save finish after the viewer closes; only its result UI stops with unmount. */
    readonly keepSavingAfterClose?: boolean;
    readonly onAttachFile?: AttachPreviewFile | undefined;
  },
) {
  const m = useMessages();
  const navigation = useNavigation();
  const gt = useGT();
  const hostEnvironmentId =
    source &&
    "resource" in source &&
    (source.resource._tag === "workspace-file" || source.resource._tag === "media-file")
      ? source.environmentId
      : null;
  const fileSession = useEnvironmentQuery(
    hostEnvironmentId === null ? null : environmentSession.sessionStateAtom(hostEnvironmentId),
  );
  const canReadMedia =
    hostEnvironmentId === null ||
    (fileSession.error === null && fileSession.data !== null && allowsHostMedia(fileSession.data));
  const refresh = useRefreshAssetUrl(
    source && "environmentId" in source ? source.environmentId : null,
    source && "resource" in source ? source.resource : null,
  );
  const controller = useRef<AbortController | null>(null);
  const [savedUntil, setSavedUntil] = useState<number | null>(null);
  const expired = useDeadlinePassed(savedUntil);
  const [videoPlayer, setVideoPlayer] = useState<VideoPlayer | null>(null);
  const [busy, setBusy] = useState<"share" | "save-image" | "copy-video-frame" | null>(null);
  // oxlint-disable-next-line tempo/no-unreasoned-state-sync -- cancels page-owned work and stops updating busy state on unmount
  useEffect(() => () => controller.current?.abort(), []);

  const run = (
    kind: NonNullable<typeof busy>,
    task: (source: MediaActionsSource, signal: AbortSignal) => Promise<void>,
  ) => {
    if (!source || controller.current || !canReadHostMedia(hostEnvironmentId)) return;
    const request = new AbortController();
    controller.current = request;
    setBusy(kind);
    const signal =
      kind === "save-image" && options?.getSaveImageSignal
        ? options.getSaveImageSignal()
        : kind === "save-image" && options?.keepSavingAfterClose
          ? new AbortController().signal
          : request.signal;
    return task(source, signal)
      .catch((error: unknown) => {
        if (!signal.aborted) {
          Dialog.alert(
            kind === "copy-video-frame"
              ? m(msg("Could not copy video frame"))
              : kind === "share"
                ? m(msg("Could not share file"))
                : m(msg("Could not save image")),
            errorDisplayMessage(error, m) ?? m(msg("Try again.")),
          );
        }
      })
      .finally(() => {
        if (controller.current === request) {
          controller.current = null;
          if (!request.signal.aborted) setBusy(null);
        }
      });
  };

  const hostUri = async (source: MediaActionsSource, signal: AbortSignal) => {
    const uri = "uri" in source ? normalizeNativeMarkdownUrl(source.uri) : await refresh();
    if (signal.aborted || !canReadHostMedia(hostEnvironmentId)) return null;
    if (uri === null) {
      throw new Error(m(msg("The file could not be loaded. Reconnect and try again.")));
    }
    return uri;
  };

  const share = () =>
    run("share", async (source, signal) => {
      if ("attachment" in source) {
        const preview = await loadLocalAttachmentPreview(source.attachment, signal);
        if (!preview) return;
        const shared = await settlePromise(() => preview.share(signal, source.sourceIdentifier));
        preview.dispose();
        if (AsyncResult.isFailure(shared)) throw squashAtomCommandFailure(shared);
        return;
      }
      const uri = await hostUri(source, signal);
      if (uri === null) return;
      const input = {
        attachment: { name: source.name, mimeType: source.mimeType },
        signal,
        sourceIdentifier: source.sourceIdentifier,
      };
      if (/^(file|content):/i.test(uri)) await shareLocalAttachment({ ...input, uri });
      else await downloadAndShareAttachment({ ...input, url: uri });
    });

  const localImageFile = async (source: MediaActionsSource, signal: AbortSignal) => {
    if ("attachment" in source) return loadLocalAttachmentPreview(source.attachment, signal);
    const uri = await hostUri(source, signal);
    if (uri === null) return null;
    if (/^(file|content):/i.test(uri)) return { uri, dispose: () => {} };
    return downloadAttachmentForPreview({
      url: uri,
      attachment: { name: source.name, mimeType: source.mimeType },
      signal,
    });
  };

  const saveImage = () =>
    run("save-image", async (source, signal) => {
      const file = await localImageFile(source, signal);
      if (!file) return;
      const saved = signal.aborted
        ? null
        : await settlePromise(() => saveImageToLibrary(file.uri, source.mimeType, source.name));
      file.dispose();
      if (saved === null) return;
      if (AsyncResult.isFailure(saved)) throw squashAtomCommandFailure(saved);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      // The menu or viewer stays as it was, so Android says where the file went.
      if (Platform.OS === "android") {
        ToastAndroid.show(
          gt("Saved to {folder}", { folder: "Pictures/Tempo" }),
          ToastAndroid.SHORT,
        );
      } else if (Platform.OS === "ios") {
        setSavedUntil(Date.now() + 1800);
        AccessibilityInfo.announceForAccessibility(m(msg("Saved to Photos")));
      }
    });

  const reference = source?.reference;
  const relativePath = reference?.kind === "file" ? reference.relativePath : undefined;
  const threadId = source && "threadId" in source ? source.threadId : undefined;
  const actions: { id: MediaActionId; title: string; run: () => void; disabled?: boolean }[] =
    source
      ? [
          ...(reference?.kind === "file"
            ? [
                {
                  id: "copy-full-path" as const,
                  title: gt("Copy full path"),
                  run: () => copyTextWithHaptic(formatFilePathForClipboard(reference.path)),
                },
              ]
            : []),
          ...(relativePath && reference?.kind === "file"
            ? [
                {
                  id: "copy-relative-path" as const,
                  title: gt("Copy relative path"),
                  run: () =>
                    copyTextWithHaptic(formatFilePathForClipboard(relativePath, reference.path)),
                },
              ]
            : []),
          ...(reference?.kind === "url"
            ? [
                {
                  id: "copy-url" as const,
                  title: gt("Copy URL"),
                  run: () => copyTextWithHaptic(reference.url),
                },
              ]
            : []),
          ...(relativePath && "environmentId" in source && threadId !== undefined
            ? [
                {
                  id: "open-file" as const,
                  title: gt("Open in file viewer"),
                  disabled: !canReadMedia,
                  run: () => {
                    if (!canReadHostMedia(hostEnvironmentId)) return;
                    onOpenFile?.();
                    navigation.navigate("ThreadFile", {
                      environmentId: String(source.environmentId),
                      threadId: String(threadId),
                      path: projectPanelPath(relativePath).split("/"),
                    });
                  },
                },
              ]
            : []),
          ...(videoPlayer
            ? [
                {
                  id: "copy-video-frame" as const,
                  title: gt("Copy video frame"),
                  disabled: busy !== null || !canReadMedia,
                  run: () =>
                    run("copy-video-frame", (_, signal) => copyVideoFrame(videoPlayer, signal)),
                },
              ]
            : []),
          ...(canSaveImageToLibrary(source.mimeType)
            ? [
                {
                  id: "save-image" as const,
                  title: busy === "save-image" ? gt("Saving image…") : gt("Save image"),
                  run: saveImage,
                  disabled: busy !== null || !canReadMedia,
                },
              ]
            : []),
          {
            id: "save" as const,
            title:
              busy === "share"
                ? gt("Opening share sheet…")
                : canSaveImageToLibrary(source.mimeType)
                  ? gt("Share", { $context: "verb, opens the system share sheet" })
                  : gt("Save or share"),
            run: share,
            disabled: busy !== null || !canReadMedia,
          },
        ]
      : [];
  return {
    title: reference?.kind === "file" ? reference.path : reference?.url,
    actions,
    saved: savedUntil !== null && !expired,
    setVideoPlayer,
    sharing: busy === "share",
    share,
  };
}
