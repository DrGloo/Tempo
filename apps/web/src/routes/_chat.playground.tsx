import { createFileRoute } from "@tanstack/react-router";

import { PlaygroundPage, type PlaygroundSearch } from "../components/playground/PlaygroundPage";

const PARAM_MAX = 200;
const param = (value: unknown) =>
  typeof value === "string" && value.trim() ? value.slice(0, PARAM_MAX) : undefined;

export const Route = createFileRoute("/_chat/playground")({
  validateSearch: (raw: Record<string, unknown>): PlaygroundSearch => ({
    env: param(raw.env),
    room: param(raw.room),
    project: param(raw.project),
    ...(raw.new === true || raw.new === "true" ? { new: true as const } : {}),
  }),
  component: PlaygroundPage,
});
