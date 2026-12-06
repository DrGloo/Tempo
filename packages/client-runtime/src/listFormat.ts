import { mFallback, msg } from "gt-i18n";
import type { MessageResolver } from "./errors/translatable.ts";

/** "A, B, and C" in `locale`. Hermes ships without Intl.ListFormat, so it joins with `resolve`. */
export function formatConjunctionList(
  items: ReadonlyArray<string>,
  locale: string,
  resolve: MessageResolver = mFallback,
): string {
  if (typeof Intl.ListFormat === "function") {
    return new Intl.ListFormat(locale, { type: "conjunction" }).format(items);
  }
  if (items.length <= 1) return items[0] ?? "";
  if (items.length === 2) {
    return resolve(
      msg("{first} and {second}", { $context: "list of two", first: items[0]!, second: items[1]! }),
    );
  }
  let list = resolve(
    msg("{first}, and {last}", {
      $context: "last two items of a list of three or more",
      first: items.at(-2)!,
      last: items.at(-1)!,
    }),
  );
  for (let index = items.length - 3; index >= 0; index -= 1) {
    list = resolve(
      msg("{first}, {rest}", {
        $context: "an item followed by the rest of a list",
        first: items[index]!,
        rest: list,
      }),
    );
  }
  return list;
}
