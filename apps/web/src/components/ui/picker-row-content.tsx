import type { ReactNode } from "react";
import { cn } from "../../lib/utils";

export function PickerRowContent({
  className,
  icon,
  title,
  description,
  children,
}: {
  readonly className?: string;
  readonly icon?: ReactNode;
  readonly title?: ReactNode;
  readonly description?: ReactNode;
  readonly children?: ReactNode;
}) {
  if (children !== undefined) {
    return (
      <div className={cn("flex min-w-0 flex-1 items-center gap-2", className)}>{children}</div>
    );
  }
  return (
    <div className={cn("flex min-w-0 flex-1 items-center gap-2", className)}>
      {icon}
      <div className="flex min-w-0 flex-1 flex-col">
        {title}
        {description}
      </div>
    </div>
  );
}
