# Updating Tempo

Tempo clients and servers can run on different machines and must share a compatible orchestration protocol. When a server or provider is behind, the sidebar update button and **Settings → Environments** handle updates.

## Update everything at once

The desktop app and servers running as a Tempo background service download updates for their current track in advance. Preparing an update leaves the app and server running. Choose when to install it, since restarting can interrupt work. Nightly builds can download several times a day.

Click the **Update** button at the bottom of the sidebar (web or desktop) to update outdated providers, behind servers, and the desktop app in one step.

- Hover to preview what will update; click while running to view per-machine progress or retry failures.
- Confirmation dialogs show which machines are skipped (offline, manual-only, or already refused by the server's own check) and how many active threads will pause/resume.
- Choose **Later** on the desktop restart countdown to restart when ready.

## Switch between Stable and Nightly

In the desktop app, change **Settings → About → Update track** to switch connected machines together.

- Moving a background service to an older Stable release requires running `tempo update --channel stable --allow-downgrade` on that host.
- A switch is blocked if the machine's database has schema changes the target track doesn't support yet. macOS desktop apps must switch on that Mac.

## Continue threads after restarts

**Settings → Maintenance → Continue threads after restarts** is enabled by default. After an update, crash, or reboot (once Tempo starts again), supported active threads automatically resume—and threads waiting on subagents or monitors are woken and notified that background work stopped.

- Threads waiting for your approval/answer/secret—or archived, snoozed, or settled—are not auto-resumed.
- After 3 consecutive crash recoveries of an unfinished turn, the thread waits for your next message.
- Updating from V1? Read [Threads from older Tempo versions](./thread-migration.md).

## Update a connected server manually

| Situation                           | Action                                                                                                      |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Background service / desktop server | Click **Update server** in **Settings → Environments** (desktop hosts relaunch automatically).              |
| Installed `tempo` CLI               | Run `tempo update <version>` on the host (then `tempo service restart` if you declined the restart prompt). |
| `npx` server                        | Stop the server and relaunch with `npx tempo@<version>` and your usual flags.                               |
| Package manager (Nix, AUR)          | Update via your package manager.                                                                            |

Each server checks Tempo releases on
[GitHub Releases](https://github.com/DrGloo/Tempo/releases). If `GH_TOKEN` or
`GITHUB_TOKEN` is set in the server's environment, the check uses it. If GitHub
cannot be reached, the release shows as unavailable.

Providers installed with npm check through the server's own npm, so those checks
use npm's configured registry, authentication, and proxy settings. Providers
installed with Homebrew or pnpm check through those tools.

## Update providers

Open **Settings → Providers** and click **Update now** on individual providers or **Update all** across connected environments. Running chats keep using their current CLI until they end; new sessions and model catalogs refresh automatically. (Provider update checks in **Settings → Maintenance** must be enabled to fetch model catalog updates.)

Turn on **Automatically update provider CLIs** in **Settings → Providers → Advanced** to install compatible updates per environment when no agent is working or waiting for your approval. A new release is installed once it has been out for a day, and a failed update is retried once a day later (requires provider update checks).

## Mobile updates

- On mobile, **Settings → Environments** says when connected environments are behind and updates them together with **Update all**; open one to update only that one. A provider's own page in **Settings → Providers** can install a recommended version and copy the update command, and **Update all** at the top of **Providers** updates every provider that is behind on the environments you have selected. It leaves out environments you can only view and installations Tempo can't update itself, and it is hidden while a project is selected.
- Update the mobile app via the App Store or Google Play (background over-the-air updates apply on next app switch and preserve drafts/queued messages).

## Troubleshooting

- **Version mismatch**: Update whichever side (app or server) the connection notice names.
- **Failed update**: Retry once; confirm you updated the host machine (not just the client) and that only one server owns the Tempo home directory. Keep the client open until it reconnects or reports a failure—a failed service update can roll back to the previous version.
- **macOS app did not reopen after an update**: Older versions renamed the app when its label or track changed. Open Tempo from `/Applications` and re-pin it to the Dock.
- **Desktop won't start?** If the recovery window reports an incompatible migration history, use the build that last wrote to the database or install a compatible update. Select **Update** if available or **Copy details** for a bug report.
