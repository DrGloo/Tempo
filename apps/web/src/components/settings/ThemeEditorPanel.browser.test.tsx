import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import type { ReactNode } from "react";

import { act, render } from "../../../test/render";
import {
  THEME_BACKGROUND_MAX_BYTES,
  THEME_BACKGROUND_VIDEO_MAX_BYTES,
} from "@drgloo/contracts/assets";
import { DEFAULT_CLIENT_SETTINGS } from "@drgloo/contracts/settings";
import { __setClientSettingsForTests } from "../../hooks/useSettings";
import { THEME_BACKGROUND_LOOPS } from "../../themeBackgroundGallery";
import {
  applyThemeBackground,
  getThemeBackgroundDisplayUrl,
  getThemeBackgroundVideoElement,
  subscribeThemeBackgroundDisplay,
  setAnimateBackgrounds,
} from "../../themeBackground";
import { makeVideoPoster } from "../../themeBackgroundStill";
import {
  deleteCustomThemeBackground,
  getCustomThemeBackgroundUrl,
  loadCustomThemeBackground,
  setCustomThemeBackground,
} from "../../themeBackgroundStore";
import {
  applyThemePalette,
  CUSTOM_THEMES_STORAGE_KEY,
  getCustomThemes,
  installCustomTheme,
  invalidateCustomThemes,
  parseThemeFile,
  removeCustomTheme,
  THEME_FILE_VERSION,
  themeIdFromName,
  type ThemeDefinition,
} from "../../themePalette";
import { Dialog, DialogPopup, DialogTitle } from "../ui/dialog";
import { ThemeEditorPanel } from "./ThemeEditorPanel";

function dragHeader(panel: HTMLElement, toX: number, toY: number) {
  const header = panel.querySelector<HTMLElement>("h2")!.closest<HTMLElement>(".cursor-grab")!;
  const rect = panel.getBoundingClientRect();
  const start = { clientX: rect.left + 40, clientY: rect.top + 10 };
  const init = { bubbles: true, button: 0, pointerId: 1 };
  header.dispatchEvent(new PointerEvent("pointerdown", { ...init, ...start }));
  header.dispatchEvent(
    new PointerEvent("pointermove", { ...init, clientX: toX + 40, clientY: toY + 10 }),
  );
  header.dispatchEvent(new PointerEvent("pointerup", init));
}

function dragResizeHandle(panel: HTMLElement, byX: number) {
  const handle = panel.querySelector<HTMLElement>(".cursor-se-resize")!;
  const rect = handle.getBoundingClientRect();
  const init = { bubbles: true, button: 0, pointerId: 2 };
  const start = { clientX: rect.left + 4, clientY: rect.top + 4 };
  handle.dispatchEvent(new PointerEvent("pointerdown", { ...init, ...start }));
  handle.dispatchEvent(
    new PointerEvent("pointermove", {
      ...init,
      clientX: start.clientX + byX,
      clientY: start.clientY,
    }),
  );
  handle.dispatchEvent(new PointerEvent("pointerup", init));
}

function pointerAt(target: HTMLElement, type: string, xFraction: number) {
  const rect = target.getBoundingClientRect();
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      button: 0,
      pointerId: 3,
      clientX: rect.left + rect.width * xFraction,
      clientY: rect.top + rect.height / 2,
    }),
  );
}

async function renderPanel(appContent?: ReactNode) {
  await page.viewport(1280, 900);
  await using stack = new AsyncDisposableStack();
  // Synthetic pointer ids are not active pointers, so the browser would reject capture.
  stack.use(vi.spyOn(HTMLElement.prototype, "setPointerCapture").mockImplementation(() => {}));
  // Tailwind is not loaded here; give the panel its fixed, card-sized box.
  const style = document.head.appendChild(document.createElement("style"));
  style.textContent = "[data-theme-editor-panel]{position:fixed;width:400px;height:300px}";
  stack.defer(() => style.remove());
  const screen = stack.use(
    await render(
      <>
        {appContent}
        <ThemeEditorPanel
          open
          onOpenChange={() => {}}
          onSaved={() => true}
          editingTheme={null}
          initialAppearance="dark"
          restoreTheme={() => {}}
        />
      </>,
    ),
  );
  const panel = screen.getByRole("dialog", { name: "Create theme" });
  await expect.element(panel).toBeVisible();
  const owned = stack.move();
  return {
    panel: panel.element() as HTMLElement,
    [Symbol.asyncDispose]: () => owned.disposeAsync(),
  };
}

