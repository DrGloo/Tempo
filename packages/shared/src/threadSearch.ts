// A typed straight apostrophe or double quote finds a curly one: iOS keyboards type "’" and "“”".
const foldCharacters = (text: string) =>
  text.replace(/ς/g, "σ").replace(/[‘’]/g, "'").replace(/[“”]/g, '"');

function foldThreadSearchCase(text: string): string {
  const lowered = foldCharacters(text.toLowerCase());
  if (lowered.length === text.length) return lowered;

  let folded = "";
  for (const character of text) {
    // Lowercasing İ adds a combining dot. Drop that expansion to preserve source offsets.
    const loweredCharacter = foldCharacters(character.toLowerCase()).replace("i\u0307", "i");
    folded += loweredCharacter.length === character.length ? loweredCharacter : character;
  }
  return folded;
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Whitespace in the query matches any run of whitespace, as search snippets collapse it.
export function compileThreadSearch(query: string) {
  const foldedQuery = foldThreadSearchCase(query);
  const words = foldedQuery.split(/\s+/);
  // Anchor a leading space to the start of each whitespace run.
  const anchor = words[0] === "" ? "(?<!\\s)" : "";
  const pattern =
    words.length > 1 ? new RegExp(anchor + words.map(escapeRegExp).join("\\s+"), "g") : undefined;
  return (text: string, offsets?: number[], lengths?: number[]): number => {
    if (!text || !foldedQuery) return 0;
    const foldedText = foldThreadSearchCase(text);
    if (pattern) {
      let count = 0;
      for (const match of foldedText.matchAll(pattern)) {
        if (match[0].length === 0) continue;
        offsets?.push(match.index);
        lengths?.push(match[0].length);
        count += 1;
      }
      return count;
    }

    let count = 0;
    let cursor = 0;
    while (cursor <= foldedText.length - foldedQuery.length) {
      const offset = foldedText.indexOf(foldedQuery, cursor);
      if (offset === -1) break;
      offsets?.push(offset);
      lengths?.push(foldedQuery.length);
      count += 1;
      cursor = offset + foldedQuery.length;
    }
    return count;
  };
}

export function countThreadSearchOccurrences(text: string, query: string): number {
  return compileThreadSearch(query)(text);
}

/** Each match's offset in `text`; `lengths` receives each match's length alongside. */
export function findThreadSearchOccurrences(
  text: string,
  query: string,
  lengths?: number[],
): number[] {
  const offsets: number[] = [];
  compileThreadSearch(query)(text, offsets, lengths);
  return offsets;
}
