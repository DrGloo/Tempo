# CLI reference (`tempo`)

The `tempo` command runs and manages Tempo servers, background services, remote access, threads, workflows, and diagnostics. Run `tempo --help` or `tempo <command> --help` for full flags.

See [Install Tempo](./install.md#command-line) for installation (`curl -fsSL https://tempo.codes/install.sh | sh`, `irm https://tempo.codes/install.ps1 | iex`, or `npx tempo@latest`).

## Running and connecting

| Command                        | Description                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `tempo [path]` / `tempo start` | Start a foreground server and open the web app (optionally in a project directory).                                                                                                                                                                                                                                                                                            |
| `tempo code [path]`            | Open the interactive multi-provider Tempo CLI coding agent in your terminal (connects to the running server or auto-starts one; supports streaming Markdown, Tab completion, `--provider`, `--model`, `--mode`, `--worktree`, `--thread`, `--prompt` / `-p`, `--once`, and `/providers`, `/model`, `/delegate`, `/fanout`, `/wait`, `/agents`, `/switch`, `/diff`, `/resume`). |
| `tempo serve`                  | Start the server without opening a browser (`--lan`, `--tailscale-serve`, `--host`, `--port`, `--base-dir`).                                                                                                                                                                                                                                                                   |
| `tempo app [path]`             | Open a directory as a project/thread in the running desktop app.                                                                                                                                                                                                                                                                                                               |
| `tempo up`                     | Interactive setup for remote access (Tempo Connect and/or LAN) plus background service (`--connect`, `--lan`, `--no-lan`, `--yes`).                                                                                                                                                                                                                                            |
| `tempo connect`                | Manage Tempo Connect (`tempo connect`, `status`, `login`, `logout`, `link`, `unlink`).                                                                                                                                                                                                                                                                                         |
| `tempo status`                 | Show how other devices can reach this host (`--json`).                                                                                                                                                                                                                                                                                                                         |
| `tempo pair`                   | Generate a one-time pairing URL / QR code (`--tailscale`, `--scope <scope>`).                                                                                                                                                                                                                                                                                                  |

## Background service and updates

| Command                             | Description                                                                                                                                         |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tempo service`                     | Manage the background service (`install`, `status`, `restart`, `uninstall`, `protect [--undo]`). See [Background service](./background-service.md). |
| `tempo update [version]`            | Update `tempo` and the service (`--channel nightly`, `--allow-downgrade`, `--yes`).                                                                 |
| `tempo install` / `tempo uninstall` | Install or remove the `tempo` launcher and background service (keeps `~/.tempo/userdata`).                                                          |

## Threads, projects, and workflows

| Command          | Description                                                                                                                                                                                                      |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tempo thread`   | Script threads on the host (`start`, `send`, `show`, `list`; supports `--wait`, `--json`, `--worktree`, `--provider`, `--model`, `--option`). See [Host scripts](./outside-agents.md#host-scripts-tempo-thread). |
| `tempo project`  | Manage projects on the host (e.g. `tempo project add <path> --track <folder>`).                                                                                                                                  |
| `tempo workflow` | Start and steer durable workflows (`start`, `list`, `show`, `resume`, `cancel`, `questions`, `signal`, `withdraw`, `hooks`, `store`). See [Workflows](./workflows.md).                                           |

## Environments, auth, themes, and policy

| Command             | Description                                                                                                                                               |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tempo environment` | Link or manage peer environments (`tempo environment link <addr> --pairing-code <code> --access <mode>`, `--from <file>`).                                |
| `tempo auth`        | Manage pairing codes, sessions, and Tempo Connect device approvals (`pairing create`, `session list/revoke/issue`, `connect-device list/approve/revoke`). |
| `tempo theme`       | Manage server-published themes (`set <id>`, `clear`, `show`). See [Appearance](./appearance.md#environment-themes).                                       |
| `tempo policy`      | Validate, inspect, and generate MDM/GPO templates for [managed policies](./managed-policy.md) (`check`, `show`, `settings`, `templates`).                 |

## Diagnostics and maintenance

| Command               | Description                                                                                                |
| --------------------- | ---------------------------------------------------------------------------------------------------------- |
| `tempo doctor`        | Inspect database size and reclaim disk space (`--dry-run`, `--fix`).                                       |
| `tempo browser setup` | One-time Linux host setup (AppArmor sandbox profile, libraries, fonts) for the headless preview browser.   |
| `tempo trace summary` | Summarize local server trace latency and errors (`--since 30m`, `--limit 50`).                             |
| `tempo triage`        | Launch Claude Code, Codex, or Antigravity in your terminal with the Tempo triage playbook.                 |
| `tempo feedback`      | Send or inspect agent feedback reports (`list [--json]`, `--kind`, `--subject`, `--expected`, `--actual`). |
