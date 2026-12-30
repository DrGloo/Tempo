# Appearance and themes

Customize Tempo's theme, light/dark appearance, math rendering, motion, and custom CSS. Appearance settings are saved per device or browser.

## Switch themes and appearance

- **Web and desktop**: Open **Settings → Appearance** to choose a theme and light, dark, or system mode. Select the light or dark preview on a theme card to pair different themes with each mode.
  - Open theme picker from anywhere: `Cmd+Option+A` (macOS) or `Ctrl+Alt+A` (Windows/Linux), or **Change theme** in the command palette.
  - Cycle System / Light / Dark: `Cmd+Option+Shift+A` (macOS) or `Ctrl+Alt+Shift+A` (Windows/Linux), or **Change appearance** in the command palette.
- **Mobile**: Open **Settings → Appearance**. Mobile uses its own themes and text/code/terminal preferences and does not follow environment themes.
  - On Android 12+, **Material You** pulls colors from your wallpaper (configurable separately for light and dark), and **Material You Layout** controls Material You shapes and spacing independently of the theme.

To replace the desktop interface with your own build or try live edits, see [Custom frontends on desktop](./custom-frontends.md).

## Composer context

Git-backed projects show branch and worktree controls below the composer before the first message. Turn on **Settings → Appearance → Composer context** (web and desktop) to keep those controls visible after the thread starts.

## Math

Turn on **Settings → Appearance → Render math** (per device) to render LaTeX in agent replies and Markdown previews on web, desktop, and mobile.

- Supports `$…$`, `$$…$$`, `\(…\)`, `\[…\]`, and fenced `math` blocks outside of code.
- Currency like `$5 and $10` stays plain text; use `\$` to escape other literal dollar signs.
- Copying a formula or exporting a table preserves the raw TeX. The composer and sent prompts do not typeset math.

## Motion

Sidebars, the right panel, and the terminal drawer open immediately by default. Adjust **Settings → Appearance → Panel animations** (0–400 ms) to enable transitions, unless OS reduced motion is enabled.

## Custom themes

On web and desktop, choose **Create theme** in **Settings → Appearance** to edit a palette, import a Tempo or VS Code theme, or export your theme as JSON. An imported VS Code theme also colors code with its syntax colors.

On mobile, choose **Add theme** in **Settings → Appearance** to create a theme, or to add a Tempo or VS Code theme from a file or copied JSON. It stays on that device. Custom CSS and syntax colors do not apply on mobile.

### Custom CSS

Open **Custom CSS** in the theme editor for styling beyond palette colors. Custom CSS is saved with the theme and included in exports.

