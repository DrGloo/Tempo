import type { ReactNode } from "react";
import { cn } from "../../lib/utils";

export function PickerRowContent({
  className,
  children,
}: {
  readonly className?: string;
  readonly children: ReactNode;
}) {
  return <div className={cn("flex min-w-0 flex-1 items-center gap-2", className)}>{children}</div>;
}
