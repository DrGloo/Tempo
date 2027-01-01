import type { ComponentProps, ReactNode } from "react";
import { ChevronDownIcon } from "lucide-react";
import { cn } from "../../lib/utils";

const tones = {
  muted: { label: "text-sidebar-muted-foreground", line: "bg-sidebar-border/50" },
  emphasized: { label: "text-sidebar-foreground/80", line: "bg-sidebar-foreground/25" },
  accent: { label: "text-primary", line: "bg-primary/50" },
} as const;

export function CollapsibleSectionHeader({
  children,
  expanded,
  tone = "muted",
  variant = "default",
  accessory,
  action,
  ...buttonProps
}: Omit<ComponentProps<"button">, "className" | "style" | "aria-expanded"> & {
  expanded?: boolean | undefined;
  tone?: keyof typeof tones;
  variant?: "default" | "panel";
  accessory?: ReactNode;
  /** A control before the accessory. The header stays one click target around it. */
  action?: ReactNode;
}) {
  const layoutClassName = cn(
    "flex h-8 w-full items-center gap-2 rounded-md text-left text-xs font-medium",
    variant === "panel" ? "ps-2 pe-2.5" : "px-2",
    tones[tone].label,
  );
  const trailing = (
    <>
      <span
        aria-hidden
        // A header with a trailing count drops its rule so it doesn't read as a leader.
        className={cn("h-px min-w-2 flex-1", tones[tone].line, accessory && "invisible")}
      />
      {action ? <span className="relative z-[1] flex shrink-0">{action}</span> : null}
      {/* With an action, the toggle carries the accessory for screen readers. */}
      {action && accessory ? <span aria-hidden>{accessory}</span> : accessory}
      {expanded !== undefined ? (
        <ChevronDownIcon
          aria-hidden
          className={cn("size-3 shrink-0 transition-transform", !expanded && "-rotate-90")}
        />
      ) : null}
    </>
  );
  if (expanded === undefined) {
    return (
      <div className={cn(layoutClassName, "select-none")}>
        <span className="min-w-0 truncate">{children}</span>
        {trailing}
      </div>
    );
  }
  if (action) {
    // A button cannot hold another, so the toggle's hit area stretches over the whole header.
    return (
      <div className={cn("relative", layoutClassName)}>
        <button
          {...buttonProps}
          type="button"
          aria-expanded={expanded}
          className="min-w-0 cursor-pointer truncate text-left focus-visible:outline-none after:absolute after:inset-0 after:rounded-md focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring/70"
        >
          {children}
          {accessory ? <span className="sr-only"> {accessory}</span> : null}
        </button>
        {trailing}
      </div>
    );
  }
  return (
    <button
      {...buttonProps}
      type="button"
      aria-expanded={expanded}
      className={cn(
        "cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70",
        layoutClassName,
      )}
    >
      <span className="min-w-0 truncate">{children}</span>
      {trailing}
    </button>
  );
}

export function SectionHeaderStatus({ children }: { children: ReactNode }) {
  return (
    <span className="shrink-0 text-3xs leading-none text-destructive-foreground">{children}</span>
  );
}