- Use `.dark` or `:root:not(.dark)` to target one appearance.
- Target `data-slot` and other `data-` attributes (such as `[data-chat-header]` or `[data-slot="button"]`) rather than class names, which change between releases.
- External resource loading (`@import`, `image-set()`, and non-`data:`/`#id` `url()`) is blocked for security. Use a [background image](#background-image) for full-size images.
- **Recovery**: If custom CSS hides something you need, run `tempo theme set tempo-chat` on the server or press `Cmd+Option+A` / `Ctrl+Alt+A` to switch themes.

### Ask an agent

An agent running on the same machine as the server in **Full access** mode can restyle Tempo for you (for example, "give Tempo a solarized theme"). It publishes an [environment theme](#environment-themes) and switches connected web and desktop clients to it. Ask the agent to switch back to a built-in theme to undo. It can also arrange thread rows in the sidebar and the mobile thread list (for example, "put the branch on the top line and hide the project name"). Each device applies the layout once; your own later edits in **Settings → Appearance** (mobile: **Settings → Thread rows**) win.

## Environment themes

Environment themes and defaults come from the server serving your web app or the desktop app's
main local environment. With the desktop app's local environment off, they come from the
[background service](./background-service.md) on the same machine while the app is connected to
it. Remote connections that are not using that server do not apply them.

Select a published theme in **Settings → Appearance** to track server updates, or **Duplicate** it for an independent editable copy.

Manage the server default from the CLI:

```bash
tempo theme set nightfall   # Set default and switch connected/reconnecting clients once
tempo theme clear           # Remove the default without changing current client themes
tempo theme show            # List the default and all published themes
```

### Publish a theme

Save an exported theme JSON into `~/.tempo/userdata/themes/` on the server (or `themes/` under your custom state directory). The filename sets the theme ID (e.g. `nightfall.json` → `tempo theme set nightfall`). Avoid reserved IDs (`system`, `light`, `dark`, or built-in theme IDs).

You can also use a minimal palette format—Tempo generates the remaining tokens:

```json
{
  "name": "Nightfall",
  "appearance": "dark",
  "canvas": "#1a1b26",
  "accent": "#7aa2f7",
  "colors": {
    "terminalSelection": "#292e42",
    "error": "#f7768e"
  }
}
```

Include an optional `css` string for [custom CSS](#custom-css). Write updates atomically (temp file + rename) so clients never read a partial file.

### Background image

On web and desktop, a theme can show a JPEG, PNG, WebP, or GIF image of up to 16 MB, or an MP4 or
WebM video of up to 64 MB, behind the whole app. By default it sits behind the sidebar and
conversation. Lower **Background blur** or **Background dim** in **Settings → Appearance** to let
more of it through; a soft band behind the conversation column keeps text readable. **Glass
opacity** controls the sidebar, composer, and menus. Lower glass opacity shows more of the wallpaper's
color; Tempo evens out the image behind each surface so text stays readable.

**Gallery:** in the theme editor or on a published theme's card, open **Gallery** to pick a built-in
loop. Cards show a still poster at rest; hover or focus a card to preview the loop. The theme's
animation starts after you save and turn animation on.

Animated images and videos stay still until you turn on **Animate backgrounds** in
**Settings → Appearance** (off by default, saved separately on each device). Playback pauses when
the operating system asks for reduced motion, or when Tempo is hidden or minimized—even if the
switch is on. Turn on **Pause when unfocused** if you also want playback to pause when another
window has focus. A background you already set does not start moving until you turn the switch on.
When you pick an animated background while the switch is off, Tempo offers to turn it on.

The same **Background** section also has:

- **Pause when unfocused** — optional pause when another window has focus (off by default)
- **Still image motion** — how a static image moves while Animate backgrounds is on; choose **None** to keep it still
  - Loops: **Drift** (a slow wander), **Zoom**, **Pan**, **Sway**, **Ken Burns** (pushes into one corner, then fades to another), **Orbit** (a slow circle), **Breathe** (the subtlest), **Rise**, and **Shuffle**, which changes loop every few minutes
  - Reactive: **Follow pointer** shifts the image against your mouse so panels seem to float above it, **Follow scroll** shifts it as a long conversation scrolls, and **Agent activity** moves it only while an agent is working
- **Motion per theme** — remember a still image motion for each theme; the motion you pick then applies to the theme you are using (off by default)
- **Motion speed** — Slow, Normal, or Fast for still image motion and background effects
- **Background effect** — an extra layer over any background: **Color shift** slowly cycles its colors, **Aurora** adds drifting glows, **Day and night** dims and warms it with your local time, and **Shimmer** sweeps a band of light across
- **Background blur** — how much the wallpaper behind the conversation is blurred (lower values let motion show through)
- **Background dim** — tint toward the theme background color for readability
- **Playback speed** — 0.5×, 0.75×, or 1× for video backgrounds

**Custom themes:** open the theme in the theme editor (Create theme or Edit) and choose a file or
gallery loop under **Background image**. The file stays on this device with the theme, and
duplicating a theme keeps its background. Built-in themes need a duplicate first.

**Environment themes:** on a theme's card, use **Set background image**, **Replace background image**,
**Gallery**, or **Remove background image** when your connection is allowed to change themes. The
background is shared with every device connected to that environment. An agent can do the same: ask
it to "use ~/Pictures/wallpaper.jpg as Tempo's background", or save the file beside the theme file
(`nightfall.jpg` or `nightfall.mp4` beside `nightfall.json`). Remove the file to clear it.

If the theme's custom CSS uses `var(--theme-background-image)`, that variable holds a still frame
(for video, a poster). Your CSS decides where that still goes; Tempo does not place a playing video
in the default layer. To place the video yourself, style `[data-theme-background-video]` in the
theme CSS—Tempo then provides that element while animation is on. Otherwise Tempo uses the default
placement. For example:

```css
html {
  background: var(--theme-background-image) center / cover no-repeat fixed;
}
```

Exporting a theme does not include its background file. Set it again after importing on another
device.

### Mobile wallpaper

On mobile, **Settings → Appearance** has a **Wallpaper** section. Choose a photo or video from the
device (videos up to 64 MB) or pick a built-in loop from **Gallery**. The wallpaper stays on this
device and is never sent to a Tempo server. It appears behind the home list and conversations.

**Animate wallpaper** (off by default) plays animated wallpapers. Playback pauses under Reduce
Motion, when the app is in the background, when those screens are not focused, or in Low Power Mode.
**Dim** darkens the wallpaper toward the theme color so text stays readable. Settings and the
composer stay opaque.