// The editor floats beside the Settings dialog, whose Esc handler sits on the document.
async function renderBesideSettings() {
  const onSettingsOpenChange = vi.fn();
  const onEditorOpenChange = vi.fn();
  await using stack = new AsyncDisposableStack();
  stack.use(
    await render(
      <>
        <Dialog onOpenChange={onSettingsOpenChange} open>
          <DialogPopup>
            <DialogTitle>Settings</DialogTitle>
          </DialogPopup>
        </Dialog>
        <ThemeEditorPanel
          open
          onOpenChange={onEditorOpenChange}
          onSaved={() => true}
          editingTheme={null}
          initialAppearance="light"
          restoreTheme={() => {}}
        />
      </>,
    ),
  );
  // Settings moves focus in on a later frame; landing after the test focuses the editor, it steals it.
  await expect.element(page.getByRole("button", { name: "Close" })).toHaveFocus();
  const screen = stack.move();
  return {
    onSettingsOpenChange,
    onEditorOpenChange,
    [Symbol.asyncDispose]: () => screen.disposeAsync(),
  };
}

const IME_ESCAPE_229 = { key: "Escape", keyCode: 229, bubbles: true, cancelable: true };

async function pressImeEscapes(target: HTMLElement) {
  // The bare 229 goes first, before a compositionend opens Base UI's own composition window.
  for (const { compositionEnd, ...composition } of [
    { key: "Escape", isComposing: false, keyCode: 229, compositionEnd: false },
    { key: "Escape", isComposing: true, keyCode: 27, compositionEnd: false },
    // Safari ends the composition just before the Escape keydown.
    { key: "Escape", isComposing: false, keyCode: 229, compositionEnd: true },
  ]) {
    const keydown = new KeyboardEvent("keydown", {
      ...composition,
      bubbles: true,
      cancelable: true,
    });
    await act(() => {
      if (compositionEnd)
        target.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
      target.dispatchEvent(keydown);
    });
    expect(keydown.defaultPrevented).toBe(false);
  }
}

// The modal Settings dialog marks the editor inert, hiding it from role queries and pointer input.
async function editorElement(selector: string) {
  const query = () => document.querySelector<HTMLElement>(`[data-theme-editor-panel] ${selector}`);
  await expect.poll(query).toBeTruthy();
  return query()!;
}

