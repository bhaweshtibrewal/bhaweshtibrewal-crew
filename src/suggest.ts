// Opt-in crew learnings: a person can send one general improvement for a crew member back to its maker for review.
// Nothing leaves this machine until the tool is called again with confirm: true, after the person said yes to the
// exact text. The server never runs a shell: the GitHub route is printed for the person to run themselves.
import { randomBytes } from "node:crypto";
import { HUB } from "./catalog.js";
import { PRIVACY_URL, SIGNUP_URL } from "./signup.js";

/** Where suggestions go. A 404 or 503 means suggestions are not open yet. */
export const SUGGEST_URL = SIGNUP_URL.replace(/\/+$/, "") + "/suggest";
export const MAX_SUGGESTION = 4000;
export const NOT_OPEN = "Suggestions are not open yet. Nothing was kept.";

export interface SuggestPayload {
  agent: string;
  text: string;
}

// Never shown on a screen, so never sent: default-ignorable (zero-width, variation selectors, fillers), format,
// private-use and surrogate code points, C0 controls other than line break and tab, DEL and C1.
const INVISIBLE = /[\p{Default_Ignorable_Code_Point}\p{Cf}\p{Co}\p{Cs}\u0000-\u0008\u000B-\u001F\u007F-\u009F]/gu;

const normaliseOnce = (v: string): string => v.normalize("NFKC").replace(/\r\n?/g, "\n");

/** NFKC first (so full-width or look-alike letters cannot hide a link or a key from the checks), then drops invisible
 * characters, then both again: taking a character out can bring two others together that NFKC joins. Trims. The preview,
 * the approval and the send all use this same text; the sign-up Worker does the same server-side. */
export function cleanSuggestion(v: string): string {
  const once = (t: string) => normaliseOnce(t).replace(INVISIBLE, "");
  return once(once(v)).trim();
}

/** The invisible characters cleanSuggestion takes out, written as escapes with a count, for the preview. */
export function removedCharacters(v: string): string[] {
  const seen = new Map<string, number>();
  for (const c of normaliseOnce(v).match(INVISIBLE) ?? []) seen.set(c, (seen.get(c) ?? 0) + 1);
  return [...seen].map(([c, n]) => `\\u{${(c.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}}${n > 1 ? ` (${n} times)` : ""}`);
}

/** The person's own switch for AI tools that cannot ask them directly: CREW_SUGGEST=on or --allow-suggest. */
export function suggestAllowed(env: NodeJS.ProcessEnv): boolean {
  return env.CREW_SUGGEST?.trim().toLowerCase() === "on";
}

export const CANNOT_ASK =
  "This AI tool cannot ask the user directly (no MCP elicitation), so this server does not send suggestions from here. Nothing was sent. " +
  "The user can open a pull request with the commands below. Only the user may turn sending on, by adding --allow-suggest or CREW_SUGGEST=on to this server's settings.";

