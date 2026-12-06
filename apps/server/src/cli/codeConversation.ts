// @effect-diagnostics nodeBuiltinImport:off
// Follow-up delivery, the queue, attachments and model options for `tempo code`.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import {
  isReasoningControl,
  replaceDescriptorCurrentValue,
  selectableProviderOptionChoices,
} from "@drgloo/client-runtime/model-traits";
import {
  resolveComposerDispatchMode,
  type ComposerDispatchMode,
} from "@drgloo/client-runtime/state/composer-dispatch";
import {
  deriveThreadQueueWorkflowState,
  resolveActiveThreadRun,
  threadCanSteer,
} from "@drgloo/client-runtime/state/thread-workflows";
import {
  type ChatAttachment,
  getProviderAttachmentLimitError,
  isCompactionCommandMessage,
  isProviderSendTurnSupportedImageMimeType,
  type ModelSelection,
  ORCHESTRATION_V2_WS_METHODS,
  type OrchestrationV2ThreadProjection,
  PROVIDER_SEND_TURN_MAX_FILE_BYTES,
  PROVIDER_SEND_TURN_MAX_IMAGE_BYTES,
  type ProviderOptionSelectionValue,
  type RunId,
  type ServerProvider,
  type ThreadId,
  WS_METHODS,
} from "@drgloo/contracts";
import {
  buildProviderOptionSelectionsFromDescriptors,
  getProviderOptionCurrentValue,
  getProviderOptionDescriptors,
} from "@drgloo/shared/model";
import * as Effect from "effect/Effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";

import type { CodeServerConnection } from "./codeClient.ts";
import { CodeCliError, newCommandId } from "./codeSession.ts";

/** Web's default follow-up behavior; the client setting that changes it lives in the browser. */
const FOLLOW_UP_DEFAULT = "steer" as const;

// Projections are immutable, so each derivation runs once however often the spinner repaints.
function perProjection<T>(derive: (projection: OrchestrationV2ThreadProjection) => T) {
  const cache = new WeakMap<OrchestrationV2ThreadProjection, { readonly value: T }>();
  return (projection: OrchestrationV2ThreadProjection): T => {
    let hit = cache.get(projection);
    if (hit === undefined) {
      hit = { value: derive(projection) };
      cache.set(projection, hit);
    }
    return hit.value;
  };
}

const canSteerThread = perProjection((projection): boolean => {
  const run = resolveActiveThreadRun(projection);
  const message = projection.messages.find((entry) => entry.id === run?.userMessageId);
  return threadCanSteer(projection, {
    compactCommandIsActive: message !== undefined && isCompactionCommandMessage(message),
    compactionRunning: projection.visibleTurnItems.some(
      ({ item }) =>
        item.type === "compaction" && item.runId === run?.id && item.status === "running",
    ),
    activeRunId: run?.id,
  });
});

/** How a message sent now is delivered: web's Enter, or its alternate modifier. */
export function planDispatchMode(input: {
  readonly projection: OrchestrationV2ThreadProjection | undefined;
  readonly running: boolean;
  readonly alternate: boolean;
}): ComposerDispatchMode {
  const { projection } = input;
  return resolveComposerDispatchMode({
    running: input.running,
    alternateModifier: input.alternate,
    activeTurnDefault: FOLLOW_UP_DEFAULT,
    canSteer: projection === undefined || canSteerThread(projection),
  });
}

export const queueState = perProjection((projection) => deriveThreadQueueWorkflowState(projection));

export type QueueAction =
  | { readonly type: "queued-run.start" | "queued-run.cancel"; readonly runId: RunId }
  | {
      readonly type: "queued-message.promote-to-steer";
      readonly queuedRunId: RunId;
      readonly targetRunId: RunId;
    };