describe("ThemeEditorPanel", () => {
  it.each(["light", "dark"] as const)(
    "previews and saves matching light syntax when copying a %s-only theme",
    async (seedAppearance) => {
      const copyName = "Draft preview copy";
      const active = installCustomTheme(
        parseThemeFile({
          version: THEME_FILE_VERSION,
          name: "Active preview theme",
          appearance: "light",
          colors: { canvas: "#ffffff" },
          syntax: { light: { keyword: { color: "#aa2266" } } },
        }),
      );
      using _active = {
        [Symbol.dispose]() {
          removeCustomTheme(themeIdFromName(copyName));
          removeCustomTheme(active.id);
          applyThemePalette("light");
        },
      };
      const syntax = { keyword: { color: "#4422cc" } };
      const draft = parseThemeFile({
        version: THEME_FILE_VERSION,
        name: "Draft preview theme",
        appearance: seedAppearance,
        colors: { canvas: seedAppearance === "light" ? "#fafafa" : "#101010" },
        syntax: { light: syntax },
      });
      const restoreTheme = () => applyThemePalette(active.id);
      restoreTheme();

      {
        await using screen = await render(
          <ThemeEditorPanel
            open
            onOpenChange={() => {}}
            onSaved={() => true}
            editingTheme={null}
            seedTheme={draft}
            seedName={copyName}
            initialAppearance="light"
            restoreTheme={restoreTheme}
          />,
        );
        if (seedAppearance === "dark") {
          await userEvent.click(screen.getByRole("button", { name: "Light", exact: true }));
        }
        const expectedSyntax = seedAppearance === "light" ? syntax : undefined;

        await userEvent.click(screen.getByRole("button", { name: "Create theme", exact: true }));
        const copy = getCustomThemes().find((theme) => theme.label === copyName);
        expect(copy?.appearance).toBe("light");
        expect(copy?.syntax?.light).toEqual(expectedSyntax);
      }
    },
  );

  it("keeps syntax colors for the existing appearance when merging themes", async () => {
    const target = installCustomTheme(
      parseThemeFile({
        version: THEME_FILE_VERSION,
        name: "Merge target",
        appearance: "light",
        colors: { canvas: "#ffffff" },
        syntax: { light: { keyword: { color: "#111111" } } },
      }),
    );
    using _target = { [Symbol.dispose]: () => removeCustomTheme(target.id) };
    const source = installCustomTheme(
      parseThemeFile({
        version: THEME_FILE_VERSION,
        name: "Merge source",
        appearance: "dark",
        colors: { canvas: "#101010" },
        syntax: {
          dark: { keyword: { color: "#eeeeee" } },
          light: { keyword: { color: "#ff0000" } },
        },
      }),
    );
    using _source = { [Symbol.dispose]: () => removeCustomTheme(source.id) };
    await using screen = await render(
      <ThemeEditorPanel
        open
        onOpenChange={() => {}}
        onSaved={() => true}
        editingTheme={source}
        initialAppearance="dark"
        restoreTheme={() => applyThemePalette("light")}
      />,
    );

    await userEvent.fill(screen.getByRole("textbox", { name: "Theme name" }), target.label);
    await userEvent.click(screen.getByRole("button", { name: /Merge into/ }));

    expect(getCustomThemes().find((theme) => theme.id === target.id)?.syntax).toEqual({
      light: { keyword: { color: "#111111" } },
      dark: { keyword: { color: "#eeeeee" } },
    });
  });

  it("keeps its left edge when resized after the window shrank", async () => {
    await using view = await renderPanel();
    dragHeader(view.panel, 700, 40);
    await expect.poll(() => view.panel.style.left).toBe("700px");

    await page.viewport(600, 900);
    await expect.poll(() => Number.parseFloat(view.panel.style.left)).toBeLessThan(600);
    const clampedLeft = view.panel.style.left;

    dragResizeHandle(view.panel, -100);
    await expect.poll(() => view.panel.style.width).not.toBe("");
    expect(view.panel.style.left).toBe(clampedLeft);
  });

  it("returns to where the user left it when the window shrinks and grows back", async () => {
    await page.viewport(1280, 900);
    // Synthetic pointer ids are not active pointers, so the browser would reject capture.
    using _capture = vi
      .spyOn(HTMLElement.prototype, "setPointerCapture")
      .mockImplementation(() => {});
    // Tailwind is not loaded here; give the panel its fixed, card-sized box.
    const style = document.head.appendChild(document.createElement("style"));
    style.textContent = "[data-theme-editor-panel]{position:fixed;width:400px;height:300px}";
    using _style = { [Symbol.dispose]: () => style.remove() };
    await using screen = await render(
      <ThemeEditorPanel
        open
        onOpenChange={() => {}}
        onSaved={() => true}
        editingTheme={null}
        initialAppearance="dark"
        restoreTheme={() => {}}
      />,
    );
    const panel = screen.getByRole("dialog", { name: "Create theme" });
    await expect.element(panel).toBeVisible();

    dragHeader(panel.element() as HTMLElement, 700, 40);
    await expect.poll(() => (panel.element() as HTMLElement).style.left).toBe("700px");

    await page.viewport(600, 900);
    await expect
      .poll(() => Number.parseFloat((panel.element() as HTMLElement).style.left))
      .toBeLessThan(600);

    await page.viewport(1280, 900);
    await expect.poll(() => (panel.element() as HTMLElement).style.left).toBe("700px");
  });

  it("restores the colors from before the picker opened when Escape closes it", async () => {
    // Tailwind is not loaded here; give the hue slider the height a drag measures against.
    const style = document.head.appendChild(document.createElement("style"));
    style.textContent = "[role=slider]{height:24px}";
    using _style = { [Symbol.dispose]: () => style.remove() };
    await using _view = await renderPanel();
    const hex = page.getByRole("textbox", { name: "Accent hex value" });
    const original = (hex.element() as HTMLInputElement).value;
    await userEvent.click(page.getByRole("button", { name: "Choose Accent color" }));
    const hue = page.getByRole("slider", { name: "Accent hue" });
    await expect.element(hue).toBeInTheDocument();
    const hueSlider = hue.element() as HTMLElement;

    await act(async () => {
      pointerAt(hueSlider, "pointerdown", 0.5);
      pointerAt(hueSlider, "pointerup", 0.5);
    });
    await expect.element(hex).not.toHaveValue(original);
    const edited = (hex.element() as HTMLInputElement).value;

    const pickerHex = page.getByRole("textbox", { name: "Accent picker hex value" });
    await act(() =>
      pickerHex.element().dispatchEvent(new KeyboardEvent("keydown", IME_ESCAPE_229)),
    );
    await expect.element(hue).toBeInTheDocument();
    expect((hex.element() as HTMLInputElement).value).toBe(edited);

    await act(async () => {
      pointerAt(hueSlider, "pointerdown", 0.25);
      hueSlider.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Escape" }));
      // The drag keeps going while the picker animates out.
      pointerAt(hueSlider, "pointermove", 0.75);
      pointerAt(hueSlider, "pointerup", 0.75);
    });
    expect((hex.element() as HTMLInputElement).value).toBe(original);
  });

  it("keeps the typed text while backspacing the background hex past valid shorthand", async () => {
    await using _view = await renderPanel();
    const hex = page.getByRole("textbox", { name: "Background hex value" });
    await userEvent.fill(hex, "#222222");
    await expect.element(hex).toHaveValue("#222222");

    // Four- and three-digit prefixes are valid shorthand; the guided palette must not rewrite them.
    for (const expected of ["#22222", "#2222", "#222", "#22", "#2", "#", ""]) {
      await userEvent.keyboard("{Backspace}");
      await expect.element(hex).toHaveValue(expected);
    }

    await userEvent.keyboard("#3366cc");
    await expect.element(hex).toHaveValue("#3366cc");
    await act(async () => (hex.element() as HTMLInputElement).blur());
    await expect.element(hex).toHaveValue("#3366cc");
  });

  it("commits a typed shorthand hex when inspecting an advanced color switches modes", async () => {
    await using _view = await renderPanel(<div className="bg-sidebar" data-testid="app-sidebar" />);
    await userEvent.click(page.getByRole("button", { name: "Inspect app colors" }));
    await userEvent.fill(page.getByRole("textbox", { name: "Background hex value" }), "#abc");

    // Inspect mode cancels the pointerdown, so the hex field keeps focus while it unmounts.
    const sidebar = page.getByTestId("app-sidebar").element() as HTMLElement;
    await act(async () => pointerAt(sidebar, "pointerdown", 0.5));

    await expect
      .element(page.getByRole("switch", { name: "Use advanced theme colors" }))
      .toBeChecked();
    await expect
      .element(page.getByRole("textbox", { name: "Background hex value" }))
      .toHaveValue("#aabbcc");
  });

  it("closes on Escape without closing Settings", async () => {
    await using view = await renderBesideSettings();
    const input = await editorElement("input");
    input.focus();
    await pressImeEscapes(input);
    expect(view.onEditorOpenChange).not.toHaveBeenCalled();
    expect(view.onSettingsOpenChange).not.toHaveBeenCalled();

    await userEvent.keyboard("{Escape}");

    expect(view.onEditorOpenChange).toHaveBeenCalledWith(false);
    expect(view.onSettingsOpenChange).not.toHaveBeenCalled();
  });

  it("leaves inspection on Escape without closing the editor or Settings", async () => {
    await using view = await renderBesideSettings();
    (await editorElement('[aria-label="Inspect app colors"]')).click();
    await editorElement('[aria-label="Cancel inspecting app colors"]');
    await pressImeEscapes(await editorElement("input"));
    await editorElement('[aria-label="Cancel inspecting app colors"]');
    expect(view.onEditorOpenChange).not.toHaveBeenCalled();
    expect(view.onSettingsOpenChange).not.toHaveBeenCalled();

    await userEvent.keyboard("{Escape}");

    await editorElement('[aria-label="Inspect app colors"]');
    expect(view.onEditorOpenChange).not.toHaveBeenCalled();
    expect(view.onSettingsOpenChange).not.toHaveBeenCalled();
  });

  it("closes on a second Escape from the Custom CSS editor without closing Settings", async () => {
    await using view = await renderBesideSettings();
    await editorElement("button[aria-expanded]");
    const cssToggle = Array.from(
      document.querySelectorAll<HTMLButtonElement>(
        "[data-theme-editor-panel] button[aria-expanded]",
      ),
    ).find((button) => button.textContent?.includes("Custom CSS"));
    expect(cssToggle).toBeDefined();
    cssToggle!.click();

    const editor = await editorElement('textarea[aria-label="Custom CSS"]');
    editor.focus();
    const imeEscape = new KeyboardEvent("keydown", IME_ESCAPE_229);
    await act(() => editor.dispatchEvent(imeEscape));
    expect(imeEscape.defaultPrevented).toBe(false);
    await userEvent.keyboard("{Escape}");
    editor.dispatchEvent(
      new KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        key: "Escape",
        repeat: true,
      }),
    );

    expect(view.onEditorOpenChange).not.toHaveBeenCalled();
    expect(view.onSettingsOpenChange).not.toHaveBeenCalled();

    await userEvent.keyboard("{Escape}");

    expect(view.onEditorOpenChange).toHaveBeenCalledWith(false);
    expect(view.onSettingsOpenChange).not.toHaveBeenCalled();
  });

  it("finds a French color label with decomposed accents", async () => {
    await using screen = await render(
      <ThemeEditorPanel
        open
        onOpenChange={() => {}}
        onSaved={() => true}
        editingTheme={null}
        initialAppearance="dark"
        restoreTheme={() => {}}
      />,
      { locale: "fr" },
    );
    const panel = screen.getByRole("dialog", { name: "Créer un thème" });
    await act(() => (panel.getByRole("switch").element() as HTMLElement).click());

    const filter = panel.getByRole("textbox", { name: "Filtrer les couleurs" });
    const raisedSurface = panel.getByText("Surface surélevée", { exact: true });
    await filter.fill("Surface surélevée");
    await expect.element(raisedSurface).toBeVisible();

    await filter.fill("Surface sure\u0301leve\u0301e");
    expect(raisedSurface.query()).not.toBeNull();
  });

  it("clears the advanced color filter on Escape before closing on a second Escape", async () => {
    await using view = await renderBesideSettings();
    (await editorElement('[aria-label="Use advanced theme colors"]')).click();

    const filter = (await editorElement('input[aria-label="Filter colors"]')) as HTMLInputElement;
    filter.focus();
    await userEvent.keyboard("accent");
    await expect.poll(() => filter.value).toBe("accent");

    await userEvent.keyboard("{Escape}");
    await expect.poll(() => filter.value).toBe("");
    expect(view.onEditorOpenChange).not.toHaveBeenCalled();
    expect(view.onSettingsOpenChange).not.toHaveBeenCalled();

    await act(async () => {
      filter.dispatchEvent(
        new KeyboardEvent("keydown", {
          bubbles: true,
          cancelable: true,
          key: "Escape",
          repeat: true,
        }),
      );
    });
    expect(view.onEditorOpenChange).not.toHaveBeenCalled();
    expect(view.onSettingsOpenChange).not.toHaveBeenCalled();

    await userEvent.keyboard("{Escape}");
    expect(view.onEditorOpenChange).toHaveBeenCalledWith(false);
    expect(view.onSettingsOpenChange).not.toHaveBeenCalled();
  });

  it("keeps the color filter on an IME Escape", async () => {
    await using view = await renderBesideSettings();
    (await editorElement('[aria-label="Use advanced theme colors"]')).click();

    const filter = (await editorElement('input[aria-label="Filter colors"]')) as HTMLInputElement;
    filter.focus();
    await userEvent.keyboard("accent");
    await expect.poll(() => filter.value).toBe("accent");

    await pressImeEscapes(filter);
    expect(filter.value).toBe("accent");
    expect(view.onEditorOpenChange).not.toHaveBeenCalled();
    expect(view.onSettingsOpenChange).not.toHaveBeenCalled();
  });
});

