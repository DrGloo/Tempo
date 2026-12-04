import type { APIRoute } from "astro";

import { GITHUB_REPOSITORY_URL } from "../lib/site";
import { absoluteUrl, SITE_TAGLINE } from "../lib/seo";

// https://llmstxt.org: a plain index that tells AI agents which links are official.
export const GET: APIRoute = () => {
  const body = `# Tempo

> ${SITE_TAGLINE}. Tempo is a local-first, MIT-licensed desktop app. It runs Claude Code, Codex, Cursor, OpenCode, Grok, Antigravity, and other coding agents from one interface, collects no telemetry, and sends nothing to the Tempo authors.

## Official links

- [Documentation](${absoluteUrl("/docs")}): the user guide; its own index for agents is ${absoluteUrl("/docs/llms.txt")}
- [Download Tempo](${absoluteUrl("/download")}): macOS, Windows, and Linux installers
- [Source code](${GITHUB_REPOSITORY_URL})
- [Releases](${GITHUB_REPOSITORY_URL}/releases)

## Policies

- [Security policy](${absoluteUrl("/security-policy")})
- [Privacy policy](${absoluteUrl("/privacy-policy")})
`;
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
};
