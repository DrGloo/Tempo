import type { PullRequestListFilters } from "@drgloo/contracts";

const REVIEW_VALUES: Record<string, PullRequestListFilters["review"]> = {
  approved: "approved",
  changes_requested: "changes-requested",
  "changes-requested": "changes-requested",
  required: "review-required",
  "review-required": "review-required",
  none: "none",
};
const CHECKS_VALUES: Record<string, PullRequestListFilters["checks"]> = {
  success: "passing",
  passing: "passing",
  failure: "failing",
  failing: "failing",
};

// `\"` escapes a quote unless a space, comma or the end follows: then it closes after a literal `\`.
const QUOTED = String.raw`"((?:[^"\\]|\\"(?![\s,]|$)|\\)*)"`;
const QUERY_TOKEN = new RegExp(String.raw`(?:[^\s"]|${QUOTED})+`, "g");
const QUOTED_OR_STRAY_QUOTE = new RegExp(String.raw`${QUOTED}|"`, "g");
const LIST_ITEM = new RegExp(String.raw`(?:[^,"]|${QUOTED})+`, "g");
const QUOTED_PHRASE = new RegExp(String.raw`^${QUOTED}$`);
const MAX_QUALIFIER_VALUES = 10;
const MAX_QUALIFIER_LENGTH = 200;
const MAX_TEXT_LENGTH = 200;

function qualifierValue(raw: string): string {
  return raw
    .replace(QUOTED_OR_STRAY_QUOTE, (_, quoted?: string) => (quoted ?? "").replaceAll('\\"', '"'))
    .trim();
}

function splitQualifierList(raw: string): string[] {
  return (raw.match(LIST_ITEM) ?? [])
    .map((part) => qualifierValue(part))
    .filter((part) => part.length > 0);
}

/** `me` and `@me` both name the viewer; logins are case-insensitive. */
function authorKey(login: string): string {
  return login.toLowerCase().replace(/^@me$/, "me");
}

function boundedNames(names: ReadonlyArray<string>): string[] {
  return names
    .slice(0, MAX_QUALIFIER_VALUES)
    .map((name) => name.slice(0, MAX_QUALIFIER_LENGTH).trim())
    .filter((name) => name.length > 0);
}