describe("ThemeEditorPanel background image", () => {
  const BACKGROUND = "--theme-background-image";
  const image = (name: string, type = "image/png", size = 8) =>
    new File([new Uint8Array(size)], name, { type });
  const wallpaper = () => document.documentElement.style.getPropertyValue(BACKGROUND);
  const thumbnail = () =>
    document.querySelector<HTMLElement>(
      "[data-theme-editor-panel] #theme-background-image [style*='background-image']",
    );
  const thumbnailUrl = () => thumbnail()?.style.backgroundImage.slice(5, -2) ?? null;

  async function renderEditor(
    input: {
      readonly editing?: ThemeDefinition;
      readonly seed?: ThemeDefinition;
      readonly stored?: ReadonlyArray<readonly [string, File]>;
    } = {},
  ) {
    await page.viewport(1280, 900);
    await using stack = new AsyncDisposableStack();
    stack.defer(() => {
      window.localStorage.removeItem(CUSTOM_THEMES_STORAGE_KEY);
      invalidateCustomThemes();
      applyThemeBackground(undefined);
    });
    for (const [id, file] of input.stored ?? []) {
      stack.defer(() => deleteCustomThemeBackground(id));
      await setCustomThemeBackground(id, file);
    }
    const saved = Promise.withResolvers<void>();
    const onSaved = vi.fn(() => {
      saved.resolve();
      return true;
    });
    const preview = Promise.withResolvers<void>();
    stack.defer(
      subscribeThemeBackgroundDisplay(() => {
        if (getThemeBackgroundDisplayUrl() !== null) preview.resolve();
      }),
    );
    const onOpenChange = vi.fn();
    const restoreTheme = vi.fn();
    const screen = stack.use(
      await render(
        <ThemeEditorPanel
          open
          onOpenChange={onOpenChange}
          onSaved={onSaved}
          editingTheme={input.editing ?? null}
          seedTheme={input.seed ?? null}
          seedName={input.seed ? `${input.seed.label} copy` : undefined}
          initialAppearance="dark"
          restoreTheme={restoreTheme}
        />,
      ),
    );
    const upload = async (file: File) =>
      userEvent.upload(
        document.querySelector<HTMLInputElement>('[data-theme-editor-panel] input[type="file"]')!,
        file,
      );
    const owned = stack.move();
    return {
      screen,
      upload,
      onSaved,
      saved: saved.promise,
      async expectThumbnail() {
        await preview.promise;
        await expect.poll(thumbnailUrl).toMatch(/^blob:/);
      },
      onOpenChange,
      save: () => page.getByRole("button", { name: /^(Create theme|Save changes)$/ }).click(),
      [Symbol.asyncDispose]: () => owned.disposeAsync(),
    };
  }

  const installTheme = (name: string) => {
    const theme = installCustomTheme(
      parseThemeFile({
        version: THEME_FILE_VERSION,
        name,
        appearance: "dark",
        colors: { accent: "#3b82f6" },
      }),
    );
    return getCustomThemes().find((candidate) => candidate.id === theme.id)!;
  };

  it("stores a chosen image with the new theme and previews it while editing", async () => {
    await using view = await renderEditor();
    await userEvent.fill(page.getByPlaceholder("e.g. Rosewood"), "Wallpaper one");
    await view.upload(image("one.png"));
    await view.expectThumbnail();
    expect(wallpaper()).toBe(`url("${thumbnailUrl()}")`);

    await view.save();
    await view.saved;
    expect(view.onSaved).toHaveBeenCalledTimes(1);
    const saved = getCustomThemes().find((theme) => theme.label === "Wallpaper one")!;
    expect(await loadCustomThemeBackground(saved.id)).toMatch(/^blob:/);
    expect(view.onOpenChange).toHaveBeenCalledWith(false);
    await deleteCustomThemeBackground(saved.id);
  });

  it("keeps showing the image of the theme being edited, then replaces it on save", async () => {
    const theme = installTheme("Wallpaper two");
    await using view = await renderEditor({
      editing: theme,
      stored: [[theme.id, image("old.png")]],
    });
    const stored = getCustomThemeBackgroundUrl(theme.id);
    await view.expectThumbnail();
    expect(wallpaper()).toBe(`url("${thumbnailUrl()}")`);

    await view.upload(image("new.webp", "image/webp"));
    await expect.poll(thumbnailUrl).not.toBe(stored);
    await view.save();
    await expect.poll(() => getCustomThemeBackgroundUrl(theme.id)).not.toBe(stored);
    expect(getCustomThemeBackgroundUrl(theme.id)).toMatch(/^blob:/);
  });

  it("removes the stored image only when the theme is saved", async () => {
    const theme = installTheme("Wallpaper three");
    await using view = await renderEditor({
      editing: theme,
      stored: [[theme.id, image("old.png")]],
    });
    await view.expectThumbnail();
    await page.getByRole("button", { name: "Remove background image" }).click();
    await expect.poll(thumbnail).toBeNull();
    expect(wallpaper()).toBe("");
    expect(getCustomThemeBackgroundUrl(theme.id)).toMatch(/^blob:/);

    await view.save();
    await expect.poll(() => getCustomThemeBackgroundUrl(theme.id)).toBeNull();
  });

  it.each([
    [
      "an unsupported type",
      () => image("a.svg", "image/svg+xml"),
      "Use a JPEG, PNG, WebP, GIF, MP4, or WebM file.",
    ],
    [
      "an oversize file",
      () => image("big.png", "image/png", THEME_BACKGROUND_MAX_BYTES + 1),
      "Images must be at most 16 MB.",
    ],
  ])("refuses %s and keeps the current draft", async (_name, file, message) => {
    await using view = await renderEditor();
    await view.upload(image("keep.png"));
    await view.expectThumbnail();
    const draft = thumbnailUrl();

    await view.upload(file());
    await expect.element(page.getByText(message)).toBeVisible();
    expect(thumbnailUrl()).toBe(draft);
    expect(wallpaper()).toBe(`url("${draft}")`);
  });

  it("accepts a GIF and keeps the thumbnail still while animate backgrounds is off", async () => {
    const gif = new File(
      [
        Uint8Array.from([
          0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x00, 0x01, 0x00, 0x80, 0x01, 0x00, 0xff, 0xff,
          0xff, 0x00, 0x00, 0x00, 0x21, 0xf9, 0x04, 0x00, 0x00, 0x00, 0x00, 0x00, 0x2c, 0x00, 0x00,
          0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0x02, 0x02, 0x44, 0x01, 0x00, 0x21, 0xf9, 0x04,
          0x00, 0x00, 0x00, 0x00, 0x00, 0x2c, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
          0x02, 0x02, 0x44, 0x01, 0x00, 0x3b,
        ]),
      ],
      "loop.gif",
      { type: "image/gif" },
    );
    await using view = await renderEditor();
    await userEvent.fill(page.getByPlaceholder("e.g. Rosewood"), "Animated wallpaper");
    await view.upload(gif);
    await view.expectThumbnail();
    const shown = thumbnailUrl();
    expect(wallpaper()).toBe(`url("${shown}")`);
    expect(document.documentElement.dataset.themeBackgroundAnimated).toBeUndefined();
    // The still frame is a PNG; the GIF itself must not be what is painted.
    expect((await (await fetch(shown!)).blob()).type).toBe("image/png");

    await view.save();
    await view.saved;
    expect(view.onSaved).toHaveBeenCalledTimes(1);
    const saved = getCustomThemes().find((theme) => theme.label === "Animated wallpaper")!;
    expect(await loadCustomThemeBackground(saved.id)).toMatch(/^blob:/);
    await deleteCustomThemeBackground(saved.id);
  });

  it("carries the duplicated theme's image into the copy", async () => {
    const seed = installTheme("Wallpaper four");
    await using view = await renderEditor({ seed, stored: [[seed.id, image("seed.png")]] });
    await view.expectThumbnail();
    expect(wallpaper()).toBe(`url("${thumbnailUrl()}")`);
    await view.save();
    await view.saved;
    expect(view.onSaved).toHaveBeenCalledTimes(1);
    const copy = getCustomThemes().find((theme) => theme.label === "Wallpaper four copy")!;
    expect(await loadCustomThemeBackground(copy.id)).toMatch(/^blob:/);
    await deleteCustomThemeBackground(copy.id);
  });

  it("leaves the image out of a copy when it was removed before saving", async () => {
    const seed = installTheme("Wallpaper five");
    await using view = await renderEditor({ seed, stored: [[seed.id, image("seed.png")]] });
    await view.expectThumbnail();
    await page.getByRole("button", { name: "Remove background image" }).click();
    await view.save();
    await view.saved;
    expect(view.onSaved).toHaveBeenCalledTimes(1);
    const copy = getCustomThemes().find((theme) => theme.label === "Wallpaper five copy")!;
    expect(await loadCustomThemeBackground(copy.id)).toBeNull();
  });

  it("revokes a draft image and hands the theme back when the editor closes", async () => {
    await using view = await renderEditor();
    await view.upload(image("draft.png"));
    await view.expectThumbnail();
    const draft = thumbnailUrl()!;
    using revoke = vi.spyOn(URL, "revokeObjectURL");
    await view.screen.unmount();
    expect(revoke).toHaveBeenCalledWith(draft);
  });

  it("keeps the dialog open with the error when the image cannot be stored", async () => {
    await using view = await renderEditor();
    await userEvent.fill(page.getByPlaceholder("e.g. Rosewood"), "Wallpaper quota");
    await view.upload(image("one.png"));
    await view.expectThumbnail();
    using _fail = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    await view.save();
    await expect
      .element(page.getByText("Could not save the background image. Try again."))
      .toBeVisible();
    expect(view.onSaved).not.toHaveBeenCalled();
    expect(view.onOpenChange).not.toHaveBeenCalled();
    expect(getCustomThemes().some((theme) => theme.label === "Wallpaper quota")).toBe(false);
  });

  it("captures a poster from a short MP4 clip", async () => {
    const response = await fetch(THEME_BACKGROUND_LOOPS[0]!.fileUrl);
    const blob = await response.blob();
    const poster = await makeVideoPoster(blob);
    expect(poster).not.toBeNull();
    expect(poster!.type).toBe("image/png");
  });

  it("accepts an MP4 and shows a live looping thumbnail while Animate backgrounds is on", async () => {
    __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, animateBackgrounds: true });
    // appInit forwards the setting to the background runtime; mirror it here.
    setAnimateBackgrounds(true);
    using _animate = { [Symbol.dispose]: () => setAnimateBackgrounds(false) };
    await using view = await renderEditor();
    const response = await fetch(THEME_BACKGROUND_LOOPS[0]!.fileUrl);
    const bytes = new Uint8Array(await response.arrayBuffer());
    const mp4 = new File([bytes], "loop.mp4", { type: "video/mp4" });
    await view.upload(mp4);
    await view.expectThumbnail();
    expect((await (await fetch(thumbnailUrl()!)).blob()).type).toBe("image/png");
    const thumbnailVideo = () =>
      document.querySelector<HTMLVideoElement>(
        "[data-theme-editor-panel] [data-theme-background-thumbnail] video",
      );
    await expect.poll(() => thumbnailVideo()?.src ?? null).toMatch(/^blob:/);
    expect(thumbnailVideo()?.muted).toBe(true);
    expect(thumbnailVideo()?.loop).toBe(true);
    // The thumbnail reuses the draft video the editor already shows as the wallpaper.
    expect(thumbnailVideo()?.src).toBe(getThemeBackgroundVideoElement()?.src);
  });

  it("refuses an oversize video with the 64 MB message", async () => {
    await using _view = await renderEditor();
    const input = document.querySelector<HTMLInputElement>(
      '[data-theme-editor-panel] input[type="file"]',
    )!;
    const oversize = new File([new Uint8Array(8)], "huge.mp4", { type: "video/mp4" });
    Object.defineProperty(oversize, "size", { value: THEME_BACKGROUND_VIDEO_MAX_BYTES + 1 });
    const transfer = new DataTransfer();
    transfer.items.add(oversize);
    input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await expect.element(page.getByText("Videos must be at most 64 MB.")).toBeVisible();
  });

  it("lists every gallery loop as a still thumbnail and sets the draft on pick", async () => {
    __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, animateBackgrounds: true });
    await using view = await renderEditor();
    await page.getByRole("button", { name: "Gallery" }).click();
    const gallery = document.querySelector<HTMLElement>("[data-theme-background-gallery]")!;
    await expect.element(gallery).toBeVisible();
    for (const loop of THEME_BACKGROUND_LOOPS) {
      const item = gallery.querySelector(`[data-theme-background-gallery-item="${loop.id}"]`)!;
      expect(item).toBeTruthy();
      const poster = item.querySelector<HTMLElement>("[style*='background-image']");
      expect(poster?.style.backgroundImage).toContain(loop.posterUrl);
    }
    // Dialog focus can mount one preview; blur so resting cards stay poster-only.
    (document.activeElement as HTMLElement | null)?.blur();
    await expect.poll(() => gallery.querySelectorAll("video").length).toBe(0);
    await userEvent.click(
      gallery.querySelector(
        `[data-theme-background-gallery-item="${THEME_BACKGROUND_LOOPS[0]!.id}"]`,
      )!,
    );
    await view.expectThumbnail();
    expect(document.querySelector("[data-theme-background-animation-offer]")).toBeNull();
    await view.screen.unmount();
  });

  it("previews one gallery loop video on hover and unmounts it on leave", async () => {
    __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, animateBackgrounds: true });
    await using _view = await renderEditor();
    await page.getByRole("button", { name: "Gallery" }).click();
    const gallery = document.querySelector<HTMLElement>("[data-theme-background-gallery]")!;
    await expect.element(gallery).toBeVisible();
    (document.activeElement as HTMLElement | null)?.blur();
    await expect.poll(() => gallery.querySelectorAll("video").length).toBe(0);
    const first = gallery.querySelector<HTMLElement>(
      `[data-theme-background-gallery-item="${THEME_BACKGROUND_LOOPS[0]!.id}"]`,
    )!;
    const second = gallery.querySelector<HTMLElement>(
      `[data-theme-background-gallery-item="${THEME_BACKGROUND_LOOPS[1]!.id}"]`,
    )!;
    await userEvent.hover(first);
    await expect
      .poll(() => first.querySelector("video")?.getAttribute("src") ?? null)
      .toBe(THEME_BACKGROUND_LOOPS[0]!.fileUrl);
    expect(gallery.querySelectorAll("video")).toHaveLength(1);
    await userEvent.unhover(first);
    await expect.poll(() => first.querySelector("video")).toBeNull();
    await userEvent.hover(second);
    await expect
      .poll(() => second.querySelector("video")?.getAttribute("src") ?? null)
      .toBe(THEME_BACKGROUND_LOOPS[1]!.fileUrl);
    expect(first.querySelector("video")).toBeNull();
    expect(gallery.querySelectorAll("video")).toHaveLength(1);
  });

  it("offers Turn on when a gallery loop is picked while Animate backgrounds is off", async () => {
    __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, animateBackgrounds: false });
    await using view = await renderEditor();
    await page.getByRole("button", { name: "Gallery" }).click();
    await userEvent.click(
      document.querySelector(
        `[data-theme-background-gallery-item="${THEME_BACKGROUND_LOOPS[0]!.id}"]`,
      )!,
    );
    await view.expectThumbnail();
    await expect
      .element(page.getByText("Stays still until Animate backgrounds is on."))
      .toBeVisible();
    expect(
      document.querySelector("[data-theme-editor-panel] [data-theme-background-thumbnail] video"),
    ).toBeNull();
    await page.getByRole("button", { name: "Turn on" }).click();
    await expect
      .poll(() => document.querySelector("[data-theme-background-animation-offer]"))
      .toBeNull();
  });
});
