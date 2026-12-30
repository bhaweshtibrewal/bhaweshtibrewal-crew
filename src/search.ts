// Ranking over the bundled catalogue: which crew member fits these words. Deterministic, no model call, no network.
//
// Every query word counts by how rare it is across the crew ("payroll" says a lot, "page" says little) and by where a
// member uses it. A member's "Use when ..." text counts for it and its "Not for ..." text against it. "Not for X (use Y)"
// also says that X is Y's job, so X counts for Y. That gives everyday wording for Y without a synonym list to maintain.
import type { Skill } from "./catalog.js";

// Words that carry no topic. Everything else is weighed by rarity, so this list stays general English.
const STOP = new Set(
  (
    "a an the this that these those some any all each every both either other others another such same own " +
    "i im ive id ill me my mine myself we us our ours you your yours he him his she her hers it its they them their theirs " +
    "who whom whose what which when where why how whether that thats whats hows " +
    "am is are was were be been being do does did done doing dont doesnt didnt has have had having hasnt havent isnt arent wasnt " +
    "can cant cannot could couldnt will wont would wouldnt should shouldnt shall may might must " +
    "and or but if so than then else because while as of at by for with from to into onto in on off out up down over under about " +
    "not no nor never ever always again still yet already just only very really too also more most much many few lot lots " +
    "there here now before after until please help need needs want wants get gets got getting make makes made making let lets " +
    "thing things something anything nothing everything someone anyone nobody somebody everybody like go goes going one ones"
  ).split(" "),
);

// Everyday words that say little about which job is meant, even when few members happen to use them. They still count,
// but at a fraction. General English only: nothing here is tuned to a member.
const EVERYDAY = new Set(
  (
    "zero two three four five six seven eight nine ten first second third last next once twice half full whole part piece kind sort type " +
    "time times today tomorrow yesterday now day days week weeks month months year years hour hours minute minutes seconds morning evening night " +
    "monday tuesday wednesday thursday friday saturday sunday " +
    "new old good better best bad worse worst big small large little long short high low great nice happy sad easy hard fast slow quick right wrong " +
    "true false real actual actually whole different similar sure able ready free less enough almost maybe probably " +
    "come comes came back away around through between inside outside without within along near far left top bottom end start stop begin " +
    "keep keeps kept take takes took give gives gave put puts say says said tell tells told ask asks asked know knows knew think thought " +
    "see sees saw seen look looks looking find finds found show shows shown use uses used using work works working try tries tried run runs running " +
    "turn turns turned move moves moving happen happens happened happening write writes writing written read reads reading fix fixes fixed fixing " +
    "check checks checking build builds create creates change changes add adds set sets send sends bring brings call calls hold holds open close " +
    "people person team company business man woman friend way ways place places number numbers word words name names list lists question questions " +
    "problem problems idea ideas stuff job jobs page pages app apps site sites product products"
  )
    .split(" ")
    .map(stem),
);

/** Lower-case words without stop words. Apostrophes close up, so "can't" is one word. */
export function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[‘’']/g, "")
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 1 && !STOP.has(t));
}

/** One form for a word family: price, prices and pricing; translate, translated and translation. */
export function stem(word: string): string {
  let t = word;
  if (t.length > 4 && t.endsWith("ies")) t = t.slice(0, -3) + "y";
  else if (t.length > 3 && t.endsWith("s") && !/(ss|us|is)$/.test(t)) t = t.slice(0, -1);
  const m = /^(.{3,}?)(ations?|ing|ion|ed|er|or|ment|ly)$/.exec(t);
  if (m && /[aeiouy]/.test(m[1])) {
    t = m[2] === "ation" ? m[1] + "at" : m[1];
    if (/(ing|ed|er)$/.test(m[2]) && /([bdfgmnprt])\1$/.test(t)) t = t.slice(0, -1);
  }
  return t.length > 3 && t.endsWith("e") ? t.slice(0, -1) : t;
}

const words = (text: string): string[] => tokens(text).map(stem);

// Everyday words for a member's job that its own text in the catalogue does not carry yet. Kept to what is really
// missing: once the member's description says it, the line here can go. A name that is not in the crew does nothing.
const ALSO_SAID: Record<string, string> = {
  "customer-support-agent": "customer wants a refund, refund request, money back, customer charged twice, customer complaint, customer complains, answer a complaint, reply to a complaint",
};

