## ADDED Requirements

### Requirement: Liquid Glass visual hierarchy across all themes

Tempo SHALL apply a Liquid Glass material language to its floating control and navigation layer across all themes (with or without a theme background), while keeping the primary content canvas open and uncluttered.

#### Scenario: Floating chrome uses Liquid Glass on default themes

- **WHEN** a user views Tempo with a built-in or custom theme and no background image
- **THEN** floating controls (chat composer, popovers, menus, dialogs, command palette, alerts, and glass buttons) render with layered translucency, specular rim highlights, and elevated ambient depth

#### Scenario: Content rows avoid heavy glass clutter

- **WHEN** a user views a conversation thread with multiple messages
- **THEN** the conversation canvas remains open and readable without wrapping every message row in heavy backdrop-blur glass

### Requirement: Optical material properties on web and desktop

Liquid Glass surfaces on web and desktop SHALL combine backdrop blur with enhanced saturation, directional luminance tinting, specular edge highlights tuned for both light and dark modes, concentric corner geometry, and ambient shadows.

#### Scenario: Light and dark mode specular tuning

- **WHEN** the user switches between Light and Dark appearance
- **THEN** Liquid Glass surfaces adapt their base tint, saturation, specular rim highlights, and ambient shadows so edges remain legible and luminous in both modes

#### Scenario: Zero idle GPU repainting for glass surfaces

- **WHEN** the user is not interacting with Liquid Glass controls and no animated background is playing
- **THEN** Liquid Glass surfaces SHALL NOT run continuous CSS animations or idle repaints

### Requirement: Interaction-driven tactile transitions

Interactive Liquid Glass controls (such as glass buttons, floating pills, composer surfaces, and popovers) SHALL respond to hover, press, and open/close states with smooth, event-driven transitions that stop once the interaction settles.

#### Scenario: Reduced motion disables tactile morphing

- **WHEN** the operating system's `prefers-reduced-motion: reduce` preference is active
- **THEN** tactile scale/morph transitions on Liquid Glass controls are suppressed while static optical styling remains intact

### Requirement: Accessibility fallbacks for transparency and contrast

Liquid Glass surfaces SHALL degrade cleanly when transparency is reduced or set to 100% opacity, preserving contrast and legibility.

#### Scenario: Reduced transparency preference

- **WHEN** `prefers-reduced-transparency: reduce` is active or Glass opacity is set to 100%
- **THEN** Liquid Glass surfaces render as solid theme-colored surfaces with crisp borders and elevation shadows instead of translucent blur

### Requirement: Expanded Liquid Glass adoption on mobile

Mobile SHALL expand its native `GlassSurface` primitive (`expo-glass-effect` on supported iOS versions, with consistent translucent/bordered fallback on older iOS and Android) across floating controls, overlays, toolbars, and action bars across all mobile themes.

#### Scenario: Floating mobile controls use GlassSurface

- **WHEN** a user views mobile workspace screens with or without a wallpaper
- **THEN** floating toolbars, action bars, chips, and overlay controls render with `GlassSurface` using the active theme appearance
