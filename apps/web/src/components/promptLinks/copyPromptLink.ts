import { thrownErrorMessage } from "@drgloo/client-runtime/errors";
import { m } from "~/i18n/messages";
import { promptLinkSourceControl } from "@drgloo/client-runtime/prompt-links";
import { sourceControlClients } from "@drgloo/client-runtime/source-control-clients";
import type { EnvironmentProject } from "@drgloo/client-runtime/state/shell";
import {
  isAttachmentOnlyBootstrapPrompt,
  replaceComposerContextReferences,
} from "@drgloo/shared/composerContextReferences";
import { repositoryGroupingKeyOf } from "@drgloo/contracts/environment";
import type { ModelSelection } from "@drgloo/contracts/modelSelection";
import type { ServerProvider } from "@drgloo/contracts/server";
import { trimMessageText } from "@drgloo/shared/model";
import {
  PROMPT_LINK_MAX_PROMPT_LENGTH,
  type PromptLinkRepository,
  sanitizeLinkedPrompt,
} from "@drgloo/shared/promptLinks";

import { type ComposerThreadTarget, useComposerDraftStore } from "~/composerDraftStore";
import { writeTextToClipboard } from "~/hooks/useCopyToClipboard";
import { draftModelSelectionApplies } from "~/lib/chatThreadActions";
import { localPromptLink } from "~/localLinks";

import { stackedThreadToast, toastManager } from "../ui/toast";
import { msg } from "gt-react";

/** A shareable `tempo://` link to a prompt in the desktop app, or null when the prompt cannot fit in one. */
export function promptLinkFor(
  prompt: string,
  context?: {
    readonly repository: PromptLinkRepository | null;
    readonly provider: string | null;
    readonly model: string | null;
  },
): string | null {
  const trimmed = isAttachmentOnlyBootstrapPrompt(prompt) ? "" : trimMessageText(prompt);
  if (trimmed.length > PROMPT_LINK_MAX_PROMPT_LENGTH) return null;
  if (sanitizeLinkedPrompt(trimmed).text.length === 0) return null;
  return localPromptLink({ prompt: trimmed, ...context });
}

export function promptLinkRepositoryOf(
  project: Pick<EnvironmentProject, "repositoryIdentity"> | undefined,
): PromptLinkRepository | null {
  const identity = project?.repositoryIdentity;
  if (identity == null) return null;
  const key = sourceControlClients.canonicalRepositoryKey(repositoryGroupingKeyOf(identity));
  return promptLinkSourceControl.repository(`https://${key}`);
}

export function composerPromptLink(input: {
  readonly target: ComposerThreadTarget;
  readonly project: EnvironmentProject | undefined;
  readonly providers: ReadonlyArray<ServerProvider>;
  readonly threadModelSelection: ModelSelection | null;
  readonly threadStarted: boolean;
  readonly withContext: boolean;
}): string | null {
  const draft = useComposerDraftStore.getState().getComposerDraft(input.target);
  if (!draft) return null;
  // A link carries plain text, so context chips become their labels, as on a sent message.
  const prompt = replaceComposerContextReferences(draft.prompt, (reference) => reference.label);
  if (!input.withContext) return promptLinkFor(prompt);
  const selection =
    (draft.activeProvider && draftModelSelectionApplies(draft, input.threadStarted)
      ? draft.modelSelectionByProvider[draft.activeProvider]
      : undefined) ?? input.threadModelSelection;
  const provider = selection
    ? (input.providers.find((candidate) => candidate.instanceId === selection.instanceId)?.driver ??
      null)
    : null;
  return promptLinkFor(prompt, {
    repository: promptLinkRepositoryOf(input.project),
    provider,
    model: provider === null ? null : (selection?.model ?? null),
  });
}

export async function copyPromptLink(link: string): Promise<void> {
  try {
    await writeTextToClipboard(link);
  } catch (error) {
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title: m(msg("Could not copy the prompt link")),
        description: thrownErrorMessage(error, m) ?? m(msg("An error occurred.")),
      }),
    );
  }
}
