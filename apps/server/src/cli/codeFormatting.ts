import { type ThreadId } from "@drgloo/contracts/baseSchemas";
import { type ModelSelection } from "@drgloo/contracts/modelSelection";
import {
  type OrchestrationV2Subagent,
  type OrchestrationV2TurnItem,
} from "@drgloo/contracts/orchestrationV2";
import { ProviderInstanceId } from "@drgloo/contracts/providerInstance";
import { type RuntimeMode } from "@drgloo/contracts/providerPolicy";
import { type ServerProvider } from "@drgloo/contracts/server";

import { sanitizeSingleLine, sanitizeTerminalText } from "./tui/screen.ts";

export interface AnsiPalette {
  readonly bold: (text: string) => string;
  readonly dim: (text: string) => string;
  readonly cyan: (text: string) => string;
  readonly green: (text: string) => string;
  readonly yellow: (text: string) => string;
  readonly red: (text: string) => string;
  readonly magenta: (text: string) => string;
}

const wrapAnsi = (code: string, enabled: boolean) => (text: string) =>
  enabled ? `\x1b[${code}m${text.replaceAll("\x1b[0m", `\x1b[0m\x1b[${code}m`)}\x1b[0m` : text;

export function makeAnsiPalette(enabled: boolean): AnsiPalette {
  return {
    bold: wrapAnsi("1", enabled),
    dim: wrapAnsi("2", enabled),
    cyan: wrapAnsi("36", enabled),
    green: wrapAnsi("32", enabled),
    yellow: wrapAnsi("33", enabled),
    red: wrapAnsi("31", enabled),
    magenta: wrapAnsi("35", enabled),
  };
}

export type CodeSlashCommand =
  | { readonly type: "help" }
  | { readonly type: "providers" }
  | { readonly type: "model"; readonly query: string | undefined }
  | {
      readonly type: "delegate";
      readonly target: string;
      readonly task: string;
      readonly worktree: string | undefined;
    }
  | {
      readonly type: "fanout";
      readonly targets: ReadonlyArray<string>;
      readonly task: string;
      readonly worktree: string | undefined;
    }
  | { readonly type: "wait" }
  | { readonly type: "agents" }
  | { readonly type: "switch"; readonly target: string }
  | { readonly type: "threads"; readonly query?: string }
  | { readonly type: "resume"; readonly target: string }
  | { readonly type: "diff" }
  | { readonly type: "clear" }
  | { readonly type: "new"; readonly title: string | undefined }
  | { readonly type: "mode"; readonly mode: RuntimeMode | undefined }
  | { readonly type: "stop" }
  | { readonly type: "status" }
  | { readonly type: "exit" }
  | { readonly type: "unknown"; readonly name: string }
  | { readonly type: "error"; readonly message: string };

const VALID_RUNTIME_MODES: ReadonlyArray<RuntimeMode> = [
  "approval-required",
  "auto-accept-edits",
  "auto",
  "full-access",
];
const VALID_RUNTIME_MODE_SET = new Set<RuntimeMode>(VALID_RUNTIME_MODES);

const SLASH_COMMAND_NAMES: ReadonlyArray<string> = [
  "/providers",
  "/model",
  "/delegate",
  "/fanout",
  "/wait",
  "/agents",
  "/switch",
  "/threads",
  "/resume",
  "/diff",
  "/new",
  "/mode",
  "/clear",
  "/stop",
  "/status",
  "/help",
  "/exit",
];

const DELEGATE_USAGE = "Usage: /delegate [--worktree <base-branch>] <provider[/model]> <task>";
const FANOUT_USAGE = "Usage: /fanout [--worktree <base-branch>] <provider1,provider2,...> <task>";

/** Splits `[--worktree <ref>] <target> <task>`; `undefined` when a part is missing. */
function parseTargetAndTask(rest: string) {
  let remaining = rest;
  let worktree: string | undefined;
  const flag = /^(?:--worktree|-w) +(\S+)\s+/.exec(remaining);
  if (flag !== null) {
    worktree = flag[1];
    remaining = remaining.slice(flag[0].length).trim();
  } else if (/^(?:--worktree|-w) /.test(remaining)) {
    return undefined;
  }
  const parts = /^(\S+)\s+([\s\S]+)$/.exec(remaining);
  if (parts === null) return undefined;
  return { target: parts[1]!, task: parts[2]!.trim(), worktree };
}

/**
 * Parses a line starting with `/` into a local REPL slash command.
 * Returns `undefined` if the line is a normal prompt (does not start with `/`).
 */
export function parseCodeSlashCommand(input: string): CodeSlashCommand | undefined {
  const trimmed = input.trim();
  if (!trimmed.startsWith("/")) return undefined;

  const firstSpace = trimmed.search(/\s/);
  const name = (firstSpace === -1 ? trimmed.slice(1) : trimmed.slice(1, firstSpace)).toLowerCase();
  const rest = firstSpace === -1 ? "" : trimmed.slice(firstSpace + 1).trim();

  switch (name) {
    case "help":
    case "?":
      return { type: "help" };
    case "providers":
    case "models":
      return { type: "providers" };
    case "model":
      return { type: "model", query: rest.length > 0 ? rest : undefined };
    case "delegate":
    case "spawn": {
      const parsed = parseTargetAndTask(rest);
      if (parsed === undefined) return { type: "error", message: DELEGATE_USAGE };
      return { type: "delegate", ...parsed };
    }
    case "fanout":
    case "orchestrate": {
      const parsed = parseTargetAndTask(rest);
      const targets = parsed?.target
        .split(",")
        .map((part) => part.trim())
        .filter((part) => part.length > 0);
      if (parsed === undefined || targets === undefined || targets.length === 0) {
        return { type: "error", message: FANOUT_USAGE };
      }
      return { type: "fanout", targets, task: parsed.task, worktree: parsed.worktree };
    }
    case "wait":
      return { type: "wait" };
    case "agents":
    case "subagents":
      return { type: "agents" };
    case "switch":
    case "focus":
      if (rest.length === 0) {
        return {
          type: "error",
          message: "Usage: /switch <index | threadId | parent>",
        };
      }
      return { type: "switch", target: rest };
    case "threads":
      return rest.length > 0 ? { type: "threads", query: rest } : { type: "threads" };
    case "resume":
      if (rest.length === 0) {
        return {
          type: "error",
          message: "Usage: /resume <index | threadId>",
        };
      }
      return { type: "resume", target: rest };
    case "diff":
      return { type: "diff" };
    case "clear":
    case "cls":
      return { type: "clear" };
    case "new":
      return { type: "new", title: rest.length > 0 ? rest : undefined };
    case "mode": {
      if (rest.length === 0) {
        return { type: "mode", mode: undefined };
      }
      if (!VALID_RUNTIME_MODE_SET.has(rest as RuntimeMode)) {
        return {
          type: "error",
          message: `Unknown mode '${sanitizeSingleLine(rest)}'. Choose: approval-required, auto-accept-edits, auto, full-access.`,
        };
      }
      return { type: "mode", mode: rest as RuntimeMode };
    }
    case "stop":
    case "cancel":
      return { type: "stop" };
    case "status":
      return { type: "status" };
    case "exit":
    case "quit":
    case "q":
      return { type: "exit" };
    default:
      return { type: "unknown", name: sanitizeSingleLine(name) };
  }
}

export interface ResolvedProviderModel {
  readonly providerInstanceId: ProviderInstanceId;
  readonly providerLabel: string;
  readonly model: string;
  readonly modelName: string;
}

function providerDisplayName(provider: ServerProvider): string {
  return sanitizeSingleLine(provider.displayName ?? provider.instanceId);
}

function defaultModelForProvider(provider: ServerProvider) {
  return provider.models[0];
}

function providerMatchesExactly(provider: ServerProvider, queryLower: string): boolean {
  return (
    provider.instanceId.toLowerCase() === queryLower ||
    provider.driver.toLowerCase() === queryLower ||
    providerDisplayName(provider).toLowerCase() === queryLower
  );
}

function providerMatchesPrefix(provider: ServerProvider, queryLower: string): boolean {
  return (
    provider.instanceId.toLowerCase().startsWith(queryLower) ||
    providerDisplayName(provider).toLowerCase().startsWith(queryLower)
  );
}

function resolvedFrom(
  provider: ServerProvider,
  model: ServerProvider["models"][number],
): ResolvedProviderModel {
  return {
    providerInstanceId: provider.instanceId,
    providerLabel: providerDisplayName(provider),
    model: model.slug,
    modelName: model.name,
  };
}

function findExactModel(providers: ReadonlyArray<ServerProvider>, queryLower: string) {
  for (const provider of providers) {
    const model =
      provider.models.find((entry) => entry.slug.toLowerCase() === queryLower) ??
      provider.models.find((entry) => entry.name.toLowerCase() === queryLower);
    if (model !== undefined) return resolvedFrom(provider, model);
  }
  return undefined;
}

function findPartialModel(providers: ReadonlyArray<ServerProvider>, queryLower: string) {
  for (const provider of providers) {
    const model = provider.models.find(
      (entry) =>
        entry.slug.toLowerCase().includes(queryLower) ||
        entry.name.toLowerCase().includes(queryLower),
    );
    if (model !== undefined) return resolvedFrom(provider, model);
  }
  return undefined;
}

/** `provider/model`, falling back to a model slug that itself contains `/`. */
function resolveSlashQuery(
  providers: ReadonlyArray<ServerProvider>,
  query: string,
): ResolvedProviderModel | { readonly error: string } {
  const slashIndex = query.indexOf("/");
  const providerText = query.slice(0, slashIndex).trim();
  const modelText = query.slice(slashIndex + 1).trim();
  if (providerText.length === 0 || modelText.length === 0) {
    return { error: `'${sanitizeSingleLine(query)}' is not a provider/model.` };
  }
  const providerQuery = providerText.toLowerCase();
  const modelQuery = modelText.toLowerCase();
  const exact = providers.find((p) => providerMatchesExactly(p, providerQuery));
  const provider = exact ?? providers.find((p) => providerMatchesPrefix(p, providerQuery));
  const direct =
    (exact ? findExactModel([exact], modelQuery) : undefined) ??
    findExactModel(providers, query.toLowerCase()) ??
    (provider ? findExactModel([provider], modelQuery) : undefined) ??
    (provider ? findPartialModel([provider], modelQuery) : undefined) ??
    // An unrecognized prefix may be the vendor half of a slug such as `anthropic/claude`.
    (provider ? undefined : findPartialModel(providers, query.toLowerCase()));
  if (direct !== undefined) return direct;
  return {
    error: provider
      ? `No model matching '${sanitizeSingleLine(modelText)}' found on ${providerDisplayName(provider)}.`
      : `No enabled provider matches '${sanitizeSingleLine(providerText)}'. Run /providers to list available providers.`,
  };
}

export function sortProvidersForPicker(
  providers: ReadonlyArray<ServerProvider>,
): ReadonlyArray<ServerProvider> {
  const rank = (p: ServerProvider): number => {
    if (p.enabled && p.status === "ready") return 0;
    if (p.enabled && p.status === "warning") return 1;
    if (p.enabled) return 2;
    if (p.installed) return 3;
    return 4;
  };
  return [...providers].toSorted(
    (a, b) => rank(a) - rank(b) || providerDisplayName(a).localeCompare(providerDisplayName(b)),
  );
}

/**
 * Resolves a user query like `codex`, `codex/gpt-5.4`, `claudeAgent/claude-sonnet-4-5`,
 * or `sonnet` against the server's configured providers.
 */
export function resolveProviderModelSelection(
  providers: ReadonlyArray<ServerProvider>,
  query: string,
  options?: { readonly preferredProviderId?: string | undefined },
): ResolvedProviderModel | { readonly error: string } {
  const trimmed = query.trim();
  if (trimmed.length === 0) {
    return { error: "Model or provider query is empty." };
  }

  const available = providers.filter(
    (p) => p.enabled && p.status !== "disabled" && p.models.length > 0,
  );
  if (available.length === 0) {
    return { error: "No enabled providers with models are available on this Tempo server." };
  }

  const preferred = options?.preferredProviderId;
  const ordered = [
    ...available.filter((p) => p.instanceId === preferred),
    ...available.filter((p) => p.instanceId !== preferred),
  ];
  if (trimmed.includes("/")) return resolveSlashQuery(ordered, trimmed);

  const lower = trimmed.toLowerCase();
  const exactProvider = available.find((p) => providerMatchesExactly(p, lower));
  const exactDefault = exactProvider ? defaultModelForProvider(exactProvider) : undefined;
  if (exactProvider && exactDefault) return resolvedFrom(exactProvider, exactDefault);

  const readyFirst = [
    ...ordered.filter((p) => p.status === "ready"),
    ...ordered.filter((p) => p.status !== "ready"),
  ];
  const model = findExactModel(ordered, lower) ?? findPartialModel(readyFirst, lower);
  if (model !== undefined) return model;

  const prefixProvider = readyFirst.find((p) => providerMatchesPrefix(p, lower));
  const prefixDefault = prefixProvider ? defaultModelForProvider(prefixProvider) : undefined;
  if (prefixProvider && prefixDefault) return resolvedFrom(prefixProvider, prefixDefault);

  return {
    error: `No provider or model matches '${sanitizeSingleLine(trimmed)}'. Run /providers to see available options.`,
  };
}

export function pickDefaultModelSelection(
  providers: ReadonlyArray<ServerProvider>,
  requested?: { readonly provider?: string | undefined; readonly model?: string | undefined },
): ModelSelection | { readonly error: string } {
  if (requested?.provider !== undefined && requested.model !== undefined) {
    const resolved = resolveProviderModelSelection(
      providers,
      `${requested.provider}/${requested.model}`,
    );
    if ("error" in resolved) return resolved;
    return {
      instanceId: resolved.providerInstanceId,
      model: resolved.model,
    };
  }
  if (requested?.provider !== undefined) {
    const resolved = resolveProviderModelSelection(providers, requested.provider);
    if ("error" in resolved) return resolved;
    return {
      instanceId: resolved.providerInstanceId,
      model: resolved.model,
    };
  }
  if (requested?.model !== undefined) {
    const resolved = resolveProviderModelSelection(providers, requested.model);
    if ("error" in resolved) return resolved;
    return {
      instanceId: resolved.providerInstanceId,
      model: resolved.model,
    };
  }

  const ready = providers.find((p) => p.enabled && p.status === "ready" && p.models.length > 0);
  const candidate =
    ready ?? providers.find((p) => p.enabled && p.status !== "disabled" && p.models.length > 0);
  if (candidate === undefined) {
    return {
      error:
        "No ready providers found on this Tempo server. Configure a provider in Tempo Settings or install a supported agent CLI.",
    };
  }
  const model = defaultModelForProvider(candidate);
  if (model === undefined) {
    return { error: `Provider '${providerDisplayName(candidate)}' has no models configured.` };
  }
  return {
    instanceId: ProviderInstanceId.make(candidate.instanceId),
    model: model.slug,
  };
}

const truncateOneLine = (text: string, maxLen = 88): string => {
  const oneLine = sanitizeTerminalText(text).replaceAll(/\s+/g, " ").trim();
  return oneLine.length > maxLen ? `${oneLine.slice(0, maxLen - 1)}…` : oneLine;
};

/**
 * Formats a non-message turn item into a concise single-line terminal status update,
 * or returns `undefined` if the item should not be printed as an activity line.
 */
export function formatTurnItemActivity(
  item: OrchestrationV2TurnItem,
  ansi: AnsiPalette,
): string | undefined {
  switch (item.type) {
    case "command_execution": {
      const cmd = truncateOneLine(item.input);
      const exitSuffix =
        item.exitCode !== undefined
          ? item.exitCode === 0
            ? ansi.green(" ✓")
            : ansi.red(` ✗ (exit ${item.exitCode})`)
          : "";
      const head = `  ${ansi.dim("⚙")} ${ansi.cyan("$")} ${ansi.dim(cmd)}${exitSuffix}`;
      if (item.exitCode !== undefined && item.exitCode !== 0 && item.output) {
        const tail = sanitizeTerminalText(item.output)
          .trim()
          .split("\n")
          .slice(-3)
          .map((l) => `    ${ansi.red("│")} ${ansi.dim(truncateOneLine(l, 96))}`)
          .join("\n");
        return tail.length > 0 ? `${head}\n${tail}` : head;
      }
      return head;
    }
    case "todo_list": {
      if (item.steps.length === 0) return undefined;
      const lines = item.steps.slice(0, 6).map((step) => {
        const box =
          step.status === "completed"
            ? ansi.green("☑")
            : step.status === "running"
              ? ansi.cyan("▸")
              : ansi.dim("☐");
        return `    ${box} ${ansi.dim(truncateOneLine(step.text, 80))}`;
      });
      return `  ${ansi.dim("☰ Plan:")}\n${lines.join("\n")}`;
    }
    case "file_change": {
      const stats =
        item.additions !== undefined || item.deletions !== undefined
          ? ` ${ansi.green(`+${item.additions ?? 0}`)} ${ansi.red(`-${item.deletions ?? 0}`)}`
          : "";
      return `  ${ansi.dim("✎")} ${ansi.dim(sanitizeSingleLine(item.fileName))}${stats}`;
    }
    case "file_search": {
      const pattern = item.pattern ? truncateOneLine(item.pattern, 60) : "files";
      return `  ${ansi.dim("⌕")} ${ansi.dim(`search ${pattern}`)}`;
    }
    case "web_search": {
      const query = item.patterns?.[0] ? truncateOneLine(item.patterns[0], 60) : "web";
      return `  ${ansi.dim("⌕")} ${ansi.dim(`web: ${query}`)}`;
    }
    case "dynamic_tool": {
      const toolName = sanitizeSingleLine(item.toolName ?? "tool");
      return `  ${ansi.dim("⚙")} ${ansi.dim(toolName)}`;
    }
    case "subagent": {
      const prompt = truncateOneLine(item.prompt, 64);
      const badge =
        item.status === "completed"
          ? ansi.green("done")
          : item.status === "failed"
            ? ansi.red("failed")
            : ansi.magenta(item.status);
      const childTag = item.childThreadId ? ` (${item.childThreadId.slice(0, 8)})` : "";
      return `  ${ansi.magenta("⚡")} ${ansi.bold(sanitizeSingleLine(item.providerInstanceId))}${childTag} [${badge}] ${ansi.dim(prompt)}`;
    }
    case "thread_created":
      return `  ${ansi.magenta("↳")} Spawned thread ${ansi.bold(sanitizeSingleLine(item.targetProviderInstanceId))}/${sanitizeSingleLine(item.targetModel)} (${item.targetThreadId.slice(0, 8)})`;
    case "error":
      return `  ${ansi.red("✗")} ${ansi.red(sanitizeSingleLine(item.failure.message))}`;
    case "system_notice":
      return `  ${ansi.yellow("ℹ")} ${ansi.dim(truncateOneLine(item.message, 120))}`;
    default:
      return undefined;
  }
}

export function formatProvidersList(
  providers: ReadonlyArray<ServerProvider>,
  active: ModelSelection | undefined,
  ansi: AnsiPalette,
): string {
  const lines: Array<string> = [ansi.bold("Available providers & models:")];
  const sorted = sortProvidersForPicker(providers);
  if (sorted.length === 0) {
    lines.push(ansi.dim("  (no providers found)"));
    return lines.join("\n");
  }
  for (const provider of sorted) {
    const isEnabled = provider.enabled && provider.status !== "disabled";
    const statusDot = !isEnabled
      ? ansi.dim("○")
      : provider.status === "ready"
        ? ansi.green("●")
        : provider.status === "warning"
          ? ansi.yellow("◐")
          : ansi.red("○");
    const statusLabel = isEnabled ? provider.status : "disabled (select in /model to enable)";
    const isCurrentProvider = active?.instanceId === provider.instanceId;
    lines.push(
      `  ${statusDot} ${ansi.bold(providerDisplayName(provider))} ${ansi.dim(`(${sanitizeSingleLine(provider.instanceId)})`)}: ${statusLabel}${isCurrentProvider ? ansi.cyan(" [active]") : ""}`,
    );
    if (isEnabled && provider.models.length > 0) {
      const previewModels = provider.models.slice(0, 8);
      for (const model of previewModels) {
        const isCurrentModel = isCurrentProvider && active?.model === model.slug;
        const marker = isCurrentModel ? ansi.cyan("▸ ") : "  ";
        lines.push(
          `    ${marker}${sanitizeSingleLine(model.slug)} ${ansi.dim(`(${sanitizeSingleLine(model.name)})`)}`,
        );
      }
      if (provider.models.length > previewModels.length) {
        lines.push(
          ansi.dim(`      … and ${provider.models.length - previewModels.length} more models`),
        );
      }
    }
  }
  lines.push(
    ansi.dim(
      "\nSwitch with: /model (interactive picker)  |  Delegate with: /delegate <provider[/model]> <task>",
    ),
  );
  return lines.join("\n");
}

export interface AgentListEntry {
  readonly threadId: ThreadId;
  readonly role: "root" | "delegated";
  readonly title: string;
  readonly provider: string;
  readonly model: string;
  readonly status: string;
  readonly branch: string | null;
}

export function formatAgentsList(
  entries: ReadonlyArray<AgentListEntry>,
  activeThreadId: ThreadId,
  ansi: AnsiPalette,
): string {
  const lines: Array<string> = [ansi.bold("Active agents in this session:")];
  if (entries.length === 0) {
    lines.push(ansi.dim("  (no agents)"));
    return lines.join("\n");
  }
  entries.forEach((entry, index) => {
    const isActive = entry.threadId === activeThreadId;
    const pointer = isActive ? ansi.cyan("▸") : " ";
    const statusColor =
      entry.status === "running" || entry.status === "starting" || entry.status === "preparing"
        ? ansi.yellow(entry.status)
        : entry.status === "completed" || entry.status === "idle"
          ? ansi.green(entry.status)
          : entry.status === "failed"
            ? ansi.red(entry.status)
            : ansi.dim(entry.status);
    const branchPart = entry.branch ? ansi.dim(` [${sanitizeSingleLine(entry.branch)}]`) : "";
    lines.push(
      `  ${pointer} [${index}] ${ansi.bold(sanitizeSingleLine(`${entry.provider}/${entry.model}`))} ${statusColor}${branchPart}: ${truncateOneLine(entry.title, 52)} ${ansi.dim(entry.threadId.slice(0, 8))}`,
    );
  });
  lines.push(
    ansi.dim(
      "\nSwitch with: /switch <index>  |  Spawn another: /delegate <provider[/model]> <task>",
    ),
  );
  return lines.join("\n");
}

export function formatSubagentUpdate(subagent: OrchestrationV2Subagent, ansi: AnsiPalette): string {
  const modelLabel = sanitizeSingleLine(
    subagent.model
      ? `${subagent.providerInstanceId}/${subagent.model}`
      : subagent.providerInstanceId,
  );
  const badge =
    subagent.status === "completed"
      ? ansi.green("completed")
      : subagent.status === "failed"
        ? ansi.red("failed")
        : ansi.magenta(subagent.status);
  const summary = truncateOneLine(subagent.title ?? subagent.prompt, 64);
  const child = subagent.childThreadId ? ansi.dim(` (${subagent.childThreadId.slice(0, 8)})`) : "";
  return `  ${ansi.magenta("⚡")} Agent ${ansi.bold(modelLabel)} [${badge}]${child}: ${summary}`;
}

export function completeCodeInput(
  line: string,
  providers: ReadonlyArray<ServerProvider>,
): readonly [ReadonlyArray<string>, string] {
  const trimmedStart = line.trimStart();
  if (!trimmedStart.startsWith("/")) {
    return [[], line];
  }

  // Completing the slash command name itself
  if (!trimmedStart.includes(" ")) {
    const matches = SLASH_COMMAND_NAMES.filter((cmd) => cmd.startsWith(trimmedStart.toLowerCase()));
    return [matches, trimmedStart];
  }

  const spaceIdx = trimmedStart.indexOf(" ");
  const cmd = trimmedStart.slice(0, spaceIdx).toLowerCase();
  const arg = trimmedStart.slice(spaceIdx + 1);

  if (cmd === "/mode") {
    const matches = VALID_RUNTIME_MODES.filter((m) => m.startsWith(arg.toLowerCase()));
    return [matches, arg];
  }

  if (cmd === "/model" || cmd === "/delegate" || cmd === "/spawn") {
    const candidates: Array<string> = [];
    for (const p of sortProvidersForPicker(providers)) {
      candidates.push(sanitizeSingleLine(p.instanceId));
      for (const m of p.models.slice(0, 12)) {
        candidates.push(sanitizeSingleLine(`${p.instanceId}/${m.slug}`));
      }
    }
    const lower = arg.toLowerCase();
    const matches = candidates.filter((c) => c.toLowerCase().startsWith(lower));
    return [matches, arg];
  }

  if (cmd === "/fanout" || cmd === "/orchestrate") {
    const lastComma = arg.lastIndexOf(",");
    const prefix = lastComma === -1 ? "" : arg.slice(0, lastComma + 1);
    const currentToken = (lastComma === -1 ? arg : arg.slice(lastComma + 1)).toLowerCase();
    const candidates = sortProvidersForPicker(providers).map(
      (p) => `${prefix}${sanitizeSingleLine(p.instanceId)}`,
    );
    const matches = candidates.filter((c) =>
      c.slice(prefix.length).toLowerCase().startsWith(currentToken),
    );
    return [matches, arg];
  }

  return [[], line];
}

export function formatCodeHelp(ansi: AnsiPalette): string {
  return [
    ansi.bold("Scout: Multi-provider terminal coding agent"),
    "",
    ansi.bold("Multi-Provider Orchestration"),
    `  ${ansi.cyan("/providers")}                     List available providers and models`,
    `  ${ansi.cyan("/model [provider/model]")}        Interactive model picker, or switch directly`,
    `  ${ansi.cyan("/delegate [--worktree <ref>] <provider[/model]> <task>")}`,
    `                                 Launch a parallel agent on another provider`,
    `  ${ansi.cyan("/fanout [--worktree <ref>] <p1,p2,...> <task>")}`,
    `                                 Run the same task across multiple providers in parallel`,
    `  ${ansi.cyan("/agents")}                        List active & delegated agent threads`,
    `  ${ansi.cyan("/wait")}                          Wait for running delegated agents and show summaries`,
    `  ${ansi.cyan("/switch <index|threadId|parent>")} Focus a different agent thread`,
    "",
    ansi.bold("Session & Workspace"),
    `  ${ansi.cyan("/diff")}                          Show git status and diff summary for this workspace`,
    `  ${ansi.cyan("/threads")}                       List recent threads in this project`,
    `  ${ansi.cyan("/resume <index|threadId>")}       Resume a recent thread and show its latest messages`,
    `  ${ansi.cyan("/new [title]")}                   Start a fresh thread in this project`,
    `  ${ansi.cyan("/mode [mode]")}                   Show or change permission mode`,
    `  ${ansi.cyan("/clear")}                         Clear the screen and redraw the header`,
    `  ${ansi.cyan("/stop")}                          Stop the active agent run (or press Ctrl+C)`,
    `  ${ansi.cyan("/status")}                        Show server, project, thread, and model info`,
    `  ${ansi.cyan("/exit")}                          Exit Scout`,
    "",
    ansi.dim(
      "Tips: Press Tab to autocomplete commands & models. End a line with \\ for multiline input. Or ask in plain English to delegate across providers.",
    ),
  ].join("\n");
}
