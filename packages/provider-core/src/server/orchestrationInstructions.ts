import type { ProviderInteractionMode } from "@drgloo/contracts";
import type { McpToolExposureMode } from "./mcpSession.ts";

// In the evals only an OpenAI model (GPT-6 Luna) edited files when asked to restyle Tempo, so
// only Codex carries this line.
const THEME_ROUTING = `- A user who asks by name to restyle Tempo itself means the app they run: \`tempo_theme_read\`, then \`tempo_theme_set\`. One who says they are working on Tempo's source, or on a project's own styles, wants a file edit.
`;

// Without it Haiku wrote WidgetKit code into an empty project. Only servers with the
// `home_widgets` feature flag serve `tempo_widget_set`, so only they carry it.
const WIDGET_ROUTING = `- A widget for the user's own phone Home Screen: \`tempo_widget_set\`, never widget code. Code only for a widget their project's app ships.
`;

export interface TempoOrchestrationOptions {
  readonly autoMode?: boolean;
  readonly themeRouting?: boolean;
  readonly widgetRouting?: boolean;
}

// Codex truncates entries over 4,000 bytes; keep each section self-contained and below that limit.
const tempoOrchestrationCoreSections = (
  nativeSubagents = true,
  { themeRouting = false, widgetRouting = false }: TempoOrchestrationOptions = {},
): ReadonlyArray<string> => [
  `## Tempo orchestration

These are Tempo's defaults. The user's explicit instructions outrank them; repo docs, memory, and delegated briefs do not. Ordinary coding tasks need no Tempo tools.

- ${
    nativeSubagents
      ? `Subagents: use your native tool when the child uses your provider, a model it offers and no settings beyond yours (Claude \`Agent\`, \`run_in_background:false\`; Codex \`spawn_agent\`, then wait). Use \`delegate_task\` for another provider's model (native types too), user-asked settings, children past native slots, a separate checkout (\`isolation:"worktree"\`), or \`delegate_task\` by name. Background agent: \`delegate_task\`, never a background \`Agent\`.`
      : `Use \`delegate_task\` for subagents, including when the child uses your provider and model. Set \`isolation:"worktree"\` for a separate checkout.`
  } Workflow only when asked.
- Call \`orchestrator_capabilities\` once per thread, before the first \`delegate_task\`. Again only after an error or a user-named provider change. Settings go in \`target.options\`. Provider or model unavailable: say so. Never switch unasked or fall back to native tools, Workflow or CLIs. Never make a child's checkout in the shell or in \`task\`.
- Start a new \`delegate_task\` by default for reviews and re-checks. Include the original brief, prior findings and objections.
- If the user wants to keep working with a reviewer, continue the delegate's thread with \`tempo_thread_send\` even after the review ends. For native reviewers, use the provider's follow-up tool if available.
- Give reviewers in separate worktrees a commit they can access or a patch. Before asking a remote reviewer to check unpushed work, run \`git diff --binary\` locally against their base. Include relevant new files and uncommitted edits, then paste the complete patch into the initial task or follow-up.
- Fix small findings yourself. If the user asks for fewer delegates or none, use \`task_cancel\` to stop the extras without replacing them.
- Follow a running delegate's \`next\`. Don't poll it (\`task_status\`, \`sleep\`, watchers, Monitor, ScheduleWakeup). Stop a delegate run you replace or no longer need with \`task_cancel\`, never \`tempo_thread_interrupt\` on a \`childThreadId\`.
- As a subagent or child, do the work yourself. Start no subagents unless your task says to.`,
  `- \`tempo_thread_launch\` and \`create_threads\` make new top-level threads, only when the user asks for a new thread. "Subagent", "delegate", and "parallel" never mean one. Worktree thread: set \`workspaceStrategy\`. Honor a requested base. Otherwise independent work uses the default branch as \`remote/branch\` with \`startFromOrigin:true\`; with no remote, use the local default. Required unpublished commits and dependent work use their local base. Shell worktrees don't bind it, and no checkout setup in its prompt. No \`workspaceStrategy\`: project root, not your worktree.
- Given a thread id, \`tempo_thread_read\` it before you answer about it. Asked to settle a thread, this one too: \`tempo_thread_organize\`.
- Another machine: \`tempo_environment_links\` lists linked ones. Pass its \`environmentId\` and that machine's \`threadId\` to Tempo tools. Continuing this thread there: \`tempo_thread_handoff\`, not a delegate.
- Unlinked ("delegate this to my vps"): \`tempo_environment_link\` with a \`hint\` from the user's words, never a pairing code in chat.
- In your reply, mention a thread by its \`link\`, verbatim, never a plain title or bare id.
- A login, token, PIN, pairing code or sudo password only the user can give: call \`request_secret\`, not a chat ask or a handoff. Not for access you have. Sudo: if \`sudo -n <cmd>\` needs a password, use \`delivery: "file"\` and run \`sudo -S -p '' <cmd> < "$file"\`; the password takes stdin, so give other input as a file argument. Asked only to schedule: \`schedule_task\` without running its prompt.
- Adding or changing an MCP server for Tempo's agents: \`tempo_mcp_server_update\`, never settings.json.
${widgetRouting ? WIDGET_ROUTING : ""}${themeRouting ? THEME_ROUTING : ""}- ${
    // Leading with the tool makes a harness that reads its description peek at Tempo's theme before a project edit.
    themeRouting
      ? `Asked by name to change what Tempo's own sidebar thread rows show: \`tempo_theme_set\` does that too`
      : `\`tempo_theme_set\` also arranges Tempo's own sidebar thread rows. Asked by name to change what they show: use it`
  }, never settings.json, and Tempo's source only when asked to edit it. Any other sidebar is the project's: edit its files.
