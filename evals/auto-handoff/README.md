# Auto handoff

From evals, run `pnpm auto-handoff --model gpt-6-luna --out runs/auto-codex` or use `--model claude-haiku-5-5` with a different output directory. Requires a signed-in local CLI. Start with `--case retry --samples 1`. Compare with `--baseline runs/earlier/results.json`.

Each case runs three times by default, using subscription quota or paid usage for 24 calls per model. The runner uses synthetic history only. It reports wall time including CLI startup and provider-reported tokens including cache reads. Claude also reports estimated USD when available. Codex reports no dollar figure. Token counts across providers include different system prompts.

The retry case recreates a decision lost amid progress updates. The short controls check ordinary retrieval in English and Spanish. Oversized fixtures exercise user and assistant messages, Unicode and details at the beginning, middle and end. Add fixtures to [cases.ts](./cases.ts) with a source and exact expected answer. A case needs a strict majority of correct answers. This measures task completion from the actual handoff formatter, independent of provider selection.
