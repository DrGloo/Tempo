import type { APIRoute } from "astro";

import { buildTempoProjectFileJsonSchema } from "@drgloo/shared/tempoProjectFile";

export const GET: APIRoute = () =>
  new Response(`${JSON.stringify(buildTempoProjectFileJsonSchema(), null, 2)}\n`, {
    headers: { "Content-Type": "application/json" },
  });
