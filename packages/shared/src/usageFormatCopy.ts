import type { UsageSource } from "@drgloo/contracts";
import { msg, plural, part } from "gt-i18n";
import type { MessageResolver } from "./messageResolver.ts";
import { bridgeResolver } from "./resolveMarked.ts";

import {
  formatRelativeHourShort as formatRelativeHourShortWith,
  usageSourceMessages as usageSourceMessagesWith,
} from "./usageFormat.ts";
import type { UsageContractMismatch } from "./usageMerge.ts";

/** @public */
export function usageSourceMessages(
  sources: readonly UsageSource[],
  resolve: MessageResolver = bridgeResolver(),
): readonly string[] {
  resolve = bridgeResolver(resolve);
  return usageSourceMessagesWith(sources, (count) =>
    resolve(
      msg`${plural(
        { count },
        {
          one: part`${{ count }} malformed or inconsistent usage record was skipped; usage may be incomplete.`,
          other: part`${{ count }} malformed or inconsistent usage records were skipped; usage may be incomplete.`,
        },
      )}`,
    ),
  );
}

/** @public */
export function formatUsageContractMismatch(
  environmentLabel: string,
  mismatch: Pick<UsageContractMismatch, "direction">,
  resolve: MessageResolver = bridgeResolver(),
): string {
  resolve = bridgeResolver(resolve);
  return mismatch.direction === "serverBehind"
    ? resolve(
        msg`${{ environment: environmentLabel }} runs an older server version and is excluded from totals.`,
      )
    : resolve(
        msg`This client is older than the server on ${{ environment: environmentLabel }}; its usage is excluded from totals.`,
      );
}

/** @public */
export function formatRelativeHourShort(
  hourStart: string,
  relativeTo: string,
  timeZone?: string,
  hour12 = true,
  resolve: MessageResolver = bridgeResolver(),
  locale?: string,
): string {
  resolve = bridgeResolver(resolve);
  return formatRelativeHourShortWith(
    hourStart,
    relativeTo,
    timeZone,
    hour12,
    (hour, daysAgo) =>
      daysAgo === 0 ? resolve(msg`${{ hour }} today`) : resolve(msg`${{ hour }} yesterday`),
    locale,
  );
}