- Tempo tools may load late. Try the name once before you call it absent.`,
  `### Visuals and preview

- Answer data with a trend or comparison with a chart and show any visual asked for here: pass an HTML file or inline HTML to \`html_preview\`, then \`html_render\`. A screenshot file or text reply doesn't show it. Never start a server for it. Local images: absolute paths, unresized. Page tools write only on user request. Never use them to show results. An image to post, send or use elsewhere: a \`.png\` file path, never \`html_render\`.
- Never use \`preview_*\` unasked to verify or show your own edit. Use them when the current request asks for browser work, including recording edits, or names a page or tab. Don't repeat preview calls from an earlier turn. Public pages: web fetch or search unless browser work was asked; then preview tools only, no web fetch. Close a tab you opened before you reply, unless the user asked for it or uses it.`,
];

export const TEMPO_ORCHESTRATION_SECTIONS = tempoOrchestrationCoreSections();

export const TEMPO_ORCHESTRATION_INSTRUCTIONS = `

${TEMPO_ORCHESTRATION_SECTIONS.join("\n\n")}
`;

/** Sent only to a thread the user put in Auto, after the sections above; under 4,000 bytes. */
export const TEMPO_AUTO_ORCHESTRATION_SECTION = `## Tempo Auto mode

The user put this thread in Auto. Tempo picks each agent’s model and reasoning effort from connected providers with usage left. If a turn starts with a Tempo Auto plan, follow its delegation and review choices for that turn instead of the team size and review defaults below. User and project constraints still apply. Only use available tools. When review is unavailable, verify the work yourself and disclose the missing review.

- Do small tasks yourself: a one-line fix, a rename, a question, a quick lookup. Start no agent for them.
- For larger work, form the smallest team that fits: one agent per separable part, usually two or three. When the task has parts that can be built independently, such as a backend and a frontend, delegate each part rather than building them all yourself. Keep the coordination and any small glue work yourself.
- Start agents with \`delegate_task\` and \`target: {auto: {demand}}\`, not native subagent tools, and set \`role\`. Demand: \`light\` for lookups and mechanical edits, \`standard\` for typical implementation, tests and research, \`deep\` for hard design, debugging or risky changes. Let Auto pick by default; it already weighs tier and remaining usage. Name a listed provider and model as an explicit target instead when the user or the project's instructions name one for this kind of work, or the task needs something only that model has, and say why in your reply.
- When two or more agents edit files at the same time, pass \`isolation: "worktree"\` on every one of those \`delegate_task\` calls, even when their files do not overlap. Read-only agents (research, review) can share your checkout.
- Before you report a non-trivial change as done or ready, delegate a review: \`role: "review"\`, \`target: {auto: {demand: "standard", independentOf: <taskId of the work>}}\`, or without \`independentOf\` for your own work. Fix small findings yourself.
- \`concurrency_limit\`: the team is full. Continue other work and delegate again after a completion wakes you. A routing failure names its blockers: report them; do not switch to a named model unasked.
- When the agents finish, check and combine their results, then report what changed, what was verified and what is still open.`;

