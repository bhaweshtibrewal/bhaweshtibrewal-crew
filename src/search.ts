// Which crew member fits these words, over the bundled catalogue. Deterministic, no model call, no network.
//
// The ranking is find.js, the same file the agents page runs, with the same words (catalog/search-words.json). Both are copies
// from the hub: change them there, then copy them here. test/find.test.mjs holds their sha256 and every sentence they must get right.
import { readFileSync } from "node:fs";
import type { Skill } from "./catalog.js";
import { type FindRow, type FindWords, type Finder, crewSearch } from "./find.js";

const WORDS = JSON.parse(readFileSync(new URL("../catalog/search-words.json", import.meta.url), "utf8")) as FindWords;
const STOP = new Set(WORDS.skip.split(" "));

/** Lower-case words without stop words. Apostrophes close up, so "can't" is one word. */
export function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[‘’']/g, "")
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 1 && !STOP.has(t));
}

const plain = crewSearch([], WORDS);
/** One form for a word family: price, prices and pricing. */
export const stem = plain.stem;
/** Split "Use when ... Not for X (use some-agent) or Y (use other-agent)." into its two halves. */
export const splitDescription = plain.halves;

export interface Ranked {
  skill: Skill;
  score: number;
  matched: string[];
  /** How much of the request, by weight, this member's own words cover: 0 to 1. */
  share: number;
  /** The request named this member's job title. */
  named: boolean;
}

export interface Found {
  /** Nothing fits well: the hits are only the nearest members. */
  close: boolean;
  /** One line when nothing fits, two members fit or the request holds more than one job. Else empty. */
  note: string;
  hits: Ranked[];
}

const cache = new WeakMap<Skill[], Finder>();
function finder(skills: Skill[]): Finder {
  let f = cache.get(skills);
  if (!f) {
    const items = skills.map((s) => ({ name: s.name, title: s.title, job: s.tagline, area: s.area, keys: s.keywords.join(", "), about: s.skill_description ?? s.description }));
    cache.set(skills, (f = crewSearch(items, WORDS)));
  }
  return f;
}

/** The members that fit, best first, or the three nearest when none does. */
export function find(skills: Skill[], query: string, limit = 10): Found {
  if (!tokens(query).length || !skills.length) return { close: true, note: "", hits: [] };
  const r = finder(skills)(query);
  const row = (h: FindRow): Ranked => ({ skill: skills[h.i], score: Math.round((h.s % 1000) * 10) / 10, matched: h.words, share: h.share, named: h.named });
  return { close: r.close, note: r.note, hits: r.hits.slice(0, Math.max(1, Math.min(limit, 50))).map(row) };
}

/** A member that covers less of the request than this matched by coincidence. */
export const LOOSE_SHARE = 0.3;

/** The members that share enough of the request, best first. Empty when none does. */
export function rank(skills: Skill[], query: string, limit = 10): Ranked[] {
  const { close, hits } = find(skills, query, limit);
  return hits.filter((h) => h.score > 0 && h.share >= (close ? 0.4 : LOOSE_SHARE));
}

/** "Which one?" for an area with many members, from their own "Not for X (use Y)" lines. */
export function whichOne(skills: Skill[], area: string): { need: string; take: Skill; not: Skill }[] {
  return finder(skills).which(area).map((r) => ({ need: r.need, take: skills[r.take], not: skills[r.not] }));
}
