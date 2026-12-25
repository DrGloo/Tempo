The Words tarball comes from the `fork/tempo-words` branch of a Tempo fork of [pierrecomputer/pierre](https://github.com/pierrecomputer/pierre). Its `tempo-fork.json` records the source commit and the upstream base. The fork adds opt-in options, all off by default so default output stays byte-identical to upstream:

- `singleTilde: false`: only `~~` strikes.
- `windowsPaths`: backslashes in Windows drive paths stay.
- `codeMeta`: code fence info after the language becomes `data-meta`.
- `sourcePositions`: `data-sourcepos` byte ranges on list items, links, images, code blocks, math and directives.
- `directives`: the named remark-directive text and leaf directives.
- `escapeHtml`: raw HTML renders as escaped text.
- `leadingWhitespace`: spaces typed at the start of paragraph lines show, in `data-leading-whitespace` spans.
- `texDelimiters`: with `math`, `\(…\)` and `\[…\]` are math, as Tempo's llm-math reads them.
- `autolinkBoundaries`: end ASCII bare URLs before CJK/Arabic punctuation and keep trailing `_`/`~` when not closing emphasis.

To replace it, bump `packages/words/package.json` to the next `0.2.2-tempo.N` and commit it with the parser change on `fork/tempo-words`. From a clean checkout, run `moon run words:build` and then `npm pack` in `packages/words`. The prepack script writes the current commit SHA to `tempo-fork.json`. Name the archive with the first eight characters of that SHA, such as `pierre-words-0.2.2-tempo.9-95a24f16.tgz`, update the path in `apps/web/package.json`, and run `vp i`.

Change it through the fork, never with a pnpm patch: the next tarball would drop the patch without a trace.
