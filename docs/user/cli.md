# CLI reference (`tempo`)

The `tempo` command runs and manages Tempo servers, background services, remote access, threads, workflows, and diagnostics. Run `tempo --help` or `tempo <command> --help` for full flags.

See [Install Tempo](./install.md#command-line) for installation (`curl -fsSL https://tempo.codes/install.sh | sh`, `irm https://tempo.codes/install.ps1 | iex`, or `npx tempo@latest`).

## Running and connecting

| Command                        | Description                                                                                                                         |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| `tempo [path]` / `tempo start` | Start a foreground server and open the web app (optionally in a project directory).                                                 |
| `tempo code [path]`            | Work with your agents in a full-screen terminal interface. See [Terminal coding](#terminal-coding-tempo-code).                      |
| `tempo serve`                  | Start the server without opening a browser (`--lan`, `--tailscale-serve`, `--host`, `--port`, `--base-dir`).                        |
| `tempo app [path]`             | Open a directory as a project/thread in the running desktop app.                                                                    |
| `tempo up`                     | Interactive setup for remote access (Tempo Connect and/or LAN) plus background service (`--connect`, `--lan`, `--no-lan`, `--yes`). |
| `tempo connect`                | Manage Tempo Connect (`tempo connect`, `status`, `login`, `logout`, `link`, `unlink`).                                              |
| `tempo status`                 | Show how other devices can reach this host (`--json`).                                                                              |
| `tempo pair`                   | Generate a one-time pairing URL / QR code (`--tailscale`, `--scope <scope>`).                                                       |

## Terminal coding (`tempo code`)

Run `tempo code` in a project folder to start a thread in a full-screen terminal interface. Type a message and press Enter. Press Ctrl+P for the command palette, Ctrl+C to stop the agent, and Ctrl+Q to quit.

`tempo code` connects to your running Tempo server. If none is running, it starts a private one that stops when you quit, and **any agents still running on it are stopped too**. Keep Tempo or the [background service](./background-service.md) running if work should continue after you close the terminal.

| Flag                    | What it does                                                                                        |
| ----------------------- | --------------------------------------------------------------------------------------------------- |
| `--provider`, `--model` | Choose who does the work.                                                                           |
| `--mode`                | Set the [permission mode](./permission-modes.md).                                                   |
| `--title`               | Name the new thread.                                                                                |
| `--worktree <ref>`      | Work in a new worktree branched from `<ref>`. Add `--branch <name>` to name its branch.             |
| `--thread <id>`         | Continue an existing thread. Its own settings apply, so the flags above cannot be combined with it. |
| `--prompt`, `-p`        | Send a first message right away.                                                                    |
| `--theme`               | `opencode`, `tokyonight`, `catppuccin`, `gruvbox`, `nord`, or `light`.                              |
| `--plain`               | Use a scrolling prompt instead of the full-screen interface.                                        |
| `--once`                | Run `--prompt` and exit. The exit status is non-zero if the run fails or needs your input.          |
| `--no-auto-start`       | Fail instead of starting a server when none is running.                                             |
| `--base-dir <path>`     | Use another Tempo home folder.                                                                      |

In the full-screen interface, press Ctrl+T (or type `/threads`) to browse threads in every project. Type to search, press Enter to open one, and press Ctrl+N, or Enter on a project name, to start a thread in that project. Esc closes the list.

You can keep typing while an agent works. Enter steers the running turn, or queues the message if the agent cannot be steered. Ctrl+S does the other, and `/queue` and `/steer` say which you want. `/promote` sends a queued message now and `/unqueue` cancels one.

Use `/attach <path>` to add an image or file to your next message and `/detach` to remove it. `/model`, `/effort`, `/options`, and `/mode` change settings for the current thread.

Inside a session, `/help` lists commands. Use `/delegate` or `/fanout` to give tasks to other providers, `/wait` to collect their replies, `/agents` and `/switch` to move between them, and `/resume` to return to earlier work.

An approval or question is never answered by pressing Enter right away: pick a choice or press its letter. In the full-screen interface, Esc sets a request aside and `/pending` brings it back.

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
