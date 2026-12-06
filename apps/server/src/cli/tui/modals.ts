// Pure builders for the TUI's list modals.
import type { ModelSelection, RuntimeMode, ServerProvider } from "@drgloo/contracts";

import { sortProvidersForPicker } from "../codeFormatting.ts";
import type { ModelOptionChoice } from "../codeConversation.ts";
import type { TuiModalItem, TuiModalState, TuiSidebarAgent } from "./layout.ts";
import { TUI_THEME_IDS, TUI_THEMES, type TuiThemeId } from "./themes.ts";

export type ListModal = Extract<TuiModalState, { kind: "list" }>;

function listModal(
  modal: Omit<ListModal, "kind" | "query" | "cursor"> & { readonly cursor?: number },
): ListModal {
  return { ...modal, kind: "list", query: "", cursor: Math.max(0, modal.cursor ?? 0) };
}

const active = (isActive: boolean) => (isActive ? "[active]" : undefined);

export function providersModal(
  providers: ReadonlyArray<ServerProvider>,
  current: ModelSelection,
): ListModal {
  const sorted = sortProvidersForPicker(providers);
  return listModal({
    modalId: "providers",
    title: "Select Provider",
    subtitle: `${sorted.length} providers available · Enter to browse models`,
    items: sorted.map((provider) => {
      const enabled = provider.enabled && provider.status !== "disabled";
      const dot = !enabled
        ? "○"
        : provider.status === "ready"
          ? "●"
          : provider.status === "warning"
            ? "◐"
            : "○";
      const count = provider.models.length;
      const detail = enabled
        ? `${provider.status}, ${count} ${count === 1 ? "model" : "models"}`
        : "disabled (Enter to enable)";
      return {
        id: provider.instanceId,
        label: `${dot} ${provider.displayName ?? provider.instanceId}`,
        badge: active(provider.instanceId === current.instanceId),
        detail: `(${provider.instanceId}) ${detail}`,
        searchText: `${provider.instanceId} ${provider.driver} ${provider.displayName ?? ""}`,
        value: provider,
      };
    }),
    cursor: sorted.findIndex((provider) => provider.instanceId === current.instanceId),
  });
}

export interface PickedModel {
  readonly provider: ServerProvider;
  readonly slug: string;
}

export function modelsModal(provider: ServerProvider, current: ModelSelection): ListModal {
  const isCurrent = (slug: string) =>
    provider.instanceId === current.instanceId && slug === current.model;
  const items: Array<TuiModalItem<PickedModel>> = provider.models.map((model) => ({
    id: model.slug,
    label: model.slug,
    badge: active(isCurrent(model.slug)),
    detail: model.name !== model.slug ? model.name : undefined,
    searchText: `${model.slug} ${model.name}`,
    value: { provider, slug: model.slug },
  }));
  return listModal({
    modalId: "models",
    title: `Models · ${provider.displayName ?? provider.instanceId}`,
    subtitle: `${provider.models.length} models · ← Back to providers`,
    items,
    cursor: provider.models.findIndex((model) => isCurrent(model.slug)),
    allowBack: true,
  });
}

export function themesModal(themeId: TuiThemeId): ListModal {
  return listModal({
    modalId: "themes",
    title: "Select Theme",
    items: TUI_THEME_IDS.map((id) => ({
      id,
      label: TUI_THEMES[id].name,
      badge: active(id === themeId),
      detail: id,
      value: id,
    })),
    cursor: TUI_THEME_IDS.indexOf(themeId),
  });
}

const PERMISSION_MODES: ReadonlyArray<readonly [RuntimeMode, string]> = [
  ["approval-required", "Ask before every tool or edit"],
  ["auto-accept-edits", "Auto-approve file edits, ask for shell commands"],
  ["auto", "Smart approval policy"],
  ["full-access", "Full autonomy with no approval prompts"],
];

export function modesModal(current: RuntimeMode): ListModal {
  return listModal({
    modalId: "modes",
    title: "Permission Mode",
    items: PERMISSION_MODES.map(([mode, detail]) => ({
      id: mode,
      label: mode,
      badge: active(mode === current),
      detail,
      value: mode,
    })),
    cursor: PERMISSION_MODES.findIndex(([mode]) => mode === current),
  });
}

export function agentsModal(agents: ReadonlyArray<TuiSidebarAgent>): ListModal {
  return listModal({
    modalId: "agents",
    title: "Active & Delegated Agents",
    subtitle: "Enter to focus an agent thread",
    items: agents.map((agent) => ({
      id: agent.threadId,
      label: `[${agent.index}] ${agent.provider}/${agent.model}`,
      badge: agent.active ? "[active]" : agent.status,
      detail: `${agent.title.slice(0, 40)} (${agent.threadId.slice(0, 8)})`,
      value: agent.threadId,
    })),
    cursor: agents.findIndex((agent) => agent.active),
  });
}

export function optionsModal(choices: ReadonlyArray<ModelOptionChoice>, model: string): ListModal {
  return listModal({
    modalId: "options",
    title: `Options · ${model}`,
    subtitle: "Applies to this thread",
    items: choices.map((choice) => ({
      id: `${choice.descriptorId}:${String(choice.value)}`,
      label: choice.label,
      badge: active(choice.active),
      value: choice,
    })),
    cursor: choices.findIndex((choice) => choice.active),
  });
}

export type PaletteAction =
  | "models"
  | "sidebar"
  | "agents"
  | "pending"
  | "threads"
  | "options"
  | "promote"
  | "unqueue"
  | "new"
  | "theme"
  | "mode"
  | "diff"
  | "stop"
  | "quit";

export function paletteModal(state: {
  readonly sidebarOpen: boolean;
  readonly themeId: TuiThemeId;
  readonly runtimeMode: RuntimeMode;
  readonly hasPendingRequest: boolean;
  readonly hasQueue: boolean;
}): ListModal {
  const item = (
    value: PaletteAction,
    label: string,
    detail: string,
    badge?: string,
  ): TuiModalItem<PaletteAction> => ({ id: value, label, detail, badge, value });
  return listModal({
    modalId: "palette",
    title: "Command Palette",
    items: [
      ...(state.hasPendingRequest
        ? [item("pending", "Answer Pending Request", "Reopen the approval or question")]
        : []),
      item("models", "Switch Provider / Model", "Browse all providers & models", "Ctrl+O"),
      item(
        "sidebar",
        state.sidebarOpen ? "Hide Sidebar" : "Show Sidebar",
        "Toggle right context panel",
        "Ctrl+B",
      ),
      item("agents", "Switch Active Agent", "Inspect or steer delegated agents"),
      item("threads", "Browse Threads", "Every project: open or start a thread", "Ctrl+T"),
      item("new", "New Session", "Start a fresh thread", "Ctrl+N"),
      item("options", "Model Options", "Reasoning effort and other model settings"),
      ...(state.hasQueue
        ? [
            item("promote", "Send Queued Message Now", "Steer with the first queued message"),
            item("unqueue", "Cancel Queued Message", "Remove the last queued message"),
          ]
        : []),
      item("theme", "Switch Theme", `Current: ${TUI_THEMES[state.themeId].name}`),
      item("mode", "Permission Mode", `Current: ${state.runtimeMode}`),
      item("diff", "Workspace Diff", "Refresh git status & diff"),
      item("stop", "Stop Active Run", "Interrupt the running agent", "Ctrl+C"),
      item("quit", "Quit Tempo Code", "Exit terminal agent", "Ctrl+Q"),
    ],
  });
}
