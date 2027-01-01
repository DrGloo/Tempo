import { useState } from "react";

import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

/** Compact `/` menu row: shows only the name, with its description in a side tooltip when active. */
export function ComposerSlashMenuLabel({
  name,
  query,
  description,
  showsDescription,
  muted = false,
}: {
  readonly name: string;
  readonly query: string;
  readonly description: string;
  readonly showsDescription: boolean;
  readonly muted?: boolean;
}) {
  const [label, setLabel] = useState<HTMLElement | null>(null);
  const start = query ? name.toLowerCase().indexOf(query.toLowerCase()) : -1;
  const end = start + query.length;
  return (
    <Tooltip open={showsDescription && description !== ""}>
      <TooltipTrigger
        tabIndex={-1}
        render={
          <span
            ref={setLabel}
            className={
              muted
                ? "min-w-0 flex-1 truncate text-left font-sans text-xs text-muted-foreground"
                : "min-w-0 flex-1 truncate text-left font-sans text-xs"
            }
          />
        }
      >
        {start === -1 ? (
          name
        ) : (
          <>
            {name.slice(0, start)}
            <b className="font-semibold">{name.slice(start, end)}</b>
            {name.slice(end)}
          </>
        )}
      </TooltipTrigger>
      <TooltipPopup
        side="right"
        align="start"
        sideOffset={12}
        instantPosition
        anchor={label?.closest('[data-slot="command-item"]') ?? label}
      >
        {description}
      </TooltipPopup>
    </Tooltip>
  );
}
