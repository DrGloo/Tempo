import { createContext, use, useState, type ComponentProps } from "react";

import { cn } from "~/lib/utils";

const ComposerControlsHostContext = createContext<HTMLDivElement | null>(null);
const ComposerControlsHostSetterContext = createContext<
  ((element: HTMLDivElement | null) => void) | null
>(null);

/** Trailing host slot inside `ComposerSurface.ContextStrip`, when a context row is mounted. */
export function useComposerControlsHost(): HTMLDivElement | null {
  return use(ComposerControlsHostContext);
}

function Shell({
  contextRow = false,
  className,
  children,
  ...props
}: ComponentProps<"div"> & { contextRow?: boolean }) {
  const [controlsHost, setControlsHost] = useState<HTMLDivElement | null>(null);
  return (
    <ComposerControlsHostContext value={controlsHost}>
      <ComposerControlsHostSetterContext value={setControlsHost}>
        <div
          data-slot="composer-shell"
          data-context-row={contextRow || undefined}
          className={cn(
            "@container/composer-surface group/composer-surface relative isolate mx-auto w-full max-w-(--chat-content-max-width)",
            "[--chat-composer-drawer-inset:1.375rem] [--chat-composer-glass-surface:var(--card)] [--chat-composer-highlight:var(--glass-specular-top)] [--chat-composer-outline:var(--glass-specular-edge)]",
            "dark:[--chat-composer-glass-surface:var(--surface-raised)]",
            "[html[data-theme-id]_&]:[--chat-composer-glass-surface:var(--app-theme-surface-raised)] [html[data-theme-id]_&]:[--chat-composer-outline:var(--app-theme-toolbar-border)]",
            "dark:[html[data-theme-id]:not([data-theme-id=tempo-chat])_&]:[--chat-composer-highlight:color-mix(in_srgb,var(--app-theme-input)_12%,transparent)] dark:[html[data-theme-id]:not([data-theme-id=tempo-chat])_&]:[--chat-composer-outline:color-mix(in_srgb,var(--app-theme-input)_30%,var(--background))]",
            "dark:[html[data-theme-id=tempo-chat]_&]:[--chat-composer-highlight:color-mix(in_srgb,#432d48_12%,transparent)] dark:[html[data-theme-id=tempo-chat]_&]:[--chat-composer-outline:#241e28]",
            "composer-glass-before before:pointer-events-none before:absolute before:inset-0 before:z-0 before:rounded-2xl",
            "motion-safe:before:transition-[box-shadow,background-color] motion-safe:before:duration-200 motion-safe:before:ease-drawer",
            "has-data-[composer-banner-surface=attached]:before:hidden",
            // With a context row below, the card paints its own glass (see Host) so the row stays bare.
            "data-context-row:before:hidden",
            className,
          )}
          {...props}
        >
          {children}
        </div>
      </ComposerControlsHostSetterContext>
    </ComposerControlsHostContext>
  );
}

const outlineClasses =
  "after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:border after:border-(--chat-composer-outline) after:inset-shadow-2xs after:inset-shadow-(color:--chat-composer-highlight)";

function Host({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="composer-host"
      className={cn(
        "relative z-10 w-full rounded-2xl after:z-1",
        "group-data-context-row/composer-surface:composer-glass-before group-data-context-row/composer-surface:before:pointer-events-none group-data-context-row/composer-surface:before:absolute group-data-context-row/composer-surface:before:inset-0 group-data-context-row/composer-surface:before:-z-1 group-data-context-row/composer-surface:before:rounded-2xl",
        outlineClasses,
        "group-has-data-[composer-banner-surface=attached]/composer-surface:shadow-none group-has-data-[composer-banner-surface=attached]/composer-surface:before:hidden group-has-data-[composer-banner-surface=attached]/composer-surface:after:hidden",
        className,
      )}
      {...props}
    />
  );
}

function Main({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-chat-composer-main-surface="true"
      className={cn(
        // p-px + shared 2xl radius keeps the inner control edge concentric with the outer shell.
        "group relative z-10 rounded-2xl p-px",
        outlineClasses,
        "after:z-20 after:hidden group-has-data-[composer-banner-surface=attached]/composer-surface:after:block",
        "group-has-data-[composer-banner-surface=attached]/composer-surface:composer-glass-surface",
        "group-has-data-[composer-banner-surface=attached]/composer-surface:**:data-[chat-composer-mobile-collapsed=true]:min-h-[calc(1rem+1px)]",
        className,
      )}
      {...props}
    />
  );
}

/** A row under the card (environment, worktree, branch); page-coloured glass hides the timeline scrolling behind it. */
function ContextStrip({ className, children, ...props }: ComponentProps<"div">) {
  const setControlsHost = use(ComposerControlsHostSetterContext);
  return (
    <div
      data-slot="composer-context-strip"
      className={cn(
        // overflow-hidden so backdrop-filter glass follows the rounded corners
        "group/composer-context surface-glass relative flex w-full items-center gap-2 overflow-hidden rounded-2xl px-2 py-2 text-muted-foreground",
        "motion-safe:transition-[box-shadow,background-color,border-color] motion-safe:duration-200 motion-safe:ease-drawer",
        // When model/effort controls portal into this strip, keep workspace and branch grouped on the left.
        "has-data-[chat-composer-strip-controls]:[&>:not([data-composer-controls-host]):not([data-composer-context-permissions])]:flex-initial! has-data-[chat-composer-strip-controls]:[&>:not([data-composer-controls-host]):not([data-composer-context-permissions])]:ml-0!",
        className,
      )}
      {...props}
    >
      {children}
      {setControlsHost ? (
        <div
          ref={setControlsHost}
          data-composer-controls-host=""
          className="order-1 flex min-w-0 flex-1 items-center justify-end gap-0.5 empty:hidden"
        />
      ) : null}
    </div>
  );
}

export const ComposerSurface = { Shell, Host, Main, ContextStrip };
