# Inline suggestions eval

Measures whether the File Editor edit-prediction prompt produces clean inline completions, nearby follow-up edits, and `<NO_CHANGE>` answers without leaking prompt markers.

## Run

Set `OPENAI_API_KEY` (or `ANTHROPIC_API_KEY` with `--kind anthropic`) in the repo root `.env`, then run from `evals/`:

```bash
pnpm inline-suggestions --out runs/inline-suggestions --model gpt-4.1-mini --samples 3
```

Filter to one case with `--case <id>` or point at a local OpenAI-compatible server with `--baseUrl http://localhost:11434/v1`.