export function parsePullRequestQuery(raw: string): {
  readonly text: string;
  readonly filters: PullRequestListFilters;
} {
  const text: string[] = [];
  const labels: string[][] = [];
  const excludedLabels: string[] = [];
  // `null` once two different logins are named: GitHub ORs them, the contract carries one, so
  // the parse names no author but keeps the key to still outrank the menu's.
  let author: string | null | undefined;
  let draft: PullRequestListFilters["draft"];
  let review: PullRequestListFilters["review"];
  let checks: PullRequestListFilters["checks"];
  for (const [token] of raw.matchAll(QUERY_TOKEN)) {
    const qualifier = /^(-?)([A-Za-z][A-Za-z0-9_-]*):(.*)$/.exec(token);
    const value = qualifier === null ? "" : qualifierValue(qualifier[3] ?? "");
    const negated = qualifier?.[1] === "-";
    const qualifierKey = value.length === 0 ? "" : (qualifier?.[2]?.toLowerCase() ?? "");
    switch (qualifierKey) {
      case "label": {
        const names = boundedNames(splitQualifierList(qualifier?.[3] ?? ""));
        if (names.length === 0) break;
        if (negated) excludedLabels.push(...names);
        else labels.push(names);
        continue;
      }
      case "author": {
        if (negated) break;
        const login = value.slice(0, MAX_QUALIFIER_LENGTH).trim();
        if (author === undefined) author = login;
        else if (author === null || authorKey(author) !== authorKey(login)) author = null;
        continue;
      }
      case "draft":
        if (value.toLowerCase() !== "true" && value.toLowerCase() !== "false") break;
        draft = (value.toLowerCase() === "true") !== negated ? "only" : "hide";
        continue;
      case "review": {
        const key = value.toLowerCase();
        const decision =
          !negated && Object.hasOwn(REVIEW_VALUES, key) ? REVIEW_VALUES[key] : undefined;
        if (decision === undefined) break;
        review = decision;
        continue;
      }
      case "status":
      case "checks": {
        const key = value.toLowerCase();
        const state =
          !negated && Object.hasOwn(CHECKS_VALUES, key) ? CHECKS_VALUES[key] : undefined;
        if (state === undefined) break;
        checks = state;
        continue;
      }
      // GitHub's own search qualifiers, not labels: the list sets scope and order itself.
      case "is":
      case "archived":
      case "state":
      case "repo":
      case "org":
      case "user":
      case "sort":
        continue;
      case "":
        break;
      default:
        // GitHub also scopes PR searches with `type:pr`; keep other `type:*` tokens as labels.
        if (!negated && qualifierKey === "type" && value.toLowerCase() === "pr") continue;
        if (!value.startsWith("/") && !/^[A-Za-z]:\\/.test(token)) {
          const namespace = `${qualifier?.[2] ?? ""}:`;
          const names = boundedNames(
            splitQualifierList(qualifier?.[3] ?? "").map((name) =>
              name.includes(":") ? name : `${namespace}${name}`,
            ),
          );
          if (names.length === 0) break;
          if (negated) excludedLabels.push(...names);
          else labels.push(names);
          continue;
        }
    }
    // Hosts search the text as words or quote it whole, so a phrase's own quotes would be searched.
    const words = QUOTED_PHRASE.test(token) ? qualifierValue(token) : token;
    if (words.length > 0) text.push(words);
  }
  return {
    text: text.join(" ").slice(0, MAX_TEXT_LENGTH).trim(),
    filters: {
      ...(labels.length === 0 ? {} : { labels: labels.slice(0, MAX_QUALIFIER_VALUES) }),
      ...(excludedLabels.length === 0
        ? {}
        : { excludedLabels: uniqueBy(excludedLabels, labelKey).slice(0, MAX_QUALIFIER_VALUES) }),
      ...(author === undefined ? {} : { author: author ?? undefined }),
      ...(draft === undefined ? {} : { draft }),
      ...(review === undefined ? {} : { review }),
      ...(checks === undefined ? {} : { checks }),
    },
  };
}

function uniqueBy<T>(values: ReadonlyArray<T>, key: (value: T) => string): T[] {
  const byKey = new Map<string, T>();
  for (const value of values) if (!byKey.has(key(value))) byKey.set(key(value), value);
  return [...byKey.values()];
}

const labelKey = (name: string) => name.trim().toLowerCase();

/**
 * Typed qualifiers outrank the menu's values, but label groups from both apply together. Not
 * capped, so local filtering keeps every group; `boundPullRequestFilters` fits it to a request.
 */
export function combinePullRequestFilters(
  menuFilters: PullRequestListFilters,
  typed: PullRequestListFilters,
): PullRequestListFilters {
  const labels = uniqueBy([...(menuFilters.labels ?? []), ...(typed.labels ?? [])], (group) =>
    JSON.stringify([...new Set(group.map(labelKey))].sort()),
  );
  const excludedLabels = uniqueBy(
    [...(menuFilters.excludedLabels ?? []), ...(typed.excludedLabels ?? [])],
    labelKey,
  );
  const { author, ...rest } = { ...menuFilters, ...typed };
  return {
    ...rest,
    ...(author === undefined ? {} : { author }),
    ...(labels.length === 0 ? {} : { labels }),
    ...(excludedLabels.length === 0 ? {} : { excludedLabels }),
  };
}

