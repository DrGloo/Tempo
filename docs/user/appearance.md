# Appearance and themes

On web and desktop, open **Settings → Appearance** to choose a theme and follow the system
appearance or stay in light or dark mode. To use different themes for light and dark mode, select
the corresponding preview within each theme. Appearance preferences are saved separately on each
device or browser.

On web and desktop, use **Change theme** in the command palette to select a theme without leaving chat.
Press **Cmd+Option+A** on macOS or **Ctrl+Alt+A** on Windows/Linux to open the theme picker directly.
Use **Change appearance** in the command palette to choose System, Light, or Dark independently of
the theme. **Cmd+Option+Shift+A** on macOS or **Ctrl+Alt+Shift+A** on Windows/Linux cycles through
those modes. Customize these shortcuts under **Settings → Keybindings**.

On mobile, open **Settings → Appearance**. Mobile has its own themes and text,
code, and terminal preferences. It does not follow environment themes or defaults.

On Android 12 or newer, choose the **Material You** theme in Appearance to use colors from
your wallpaper. Selecting another theme replaces those colors. Like other themes, Material You
can be selected separately for light and dark appearances.
Android uses **Material You Layout** by default unless you have turned it off in Appearance.
It changes shapes, spacing, and controls independently
of the selected theme.

## Composer context

Git-backed projects show branch and worktree controls below the composer while you create a thread.
The controls retreat as the composer docks after you send the first message.

Turn on **Composer context** to keep those controls visible after the thread starts. This preference
applies to the web and desktop clients.

## Math

Turn on **Render math** in **Settings → Appearance** to typeset LaTeX in messages and Markdown
previews on web, desktop, and mobile. It reads `$…$`, `$$…$$`, `\(…\)`, and `\[…\]`, outside of code.
Fenced `math` blocks also render. Formulas work in tables, including absolute-value bars.
Dollar amounts such as `$5 and $10` stay text; write `\$` to keep any other dollar sign literal.
Wide formulas scroll horizontally while the surrounding text wraps. Copying a formula or
exporting a table preserves the TeX.

The composer keeps TeX source editable, including when rich text is enabled. The Render math
preference is saved separately on each device.

## Motion

The main sidebar, right panel, and terminal drawer open and close immediately by default. Move the
**Panel animations** slider above 0 ms to add motion, up to 400 ms, unless reduced motion is enabled
in your operating system. Moving between threads always snaps to the selected thread's panel state
without replaying its transitions.

## Custom themes

On web and desktop, choose **Create theme** to adjust a palette, or import a Tempo or VS Code
theme. The theme editor's color picker lets you select an area of the app to find the color to
change. Export your theme as JSON to share it.

### Custom CSS

For a change that colors cannot make, open **Custom CSS** in the theme editor. The CSS is saved with
the theme, applies after Tempo's own styles on web and desktop, and is included in exports. Use
`.dark` or `:root:not(.dark)` to target one appearance.

Custom CSS cannot load files. `@import`, `image-set()`, and `url()` are ignored, except `url()`
with a `data:` address or an `#id`. This keeps an imported theme from sending what is on your screen
to another site. For a full-size image, use a [background image](#background-image).

Class names in the app change between releases. For rules that keep working, target `data-slot`
and other `data-` attributes, such as `[data-chat-header]` or `[data-slot="button"]`.

If a rule hides something you need, run `tempo theme set tempo-chat` on the server to switch to a
built-in theme, or press **Cmd+Option+A** on macOS or **Ctrl+Alt+A** on Windows/Linux to pick
another theme.

### Ask an agent

An agent on the same machine as the server can restyle Tempo for you. Ask it to change the look,
for example "make Tempo's chat header taller" or "give Tempo a solarized theme". It publishes
an [environment theme](#environment-themes) with colors and CSS, and web and desktop clients of that
server switch to it. It can also switch them to light, dark, or system mode. The thread must run
in Full access. Ask the agent to set a built-in theme to undo it.

## Environment themes

Environment themes and defaults come from the server serving your web app or the desktop app's
main local environment. With the desktop app's local environment off, they come from the
[background service](./background-service.md) on the same machine while the app is connected to
it. Other connections do not use them.

Select a published theme in **Settings → Appearance** to follow its palette as the server updates
it. **Duplicate** makes an independent copy you can edit. A saved custom theme with the same ID
takes precedence. If the server stops publishing the selected theme, Tempo falls back to its
standard theme.

Run this on the server to set a default and switch connected clients to it:

```bash
tempo theme set nightfall
```

Clients that are offline apply it when they reconnect. Each client applies the setting once;
choosing another theme afterward sticks until the next `tempo theme set`. Run the command again to
reapply it, even if the name is unchanged.

`tempo theme clear` removes the default without changing anyone's current theme. `tempo theme show` lists
the default and published themes.

### Publish a theme

Save a theme exported from Tempo into `~/.tempo/userdata/themes/` on the server, or the `themes`
directory under your custom state directory. The filename supplies the theme ID: `nightfall.json`
can be selected with `tempo theme set nightfall`. Keep the filename stable when updating its colors.
Do not use `system`, `light`, `dark`, or a built-in theme's ID.

For an integration that generates a palette, this shorter format also works:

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

Set `appearance` to `light` or `dark` and supply hex colors for `canvas` and `accent`. Tempo
generates the rest. The optional `colors` overrides use the names in the theme editor's advanced
view. An optional `css` string adds [custom CSS](#custom-css).

Write updates to a temporary file and rename it into place so clients never read a partial theme.
Invalid files are not published.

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