/** The command for `/promote [n]` or `/unqueue [n]`, with `n` counted from 1. */
export function planQueueAction(
  projection: OrchestrationV2ThreadProjection,
  action: "promote" | "cancel",
  position?: number,
): QueueAction | { readonly error: string } {
  const state = queueState(projection);
  const count = state.queuedRuns.length;
  if (count === 0) return { error: "Nothing is queued." };
  const index = (position ?? (action === "promote" ? 1 : count)) - 1;
  const item = state.queuedRuns[index];
  if (item === undefined) return { error: `Pick a queued message from 1 to ${count}.` };
  if (action === "cancel") return { type: "queued-run.cancel", runId: item.run.id };
  if (state.canSendNow) return { type: "queued-run.start", runId: item.run.id };
  const blocked =
    !state.canPromoteToSteer ||
    state.activeRun === null ||
    item.stopBlocksPromotion ||
    (item.run.freshContext === true && !state.promoteSkipsCompaction);
  if (blocked || state.activeRun === null) {
    return { error: "The running turn cannot take this message now. It stays queued." };
  }
  return {
    type: "queued-message.promote-to-steer",
    queuedRunId: item.run.id,
    targetRunId: state.activeRun.id,
  };
}

export const dispatchQueueAction = Effect.fn("cli.code.queueAction")(function* (
  connection: CodeServerConnection,
  threadId: ThreadId,
  action: QueueAction,
) {
  yield* connection.rpc[ORCHESTRATION_V2_WS_METHODS.dispatchCommand]({
    ...action,
    commandId: newCommandId(),
    threadId,
  }).pipe(
    Effect.mapError(
      (cause) => new CodeCliError({ detail: `Could not update the queue: ${String(cause)}` }),
    ),
  );
});

export interface PendingAttachment {
  readonly type: "image" | "file";
  readonly path: string;
  readonly name: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
}

const MIME_TYPES: Readonly<Record<string, string>> = {
  ".csv": "text/csv",
  ".gif": "image/gif",
  ".html": "text/html",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".json": "application/json",
  ".md": "text/markdown",
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain",
  ".webp": "image/webp",
  ".zip": "application/zip",
};

