<p align="center">
  <img src="./assets/prod/tempo-black-web-icon-192x192.png" width="80" height="80" alt="Tempo logo" />
</p>

<h1 align="center">Tempo</h1>

<p align="center">A local-first control plane for coding agents.</p>

Tempo runs the coding agents installed on your machine and gives them one fast interface. It works with Claude Code, Codex, Cursor, OpenCode, Grok Build, Antigravity, Kiro, Pi, Muse Code, fx, and any [ACP](./docs/user/providers-acp.md) agent.

## Local only, no telemetry

- Tempo runs on your computer. Your threads, settings, and credentials stay in Tempo's local data directory.
- Tempo collects no telemetry, analytics, or crash reports, and sends nothing to the Tempo authors.
- The agents you connect (Anthropic, OpenAI, and others) receive your prompts and code under their own terms.
- Tempo does not resell tokens. It drives the agents you are already signed in to.

## What you get

- **Every agent in one place.** Change models in the middle of a thread, or let one agent hand a task to another.
- **Git built in.** Each thread can work in its own worktree. Review the diff, then commit, push, and open a pull request.
- **Desktop and web.** The desktop app bundles the server; the same UI also runs in a browser against a server on your machine.

## Develop

Install [Vite+](https://viteplus.dev/guide/) (`vp` provides the pinned Node version), then from the repository root:

```sh
vp i
vp run dev            # server + web
vp run dev:desktop    # Electron app
```

Open the pairing URL printed by the dev runner. The [development runbook](./docs/operations/00_development.md) covers ports, test data, and checks, and the [architecture overview](./docs/internals/01_architecture.md) explains how the pieces fit together.

## Build

Unsigned local desktop builds write to `release/`:

```sh
vp run dist:desktop:dmg     # macOS
vp run dist:desktop:linux   # Linux
vp run dist:desktop:win     # Windows
```

Before sending changes, run `vp run check:changed`.

## Documentation

- [Install and first run](./docs/user/install.md)
- [Permission modes](./docs/user/permission-modes.md)
- [Auto mode](./docs/user/auto-mode.md)
- [Source control](./docs/user/source-control.md)
- [Connect outside agents over MCP](./docs/user/outside-agents.md)
- [All docs](./docs/README.md)

## License

The source code is licensed under the [MIT License](./LICENSE).
