# Install Tempo

Tempo runs coding agents on your computer (or server) and lets you control them from the desktop app, web app, or mobile app. Install Tempo on the machine where your agents will run first.

## Requirements

You need at least one installed, authenticated coding agent (provider) before starting a thread. You can launch Tempo first and set up providers from the [Welcome page](./welcome-page.md) or **Settings → Providers**.

## Command line

Install the `tempo` command to `~/.local/bin`, or get it from the [desktop app](#the-tempo-command) on first launch:

```bash
# macOS / Linux
curl -fsSL https://tempo.codes/install.sh | sh
```

```powershell
# Windows (PowerShell)
irm https://tempo.codes/install.ps1 | iex
```

Set `TEMPO_CHANNEL=nightly` for nightly builds or `TEMPO_VERSION=<ver>` to pin a version. On macOS and Linux, if the desktop app already set up a newer `tempo`, the script keeps it unless you set one of these. To try once without installing, run `npx tempo@latest` (requires Node.js; always runs the latest stable release).

| Task                          | Command                                                                    |
| ----------------------------- | -------------------------------------------------------------------------- |
| Start server and open web app | `tempo` (or `tempo ./my-project`)                                          |
| Start server without browser  | `tempo serve`                                                              |
| Set up remote access          | `tempo up` ([Remote access](./remote-access.md))                           |
| Run in the background         | `tempo service install` ([Background service](./background-service.md))    |
| Update                        | `tempo update`                                                             |
| Reclaim database space        | `tempo doctor` ([Details](./background-service.md#reclaim-database-space)) |
| Uninstall                     | `tempo uninstall`                                                          |

If `tempo` reports a server is already running, connect with `tempo pair` or pass a separate `--base-dir`. Run `tempo --help` for all commands.

### Intel Macs and source builds

There is no standalone `tempo` binary for Intel Macs—use the desktop app, or build a server from source with `vp` ([development runbook](../operations/00_development.md#first-checkout)):

```bash
git clone https://github.com/drgloo/tempo
cd tempo && vp i && vp run build:desktop
node apps/server/dist/bin.mjs
```

A server run this way accepts the same arguments as `tempo`. `tempo update` and the background service do not apply; update with `git pull` and a rebuild.

## Desktop app

Choose your installer on the [download page](https://tempo.codes/download) or install via a package manager:

| Platform                | Command                                                           |
| ----------------------- | ----------------------------------------------------------------- |
| macOS                   | `brew install --cask tempo`                                       |
| Windows                 | `winget install TempoTools.Tempo` or `scoop install extras/tempo` |
| Debian / Ubuntu         | `sudo apt install ./Tempo-*.deb`                                  |
| Arch Linux              | `yay -S tempo-bin` (or `yay -S tempo-nightly-bin`)                |
| Nix (flakes, Nix 2.30+) | `nix profile add github:NixOS/nixpkgs/nixos-unstable#tempo`       |

If you haven't added the Extras bucket, run `scoop bucket add extras` before installing with Scoop.

- **Ubuntu and Debian**: Install the `.deb` package. Tempo asks for your password when it installs an update.
- **Linux AppImage**: Make the file executable and run it directly (`chmod +x ./Tempo-*.AppImage && ./Tempo-*.AppImage`, x86_64 and ARM64). Extracted copies cannot update themselves. If you already extracted the app, point your shortcut to the original AppImage. On Ubuntu or Debian, you can also install the `.deb` and use its launcher.
- **Arch Linux**: Update AUR packages with your AUR helper (`yay -Syu`).
- **NixOS / Home Manager**: Add `pkgs.tempo` to `environment.systemPackages` or `home.packages` (`tempo-desktop` launches the app; `tempo` is included). Update via Nix rather than the in-app updater.

### The `tempo` command

The desktop app bundles `tempo` and sets it up on first launch (manage anytime under **Settings → About → tempo command**). Use **Add to PATH** if needed, then open a new terminal.

- **Open a folder in the running desktop app**: Run `tempo app` (or `tempo app ../my-project`) from a terminal, or drag folders from your file manager onto the desktop sidebar.

### Windows Subsystem for Linux

Select a WSL distro in **Settings → Sharing & access** to run agents and projects inside WSL (install provider CLIs inside that distro). Tempo manages its own server runtime inside WSL automatically. With **WSL only** on, the `tempo` command installs inside that distro, where it uses the same server and data as the app.

## Mobile app

Build the mobile app from source with the steps in [apps/mobile/README.md](../../apps/mobile/README.md). The phone connects to a server on another machine; follow [remote access](./remote-access.md) to link it with a pairing URL.

- Store builds work with both Stable and Nightly servers. Optional Android beta APKs are under [Android beta releases](https://github.com/drgloo/tempo/releases?q=android-beta-).
- If the mobile app crashes on launch, open **Settings → Diagnostics** on the next launch to copy recent startup crash reports.

## Providers

Open **Settings → Providers** (web or desktop), select the environment, and enable the providers you use. Installation and sign-in always happen on the **environment's machine**.

| Provider         | Install and authenticate                                                                                                 | Guide                                     |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------- |
| **Codex**        | Connect with ChatGPT in Settings, or install [Codex CLI](https://developers.openai.com/codex/cli) and run `codex login`. | [Codex](./providers-codex.md)             |
| **Claude**       | Install [Claude Code](https://claude.com/product/claude-code) and run `claude auth login`.                               | [Claude](./providers-claude.md)           |
| **Cursor**       | Install [Cursor CLI](https://cursor.com/cli), then run `agent login`.                                                    | [Cursor](./cursor.md)                     |
| **Grok Build**   | Enable Grok Build and sign in in Settings, or set `CURSOR_API_KEY`.                                                      | [Grok Build](./providers-grok.md)         |
| **Antigravity**  | Install managed runtime and sign in with Google in Settings.                                                             | [Antigravity](./providers-antigravity.md) |
| **OpenCode**     | Install [OpenCode](https://opencode.ai) and run `opencode auth login`.                                                   | [OpenCode](./providers-opencode.md)       |
| **Kiro**         | Install [Kiro CLI](https://kiro.dev/docs/cli/) and run `kiro-cli login`.                                                 | [Kiro](./providers-kiro.md)               |
| **Pi**           | Install [Pi](./providers-pi.md) (Node.js 22.19+) and run `pi` → `/login`.                                                | [Pi](./providers-pi.md)                   |
| **Muse Code**    | Install [Muse Code](https://dev.meta.ai/docs/muse-code) and run `muse login`.                                            | [Muse Code](./providers-muse.md)          |
| **fx**           | Install [fx](https://fx.sh) and run `fx login`.                                                                          | [fx](./providers-fx.md)                   |
| **ACP Registry** | Add GitHub Copilot and other agents in **Settings → Providers → Add provider → Show more**.                              | [ACP](./providers-acp.md)                 |

- **Binary path**: Cursor's executable is `cursor-agent` (`agent login` for sign-in). If a CLI is not on the server's `PATH`, set **Binary path** in the provider's settings.
- **Updates**: Click **Update now** on outdated provider cards (supports Homebrew, mise `latest`, npm/pnpm/Yarn/Bun/Volta/Vite+, or the CLI's own updater; update Nix, Chocolatey, or pinned mise installs manually). Cursor and Antigravity update with Tempo.
- **Multiple instances**: Add extra provider instances for separate accounts, API keys, or custom endpoints (mark secret env vars as sensitive).

### Provider check timeouts

If a working CLI times out during Tempo's readiness check, increase its probe deadline (in milliseconds) in the server's environment (or systemd override / `service.env`) and restart:

```bash
TEMPO_CODEX_PROBE_TIMEOUT_MS=60000 TEMPO_CLAUDE_PROBE_TIMEOUT_MS=60000 tempo serve
```

Set these on the machine running the Tempo server (`service.env`, systemd override, or launcher). Provider instances can also set overrides in **Settings → Providers**. Values are whole milliseconds up to 2147483647.

| Provider       | Environment variable                  |
| -------------- | ------------------------------------- |
| Codex          | `TEMPO_CODEX_PROBE_TIMEOUT_MS`        |
| Claude         | `TEMPO_CLAUDE_PROBE_TIMEOUT_MS`       |
| Cursor         | `TEMPO_CURSOR_PROBE_TIMEOUT_MS`       |
| Grok Build     | `TEMPO_CURSOR_PROBE_TIMEOUT_MS`       |
| Antigravity    | `TEMPO_ANTIGRAVITY_PROBE_TIMEOUT_MS`  |
| Kiro           | `TEMPO_KIRO_PROBE_TIMEOUT_MS`         |
| fx             | `TEMPO_FX_PROBE_TIMEOUT_MS`           |
| Pi             | `TEMPO_PI_PROBE_TIMEOUT_MS`           |
| Muse Code      | `TEMPO_MUSE_PROBE_TIMEOUT_MS`         |
| OpenCode       | `TEMPO_OPENCODE_PROBE_TIMEOUT_MS`     |
| GitHub Copilot | `TEMPO_COPILOT_PROBE_TIMEOUT_MS`      |
| ACP Registry   | `TEMPO_ACP_REGISTRY_PROBE_TIMEOUT_MS` |

Longer deadlines also take longer to report a stalled check. These overrides cover readiness and discovery, including OpenCode server startup.

## Next steps

- [User guide index](./README.md): overview of how Tempo works.
- [Working with threads](./thread-sidebar.md): start tasks and organize parallel work.
- [Permission modes](./permission-modes.md): control when agents ask before acting.
- [Auto mode](./auto-mode.md): let Tempo pick the model and form a team of agents.
- [Remote access](./remote-access.md): connect from another device.
- [Updating Tempo](./updating.md): keep apps, servers, and providers up to date.
