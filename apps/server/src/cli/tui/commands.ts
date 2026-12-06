// Slash command suggestions and help for the full-screen interface.
const SLASH_SUGGESTIONS: ReadonlyArray<{ readonly command: string; readonly description: string }> =
  [
    { command: "/threads", description: "Browse threads in every project (Ctrl+T)" },
    { command: "/model", description: "Open provider & model picker (Ctrl+O)" },
    { command: "/effort", description: "Set reasoning effort: /effort [level]" },
    { command: "/options", description: "Change model options" },
    { command: "/mode", description: "Switch permission mode" },
    { command: "/attach", description: "Attach a file to the next message: /attach <path>" },
    { command: "/detach", description: "Remove attachments: /detach [number]" },
    { command: "/queue", description: "Send after the running turn: /queue <message>" },
    { command: "/steer", description: "Send into the running turn: /steer <message>" },
    { command: "/promote", description: "Send a queued message now: /promote [number]" },
    { command: "/unqueue", description: "Cancel a queued message: /unqueue [number]" },
    { command: "/providers", description: "Browse all providers & models" },
    { command: "/delegate", description: "Launch a parallel agent: /delegate <provider> <task>" },
    {
      command: "/fanout",
      description: "Run multiple providers in parallel: /fanout <p1,p2> <task>",
    },
    { command: "/agents", description: "Switch between active & delegated agents" },
    { command: "/wait", description: "Wait for delegated agents (Esc stops waiting)" },
    { command: "/pending", description: "Reopen a pending approval or question" },
    { command: "/theme", description: "Switch TUI color theme" },
    { command: "/diff", description: "Refresh workspace git diff summary" },
    { command: "/new", description: "Start a fresh session (Ctrl+N)" },
    { command: "/clear", description: "Clear transcript view" },
    { command: "/stop", description: "Stop the running agent (Ctrl+C)" },
    { command: "/help", description: "Show commands & shortcuts" },
    { command: "/exit", description: "Quit Tempo Code (Ctrl+Q)" },
  ];

export function slashSuggestions(text: string) {
  if (!text.startsWith("/") || /\s/.test(text)) return [];
  return SLASH_SUGGESTIONS.filter((entry) => entry.command.startsWith(text.toLowerCase()));
}

export const TUI_HELP =
  "Shortcuts: Ctrl+T threads · Ctrl+P palette · Ctrl+O provider/model · Ctrl+B sidebar · Ctrl+N new · Ctrl+C stop · Ctrl+Q quit · While a run is active, Enter steers it (or queues if it cannot be steered) and Ctrl+S does the other · Commands: /threads, /model, /effort, /options, /mode, /attach, /detach, /queue, /steer, /promote, /unqueue, /stop, /providers, /delegate, /fanout, /agents, /wait, /pending, /theme, /diff, /new";
