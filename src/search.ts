// Plain keyword ranking over the bundled catalogue. No model call, no network.
import type { Skill } from "./catalog.js";

const STOP = new Set(
  "a an and are as at be by can do for from get help i in into is it me my need of on or our please so that the this to up us we with you your want make some new".split(" "),
);

export function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 1 && !STOP.has(t));
}

function stem(t: string): string {
  return t.length > 4 ? t.replace(/(ing|ers|er|es|s)$/, "") : t;
}

export interface Ranked {
  skill: Skill;
  score: number;
  matched: string[];
}

/** Weights: name and title 5, tagline and keywords 3, area 2, description 1, plus 4 when the whole query is a phrase in a field. */
export function rank(skills: Skill[], query: string, limit = 10): Ranked[] {
  const q = [...new Set(tokens(query).map(stem))];
  if (q.length === 0) return [];
  const phrase = query.trim().toLowerCase();
  const out: Ranked[] = [];
  for (const s of skills) {
    const fields: [string, number][] = [
      [`${s.name.replace(/-/g, " ")} ${s.title}`, 5],
      [`${s.tagline} ${s.keywords.join(" ")}`, 3],
      [s.area.replace(/-/g, " "), 2],
      [s.description, 1],
    ];
    let score = 0;
    const matched = new Set<string>();
    for (const [text, weight] of fields) {
      const set = new Set(tokens(text).map(stem));
      for (const t of q) {
        if (set.has(t)) {
          score += weight;
          matched.add(t);
        }
      }
      if (phrase.length > 3 && text.toLowerCase().includes(phrase)) score += 4;
    }
    if (score > 0) out.push({ skill: s, score: score + matched.size * 2, matched: [...matched] });
  }
  out.sort((a, b) => b.score - a.score || a.skill.name.localeCompare(b.skill.name));
  return out.slice(0, Math.max(1, Math.min(limit, 50)));
}
