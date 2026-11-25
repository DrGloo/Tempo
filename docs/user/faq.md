# FAQ

## Is Tempo a harness?

No. A harness is what turns an LLM into an agent: it gives the model tools, a way to call them, runs them, and hands the results back. Claude Code is an interface plus a harness underneath (the Anthropic Agent SDK). Codex is the same split: the app plus the Codex App Server. Tempo uses those harnesses. It is not a harness, and it does not work without one.

Bring your own: Claude Code, Codex, Cursor, Grok Build, OpenCode, Google Antigravity, Kiro, Pi, Muse Code, or fx. [Provider setup](./install.md#providers)

## Why use Tempo instead of Claude Code or the Codex app?

- Bring your own subscription. Claude, Codex, and whatever else you already have installed.
- Every agent in one interface, with threads, terminals, and diffs together.
- Runs locally, with no telemetry.

[Install](./install.md)

## Can I use Tempo with my Claude Code subscription?

Yes.

## How much does Tempo cost?

Nothing. You bring your own subscription and keep paying your provider as you already do.

## Can I use an API key or OpenRouter instead of a subscription?

Yes. Add another provider instance in Settings and give it its own keys and endpoint. Claude has a full OpenRouter recipe. Your subscription setup stays untouched. [OpenRouter](./providers-claude.md#openrouter) · [Provider instances](./install.md#providers)

## Can I add several accounts for one provider?

A separate work account is fine. Setup for two: [Codex](./providers-codex.md#use-multiple-accounts) · [Claude](./providers-claude.md#separate-accounts-or-configurations). For a bigger pool, manage them outside Tempo with a self-hosted proxy like [CLIProxyAPI](https://github.com/router-for-me/CLIProxyAPI), and check your provider's terms first. After you set up a hub, Tempo can show its pooled limits under Usage. [Connect a hub](./usage.md#connect-a-cliproxyapi-hub)

## Does Tempo support local models?

Not directly. Tempo drives agent CLIs; if an agent you use can be pointed at a local model, Tempo uses whatever that agent is configured for.

## Does my code go to the Tempo authors?

No. Tempo collects no telemetry, analytics, or crash data and sends nothing to the Tempo authors. Your code and prompts go from your machine to the agent provider you chose (Anthropic, OpenAI, and so on), under that provider's terms.

## How do I use Tempo remotely?

Your agents run wherever the Tempo server runs: your desktop or another machine you control. Connect to it from another device over your local network or Tailscale. [Remote access](./remote-access.md)

## Worktrees are eating my disk. How do I clean them up?

Open **Settings → Worktrees → Cleanup** and turn on automatic worktree cleanup. You can also run it now from there. [Storage cleanup](./project-settings.md#storage-cleanup)

## Is there voice input?

Yes. On iPhone and Android, dictation uses on-device speech by default, with the option to use a paired environment. On macOS 26 or later, desktop users can choose Apple Speech directly under **On this Mac** or choose an environment. Web and other desktop users can enable dictation by choosing an environment. The transcript goes into your draft for review. See [Voice input](./voice-input.md).

## Does it work on Windows, Mac, and Linux?

Yes. One catch: there is no prebuilt `tempo` for Intel Macs, so use the desktop app or build it from source there. Windows users can also run agents inside WSL. [Install](./install.md)

## Why is my provider not showing up?

Almost always, the CLI is not installed or not on the `PATH` of the machine that runs the server. Log in on that machine first, like `codex login` or `claude auth login`. Still missing? Point **Binary path** at it in provider settings. Version managers often cause this. [Provider setup](./install.md#providers)
