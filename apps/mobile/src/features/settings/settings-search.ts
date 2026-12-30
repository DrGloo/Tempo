import { languageSearchTerms } from "@drgloo/client-runtime/locales";
import { foldSearchQuery, rankSearchItems, scoreSearchTerms } from "@drgloo/shared/paletteSearch";
import { m } from "../../i18n/messages";
import { msg } from "gt-react-native";

import { SUPPORTED_LOCALES } from "../../i18n/locales";
import type { MessageResolver } from "../../i18n/messages";

import type { SettingsPageTarget } from "./components/settings-page-targets";

/** What each page holds besides its row's label, so search finds a setting by its own name. */
const SETTINGS_SEARCH_TERMS = {
  SettingsEnvironments: [
    msg("servers", { $context: "settings search keyword" }),
    msg("connections", { $context: "settings search keyword" }),
    msg("pair", { $context: "settings search keyword" }),
    msg("add environment", { $context: "settings search keyword" }),
    msg("remote", { $context: "settings search keyword" }),
    msg("linked environments", { $context: "settings search keyword" }),
    msg("link machine", { $context: "settings search keyword" }),
    "tailscale",
  ],
  SettingsAccess: [
    msg("pair", { $context: "settings search keyword" }),
    msg("pairing link", { $context: "settings search keyword" }),
    msg("QR code", { $context: "settings search keyword" }),
    msg("authorized clients", { $context: "settings search keyword" }),
    msg("devices", { $context: "settings search keyword" }),
    msg("revoke", { $context: "settings search keyword" }),
    msg("permissions", { $context: "settings search keyword" }),
    msg("Shared threads"),
    msg("guest link", { $context: "settings search keyword" }),
    msg("stop sharing", { $context: "settings search keyword" }),
  ],
  SettingsAppearance: [
    msg("Monospace font", {
      $context: "settings row for the typeface of code, diffs, and the terminal",
    }),
    msg("Color scheme"),
    msg("Themes"),
    msg("Scout"),
    msg("React to agent activity"),
    msg("Automatic"),
    msg("Icon"),
    msg("Expression"),
    msg("Chat pet"),
    msg("companion", { $context: "settings search keyword" }),
    msg("rascal", { $context: "settings search keyword" }),
    msg("accessory", { $context: "settings search keyword" }),
    msg("show usage consumed", { $context: "settings search keyword" }),
    msg("usage limits", { $context: "settings search keyword" }),
    msg("usage bars", { $context: "settings search keyword" }),
    msg("bar direction", { $context: "settings search keyword" }),
    msg("used", { $context: "settings search keyword" }),
    msg("remaining", { $context: "settings search keyword" }),
    msg("quota", { $context: "settings search keyword" }),
    msg("percent", { $context: "settings search keyword" }),
    msg("theme", { $context: "settings search keyword" }),
    msg("dark mode", { $context: "settings search keyword" }),
    msg("light mode", { $context: "settings search keyword" }),
    msg("colors", { $context: "settings search keyword" }),
    msg("font size", { $context: "settings search keyword" }),
    msg("text size", { $context: "settings search keyword" }),
    msg("code", { $context: "settings search keyword" }),
    msg("diffs", { $context: "settings search keyword" }),
    msg("terminal", { $context: "settings search keyword" }),
    msg("word break", { $context: "settings search keyword" }),
    msg("math", { $context: "settings search keyword" }),
    msg("tool calls in chat", { $context: "settings search keyword" }),
    msg("hide tool calls", { $context: "settings search keyword" }),
    msg("commands edits searches", { $context: "settings search keyword" }),
    msg("work log", { $context: "settings search keyword" }),
    msg("zen", { $context: "settings search keyword" }),
    msg("final answers only", { $context: "settings search keyword" }),
  ],
  SettingsNavigation: [
    msg("tabs", { $context: "settings search keyword" }),
    msg("tab order", { $context: "settings search keyword" }),
    msg("reorder", { $context: "settings search keyword" }),
    msg("hide tabs", { $context: "settings search keyword" }),
  ],
  SettingsKeyboard: [
    msg("return key", { $context: "settings search keyword" }),
    msg("send message", { $context: "settings search keyword" }),
    msg("new line", { $context: "settings search keyword" }),
    msg("hardware keyboard", { $context: "settings search keyword" }),
  ],
  SettingsVoice: [
    msg("Model memory"),
    msg("Unload now"),
    msg("Raw audio"),
    msg("microphone", { $context: "settings search keyword" }),
    msg("dictation", { $context: "settings search keyword" }),
    msg("transcription", { $context: "settings search keyword" }),
    msg("transcribe on", { $context: "settings search keyword" }),
    msg("transcription model", { $context: "settings search keyword" }),
    msg("this device", { $context: "settings search keyword" }),
    msg("environment", { $context: "settings search keyword" }),
    msg("on-device", { $context: "settings search keyword" }),
    msg("audio input", { $context: "settings search keyword" }),
    msg("preferred microphone", { $context: "settings search keyword" }),
    msg("microphone order", { $context: "settings search keyword" }),
    msg("bluetooth", { $context: "settings search keyword" }),
    msg("read aloud", { $context: "settings search keyword" }),
    msg("text to speech", { $context: "settings search keyword" }),
    msg("speech provider", { $context: "settings search keyword" }),
    msg("Read aloud"),
    msg("Speech provider"),
    msg("Model", { $context: "text-to-speech model setting" }),
    msg("Voice", { $context: "the speaker voice used to read text aloud" }),
    msg("Speed"),
    msg("Background playback"),
    msg("Skip code blocks"),
    msg("Play preview"),
    msg("Stop preview"),
    msg("Local model"),
    msg("Word timing"),
    msg("Speech API key"),
  ],
  SettingsTools: [
    msg("Found in your agents"),
    "mcp",
    msg("MCP servers", { $context: "settings search keyword" }),
    msg("sign in", { $context: "settings search keyword" }),
    msg("sign out", { $context: "settings search keyword" }),
    "oauth",
    msg("gateway", { $context: "settings search keyword" }),
    msg("connector", { $context: "settings search keyword" }),
  ],
  SettingsScheduledTasks: [
    msg("automations", { $context: "settings search keyword" }),
    msg("schedule", { $context: "settings search keyword" }),
    "cron",
    msg("recurring", { $context: "settings search keyword" }),
    msg("webhook", { $context: "settings search keyword" }),
  ],
  SettingsProjectOverview: [
    msg("project", { $context: "settings search keyword" }),
    msg("overview", { $context: "settings search keyword" }),
    msg("checkouts", { $context: "settings search keyword" }),
    msg("delete project", { $context: "settings search keyword" }),
    msg("Remove project"),
    msg("Archive project"),
    msg("Unarchive project"),
  ],
  SettingsOrganization: [
    msg("language", { $context: "settings search keyword" }),
    msg("locale", { $context: "settings search keyword" }),
    msg("translation", { $context: "settings search keyword" }),
    msg("english", { $context: "settings search keyword" }),
    ...languageSearchTerms(SUPPORTED_LOCALES),
    msg("project grouping", { $context: "settings search keyword" }),
    msg("group projects", { $context: "settings search keyword" }),
    msg("organization", { $context: "settings search keyword" }),
    msg("sidebar", { $context: "settings search keyword" }),
    msg("working section", { $context: "settings search keyword" }),
    msg("boring sidebar", { $context: "settings search keyword" }),
    msg("group by project", { $context: "settings search keyword" }),
    msg("project folders", { $context: "settings search keyword" }),
    msg("new threads", { $context: "settings search keyword" }),
    msg("last project", { $context: "settings search keyword" }),
  ],
  SettingsThreads: [
    msg("Auto-settle"),
    msg("new threads", { $context: "settings search keyword" }),
    msg("default model", { $context: "settings search keyword" }),
    msg("fallback model", { $context: "settings search keyword" }),
    msg("thread titles", { $context: "settings search keyword" }),
    msg("new projects", { $context: "settings search keyword" }),
    msg("Base folder"),
    msg("default workspace", { $context: "settings search keyword" }),
    msg("default permissions", { $context: "settings search keyword" }),
    msg("access", { $context: "settings search keyword" }),
    msg("response streaming", { $context: "settings search keyword" }),
    msg("preview browser", { $context: "settings search keyword" }),
    msg("Agent browser access"),
    msg("browser access", { $context: "settings search keyword" }),
    msg("suggest next prompt", { $context: "settings search keyword" }),
    msg("tab complete", { $context: "settings search keyword" }),
    msg("autocomplete", { $context: "settings search keyword" }),
    msg("auto-settle", { $context: "settings search keyword" }),
    msg("settle", { $context: "settings search keyword" }),
    msg("snooze", { $context: "settings search keyword" }),
    msg("usage limits", { $context: "settings search keyword" }),
    msg("auto-resume", { $context: "settings search keyword" }),
    msg("thread behavior", { $context: "settings search keyword" }),
  ],
  SettingsFollowUp: [
    msg("follow-ups", { $context: "settings search keyword" }),
    msg("queue", { $context: "settings search keyword" }),
    msg("steer", { $context: "settings search keyword" }),
    msg("while the agent is running", { $context: "settings search keyword" }),
    msg("Opening threads"),
    msg("Open threads at your last message"),
    msg("attachments", { $context: "settings search keyword" }),
    msg("resize image attachments", { $context: "settings search keyword" }),
    msg("image resizing", { $context: "settings search keyword" }),
    msg("downscale", { $context: "settings search keyword" }),
    msg("2000px", { $context: "settings search keyword" }),
    msg("full resolution", { $context: "settings search keyword" }),
    msg("original size", { $context: "settings search keyword" }),
    msg("haptics", { $context: "settings search keyword" }),
    msg("streaming haptics", { $context: "settings search keyword" }),
    msg("vibration", { $context: "settings search keyword" }),
    msg("vibrate", { $context: "settings search keyword" }),
  ],
  SettingsArchive: [
    msg("archive", { $context: "settings search keyword" }),
    msg("archived", { $context: "settings search keyword" }),
    msg("restore", { $context: "settings search keyword" }),
    msg("unarchive", { $context: "settings search keyword" }),
  ],
  SettingsProviderAccounts: [
    msg("Show in Usage"),
    msg("Native sessions"),
    msg("Automatic updates"),
    msg("Status checks"),
    msg("Compact idle threads"),
    msg("Command", { $context: "settings field, the program a provider runs" }),
    msg("Display name"),
    msg("Config folder"),
    msg("Account folder"),
    msg("Name"),
    msg("provider accounts", { $context: "settings search keyword" }),
    "codex",
    "claude",
    "cursor",
    "opencode",
    "copilot",
    msg("sign in", { $context: "settings search keyword" }),
    msg("login", { $context: "settings search keyword" }),
    msg("auth", { $context: "settings search keyword" }),
    msg("environment variables", { $context: "settings search keyword" }),
    msg("API key", { $context: "settings search keyword" }),
    msg("binary path", { $context: "settings search keyword" }),
    msg("models", { $context: "settings search keyword" }),
  ],
  SettingsEnvironmentSourceControl: [
    msg("Source control providers"),
    "git",
    "jj jujutsu",
    msg("Version control"),
    msg("Accounts"),
    msg("pull requests", { $context: "settings search keyword" }),
    msg("Commits & pull requests"),
    msg("Conventional Commits"),
    msg("PR templates"),
    msg("Writing model"),
    msg("Review guides"),
    msg("merge method", { $context: "settings search keyword" }),
    msg("co-authors", { $context: "settings search keyword" }),
    msg("agent credits", { $context: "settings search keyword" }),
    msg("default branch", { $context: "settings search keyword" }),
    msg("automatically pull", { $context: "settings search keyword" }),
    msg("clone into host folders", { $context: "settings search keyword" }),
    "ghq",
  ],
  SettingsWorktrees: [
    msg("Worktree branch naming"),
    msg("Branch naming instructions"),
    msg("worktree", { $context: "settings search keyword" }),
    msg("worktree cleanup", { $context: "settings search keyword" }),
    msg("delete worktrees", { $context: "settings search keyword" }),
    msg("Worktree location"),
    msg("branch naming", { $context: "settings search keyword" }),
    msg("branch prefix", { $context: "settings search keyword" }),
    msg("submodules", { $context: "settings search keyword" }),
    msg("start from remote", { $context: "settings search keyword" }),
    msg("fast worktree checkout", { $context: "settings search keyword" }),
    msg("clone cache", { $context: "settings search keyword" }),
  ],
  SettingsDiffs: [
    msg("diffs", { $context: "settings search keyword" }),
    msg("whitespace", { $context: "settings search keyword" }),
    msg("collapse files", { $context: "settings search keyword" }),
    msg("colorblind", { $context: "settings search keyword" }),
    msg("review", { $context: "settings search keyword" }),
    msg("Diff colors"),
  ],
  SettingsLabs: [
    msg("beta", { $context: "settings search keyword" }),
    msg("background compaction", { $context: "settings search keyword" }),
    msg("Delete old tool calls"),
  ],
  SettingsEnvironmentMaintenance: [
    msg("updates", { $context: "settings search keyword" }),
    msg("provider updates", { $context: "settings search keyword" }),
    msg("restart", { $context: "settings search keyword" }),
    msg("manage environments", { $context: "settings search keyword" }),
  ],
  SettingsAbout: [
    msg("version", { $context: "settings search keyword" }),
    msg("diagnostics", { $context: "settings search keyword" }),
    msg("client storage", { $context: "settings search keyword" }),
    msg("cache", { $context: "settings search keyword" }),
    msg("legal", { $context: "settings search keyword" }),
    msg("privacy", { $context: "settings search keyword" }),
    msg("terms", { $context: "settings search keyword" }),
    msg("open source licenses", { $context: "settings search keyword" }),
  ],
} satisfies Partial<Record<SettingsPageTarget, readonly string[]>>;
const termsById: ReadonlyMap<string, readonly string[]> = new Map(
  Object.entries(SETTINGS_SEARCH_TERMS),
);

