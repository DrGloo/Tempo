// Pure builders for the TUI's list modals.
import { type ModelSelection } from "@drgloo/contracts/modelSelection";
import { type RuntimeMode } from "@drgloo/contracts/providerPolicy";
import { type ServerProvider } from "@drgloo/contracts/server";

import { sortProvidersForPicker } from "../codeFormatting.ts";
import { needsEnable, type CodeProject, type ListedThread } from "../codeSession.ts";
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

/** Every model of every provider in one searchable list; unavailable providers can be enabled. */
export function allModelsModal(
  providers: ReadonlyArray<ServerProvider>,
  current: ModelSelection,
): ListModal {
  const sorted = sortProvidersForPicker(providers).toSorted(
    (a, b) =>
      Number(b.instanceId === current.instanceId) - Number(a.instanceId === current.instanceId),
  );
  const ready = sorted.filter((provider) => !needsEnable(provider));
  const models = ready.flatMap((provider) => {
    const name = provider.displayName ?? provider.instanceId;
    return modelsModal(provider, current).items.map((item) => ({
      ...item,
      id: `${provider.instanceId}/${item.id}`,
      detail: item.detail ? `${name} · ${item.detail}` : name,
      searchText: `${item.searchText} ${provider.instanceId} ${name}`,
    }));
  });
  const unavailable = sorted.filter(needsEnable).map((provider) => ({
    id: provider.instanceId,
    label: `○ Enable ${provider.displayName ?? provider.instanceId}`,
    detail: `(${provider.instanceId}) load its models`,
    searchText: `${provider.instanceId} ${provider.driver}`,
    value: provider,
  }));
  return listModal({
    modalId: "all-models",
    title: "Select Model",
    subtitle: `${models.length} models from ${ready.length} providers`,
    items: [...models, ...unavailable],
    cursor: models.findIndex((item) => item.id === `${current.instanceId}/${current.model}`),
  });
}

export function projectsModal(
  projects: ReadonlyArray<CodeProject>,
  currentProjectId: string,
): ListModal {
  return listModal({
    modalId: "projects",
    title: "New Session in Project",
    items: projects.map((project) => ({
      id: project.id,
      label: project.title,
      badge: active(project.id === currentProjectId),
      detail: project.workspaceRoot,
      value: project,
    })),
    cursor: projects.findIndex((project) => project.id === currentProjectId),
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

export function threadsModal(
  projects: ReadonlyArray<CodeProject>,
  threads: ReadonlyArray<ListedThread>,
  activeThreadId: string,
): ListModal {
  const titles = new Map(projects.map((project) => [project.id, project.title]));
  return listModal({
    modalId: "threads",
    title: "Sessions · all projects",
    subtitle: "Enter to resume · /threads <title> searches older sessions",
    items: threads.map((thread) => ({
      id: thread.threadId,
      label: thread.title,
      badge: thread.threadId === activeThreadId ? "[active]" : thread.status,
      detail: `${titles.get(thread.projectId) ?? "?"} · ${thread.providerInstanceId}/${thread.model} · ${thread.threadId.slice(0, 8)}`,
      value: thread.threadId,
    })),
  });
}

export type PaletteAction =
  | "models"
  | "sidebar"
  | "agents"
  | "pending"
  | "threads"
  | "projects"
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
      item("models", "Switch Model", "Search every provider's models", "Ctrl+O"),
      item(
        "sidebar",
        state.sidebarOpen ? "Hide Sidebar" : "Show Sidebar",
        "Toggle right context panel",
        "Ctrl+B",
      ),
      item("agents", "Switch Active Agent", "Inspect or steer delegated agents"),
      item("threads", "Resume Session", "Switch to a thread from any project"),
      item("projects", "New Session in Project", "Start a thread in another project"),
      item("new", "New Session", "Start a fresh thread", "Ctrl+N"),
      item("theme", "Switch Theme", `Current: ${TUI_THEMES[state.themeId].name}`),
      item("mode", "Permission Mode", `Current: ${state.runtimeMode}`),
      item("diff", "Workspace Diff", "Refresh git status & diff"),
      item("stop", "Stop Active Run", "Interrupt the running agent", "Ctrl+C"),
      item("quit", "Quit Scout", "Exit terminal agent", "Ctrl+Q"),
    ],
  });
}
