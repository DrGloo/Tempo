import { ProviderDriverKind } from "@drgloo/contracts/providerInstance";
import "~/index.css";

import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { m } from "~/i18n/messages";
import { render } from "../../../test/render";
import { ComposerCommandMenu, type ComposerCommandItem } from "./ComposerCommandMenu";
import { createComposerMenuHighlight } from "./composerMenuHighlight";
import { ComposerCommandMenuLayer } from "./ComposerCommandMenuLayer";
import { ComposerSurface, useComposerControlsHost } from "./ComposerSurface";
import { organizeSlashMenuItems, type SlashSkillUsage } from "./composerSlashMenu.logic";

const SEED_USAGE: SlashSkillUsage = {
  "design-review": { count: 5, lastUsedAt: Date.UTC(2026, 11, 24) },
  ship: { count: 4, lastUsedAt: Date.UTC(2026, 11, 24) },
  "release-notes": { count: 3, lastUsedAt: Date.UTC(2026, 11, 24) },
  "fix-tests": { count: 2, lastUsedAt: Date.UTC(2026, 11, 24) },
  commit: { count: 1, lastUsedAt: Date.UTC(2026, 11, 24) },
};

const skill = (name: string): ComposerCommandItem => ({
  id: `skill:claudeAgent:${name}`,
  type: "skill",
  provider: ProviderDriverKind.make("claudeAgent"),
  skill: { name, enabled: true, path: `/skills/${name}/SKILL.md` },
  label: `/skill:${name}`,
  description: `Description for ${name}`,
});

const command = (name: string): ComposerCommandItem => ({
  id: `provider-slash-command:claudeAgent:${name}`,
  type: "provider-slash-command",
  provider: ProviderDriverKind.make("claudeAgent"),
  command: { name },
  label: `/${name}`,
  description: `Description for ${name}`,
});

const SLASH_ITEMS: ComposerCommandItem[] = [
  ...["design-review", "ship", "release-notes", "fix-tests", "commit", "docs"].map(skill),
  ...["model", "compact", "goal"].map(command),
];

function SlashMenuHarness({
  query,
  onSelect,
  onDismiss = () => {},
  catalog,
}: {
  catalog?: ComposerCommandItem[];
  query: string;
  onSelect: (item: ComposerCommandItem) => void;
  onDismiss?: () => void;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [anchor, setAnchor] = useState<HTMLDivElement | null>(null);
  const [highlight] = useState(createComposerMenuHighlight);
  const groups = organizeSlashMenuItems(
    m,
    catalog ?? SLASH_ITEMS,
    SEED_USAGE,
    catalog ? "skills" : null,
    Date.UTC(2026, 11, 25),
    query,
  );
  return (
    <div className="dark flex h-screen items-end bg-background p-4 text-foreground [--chat-composer-drawer-inset:1rem]">
      <form ref={formRef} className="w-full" data-chat-composer-form="true">
        <div ref={setAnchor} className="h-12 w-full rounded-2xl border px-6 py-3">
          <input autoFocus aria-label="Message" aria-controls="menu" readOnly value={`/${query}`} />
        </div>
      </form>
      <ComposerCommandMenuLayer anchor={anchor} floating>
        <ComposerCommandMenu
          listId="menu"
          composerFormRef={formRef}
          items={groups.flatMap((group) => group.items)}
          slashGroups={groups}
          query={query}
          resolvedTheme="dark"
          isLoading={false}
          triggerKind="slash-command"
          highlight={highlight}
          searchKey={query}
          onSelect={onSelect}
          onDismiss={onDismiss}
        />
      </ComposerCommandMenuLayer>
    </div>
  );
}

const tooltipPopup = () => document.querySelector('[data-slot="tooltip-popup"]');

it("opens the slash menu with names only, no active row, and no tooltip", async () => {
  await using _screen = await render(<SlashMenuHarness query="" onSelect={vi.fn()} />);
  await expect.element(page.getByText("All skills")).toBeVisible();
  await expect.element(page.getByText("Commands", { exact: true })).toBeVisible();
  expect(document.querySelector('[data-slot="command-item"][data-active]')).toBeNull();
  expect(document.body.textContent).not.toContain("Description");
  expect(tooltipPopup()).toBeNull();
});

it("renders a window of a large skill catalog and scrolls to the last option", async () => {
  const catalog = Array.from({ length: 250 }, (_, i) =>
    skill("entry-" + String(i).padStart(3, "0")),
  );
  await using _screen = await render(
    <SlashMenuHarness query="" onSelect={vi.fn()} catalog={catalog} />,
  );
  await expect.element(page.getByRole("option", { name: "entry-000" })).toBeVisible();
  expect(page.getByRole("option").all().length).toBeLessThan(catalog.length);
  const viewport = document.querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]')!;
  viewport.scrollTop = viewport.scrollHeight;
  await expect.element(page.getByRole("option", { name: "entry-249" })).toBeVisible();
});

