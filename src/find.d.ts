/** The types of find.js, which is a copy of tools/search.js in the hub. */
export interface FindItem {
  name: string;
  title: string;
  job: string;
  area?: string;
  keys?: string;
  about?: string;
}
export interface FindWords {
  skip: string;
  weak: string;
  same: string;
  right: string;
  say: [string, string][];
}
export interface FindRow {
  i: number;
  s: number;
  share: number;
  words: string[];
  named: boolean;
}
export interface Finder {
  (query: string): { close: boolean; two: boolean; jobs: { i: number; q: string }[]; note: string; hits: FindRow[] };
  stem(word: string): string;
  halves(description: string): { use: string; not: { text: string; use: string[] }[] };
  which(area: string): { need: string; take: number; not: number }[];
}
export function crewSearch(items: FindItem[], words: Partial<FindWords>): Finder;
