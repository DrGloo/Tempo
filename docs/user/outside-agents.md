# Outside agents

Agents that Tempo did not start can work with an environment through its MCP
server. They can read projects and threads, start and message threads, and
check which providers and models are available. This covers Claude Code or
Codex in your own terminal, ChatGPT, and bots that support MCP. Each agent signs
in once, and you choose what it may do.

## Add Tempo to an assistant app

Open the command palette (`Cmd/Ctrl+K`) and choose **Use Tempo in another
app (MCP)**, or use the button in **Settings → Sharing & access**. Pick the
app and follow the step for that app. Assistants like
Poke and Claude run in the cloud, so they need an `https` address for the
environment that is reachable from the internet. Tempo does not provide one; see
[what each agent can reach](#get-the-mcp-url). To reach your other machines
through the same connection, turn on **Linked environments** in Labs and
[link them](./remote-access.md#link-another-environment).

When the app opens the sign-in page, choose what it may do and
[approve](#approve-a-sign-in) it. On an older environment, the wizard asks for
the level and gives you a code to paste instead. A code works once, for 5
minutes, and approves only that level.

For an app that is not listed, choose **Something else…**, add a remote MCP
server with OAuth in that app, and paste the URL. Apps that require their own
client ID cannot connect.

## Get the MCP URL

In **Settings → Environments**, open a saved environment's menu and choose
**Copy MCP URL**. The URL is the environment's address followed by `/mcp`, for
example:

```text
https://<environment-address>/mcp
```

It uses the route this device is connected over, so an agent on the same
device can reach it.

- **An agent on your own computers** can use `localhost` on the host or any
  `https` address, such as
  [Tailscale HTTPS](./remote-access.md#tailscale-https). Signing in sends the
  agent's credentials to the environment, and agents only do that over `https`
  or to `localhost`. A plain-`http` LAN or Tailscale address, like
  `http://100.x.y.z:3773`, lets an agent find the environment but not finish
  signing in.
- **A hosted agent**, such as ChatGPT or a bot running in the cloud, must reach
  the environment from the internet over `https`, at an address you provide. A
  Tailscale address only works from your own tailnet.

## Approve a sign-in

The first time an agent connects, it opens a sign-in page on the environment
itself. The page names the agent and where its access goes:

- For an agent on your computer, approval returns to a `localhost` address on
  the computer that opened the page.
- For a hosted agent, approval goes to that service, such as `chatgpt.com`.
  Anyone who runs that service gets the access.

Only approve a sign-in you just started. On the environment's own page, enter a
code from **Use Tempo in another app (MCP)**, **Settings → Sharing & access**,
or `tempo auth pairing create` on the host. A browser already signed in to the
environment with permission to manage access can approve without a code. On the
web app, **Use a sign-in code instead** opens the environment's own page.

A code from **Use Tempo in another app (MCP)** already carries the level you
picked there. With another code, choose what the agent may do here: **Auto** is
selected by default, or the closest lower mode allowed by your organization’s
policy. Approving without a code starts at **Read only**:

- **Read only** lets the agent read projects and threads and see
  the available providers and models. It cannot change anything.
- **Supervised** through **Full access** also let it start, message and stop
  threads in every project. A thread it starts or steers cannot run with more
  permissions than the mode you chose. [Workflow runs](workflows.md) choose
  their own modes, so only **Full access** (or the highest mode your
  organization's policy allows) can start, answer, resume or cancel them,
  change what workflows store, or read webhook paths. Lower modes can still
  read runs. Some agents have modes of their own that skip approvals; only an
  agent with **Full access** can pick one.

## What outside agents can call

Some tools only work for an agent running inside a Tempo thread, because they act
as that thread: subagents, secret requests, rendered HTML, the browser preview,
devices, and worktree handoff. They still appear in an outside agent's tool
list, but calling one returns an error saying it needs an agent running inside
Tempo.

- To hand off work, start a thread with `tempo_thread_launch`, then follow it with
  `tempo_thread_wait` or `tempo_thread_read`, instead of `create_threads` or
  `delegate_task`.
- Tools that default to the caller's own project or thread need an explicit
  `projectId` or `threadId`.
- To list threads across projects, call `tempo_thread_list` with
  `allProjects: true`, or use `tempo_thread_search`.

- If a launch reply is lost, call `tempo_thread_list` from the same session with the original `clientRequestId`, project and environment. Use `allProjects: true` for Scratch. An empty list can mean the launch is still in flight. Retrying `tempo_thread_launch` can start work if the first request never arrived.
- **MCP Events (`io.modelcontextprotocol/events`)**: Bots can poll, stream, or subscribe via HTTPS webhooks (up to 1-hour leases; latest 1,000 milestones buffered in memory) for turn, approval, guest, PR watch, and workflow events. For local webhook testing, set `TEMPO_MCP_WEBHOOK_ALLOWED_HOSTS=localhost,127.0.0.1` on the server.

### CLI clients and ChatGPT

- **Claude Code**:
  ```sh
  claude mcp add --transport http tempo https://<environment-address>/mcp
  claude mcp login tempo   # add --no-browser on headless hosts
  ```
- **Codex**:
  ```sh
  codex mcp add tempo --url https://<environment-address>/mcp
  codex mcp login tempo    # add --no-browser on headless hosts
  ```
- **ChatGPT / other OAuth MCP clients**: Add a custom remote MCP server pointing to `https://<environment-address>/mcp` with **OAuth** authentication (no client ID or secret needed). Hosted agents need an `https` address reachable from the internet—Tempo does not provide one; use [Tailscale HTTPS](./remote-access.md#tailscale-https) or another endpoint you control.

- **Read only**: Inspect projects, threads, providers, and models.
- **Supervised → Full access**: Also launch, message, and stop threads up to the granted permission mode. Managing [workflow runs](./workflows.md) or using approval-skipping agent modes requires **Full access** (or your policy's maximum mode).
- Sign-ins last **30 days**; revoke anytime in **Settings → Sharing & access**.

## Available tools and limits

Tools that act as a running Tempo thread (`delegate_task`, `create_threads`, `request_secret`, `html_render`, `preview_*`, `device_*`, `tempo_worktree_handoff`) only work for agents running **inside** Tempo.

- Use `tempo_thread_launch` + `tempo_thread_wait` / `tempo_thread_read` to run and follow work.
- Tempo can't wake an outside agent when a run ends. The launch reply tells the agent how to wait for the run and any work it delegated. If you only want the thread started, or want the agent to stop waiting after a set time, say so.
- If a launch reply is lost, call `tempo_thread_list` from the same session with the original `clientRequestId`, project and environment. Use `allProjects: true` for Scratch. An empty list can mean the launch is still in flight. Retrying `tempo_thread_launch` can start work if the first request never arrived.
- Pass `projectId` or `threadId` explicitly (or `allProjects: true` on `tempo_thread_list`).
- **MCP Events (`io.modelcontextprotocol/events`)**: Bots can poll, stream, or subscribe via HTTPS webhooks (up to 1-hour leases; latest 1,000 milestones buffered in memory) for turn, approval, guest, PR watch, and workflow events. For local webhook testing, set `TEMPO_MCP_WEBHOOK_ALLOWED_HOSTS=localhost,127.0.0.1` on the server.

## Host scripts (`tempo thread`)

On the server machine itself, drive threads directly without OAuth:

```sh
id=$(tempo thread start . "Find why the tests are slow")
tempo thread send "$id" "Now fix it" --wait
tempo thread show "$id"
tempo thread configure "$id" --provider codex --model gpt-5.5
tempo thread list
```

- Pass `--worktree <base-branch>`, `--title` / `--generate-title`, `--provider <id> --model <slug>`, `--option id=value` (e.g. `reasoningEffort=high` for Codex, `effort=high` for Claude), or `-` to read the prompt from stdin.
- Without `--worktree`, a thread starts where the project's new threads do by default. Pass `--local` to start it in the project folder even when that default is a new worktree.
- `--wait` prints the reply and exits `1` on failure/stop or `2` when waiting for user input. Add `--json` for structured output including the thread ID.
- `tempo thread configure` prints a thread's provider and model. With `--provider` and `--model` (and `--option`), it saves them right away, as the `tempo_thread_configure` tool does. A running turn keeps its model, and the next turn uses the new one. A running turn blocks a provider change.
- `tempo thread list` shows a thread that asked a question as `needs input`. `tempo thread send` answers that question instead of queuing a new turn.