it("shows the description tooltip to the right on hover and selects on click", async () => {
  const onSelect = vi.fn();
  await page.viewport(900, 620);
  await using _screen = await render(<SlashMenuHarness query="d" onSelect={onSelect} />);
  const row = page.getByRole("option", { name: "docs" });
  await userEvent.hover(row);
  await vi.waitFor(() => expect(tooltipPopup()?.textContent).toContain("Description for docs"));
  await vi.waitFor(() =>
    expect(tooltipPopup()!.getBoundingClientRect().left).toBeGreaterThan(
      row.element().getBoundingClientRect().right,
    ),
  );
  await userEvent.click(row);
  expect(onSelect).toHaveBeenCalledOnce();
});

function InlineSlashInput() {
  const [anchor, setAnchor] = useState<HTMLDivElement | null>(null);
  return (
    <div className="flex h-screen items-end [--chat-composer-drawer-inset:1rem]">
      <div ref={setAnchor} contentEditable suppressContentEditableWarning className="w-full p-4">
        first line
        <br />
        <span data-testid="text">then open /mo</span>
      </div>
      <ComposerCommandMenuLayer anchor={anchor} floating query="mo">
        <div data-testid="menu" className="h-20" />
      </ComposerCommandMenuLayer>
    </div>
  );
}

it("anchors the floating slash menu directly above the typed / in text", async () => {
  await page.viewport(900, 620);
  await using _screen = await render(<InlineSlashInput />);
  const textNode = page.getByTestId("text").element().firstChild as Text;
  getSelection()!.collapse(textNode, textNode.length);
  window.dispatchEvent(new Event("resize"));
  const slashRange = document.createRange();
  slashRange.setStart(textNode, textNode.length - 3);
  slashRange.setEnd(textNode, textNode.length - 2);
  const slashBox = slashRange.getBoundingClientRect();
  await vi.waitFor(() => {
    const menuBox = page.getByTestId("menu").element().getBoundingClientRect();
    expect(menuBox.left).toBeCloseTo(slashBox.left - 16, 0);
    expect(menuBox.bottom).toBeCloseTo(slashBox.top - 8, 0);
  });
});

it("dismisses on outside clicks while staying open on clicks inside the drawer or composer", async () => {
  function DismissHarness() {
    const formRef = useRef<HTMLFormElement>(null);
    const [open, setOpen] = useState(true);
    return (
      <div>
        <button type="button">Outside</button>
        <form ref={formRef}>
          <textarea aria-label="Message" defaultValue="#" />
        </form>
        {open && (
          <ComposerCommandMenu
            listId="composer-suggestions"
            composerFormRef={formRef}
            items={[]}
            slashGroups={[]}
            query=""
            resolvedTheme="light"
            isLoading={false}
            triggerKind="pull-request"
            emptyStateText="Pull requests are not available for this project."
            highlight={createComposerMenuHighlight()}
            searchKey={null}
            onSelect={() => {}}
            onDismiss={() => setOpen(false)}
          />
        )}
      </div>
    );
  }

  await using _screen = await render(<DismissHarness />);
  const notice = page.getByText("Pull requests are not available for this project.");

  await notice.click();
  await page.getByRole("textbox", { name: "Message" }).click();
  await expect.element(notice).toBeVisible();

  await page.getByRole("button", { name: "Outside" }).click();
  await expect.element(notice).not.toBeInTheDocument();
});