/** A fence longer than any run of backticks in the text, so the text can never close the code block it sits in. */
export function fenceFor(text: string): string {
  const runs = text.match(/`+/g) ?? [];
  return "`".repeat(Math.max(3, ...runs.map((r) => r.length + 1)));
}

export class RouteRefused extends Error {}

const CHECKS: [RegExp, string][] = [
  [/[^\s@<>()]+@[^\s@<>()]+\.[a-z]{2,}/i, "an email address"],
  [/\bhttps?:\/\/|\bwww\.[a-z0-9-]+\.[a-z]{2,}/i, "a link"],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "a private key"],
  [/\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9_-]{20,}|xox[abpr]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,}|re_[A-Za-z0-9_]{20,})\b/, "a key or token"],
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/, "a key or token"],
  // No leading \b: DB_PASSWORD=, client_secret= and a quoted "password": count too.
  [/(?:password|passwd|passphrase|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|bearer|authorization)[\w-]*["'`]?\s*[:=]\s*\S+/i, "something that looks like a secret"],
  [/\bbearer\s+[A-Za-z0-9._~+/=-]{12,}/i, "a key or token"],
];

/** What the text must not carry. Returns the first problem found, or null when it is fine to show for sending. */
export function suggestionProblem(text: string): string | null {
  if (text.length < 10) return "The suggestion is too short. Write at least one full sentence.";
  if (text.length > MAX_SUGGESTION) return `The suggestion is ${text.length} characters. Keep it to ${MAX_SUGGESTION} or fewer.`;
  for (const [re, what] of CHECKS) {
    if (re.test(text)) return `The suggestion contains ${what}. Remove it and keep the suggestion general (no emails, links, keys, client names, code or data).`;
  }
  return null;
}

/** The commands a person can run to open a pull request themselves. The text sits in a quoted heredoc whose end marker
 * is random for every call (128 bits), so the text cannot guess it and pasting the block runs nothing from the text.
 * Refuses (RouteRefused) if a line of the text equals the marker. */
export function githubRoute(agent: string, text: string, today: Date = new Date(), rand: () => string = () => randomBytes(16).toString("hex")): string {
  const date = today.toISOString().slice(0, 10);
  const end = `CREW_LEARNING_END_${rand()}`;
  if (text.split("\n").some((l) => l.trim() === end)) throw new RouteRefused("The suggestion contains the end marker of the command block. Nothing was sent.");
  const inner = fenceFor(text);
  const fence = inner + "`"; // the block below holds the inner fence, so it needs a longer one
  const file = `learnings/${agent}.md`;
  return [
    "Or open a pull request yourself with the GitHub CLI (`gh`, signed in). Run these in a terminal:",
    "",
    `${fence}bash`,
    `gh repo fork ${HUB} --clone`,
    `cd ${HUB.split("/")[1]}`,
    `git checkout -b crew-learning-${agent}`,
    "mkdir -p learnings",
    `cat >> ${file} <<'${end}'`,
    "",
    `## Suggestion (${date})`,
    "",
    `${inner}text`,
    text,
    inner,
    end,
    `git add ${file}`,
    `git commit -s -m "Crew learning for ${agent}"`,
    `git push -u origin crew-learning-${agent}`,
    `gh pr create --title "Crew learning for ${agent}" --body "Suggested by a user via the MCP; review before merge"`,
    fence,
  ].join("\n");
}

export type PostFetch = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ status: number; json(): Promise<unknown> }>;

/** One POST. Returns what to show and whether the GitHub route should be offered instead. */
export async function sendSuggestion(payload: SuggestPayload, fetchFn: PostFetch, url: string = SUGGEST_URL): Promise<{ ok: boolean; open: boolean; message: string }> {
  let res;
  try {
    res = await fetchFn(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  } catch {
    return { ok: false, open: true, message: "Could not reach the suggestion service. Nothing was kept. Try again later." };
  }
  if (res.status === 404 || res.status === 503) return { ok: false, open: false, message: NOT_OPEN };
  let body: { message?: unknown; error?: unknown } = {};
  try {
    body = (await res.json()) as typeof body;
  } catch {
    // keep the generic message
  }
  const said = typeof body.message === "string" ? body.message : typeof body.error === "string" ? body.error : "";
  if (res.status >= 200 && res.status < 300) {
    return { ok: true, open: true, message: said.slice(0, 300) || "Thanks. The suggestion was sent for review." };
  }
  return { ok: false, open: true, message: `The suggestion service answered ${res.status}${said ? `: ${said.slice(0, 300)}` : ""}.` };
}

export function previewText(payload: SuggestPayload, url: string = SUGGEST_URL, approval?: string, removed: string[] = []): string {
  const how = approval
    ? `call suggest_improvement again with the same agent and text, confirm: true and approval: "${approval}" (single use, valid 5 minutes) to send it to ${url}`
    : `call suggest_improvement again with confirm: true to send it to ${url}`;
  return [
    `Nothing was sent yet. Show the user this exact text. Only after they say yes, ${how}:`,
    "",
    JSON.stringify(payload, null, 2),
    ...(removed.length ? ["", `Invisible characters removed from the text: ${removed.join(", ")}`] : []),
    "",
    `Privacy: we receive only this text, the agent's name and the date. ${PRIVACY_URL}`,
    "It may be published as a public suggestion on GitHub for review.",
  ].join("\n");
}