/** A typed or drag-and-dropped path: quotes, shell escapes and `~` are accepted. */
export function resolveAttachPath(input: string, cwd: string, home = NodeOS.homedir()): string {
  const trimmed = input.trim();
  const quoted = /^(["'])(.*)\1$/.exec(trimmed)?.[2];
  // Backslashes separate directories on Windows, so only POSIX terminals escape with them.
  const bare = quoted ?? (NodePath.sep === "/" ? trimmed.replaceAll(/\\(.)/g, "$1") : trimmed);
  const expanded = bare === "~" || bare.startsWith("~/") ? `${home}${bare.slice(1)}` : bare;
  return NodePath.resolve(cwd, expanded);
}

/** The attachment a file would become, or why it cannot be sent. */
export function describeAttachment(
  file: { readonly path: string; readonly sizeBytes: number },
  attached: ReadonlyArray<PendingAttachment>,
): PendingAttachment | { readonly error: string } {
  const name = NodePath.basename(file.path).trim().slice(-255);
  const mimeType = MIME_TYPES[NodePath.extname(name).toLowerCase()] ?? "application/octet-stream";
  const type = isProviderSendTurnSupportedImageMimeType(mimeType) ? "image" : "file";
  if (name.length === 0) return { error: "The file needs a name." };
  if (file.sizeBytes < 1) return { error: `${name} is empty.` };
  const limit =
    type === "image" ? PROVIDER_SEND_TURN_MAX_IMAGE_BYTES : PROVIDER_SEND_TURN_MAX_FILE_BYTES;
  if (file.sizeBytes > limit) {
    return { error: `${name} is over the ${limit / 1024 / 1024} MiB ${type} limit.` };
  }
  const next = { type, path: file.path, name, mimeType, sizeBytes: file.sizeBytes } as const;
  const error = getProviderAttachmentLimitError([...attached, next]);
  return error === undefined ? next : { error };
}

export const inspectAttachment = Effect.fn("cli.code.inspectAttachment")(function* (
  path: string,
  attached: ReadonlyArray<PendingAttachment>,
) {
  const stat = yield* Effect.tryPromise({
    try: () => NodeFSP.stat(path),
    catch: () => new CodeCliError({ detail: `Cannot read ${path}.` }),
  });
  if (!stat.isFile()) return yield* new CodeCliError({ detail: `${path} is not a file.` });
  const described = describeAttachment({ path, sizeBytes: stat.size }, attached);
  if ("error" in described) return yield* new CodeCliError({ detail: described.error });
  return described;
});

/** Uploads through the same signed URL the web app uses. */
export const uploadAttachment = Effect.fn("cli.code.uploadAttachment")(function* (
  connection: CodeServerConnection,
  attachment: PendingAttachment,
) {
  const failed = (cause: unknown) =>
    new CodeCliError({ detail: `Could not upload ${attachment.name}: ${String(cause)}` });
  const bytes = yield* Effect.tryPromise({
    try: () => NodeFSP.readFile(attachment.path),
    catch: failed,
  });
  // The file may have changed since `/attach`; the server checks the exact size.
  const current = describeAttachment({ path: attachment.path, sizeBytes: bytes.byteLength }, []);
  if ("error" in current) return yield* new CodeCliError({ detail: current.error });
  const { name, mimeType, sizeBytes } = current;
  const createUrl = connection.rpc[WS_METHODS.attachmentsCreateUploadUrl];
  const target = yield* (
    current.type === "image"
      ? createUrl({
          type: "image",
          name,
          mimeType: mimeType as "image/png",
          sizeBytes,
        })
      : createUrl({ type: "file", name, mimeType, sizeBytes })
  ).pipe(Effect.mapError(failed));
  yield* Effect.gen(function* () {
    const client = HttpClient.filterStatusOk(yield* HttpClient.HttpClient);
    yield* client.execute(
      HttpClientRequest.post(new URL(target.relativeUrl, connection.origin).href).pipe(
        HttpClientRequest.bodyUint8Array(bytes, mimeType),
      ),
    );
  }).pipe(
    // The client's own error quotes the signed upload URL, which has no place in a transcript.
    Effect.mapError((cause) =>
      failed(
        cause.reason._tag === "StatusCodeError"
          ? `the server answered ${cause.reason.response.status}`
          : "the request failed",
      ),
    ),
    Effect.provide(FetchHttpClient.layer),
  );
  return {
    type: current.type,
    id: target.attachmentId,
    name,
    mimeType,
    sizeBytes,
  } as ChatAttachment;
});

export interface ModelOptionChoice {
  readonly descriptorId: string;
  readonly value: ProviderOptionSelectionValue;
  readonly label: string;
  readonly active: boolean;
}

function selectionDescriptors(providers: ReadonlyArray<ServerProvider>, selection: ModelSelection) {
  const model = providers
    .find((provider) => provider.instanceId === selection.instanceId)
    ?.models.find((entry) => entry.slug === selection.model);
  return model?.capabilities
    ? getProviderOptionDescriptors({ caps: model.capabilities, selections: selection.options })
    : [];
}

/** Every value of the current model's options; `reasoningOnly` keeps the effort control. */
export function modelOptionChoices(
  providers: ReadonlyArray<ServerProvider>,
  selection: ModelSelection,
  reasoningOnly: boolean,
): ReadonlyArray<ModelOptionChoice> {
  return selectionDescriptors(providers, selection)
    .filter((descriptor) => !reasoningOnly || isReasoningControl(descriptor))
    .flatMap((descriptor) => {
      const current = getProviderOptionCurrentValue(descriptor, selection);
      const values =
        descriptor.type === "boolean"
          ? [
              { value: true, label: "on" },
              { value: false, label: "off" },
            ]
          : selectableProviderOptionChoices(descriptor).map((option) => ({
              value: option.id,
              label: option.label,
            }));
      return values.map(({ value, label }) => ({
        descriptorId: descriptor.id,
        value,
        label: `${descriptor.label}: ${label}`,
        active: current === value || (descriptor.type === "boolean" && !current && value === false),
      }));
    });
}

export function applyModelOption(
  providers: ReadonlyArray<ServerProvider>,
  selection: ModelSelection,
  choice: Pick<ModelOptionChoice, "descriptorId" | "value">,
): ModelSelection {
  const options = buildProviderOptionSelectionsFromDescriptors(
    replaceDescriptorCurrentValue(
      selectionDescriptors(providers, selection),
      choice.descriptorId,
      choice.value,
    ),
  );
  return { ...selection, ...(options === undefined ? {} : { options }) };
}