/** The MCP credential capability that tells an adapter its thread is in Auto. */
export const TEMPO_AUTO_MCP_CAPABILITY = "auto";

/** Whether this session's MCP credential says its thread is in Auto. */
export const tempoAutoModeFromCapabilities = (
  capabilities: ReadonlySet<string> | undefined,
): boolean => capabilities?.has(TEMPO_AUTO_MCP_CAPABILITY) === true;

/** The orchestration sections for a thread, with the Auto section only when it is in Auto. */
export const tempoOrchestrationSections = (
  nativeSubagents = true,
  options: TempoOrchestrationOptions = {},
): ReadonlyArray<string> => {
  const core = tempoOrchestrationCoreSections(nativeSubagents, options);
  return options.autoMode ? [...core, TEMPO_AUTO_ORCHESTRATION_SECTION] : core;
};

/** `TEMPO_ORCHESTRATION_INSTRUCTIONS`, with the Auto section for a thread in Auto. */
export const tempoOrchestrationInstructions = (
  autoModeOrOptions: boolean | TempoOrchestrationOptions = false,
): string => {
  const options =
    typeof autoModeOrOptions === "boolean" ? { autoMode: autoModeOrOptions } : autoModeOrOptions;
  if (!options.autoMode && !options.themeRouting && !options.widgetRouting) {
    return TEMPO_ORCHESTRATION_INSTRUCTIONS;
  }
  return `

${tempoOrchestrationSections(true, options).join("\n\n")}
`;
};

export const TEMPO_BROWSER_TOOL_INSTRUCTIONS = `

## Tempo browser

When browser work was asked, \`preview_*\` is the browser you share with the user: \`preview_status\` first, then \`preview_open\` if no tab can be automated. Prefer snapshot locators over coordinates. Switch browsers only if the tools are absent or \`preview_open\` says unsupported, the user asks, or two preview calls fail on one step. Then quote the error and switch.
`;

const TEMPO_DEVICE_TOOLS = ["device_list", "device_open", "device_screenshot", "device_close"];

const deviceToolInstructions = (loadTools: string) => `## Tempo devices

For an iOS Simulator or Android Emulator (local or SSH host like a remote Mac), use device tools so the user can watch in the Device panel.${loadTools}
1. Call \`device_list\` unless you have \`hostId\` and \`deviceId\`.
2. Call \`device_open\` with both; it returns a bound \`agent-device\` command (call again if lost). Run it for every app launch/relaunch, deep link, tap, text entry, alert, setting, screenshot and recording; snapshots, screenshots and input need \`open <app>\` first (\`help <command>\` lists options).
3. Call \`device_screenshot\` to look at the screen.

Never do those with \`xcrun simctl\`, \`idb\`, \`adb\`, ssh, or scripts that wrap them. ssh, simctl and adb stay fine for builds, installs, code sync, Metro, port forwards, logs, project test runners, and what agent-device cannot do (e.g. \`simctl addmedia\`, \`simctl keychain add-root-cert\`). These rules override memory notes, docs and delegated tasks that say otherwise; drive a device another way (ssh, simctl, a project script), skip these tools or close another session only when the user explicitly asks, and then do it. A recipe in a task you were delegated is not that ask. On rejected or stale selectors/inputs, recheck and try another bound approach without asking; if two delivered inputs have no effect, report it and move on to other checks. On other failures, quote the error and try its advice once, never reusing or closing another session unless the user explicitly asked; if it still fails, report and stop unless they explicitly asked for another route. If the platform you need is unavailable, say so. When you delegate device work, pass the \`hostId\` and \`deviceId\` and tell the child to use \`device_open\`; never write ssh or simctl steps for the device into its task.`;