export interface SettingsSearchRow {
  readonly id: string;
  readonly label: string;
  readonly terms?: readonly string[];
}

export interface SettingsSearchSection<Row extends SettingsSearchRow> {
  readonly title?: string;
  readonly rows: readonly Row[];
}

/**
 * Keeps the rows whose label, section, or page contents match `query`, in list order, and drops
 * sections left empty. Matching is the command palette's, so both searches agree.
 */
export function filterSettingsSections<
  Row extends SettingsSearchRow,
  Section extends SettingsSearchSection<Row>,
>(sections: readonly Section[], query: string, resolve: MessageResolver = m): Section[] {
  const normalizedQuery = foldSearchQuery(query);
  const rows = sections.flatMap((section) =>
    section.rows.map((row) => ({ row, section: section.title })),
  );
  const matched = normalizedQuery
    ? new Set(
        rankSearchItems(rows, ({ row, section }, options) =>
          scoreSearchTerms(
            normalizedQuery,
            [
              row.label,
              ...(section ? [section] : []),
              ...(termsById.get(row.id) ?? []).map((term) => resolve(term)),
              ...(row.terms ?? []).map((term) => resolve(term)),
            ],
            options,
          ),
        ).map(({ item }) => item.row),
      )
    : null;
  return sections.flatMap((section) => {
    const kept = matched ? section.rows.filter((row) => matched.has(row)) : section.rows;
    return kept.length ? [{ ...section, rows: kept }] : [];
  });
}
