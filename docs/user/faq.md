# FAQ

## Is Tempo a harness?

No. A harness is what turns an LLM into an agent: it gives the model tools, a way to call them, runs them, and hands the results back. Claude Code is an interface plus a harness underneath (the Anthropic Agent SDK). Codex is the same split: the app plus the Codex App Server. Tempo uses those harnesses. It is not a harness, and it does not work without one.

Bring your own: Claude Code, Codex, Cursor, Grok Build, OpenCode, Google Antigravity, Kiro, Pi, Muse Code, fx, or any [ACP agent](./providers-acp.md). See [Provider setup](./install.md#providers).

## Why use Tempo instead of Claude Code or the Codex app?

- **Bring your own subscription**: Use Claude, Codex, and every other agent you already have installed in one place.
- **Every agent in one interface**, with threads, terminals, and diffs together.
- **Remote-ready**: Run `tempo up` on a box and drive it from your local network or Tailscale.
- **Native mobile app**: Approve steps, review PRs, and steer threads from iOS and Android.
- **Local first**: Runs on your machine with no telemetry to Tempo.

[Install](./install.md)

## Can I use Tempo with my Claude Code subscription?

Yes.

## How much does Tempo cost?

Nothing. You bring your own subscription and keep paying your provider as you already do.

## Can I use an API key or OpenRouter instead of a subscription?

Yes. Add another provider instance in **Settings → Providers** and give it its own keys and endpoint. Claude has a full OpenRouter recipe. Your subscription setup stays untouched. [OpenRouter](./providers-claude.md#openrouter) · [Provider instances](./install.md#providers)

## Can I fork or redistribute Tempo?

Yes, for the source code. The [MIT License](https://github.com/drgloo/tempo/blob/main/LICENSE) covers source code only—not Tempo's trademarks, name, wordmark, logos, or icons. Any public fork or build must use its own branding and clearly state that it is unofficial and not affiliated with Tempo Tools, Inc. See [TRADEMARK.md](https://github.com/drgloo/tempo/blob/main/TRADEMARK.md).

## Can I add several accounts for one provider?

A separate work account is fine. Tempo intentionally does not include an automatic multi-account switcher to avoid risking provider terms-of-service issues. Setup for two: [Codex](./providers-codex.md#use-multiple-accounts) · [Claude](./providers-claude.md#multiple-accounts-and-presets). For a bigger pool, manage accounts outside Tempo with a self-hosted proxy like [CLIProxyAPI](https://github.com/router-for-me/CLIProxyAPI), and check your provider's terms first. After you set up a hub, Tempo can show its pooled limits under Usage. [Connect a hub](./usage.md#connect-a-cliproxyapi-hub)

## Why is my Claude 5-hour limit draining so fast?

Since v0.1.7, Claude in Tempo drains your 5-hour limit at the same rate as Claude Code directly (an earlier Anthropic Agent SDK discrepancy has been resolved). If you still see it, [update Tempo](./updating.md) on the machine running your agents.

## Does Tempo support local models?

Not directly. Tempo drives agent CLIs; if an agent you use can be pointed at a local model or custom endpoint, add a provider instance with the right environment variables. See [OpenRouter for Claude](./providers-claude.md#openrouter-and-local-routers) and [Providers](./install.md#providers).

## Does my code go to the Tempo authors?

No. Tempo collects no telemetry, analytics, or crash data and sends nothing to the Tempo authors. Your code and prompts go from your machine to the agent provider you chose (Anthropic, OpenAI, and so on), under that provider's terms.

## How do I use Tempo remotely?

Your agents run wherever the Tempo server runs: your desktop or another machine you control. Connect from another device over your local network or Tailscale. See [Remote access](./remote-access.md).

## How do I use Tempo on my phone?

Build the mobile app from source ([Mobile app](./install.md#mobile-app)) or use a published build when available, then connect with a pairing link or LAN/Tailscale. The phone is a remote control—the host runs the agents and must stay on. See [Remote access](./remote-access.md).

## Will I get banned for using my subscription?

No. Tempo stays within the terms of service of Claude Code, Codex, Google Antigravity, Grok Build, and official ACP bindings when you use each provider as documented.

## Worktrees are eating my disk. How do I clean them up?

Enable automatic cleanup or run **Delete now** in **Settings → Worktrees → Cleanup**. See [Storage cleanup](./project-settings.md#storage-cleanup).

## Is there voice input?

Yes—on-device speech on iOS, Android, and macOS 26+ desktop, or via a paired environment on web/desktop/mobile. See [Voice input](./voice-input.md).

## Does it work on Windows, Mac, and Linux?

Yes, all three (desktop app and CLI). Note: there is no standalone `tempo` binary for Intel Macs (use the desktop app or build from source there), and Windows users can also run agents inside WSL. See [Install](./install.md).

## Why is my provider not showing up?

Usually the provider CLI is not installed, not signed in, or not on the `PATH` of the **server machine** (especially with version managers). Authenticate on the server machine first (e.g. `codex login` or `claude auth login`) and set **Binary path** in **Settings → Providers** if needed. See [Provider setup](./install.md#providers).
