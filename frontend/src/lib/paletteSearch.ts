/** Lower case without Vietnamese accents, one letter for each letter, so positions stay the same. */
export const fold = (text: string) =>
  Array.from(text.normalize('NFC'), (letter) =>
    letter.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace('đ', 'd')
  ).join('');

type Searchable = { label: string; hint?: string; keywords?: string };

/** How well an entry matches `needle` (already folded): 0 is best, null is no match. */
export function searchRank(entry: Searchable, needle: string): number | null {
  if (!needle) return 0;
  const label = fold(entry.label);
  const hint = fold(entry.hint ?? '');
  const keywords = fold(entry.keywords ?? '');
  if (label.startsWith(needle) || hint === needle) return 0;
  if (label.includes(needle) || hint.includes(needle)) return 1;
  if (keywords.includes(needle)) return 2;
  const all = `${label} ${hint} ${keywords}`;
  return needle.split(/\s+/).every((word) => all.includes(word)) ? 3 : null;
}
