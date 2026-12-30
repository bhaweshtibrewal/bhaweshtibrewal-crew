// Opt-in sign-up: "get new AI agents first". Nothing leaves this machine unless the person types their email and
// confirms. While SIGNUP_URL is empty, sign-up is not open: the command says so, the dashboard shows no box and no
// tip is ever shown.
import { createInterface } from "node:readline";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { OFFLINE, SIGNUP_URL } from "./net.js";

export { SIGNUP_URL };
/** The privacy notice the consent text points at. */
export const PRIVACY_URL = "https://bhaweshtibrewal.com/ai-agents/privacy/";

export const CONSENT_TEXT = "I agree to get emails about new AI agents and to the privacy notice. I can unsubscribe at any time.";
export const TIP = "Want new agents first? Run `npx bhaweshtibrewal-crew join`";
const TIP_FLAG = "tip-shown";

export interface SignupConfig {
  url: string;
  privacyUrl: string;
}

export const DEFAULT_SIGNUP: SignupConfig = { url: SIGNUP_URL, privacyUrl: PRIVACY_URL };

/** Open only when both the endpoint and the privacy notice exist, and the endpoint is https. */
export function signupOpen(cfg: SignupConfig): boolean {
  return /^https:\/\/[^\s/]+/.test(cfg.url) && /^https:\/\/[^\s/]+/.test(cfg.privacyUrl);
}

export interface JoinPayload {
  email: string;
  name?: string;
  company?: string;
  source: "mcp";
  consent: true;
}

const EMAIL = /^[^\s@]{1,64}@[^\s@]+\.[^\s@]+$/;

export function checkEmail(v: string): string | null {
  const e = v.trim().toLowerCase();
  return e.length <= 254 && EMAIL.test(e) ? e : null;
}

function clean(v: string | null | undefined, max: number): string | undefined {
  const t = (v ?? "").replace(/[\u0000-\u001F\u007F]/g, "").trim();
  return t ? t.slice(0, max) : undefined;
}

export function buildPayload(email: string, name?: string | null, company?: string | null): JoinPayload {
  const p: JoinPayload = { email, source: "mcp", consent: true };
  const n = clean(name, 100);
  const c = clean(company, 120);
  if (n) p.name = n;
  if (c) p.company = c;
  return p;
}

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ status: number; json(): Promise<unknown> }>;

/** One POST to the endpoint. Returns the message to show. */
export async function sendJoin(url: string, payload: JoinPayload, fetchFn: FetchLike): Promise<{ ok: boolean; message: string }> {
  let res;
  try {
    res = await fetchFn(join_(url), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  } catch {
    return { ok: false, message: "Could not reach the sign-up service. Nothing was saved. Try again later." };
  }
  let body: { message?: unknown; error?: unknown } = {};
  try {
    body = (await res.json()) as typeof body;
  } catch {
    // keep the generic message
  }
  const said = typeof body.message === "string" ? body.message : typeof body.error === "string" ? body.error : "";
  if (res.status >= 200 && res.status < 300) return { ok: true, message: said.slice(0, 300) || "Check your inbox to confirm." };
  return { ok: false, message: `Sign-up answered ${res.status}${said ? `: ${said.slice(0, 300)}` : ""}.` };
}

function join_(url: string): string {
  return url.replace(/\/+$/, "") + "/join";
}

export interface JoinIo {
  input: NodeJS.ReadableStream;
  output: NodeJS.WritableStream;
  isTTY: boolean;
  fetch: FetchLike;
  cfg?: SignupConfig;
  /** CREW_OFFLINE: say so and ask nothing. */
  offline?: boolean;
  /** --read-only: say so and ask nothing. */
  readOnly?: boolean;
}

export const READ_ONLY = "Read-only mode is on (--read-only or CREW_READ_ONLY=1), so join asks for nothing and sends nothing. Take it out to join.";

/** `npx bhaweshtibrewal-crew join`. Returns the process exit code. */
export async function runJoin(io: JoinIo): Promise<number> {
  const cfg = io.cfg ?? DEFAULT_SIGNUP;
  const say = (s: string) => io.output.write(s);
  if (io.readOnly) {
    say(`${READ_ONLY}\n`);
    return 1;
  }
  if (io.offline) {
    say(`${OFFLINE}\n`);
    return 1;
  }
  if (!signupOpen(cfg)) {
    say("Sign-up is not open yet. Nothing was sent. Watch the repo for news: https://github.com/bhaweshtibrewal/bhaweshtibrewal-crew\n");
    return 0;
  }
  if (!io.isTTY) {
    say("join asks for your email, so it needs an interactive terminal. Nothing was sent.\n");
    return 2;
  }
  const rl = createInterface({ input: io.input, terminal: false });
  const lines = rl[Symbol.asyncIterator]();
  const ask = async (q: string): Promise<string | null> => {
    say(q);
    const r = await lines.next();
    return r.done ? null : String(r.value);
  };
  try {
    say(`Get new AI agents first.\nThis sends what you type below to ${cfg.url} and nothing else.\nPrivacy notice: ${cfg.privacyUrl}\n\n`);
    let email: string | null = null;
    for (let tries = 0; tries < 3 && !email; tries++) {
      const raw = await ask("Email: ");
      if (raw === null) break;
      email = checkEmail(raw);
      if (!email) say("That does not look like an email address.\n");
    }
    if (!email) {
      say("No email given. Nothing was sent.\n");
      return 1;
    }
    const name = await ask("Name (optional, press Enter to skip): ");
    const company = await ask("Company (optional, press Enter to skip): ");
    const payload = buildPayload(email, name, company);
    say(`\nAbout to send this to ${join_(cfg.url)}:\n${JSON.stringify(payload, null, 2)}\n\n${CONSENT_TEXT}\n`);
    const yes = await ask("Type yes to agree and send: ");
    if ((yes ?? "").trim().toLowerCase() !== "yes") {
      say("Not sent. Nothing left this machine.\n");
      return 1;
    }
    const r = await sendJoin(cfg.url, payload, io.fetch);
    say(r.message + "\n");
    return r.ok ? 0 : 1;
  } finally {
    rl.close();
  }
}

/**
 * The once-per-machine tip. Returns the tip line the first time it is called on a machine and "" after that, or always
 * "" when sign-up is closed, CREW_NO_TIPS=1 or no folder was given. Never throws.
 */
export function tipOnce(dir: string | undefined, cfg: SignupConfig, env: NodeJS.ProcessEnv = process.env): string {
  if (!dir || env.CREW_NO_TIPS === "1" || !signupOpen(cfg)) return "";
  const flag = join(dir, TIP_FLAG);
  try {
    if (existsSync(flag)) return "";
    mkdirSync(dir, { recursive: true });
    writeFileSync(flag, `${new Date().toISOString()}\n`, { flag: "wx" });
    return TIP;
  } catch {
    return "";
  }
}