// "in two weeks", "with no budget", "by Friday": limits on the task, not the task. They would otherwise pull in whoever
// plans by the week or owns a budget. A budget that is the task itself ("plan the budget") has no such words before it.
const NUMBER = "(?:\\d+|an?|one|two|three|four|five|six|seven|eight|nine|ten|a few|a couple of)";
const LIMITS = new RegExp(
  `\\b(?:(?:in|within) ${NUMBER} (?:hour|day|week|month)s?` +
    "|(?:by|before|until) (?:today|tonight|tomorrow|(?:mon|tues|wednes|thurs|fri|satur|sun)day|(?:the )?end of (?:the )?(?:day|week|month))" +
    "|(?:with|on|for) (?:no|zero|a small|a tiny|a tight|a low|almost no|very little|little) (?:budget|money)|without (?:a |any )?(?:budget|money))\\b",
  "g",
);

/** The request without its limits, or as it was when nothing else is left. */
function withoutLimits(query: string): string {
  const rest = query.toLowerCase().replace(/\s+/g, " ").replace(LIMITS, " ");
  return tokens(rest).length ? rest : query;
}

export interface SplitDescription {
  use: string;
  not: { text: string; use: string[] }[];
}

/** Split "Use when ... Not for X (use some-agent) or Y (use other-agent)." into its two halves. */
export function splitDescription(description: string): SplitDescription {
  const at = description.search(/(?:^|[.!?]\s+)Not for\s/);
  if (at < 0) return { use: description, not: [] };
  const start = description.indexOf("Not for", at);
  const not: SplitDescription["not"] = [];
  let rest = description.slice(start + "Not for".length);
  for (let m; (m = /\(use ([^()]*)\)/.exec(rest)); rest = rest.slice(m.index + m[0].length)) {
    not.push({ text: rest.slice(0, m.index), use: m[1].match(/[a-z0-9]+(?:-[a-z0-9]+)+/g) ?? [] });
  }
  if (tokens(rest).length) not.push({ text: rest, use: [] });
  return { use: description.slice(0, start), not };
}

export interface Ranked {
  skill: Skill;
  score: number;
  matched: string[];
  /** How much of the request, by weight, this member's own words cover: 0 to 1. */
  share: number;
  /** The request named this member's job title. */
  named: boolean;
}

// How much a word counts by where it stands. A word counts once, at its best place, plus a little for each further place.
const WEIGHT = { name: 1.6, keywords: 1.3, use: 1.2, description: 1, referred: 1, area: 0.5 };
const FURTHER = 0.25;
const AGAINST = 0.6;
const EVERYDAY_SHARE = 0.6;
/** A query word no member uses is missing evidence, but it may only be an odd word: it counts a bit less than a rare one. */
const UNKNOWN_SHARE = 0.7;
/** Rarity means little in a tiny crew (`--only` can leave one member), so it is never worked out over fewer than this. */
const MIN_CREW = 50;
const PAIR = 0.5;
/** Every word of the job title is in the request, in any order and form: "plan a launch" for the Launch Planner. */
const WHOLE_TITLE = 0.5;
/** A member that covers less of the query's weight than this matched by coincidence and is not reported. */
const MIN_SHARE = 0.25;
/** Below this the best match rests on a small part of the request: callers must say so. */
export const LOOSE_SHARE = 0.4;

interface Entry {
  skill: Skill;
  places: { weight: number; words: Set<string> }[];
  against: Set<string>;
  pairs: Set<string>;
  /** The job title as plain words, without the closing "agent": "fact checker". */
  title: string;
  titleStems: string[];
}
interface Index {
  entries: Entry[];
  rarity(word: string): number;
}

const titleWords = (text: string): string => tokens(text).join(" ").replace(/ agents?$/, "");

const cache = new WeakMap<Skill[], Index>();

