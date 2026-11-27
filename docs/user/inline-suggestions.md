# Inline Suggestions

Inline suggestions predict completions at the caret and nearby multi-line edits while you type in Tempo's File Editor. They are off by default.

## Turn it on

1. Add a **Text Generator** in **Settings → Providers → Text Generators** (such as OpenAI, Anthropic, OpenRouter, or a local OpenAI-compatible server like Ollama or LM Studio).
2. Turn on **Inline suggestions** in **Settings → Labs** for the environment you want to use it on.
3. Choose a fast text generator model under **Model** (or in the Text Generators wizard).

Inline suggestions run only on configured Text Generators. Coding agent CLIs are never used, because spawning an agent process on a typing pause is too slow.

## Using suggestions

- Pause typing or place a single caret in an editable file to see a suggestion as ghost text or a nearby inline edit.
- Press **Tab** to accept the suggestion as a single undo step and move the caret to the predicted position.
- Keep typing if the suggestion starts with what you want; matching keystrokes narrow the suggestion immediately.
- Press **Escape** once to dismiss a visible suggestion while keeping your caret in place. Press **Escape** again to leave the editor.

## Choosing a fast model

Pick a low-latency model (for example `gpt-4.1-mini`, `claude-haiku`, or a fast local code model). For OpenAI-compatible endpoints that support Predicted Outputs, Tempo sends the editable window as a prediction hint so unchanged lines decode faster.

## Privacy and skipped files

- Excerpts and recent edit hunks are sent only from the owning environment's server to the Text Generator you selected, never directly from a remote browser.
- Suggestions are never requested for files that commonly hold secrets, including `.env`, `.env.*`, `*.pem`, `*.key`, `*.p12`, `*.pfx`, `id_rsa*`, `id_ed25519*`, and filenames containing `credentials` or `secret`.
- Excerpts, edit history, and predictions are not saved to disk or written to server logs.
