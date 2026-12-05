export interface Rgb {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

export interface TuiTheme {
  readonly id: TuiThemeId;
  readonly name: string;
  readonly bg: Rgb;
  readonly bgPanel: Rgb;
  readonly bgElement: Rgb;
  readonly bgSelected: Rgb;
  readonly border: Rgb;
  readonly borderActive: Rgb;
  readonly text: Rgb;
  readonly textMuted: Rgb;
  readonly primary: Rgb;
  readonly secondary: Rgb;
  readonly accent: Rgb;
  readonly success: Rgb;
  readonly warning: Rgb;
  readonly error: Rgb;
  readonly diffAdd: Rgb;
  readonly diffDel: Rgb;
}

export type TuiThemeId = "opencode" | "tokyonight" | "catppuccin" | "gruvbox" | "nord" | "light";

const hex = (value: string): Rgb => {
  const clean = value.replace("#", "");
  return {
    r: Number.parseInt(clean.slice(0, 2), 16),
    g: Number.parseInt(clean.slice(2, 4), 16),
    b: Number.parseInt(clean.slice(4, 6), 16),
  };
};

export const TUI_THEMES: Record<TuiThemeId, TuiTheme> = {
  opencode: {
    id: "opencode",
    name: "OpenCode",
    bg: hex("#0d1117"),
    bgPanel: hex("#141922"),
    bgElement: hex("#1b2230"),
    bgSelected: hex("#263247"),
    border: hex("#2b3445"),
    borderActive: hex("#fab283"),
    text: hex("#e6edf3"),
    textMuted: hex("#7d8590"),
    primary: hex("#fab283"),
    secondary: hex("#5c9cf5"),
    accent: hex("#9d7cd8"),
    success: hex("#7fd88f"),
    warning: hex("#e5c07b"),
    error: hex("#e06c75"),
    diffAdd: hex("#7fd88f"),
    diffDel: hex("#e06c75"),
  },
  tokyonight: {
    id: "tokyonight",
    name: "Tokyo Night",
    bg: hex("#1a1b26"),
    bgPanel: hex("#1f2335"),
    bgElement: hex("#24283b"),
    bgSelected: hex("#2e3c64"),
    border: hex("#3b4261"),
    borderActive: hex("#7aa2f7"),
    text: hex("#c0caf5"),
    textMuted: hex("#737aa2"),
    primary: hex("#7aa2f7"),
    secondary: hex("#bb9af7"),
    accent: hex("#7dcfff"),
    success: hex("#9ece6a"),
    warning: hex("#e0af68"),
    error: hex("#f7768e"),
    diffAdd: hex("#9ece6a"),
    diffDel: hex("#f7768e"),
  },
  catppuccin: {
    id: "catppuccin",
    name: "Catppuccin Mocha",
    bg: hex("#1e1e2e"),
    bgPanel: hex("#181825"),
    bgElement: hex("#313244"),
    bgSelected: hex("#45475a"),
    border: hex("#45475a"),
    borderActive: hex("#cba6f7"),
    text: hex("#cdd6f4"),
    textMuted: hex("#9399b2"),
    primary: hex("#cba6f7"),
    secondary: hex("#89b4fa"),
    accent: hex("#f5c2e7"),
    success: hex("#a6e3a1"),
    warning: hex("#f9e2af"),
    error: hex("#f38ba8"),
    diffAdd: hex("#a6e3a1"),
    diffDel: hex("#f38ba8"),
  },
  gruvbox: {
    id: "gruvbox",
    name: "Gruvbox Dark",
    bg: hex("#1d2021"),
    bgPanel: hex("#282828"),
    bgElement: hex("#32302f"),
    bgSelected: hex("#3c3836"),
    border: hex("#504945"),
    borderActive: hex("#fe8019"),
    text: hex("#ebdbb2"),
    textMuted: hex("#a89984"),
    primary: hex("#fe8019"),
    secondary: hex("#83a598"),
    accent: hex("#d3869b"),
    success: hex("#b8bb26"),
    warning: hex("#fabd2f"),
    error: hex("#fb4934"),
    diffAdd: hex("#b8bb26"),
    diffDel: hex("#fb4934"),
  },
  nord: {
    id: "nord",
    name: "Nord",
    bg: hex("#2e3440"),
    bgPanel: hex("#3b4252"),
    bgElement: hex("#434c5e"),
    bgSelected: hex("#4c566a"),
    border: hex("#4c566a"),
    borderActive: hex("#88c0d0"),
    text: hex("#eceff4"),
    textMuted: hex("#8f9bb3"),
    primary: hex("#88c0d0"),
    secondary: hex("#81a1c1"),
    accent: hex("#b48ead"),
    success: hex("#a3be8c"),
    warning: hex("#ebcb8b"),
    error: hex("#bf616a"),
    diffAdd: hex("#a3be8c"),
    diffDel: hex("#bf616a"),
  },
  light: {
    id: "light",
    name: "Light",
    bg: hex("#ffffff"),
    bgPanel: hex("#f6f8fa"),
    bgElement: hex("#eaeef2"),
    bgSelected: hex("#ddf4ff"),
    border: hex("#d0d7de"),
    borderActive: hex("#0969da"),
    text: hex("#1f2328"),
    textMuted: hex("#656d76"),
    primary: hex("#0969da"),
    secondary: hex("#8250df"),
    accent: hex("#bf3989"),
    success: hex("#1a7f37"),
    warning: hex("#9a6700"),
    error: hex("#cf222e"),
    diffAdd: hex("#1a7f37"),
    diffDel: hex("#cf222e"),
  },
};

export const TUI_THEME_IDS: ReadonlyArray<TuiThemeId> = [
  "opencode",
  "tokyonight",
  "catppuccin",
  "gruvbox",
  "nord",
  "light",
];

const fgRgb = (c: Rgb): string => `\x1b[38;2;${c.r};${c.g};${c.b}m`;
export const bgRgb = (c: Rgb): string => `\x1b[48;2;${c.r};${c.g};${c.b}m`;
export const RESET = "\x1b[0m";
const BOLD = "\x1b[1m";
const DIM = "\x1b[2m";
const ITALIC = "\x1b[3m";

export const styleText = (
  text: string,
  opts: {
    readonly fg?: Rgb;
    readonly bg?: Rgb;
    readonly bold?: boolean;
    readonly dim?: boolean;
    readonly italic?: boolean;
  },
): string => {
  let prefix = "";
  if (opts.bold) prefix += BOLD;
  if (opts.dim) prefix += DIM;
  if (opts.italic) prefix += ITALIC;
  if (opts.fg) prefix += fgRgb(opts.fg);
  if (opts.bg) prefix += bgRgb(opts.bg);
  return prefix.length > 0 ? `${prefix}${text}${RESET}` : text;
};
