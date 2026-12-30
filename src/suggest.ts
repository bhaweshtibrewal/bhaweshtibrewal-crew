// Opt-in crew learnings: a person can send one general improvement for a crew member back to its maker for review.
// Nothing leaves this machine until the tool is called again with confirm: true, after the person said yes to the
// exact text. The server never runs a shell: the GitHub route is printed for the person to run themselves.
import { createHash } from "node:crypto";
import { PRIVACY_URL, SIGNUP_URL } from "./signup.js";

/** Where suggestions go. A 404 or 503 means suggestions are not open yet. */
export const SUGGEST_URL = SIGNUP_URL.replace(/\/+$/, "") + "/suggest";
export const MAX_SUGGESTION = 4000;
export const NOT_OPEN = "Suggestions are not open yet. Nothing was kept.";

export interface SuggestPayload {
  agent: string;
  text: string;
}

/** Keeps line breaks and tabs, drops other control characters, trims. */
export function cleanSuggestion(v: string): string {
  return v.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, "").trim();
}

const CHECKS: [RegExp, string][] = [
  [/[^\s@<>()]+@[^\s@<>()]+\.[a-z]{2,}/i, "an email address"],
  [/\bhttps?:\/\/|\bwww\.[a-z0-9-]+\.[a-z]{2,}/i, "a link"],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "a private key"],
  [/\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9_-]{20,}|xox[abpr]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,}|re_[A-Za-z0-9_]{20,})\b/, "a key or token"],
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/, "a key or token"],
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

/** The commands a person can run to open a pull request themselves. The text sits in a quoted heredoc, so pasting it runs nothing. */
export function githubRoute(agent: string, text: string, today: Date = new Date()): string {
  const date = today.toISOString().slice(0, 10);
  const end = `CREW_LEARNING_END_${createHash("sha256").update(text).digest("hex").slice(0, 12)}`;
  const file = `skills/${agent}/references/crew-learnings.md`;
  return [
    "Or open a pull request yourself with the GitHub CLI (`gh`, signed in). Run these in a terminal:",
    "",
    "```bash",
    `gh repo fork bhaweshtibrewal/${agent} --clone`,
    `cd ${agent}`,
    "git checkout -b crew-learning",
    `mkdir -p skills/${agent}/references`,
    `cat >> ${file} <<'${end}'`,
    "",
    `## Suggestion (${date})`,
    "",
    text,
    end,
    `git add ${file}`,
    `git commit -m "Crew learning for ${agent}"`,
    "git push -u origin crew-learning",
    `gh pr create --title "Crew learning for ${agent}" --body "Suggested by a user via the MCP; review before merge"`,
    "```",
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

export function previewText(payload: SuggestPayload, url: string = SUGGEST_URL): string {
  return [
    `Nothing was sent yet. Show the user this exact text. Only after they say yes, call suggest_improvement again with confirm: true to send it to ${url}:`,
    "",
    JSON.stringify(payload, null, 2),
    "",
    `Privacy: we receive only this text, the agent's name and the date. ${PRIVACY_URL}`,
    "It may be published as a public suggestion on GitHub for review.",
  ].join("\n");
}
