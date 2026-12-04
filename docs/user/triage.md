# Triage an issue

Let your own coding agent investigate a Tempo problem—reading local logs/state, inspecting the source for your installed version, checking known issues, and helping draft a GitHub issue. The agent always asks before applying fixes or posting anything.

## In the app

Open the command palette (`Cmd/Ctrl+K`) and run **Triage an issue**. A new thread with no
project opens, with the triage playbook linked in the message. Choose any
provider, describe what went wrong after the link, and send. Tempo gets the
source for the server's version while you write.

Triage runs on the machine of the thread or draft that you have open. With
nothing open, it uses your primary machine if that supports triage, or else the
first connected machine that does. The new thread shows the machine name, and on
mobile the palette row shows it before you start. If you change the machine
before you send, triage moves to that machine. The agent runs inside that Tempo
server, so it gives you any restart steps and does not do them itself.

## In a terminal

If the app won't start or in-app triage fails, run:

```sh
tempo triage
```

It starts Claude Code, Codex, or Antigravity in your terminal with the same
instructions. If more than one is installed, it asks which to use. You can also
choose explicitly:

```sh
tempo triage --agent antigravity
tempo triage --agent codex --model <model-id>
```

Supports Claude Code, Codex, and standalone Antigravity (`agy` on `PATH` with its own sign-in; Tempo's managed ACP runtime does not include the standalone terminal CLI).
