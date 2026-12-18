import {
  clampFileAttachmentUploadBytes,
  fileAttachmentTooLargeMessage,
} from "@drgloo/client-runtime/state/attachments";
import { VoiceTranscriptionError } from "@drgloo/client-runtime/voice-input";
import { m } from "../../i18n/messages";
import { PROVIDER_SEND_TURN_MAX_ATTACHMENTS } from "@drgloo/contracts";
import { encodeSpeechWav } from "@drgloo/shared/speech";
import { translatableMessage } from "@drgloo/client-runtime/errors";
import { msg } from "gt-react-native";

import {
  createGeneratedComposerAttachment,
  removePersistedComposerAttachmentFile,
} from "../../lib/composerImages";
import { startComposerDraftOperation } from "../../state/composerDraftOperations";
import { appendComposerDraftAttachments } from "../../state/use-composer-drafts";
import { decodeRecording } from "./voiceDestination";

export async function attachVoiceRecording(input: {
  readonly draftKey: string;
  readonly uri: string;
  readonly signal: AbortSignal;
  readonly maxBytes: number;
  readonly readExistingCount: () => number | null;
}) {
  const operation = startComposerDraftOperation(input.draftKey);
  const cancelled = () => input.signal.aborted || operation.signal.aborted;
  try {
    const pcm = await decodeRecording(input.uri);
    if (cancelled()) return "cancelled" as const;
    if (!pcm.length || pcm.length % 2) {
      throw new VoiceTranscriptionError({
        code: "transcription-failed",
        ...translatableMessage(msg("This recording couldn’t be read. Try recording again.")),
      });
    }
    const contents = encodeSpeechWav({ s16le: pcm });
    const name = `recording-${Date.now()}.wav`;
    const maxBytes = clampFileAttachmentUploadBytes(input.maxBytes);
    if (contents.byteLength > maxBytes) {
      throw new VoiceTranscriptionError({
        code: "unavailable",
        message: fileAttachmentTooLargeMessage(m(msg("Audio")), maxBytes, m),
      });
    }
    const attachment = await createGeneratedComposerAttachment({
      contents,
      name,
      mimeType: "audio/wav",
      maxBytes,
    });
    const existingCount = input.readExistingCount();
    if (cancelled() || existingCount === null) {
      await removePersistedComposerAttachmentFile(attachment.fileUri);
      return "cancelled" as const;
    }
    const rejected = appendComposerDraftAttachments(input.draftKey, [attachment], {
      maxAttachments: PROVIDER_SEND_TURN_MAX_ATTACHMENTS - existingCount,
    });
    if (rejected) {
      throw new VoiceTranscriptionError({
        code: "transcription-failed",
        ...translatableMessage(
          msg("You can attach up to {max} attachments per message.", {
            max: PROVIDER_SEND_TURN_MAX_ATTACHMENTS,
          }),
        ),
      });
    }
  } finally {
    operation.finish();
  }
}
