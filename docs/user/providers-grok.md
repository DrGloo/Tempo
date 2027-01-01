# Grok Build

Run Grok Build locally in Tempo through the bundled Cursor SDK.

## Prerequisites and sign-in

- **Node.js 22.13+** on the environment's machine.
- A **paid Grok Build plan** via browser sign-in or `CURSOR_API_KEY`.
- Open **Settings → Providers → Grok Build** and choose **Sign in** (works on remote environments and configured mobile instances too).

Each Grok Build instance keeps its own login separate from the desktop app and CLI. A configured `CURSOR_API_KEY` overrides browser sign-in. **Change account** or **Sign out** stops running threads for that instance while keeping history (to revoke a key early, delete it in your account dashboard).

## Upgrading

Existing Cursor SDK threads, provider settings, and sign-in carry over. If you configure Tempo with provider IDs, Grok Build still uses `cursor`. The SDK still uses `CURSOR_API_KEY` and the CLI still accepts `agent` commands.

Threads from the retired Grok Build ACP integration remain readable in Tempo. To continue work, choose Grok Build or another provider. Tempo can carry conversation context forward, while the new provider starts its own session. Set up Grok Build sign-in if you previously used the Grok CLI or `XAI_API_KEY` with the ACP integration.

## Capabilities and limits

- Supports streaming text, reasoning, tool activity, plans, image attachments, mid-turn text and attachment steering (mode changes restart the run), `/goal` controls, and **Edit from here** / checkpoint rewind (rewinding to the first message starts a fresh session).
- **Subagents**: `task` subagents appear as read-only child threads; message the parent thread to interact.
- **Forking**: Uses a [portable handoff](./portable-handoffs.md) into a fresh Grok Build session.
- **Cloud agents**: Not yet supported—runs operate locally in your Tempo workspace.

## Permission modes

- **Supervised** and **Auto** behave the same. Commands run inside the SDK sandbox, and Grok Build's Auto-review approves routine commands and MCP calls. Grok Build asks you about the ones Auto-review flags.
- **Auto-accept edits** keeps the same sandbox without Auto-review. Grok Build asks before a command leaves the sandbox and before MCP calls. Tempo's own tools, such as delegation, run without asking and stay within the thread's permissions.
- **Full access** runs without the sandbox or approval prompts.

In every restricted mode, edits inside the workspace run without asking. Grok Build asks before file deletes and before edits to protected files or outside the workspace, and shows the proposed change. Some temporary folders, such as `/tmp`, need no approval.

Each approval covers one action. Declining lets the agent continue without it, and replying during an approval declines it with your feedback. **Cancel** stops the turn.

Windows has no filesystem sandbox. There, **Supervised** and **Auto** rely on Auto-review alone, and **Auto-accept edits** can't start.

## Sandbox blocked on Ubuntu

Ubuntu 23.10 and later use AppArmor to block the sandbox that restricted modes need, so turns fail with "Grok Build could not start its command sandbox on this host". Allow it once on the machine that runs Tempo:

1. Save this as `/etc/apparmor.d/tempo-cursor-sandbox`:

   ```text
   abi <abi/4.0>,
   include <tunables/global>

   profile tempo-cursor-sandbox /**/node_modules/@cursor/sdk-linux-*/bin/cursorsandbox flags=(unconfined) {
     userns,
   }
   ```

2. Load it: `sudo apparmor_parser -r /etc/apparmor.d/tempo-cursor-sandbox`
3. Restart Tempo. Until then, turns keep failing.

The profile keeps working after Tempo updates and leaves Ubuntu's restriction on for other programs. It matches by path, so any program saved at a matching path is allowed too.

## MCP servers and plugins

The SDK loads MCP servers and plugins from `~/.cursor/mcp.json`, `~/.cursor/plugins`, and (in **Full access** only) the project's `.cursor/mcp.json`.

Grok Build sign-in in Tempo does not need a CLI. Only an OAuth MCP server needs one extra step: install the [Cursor Agent CLI](https://cursor.com/install), add the server to an `mcp.json` above, then log in from the project root before starting a session. `<server>` is the server's name in `mcp.json`:

```bash
agent mcp login <server>
```

The Grok CLI also installs a command named `agent`, which has no `mcp login`. If both are installed, run `which -a agent` and call the Cursor Agent CLI by its full path (the installer puts it in `~/.local/bin`), for example `~/.local/bin/agent mcp login <server>`.

A session reuses its MCP connections across messages. After adding or changing skills, plugins, or MCP logins, run **Restart agent session** from the command palette. Do the same to reconnect an MCP server that failed, or to load tools a server added during the session.