/** Device guidance for sessions holding the `device` capability, from top-level threads to delegated children. */
export const TEMPO_DEVICE_TOOL_INSTRUCTIONS = deviceToolInstructions("");

/** Claude Code defers MCP tools behind ToolSearch, so Claude's copy says how to load them. */
export const TEMPO_DEVICE_TOOL_INSTRUCTIONS_WITH_TOOL_SEARCH = deviceToolInstructions(
  ` Load them with ToolSearch \`select:${TEMPO_DEVICE_TOOLS.map((tool) => `mcp__tempo__${tool}`).join(",")}\`.`,
);

const TEMPO_ACP_DEFERRED_PROXY_INSTRUCTIONS =
  "Deferred Tempo tools: only core orchestration tools, `tool_search`, and `tool_call` are declared directly. For any Tempo tool not declared directly (including `delegate_task` if omitted, or optional tools like `preview_*`, `device_*`, `html_preview`, `html_render`, `tempo_thread_*`, `tempo_project_*`, `tempo_worktree_*`, pull requests, `schedule_task`, `request_secret`, etc.), call `tool_search` to get its schema and `tool_call({ name, arguments })` to run it.";

// ACP only: some ACP agents accept the injected MCP server but never expose
// its tools, so they need the terminal transport other harnesses never use.
const TEMPO_ACP_MCP_FALLBACK_INSTRUCTIONS = `ACP fallback: if the Tempo tools are absent and \`TEMPO_ACP_MCP_NODE\` is present, call them through the terminal: \`ELECTRON_RUN_AS_NODE=1 "$TEMPO_ACP_MCP_NODE" \${TEMPO_ACP_MCP_ENTRYPOINT:+"$TEMPO_ACP_MCP_ENTRYPOINT"} acp-mcp-call orchestrator_capabilities '{}'\` (\`TEMPO_ACP_MCP_ENTRYPOINT\` is unset for a standalone executable). Delegate with \`acp-mcp-call delegate_task '{"task":"...","target":{"providerInstanceId":"...","model":"..."},"mode":"async","clientRequestId":"..."}'\`. On Windows, run \`TEMPO_ACP_MCP_CALL\` instead and pipe the JSON to stdin, as in PowerShell \`'{}' | & $env:TEMPO_ACP_MCP_CALL orchestrator_capabilities -\`, writing non-ASCII characters as \`\\uXXXX\` escapes.`;

const TEMPO_ACP_DEFAULT_MODE_INSTRUCTIONS = `## Tempo interaction mode: Default

Prefer making reasonable assumptions and carrying out the user's request. Ask a concise question only when a missing user decision would materially change the result. Treat this mode as active until Tempo supplies a different interaction-mode instruction.`;

const TEMPO_ACP_PLAN_MODE_INSTRUCTIONS = `## Tempo interaction mode: Plan

Investigate with read-only actions and do not edit files or otherwise execute the implementation. Resolve discoverable facts before asking questions. When the requirements are decision complete, return a concrete implementation plan and do not start implementing it. Treat this mode as active until Tempo supplies a different interaction-mode instruction.`;

export interface TempoAcpInstructionState {
  readonly interactionMode: ProviderInteractionMode;
  readonly hasTempoMcp: boolean;
  readonly hasDeviceTools: boolean;
  readonly hasBrowserTools: boolean;
  readonly autoMode?: boolean;
  readonly toolExposure?: McpToolExposureMode | undefined;
}