it("portals desktop composer controls into the context strip while grouping workspace controls left", async () => {
  function PortaledControls() {
    const controlsHost = useComposerControlsHost();
    if (!controlsHost) return null;
    return createPortal(
      <div data-chat-composer-strip-controls="true">
        <button type="button">Opus 4.6 High</button>
      </div>,
      controlsHost,
    );
  }

  await page.viewport(900, 620);
  await using _screen = await render(
    <div className="p-6">
      <ComposerSurface.Shell contextRow className="w-[720px]">
        <ComposerSurface.Host>
          <PortaledControls />
        </ComposerSurface.Host>
        <ComposerSurface.ContextStrip>
          <div className="flex flex-1 items-center gap-1" data-testid="workspace-left">
            <span>Local checkout</span>
          </div>
          <span className="ml-auto" data-testid="branch-left">
            main
          </span>
          <button
            type="button"
            data-composer-context-permissions="true"
            className="ms-auto group-has-data-[chat-composer-strip-controls]/composer-context:order-2 group-has-data-[chat-composer-strip-controls]/composer-context:ms-0"
          >
            Full access
          </button>
        </ComposerSurface.ContextStrip>
      </ComposerSurface.Shell>
    </div>,
    { router: false },
  );

  const modelButton = page.getByRole("button", { name: "Opus 4.6 High" });
  const permsButton = page.getByRole("button", { name: "Full access" });
  await expect.element(modelButton).toBeVisible();

  const workspaceBox = page.getByTestId("workspace-left").element().getBoundingClientRect();
  const branchBox = page.getByTestId("branch-left").element().getBoundingClientRect();
  const modelBox = modelButton.element().getBoundingClientRect();
  const permsBox = permsButton.element().getBoundingClientRect();

  // Workspace and branch stay grouped together on the left; model then permissions sit on the right.
  expect(branchBox.left - workspaceBox.right).toBeLessThan(32);
  expect(modelBox.left).toBeGreaterThan(branchBox.right + 100);
  expect(permsBox.left).toBeGreaterThan(modelBox.right);
});

const UNAVAILABLE = "Pull requests are not available for this project.";

function Composer() {
  const composerFormRef = useRef<HTMLFormElement>(null);
  const [open, setOpen] = useState(true);
  const [highlight] = useState(createComposerMenuHighlight);
  return (
    <div>
      <button type="button">Conversation</button>
      <form ref={composerFormRef}>
        <textarea aria-label="Message" defaultValue="#" />
      </form>
      {open && (
        <ComposerCommandMenu
          listId="composer-suggestions"
          composerFormRef={composerFormRef}
          items={[]}
          slashGroups={[]}
          resolvedTheme="light"
          isLoading={false}
          query=""
          triggerKind="pull-request"
          emptyStateText={UNAVAILABLE}
          highlight={highlight}
          searchKey="#"
          onSelect={() => {}}
          onDismiss={() => setOpen(false)}
        />
      )}
    </div>
  );
}

it("closes on a click outside the drawer and the composer, and stays open on clicks inside them", async () => {
  await using _ = await render(<Composer />);
  const notice = page.getByText(UNAVAILABLE);

  await notice.click();
  await page.getByRole("textbox", { name: "Message" }).click();
  await expect.element(notice).toBeVisible();

  await page.getByRole("button", { name: "Conversation" }).click();
  await expect.element(notice).not.toBeInTheDocument();
});
