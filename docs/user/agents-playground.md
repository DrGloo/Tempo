# Agents Playground

Give two to four agents a goal and let them take turns discussing it, editing the same files and checking each other's work.

## Start a room

Open **Agents Playground** in the thread sidebar or search for it in the command palette. On mobile, open the thread list options or the command palette.

1. Choose the machine and project. Everyone works in that project's current checkout. Save ongoing work first and avoid editing the same files in another thread.
2. Give the room a goal with a clear way to check the result. For example, ask the builder to fix fractional rounding and the reviewer to reproduce the bug, inspect the patch and run tests.
3. Choose each participant's name, role and model. Two participants can use the same model. Each keeps a separate conversation. You can mix providers enabled for the project, including custom instances. Playground uses the same provider catalog as chat, including Codex, Claude Code, Cursor, Grok, fx, OpenCode, Antigravity, Kiro, Pi, Muse Code and ACP Registry agents. Choose a permission mode all participants support. Each provider must be signed in where required and able to interrupt a turn and report its completion. If a model becomes unavailable, the room pauses so you can restore access.
4. Check the permissions, speaking order and turn allowance before starting. Every selected provider can receive your goal, public replies and guidance. Keep sensitive material out of the conversation. A role describes the work and does not restrict file access.

## Follow the work

The default allows two rounds and one final report. The first participant gives that report. Each accepted run counts, including a failed run or a retry. A turn limit cannot guarantee a particular cost.

Open a participant to inspect its work or answer a pending question or approval. Add guidance in the room to reach each agent on its next turn. If the discussion grows too large, review the covered messages and supply a shorter handoff to continue.

**Pause** lets the current turn finish. **Resume** continues from the saved state. **Finish now** requests a report at the next opportunity. **Stop** interrupts the active turn and skips the report. Closing a client leaves the room running on its server.

Review the actual changes before accepting the result. The diff can include earlier edits. Stopping preserves the conversation and files, and a final report is no guarantee that every check passed.