/** Cuts combined filters to what a list request carries; the client still applies the rest. */
export function boundPullRequestFilters(filters: PullRequestListFilters): PullRequestListFilters {
  return {
    ...filters,
    ...(filters.labels ? { labels: filters.labels.slice(0, MAX_QUALIFIER_VALUES) } : {}),
    ...(filters.excludedLabels
      ? { excludedLabels: filters.excludedLabels.slice(0, MAX_QUALIFIER_VALUES) }
      : {}),
  };
}

/**
 * The Draft menu shows a typed `draft:` qualifier, so picking another value has to take the
 * qualifier out of the query: left in, it would keep outranking whatever the menu stores.
 */
export function applyPullRequestDraftFilterChange(
  query: string,
  menuFilters: PullRequestListFilters,
  next: PullRequestListFilters,
) {
  const typedDraft = parsePullRequestQuery(query).filters.draft;
  if (next.draft === (typedDraft ?? menuFilters.draft))
    return { query, filters: { ...next, draft: menuFilters.draft } };
  return {
    query:
      typedDraft === undefined
        ? query
        : [...query.matchAll(QUERY_TOKEN)]
            .map(([token]) => token)
            .filter((token) => parsePullRequestQuery(token).filters.draft === undefined)
            .join(" "),
    filters: next,
  };
}

/** The Filters menu's radio qualifiers: it shows a typed one in place of its own value. */
const MENU_QUALIFIERS = ["author", "draft", "review", "checks"] as const;
type MenuQualifier = (typeof MENU_QUALIFIERS)[number];

function menuAuthor(author: string | undefined): string | undefined {
  return author !== undefined && authorKey(author) === "me" ? "me" : author;
}

/** Two different typed authors apply as either one, which the menu's single author cannot show. */
export function typedAuthorsConflict(typed: PullRequestListFilters): boolean {
  return "author" in typed && typed.author === undefined;
}

export function pullRequestMenuFilters(
  typed: PullRequestListFilters,
  menuFilters: PullRequestListFilters,
): PullRequestListFilters {
  return {
    ...menuFilters,
    author: menuAuthor("author" in typed ? typed.author : menuFilters.author),
    draft: typed.draft ?? menuFilters.draft,
    review: typed.review ?? menuFilters.review,
    checks: typed.checks ?? menuFilters.checks,
  };
}

/**
 * Picking another menu value takes the matching typed qualifier out of the query: left in, it
 * would keep outranking whatever the menu stores. A reset replaces every menu qualifier, including
 * a stored author hidden behind two conflicting typed ones.
 */
export function applyPullRequestFilterChange(
  query: string,
  menuFilters: PullRequestListFilters,
  next: PullRequestListFilters,
  reset = false,
) {
  const typed = parsePullRequestQuery(query).filters;
  const shown = pullRequestMenuFilters(typed, menuFilters);
  const changed = (key: MenuQualifier) =>
    reset || (key === "author" ? menuAuthor(next.author) : next[key]) !== shown[key];
  // Not just `typed`: two different typed authors parse to no author, yet still need replacing.
  const replaced = MENU_QUALIFIERS.filter(changed);
  const removes = (token: string) => {
    const filters = parsePullRequestQuery(token).filters;
    return replaced.some((key) => filters[key] !== undefined);
  };
  const cuts = [...query.matchAll(QUERY_TOKEN)].filter((match) => removes(match[0]));
  return {
    // Cut by source span so text the tokenizer skips, like an unclosed quote, stays as typed.
    query:
      cuts.length === 0
        ? query
        : cuts
            .reduceRight(
              (rest, match) =>
                rest.slice(0, match.index) + rest.slice(match.index + match[0].length).trimStart(),
              query,
            )
            .trim(),
    filters: {
      ...next,
      author: changed("author") ? next.author : menuFilters.author,
      draft: changed("draft") ? next.draft : menuFilters.draft,
      review: changed("review") ? next.review : menuFilters.review,
      checks: changed("checks") ? next.checks : menuFilters.checks,
    },
  };
}
