# CLI reference (`tempo`)

The `tempo` command runs and manages Tempo servers, background services, remote access, threads, workflows, and diagnostics. Run `tempo --help` or `tempo <command> --help` for full flags.

See [Install Tempo](./install.md#command-line) for installation (`curl -fsSL https://tempo.codes/install.sh | sh`, `irm https://tempo.codes/install.ps1 | iex`, or `npx tempo@latest`).

## Running and connecting

| Command                        | Description                                                                                                                         |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| `tempo [path]` / `tempo start` | Start a foreground server and open the web app (optionally in a project directory).                                                 |
| `tempo serve`                  | Start the server without opening a browser (`--lan`, `--tailscale-serve`, `--host`, `--port`, `--base-dir`).                        |
| `tempo app [path]`             | Open a directory as a project/thread in the running desktop app.                                                                    |
| `tempo up`                     | Interactive setup for remote access (Tempo Connect and/or LAN) plus background service (`--connect`, `--lan`, `--no-lan`, `--yes`). |
| `tempo connect`                | Manage Tempo Connect (`tempo connect`, `--for <email>`, `request`, `status`, `login`, `logout`, `link`, `unlink`).                  |
| `tempo status`                 | Show how other devices can reach this host (`--json`).                                                                              |
| `tempo pair`                   | Generate a one-time pairing URL / QR code (`--tailscale`, `--scope <scope>`).                                                       |

## Background service and updates

| Command                  | Description                                                                                                                                         |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tempo service`          | Manage the background service (`install`, `status`, `restart`, `uninstall`, `protect [--undo]`). See [Background service](./background-service.md). |
| `tempo update [version]` | Update `tempo` and the service (`--channel nightly`, `--allow-downgrade`, `--yes`).                                                                 |
| `tempo install`          | Install this version as the `tempo` command. To install the background service, run `tempo service install`.                                        |
| `tempo uninstall`        | Remove the launcher, background service, and downloaded versions (keeps `~/.tempo/userdata` and `service.env`).                                     |

## Threads, projects, and workflows

| Command          | Description                                                                                                                                                                                                                                                    |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tempo thread`   | Script threads on the host (`start`, `send`, `show`, `configure`, `settle`, `unsettle`, `list`; supports `--wait`, `--json`, `--worktree`, `--local`, `--provider`, `--model`, `--option`). See [Host scripts](./outside-agents.md#host-scripts-tempo-thread). |
| `tempo project`  | Manage projects on the host (e.g. `tempo project add <path> --track <folder>`).                                                                                                                                                                                |
| `tempo workflow` | Start and steer durable workflows (`start`, `list`, `show`, `resume`, `cancel`, `questions`, `signal`, `withdraw`, `hooks`, `store`). See [Workflows](./workflows.md).                                                                                         |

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
| `tempo doctor`        | Inspect database size and reclaim disk space (`--dry-run`, `--fix`); names a settings file it cannot read. |
| `tempo browser setup` | One-time Linux host setup (AppArmor sandbox profile, libraries, fonts) for the headless preview browser.   |
| `tempo browser open`  | Open a URL in the thread's built-in browser or the default browser; Linux terminals use it as `BROWSER`.   |
| `tempo trace summary` | Summarize local server trace latency and errors (`--since 30m`, `--limit 50`).                             |
| `tempo triage`        | Launch Claude Code, Codex, or Antigravity in your terminal with the Tempo triage playbook.                 |
| `tempo feedback`      | Send or inspect agent feedback reports (`list [--json]`, `--kind`, `--subject`, `--expected`, `--actual`). |