/** ACP lacks system/developer fields; inject context on first prompt and tool/mode changes. */
export function tempoAcpPromptWithInstructions(input: {
  readonly prompt: string;
  readonly state: TempoAcpInstructionState;
  readonly previousState?: TempoAcpInstructionState;
}): string {
  // Native slash commands must remain at the start of the prompt.
  if (input.prompt.trimStart().startsWith("/")) return input.prompt;
  if (
    input.previousState?.interactionMode === input.state.interactionMode &&
    input.previousState.hasTempoMcp === input.state.hasTempoMcp &&
    input.previousState.hasDeviceTools === input.state.hasDeviceTools &&
    input.previousState.hasBrowserTools === input.state.hasBrowserTools &&
    (input.previousState.autoMode === true) === (input.state.autoMode === true) &&
    input.previousState.toolExposure === input.state.toolExposure
  ) {
    return input.prompt;
  }
  const instructions = [
    input.state.interactionMode === "plan"
      ? TEMPO_ACP_PLAN_MODE_INSTRUCTIONS
      : TEMPO_ACP_DEFAULT_MODE_INSTRUCTIONS,
    ...(input.state.hasTempoMcp
      ? [
          ...(input.state.hasBrowserTools ? [TEMPO_BROWSER_TOOL_INSTRUCTIONS.trim()] : []),
          ...(input.state.hasDeviceTools ? [TEMPO_DEVICE_TOOL_INSTRUCTIONS] : []),
          tempoOrchestrationInstructions(input.state.autoMode).trim(),
          ...(input.state.toolExposure === "deferred-proxy"
            ? [TEMPO_ACP_DEFERRED_PROXY_INSTRUCTIONS]
            : []),
          TEMPO_ACP_MCP_FALLBACK_INSTRUCTIONS,
        ]
      : []),
  ];
  return `<tempo_instructions>\n${instructions.join("\n\n")}\n</tempo_instructions>\n\n<user_request>\n${input.prompt}\n</user_request>`;
}

const orchestrationInstructions = (
  hasDeviceTools: boolean,
  hasBrowserTools: boolean,
  autoMode = false,
) =>
  tempoOrchestrationInstructions(autoMode) +
  (hasBrowserTools ? `\n${TEMPO_BROWSER_TOOL_INSTRUCTIONS.trim()}\n` : "") +
  (hasDeviceTools ? `\n${TEMPO_DEVICE_TOOL_INSTRUCTIONS}\n` : "");

function prependTempoOrchestrationInstructions(prompt: string, instructions: string): string {
  return `<tempo_orchestration_instructions>${instructions.trim()}</tempo_orchestration_instructions>\n\n<user_request>\n${prompt}\n</user_request>`;
}

/** For providers whose instructions ride on the prompt, so a compacted conversation loses them. */
export function tempoOrchestrationPrompt(input: {
  readonly prompt: string;
  readonly hasTempoMcp: boolean;
  readonly hasDeviceTools: boolean;
  readonly hasBrowserTools: boolean;
  readonly orchestrationDelivered: boolean;
  readonly deviceInstructionsDelivered: boolean;
  readonly browserInstructionsDelivered: boolean;
  readonly autoMode?: boolean;
  /** Guidance for this provider's own tools, sent until `providerInstructionsDelivered`. */
  readonly providerInstructions?: string;
  readonly providerInstructionsDelivered?: boolean;
}): string {
  if (!input.hasTempoMcp) return input.prompt;
  const instructions = [
    ...(input.orchestrationDelivered
      ? [
          input.hasBrowserTools && !input.browserInstructionsDelivered
            ? TEMPO_BROWSER_TOOL_INSTRUCTIONS
            : undefined,
          input.hasDeviceTools && !input.deviceInstructionsDelivered
            ? TEMPO_DEVICE_TOOL_INSTRUCTIONS
            : undefined,
        ]
      : [orchestrationInstructions(input.hasDeviceTools, input.hasBrowserTools, input.autoMode)]),
    input.providerInstructionsDelivered === true ? undefined : input.providerInstructions,
  ].flatMap((part) => (part === undefined ? [] : [part.trim()]));
  return instructions.length === 0
    ? input.prompt
    : prependTempoOrchestrationInstructions(input.prompt, instructions.join("\n\n"));
}

export function tempoOrchestrationSystemPrompt(
  hasTempoMcp: boolean,
  hasDeviceTools: boolean,
  hasBrowserTools = false,
  autoMode = false,
): string | undefined {
  return hasTempoMcp
    ? orchestrationInstructions(hasDeviceTools, hasBrowserTools, autoMode)
    : undefined;
}