function buildIndex(skills: Skill[]): Index {
  const split = skills.map((s) => splitDescription(s.skill_description ?? s.description));
  const referred = new Map<string, string[]>();
  for (const d of split) for (const n of d.not) for (const name of n.use) referred.set(name, [...(referred.get(name) ?? []), n.text]);
  const entries = skills.map((skill, i): Entry => {
    const texts: [number, string[]][] = [
      [WEIGHT.name, [skill.name.replace(/-/g, " "), skill.title]],
      [WEIGHT.keywords, [skill.tagline, ...skill.keywords, ...(ALSO_SAID[skill.name]?.split(", ") ?? [])]],
      [WEIGHT.use, [split[i].use]],
      [WEIGHT.description, [skill.description]],
      [WEIGHT.referred, referred.get(skill.name) ?? []],
      [WEIGHT.area, [skill.area]],
    ];
    const pairs = new Set<string>();
    const places = texts.map(([weight, list]) => {
      const all = list.map(words);
      for (const w of all) for (let k = 1; k < w.length; k++) pairs.add(`${w[k - 1]} ${w[k]}`);
      return { weight, words: new Set(all.flat()) };
    });
    return { skill, places, pairs, title: titleWords(skill.title), titleStems: titleWords(skill.title).split(" ").map(stem), against: new Set(split[i].not.flatMap((n) => words(n.text))) };
  });
  const uses = new Map<string, number>();
  for (const e of entries) for (const w of new Set(e.places.flatMap((p) => [...p.words]))) uses.set(w, (uses.get(w) ?? 0) + 1);
  const n = Math.max(entries.length, MIN_CREW);
  const rarity = (w: string): number => {
    const df = uses.get(w) ?? 0;
    return Math.log(1 + (n - df + 0.5) / (df + 0.5)) * (EVERYDAY.has(w) ? EVERYDAY_SHARE : df ? 1 : UNKNOWN_SHARE);
  };
  return { entries, rarity };
}

/** The members that fit the query, best first. Empty when none fits well, so callers can say so. */
export function rank(skills: Skill[], query: string, limit = 10): Ranked[] {
  const seq = tokens(withoutLimits(query));
  const plain = new Map<string, string>();
  for (const t of seq) if (!plain.has(stem(t))) plain.set(stem(t), t);
  if (plain.size === 0) return [];
  let index = cache.get(skills);
  if (!index) cache.set(skills, (index = buildIndex(skills)));
  const q = [...plain.keys()].map((w) => ({ w, rarity: index.rarity(w) }));
  const total = q.reduce((sum, t) => sum + t.rarity, 0);
  // Someone who names the job gets that member first, whatever else shares its words. The longest title named wins.
  const said = ` ${tokens(query).join(" ")} `;
  // A one-word title counts only when it is the whole request: inside a sentence it may be any word.
  const names = (e: Entry): boolean => e.title !== "" && said.includes(` ${e.title} `) && (e.title.includes(" ") || titleWords(query) === e.title);
  const named = Math.max(0, ...index.entries.filter(names).map((e) => e.title.length));
  const pairs = seq.slice(1).map((t, i) => [stem(seq[i]), stem(t)]);
  const out: Ranked[] = [];
  for (const e of index.entries) {
    let score = 0;
    let found = 0;
    const matched: string[] = [];
    for (const { w, rarity } of q) {
      const at = e.places.filter((p) => p.words.has(w)).map((p) => p.weight);
      if (at.length) {
        const best = Math.max(...at);
        score += rarity * (best + FURTHER * (at.length - 1));
        found += rarity;
        matched.push(plain.get(w)!);
      }
      if (e.against.has(w)) score -= rarity * AGAINST;
    }
    for (const [a, b] of pairs) if (e.pairs.has(`${a} ${b}`)) score += PAIR * Math.min(index.rarity(a), index.rarity(b));
    if (e.titleStems.length > 1 && e.titleStems.every((w) => plain.has(w))) score += WHOLE_TITLE * e.titleStems.reduce((sum, w) => sum + index.rarity(w), 0);
    const isNamed = named > 0 && e.title.length === named && names(e);
    if (isNamed) score += 1000;
    const share = isNamed ? 1 : found / total;
    if (score > 0 && share >= MIN_SHARE) out.push({ skill: e.skill, score, matched, share, named: isNamed });
  }
  out.sort((a, b) => b.score - a.score || a.skill.name.localeCompare(b.skill.name));
  return out.slice(0, Math.max(1, Math.min(limit, 50))).map((r) => ({ ...r, score: Math.round((r.score % 1000) * 10) / 10 }));
}
