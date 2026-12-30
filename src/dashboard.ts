// A tiny local dashboard: bound to 127.0.0.1 on a random port, one page, a random token in the URL, no CORS.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import type { AddressInfo } from "node:net";
import type { Catalog } from "./catalog.js";
import { netFetch, OFFLINE } from "./net.js";
import { summarize, type UsageLog } from "./usage.js";
import { buildPayload, checkEmail, DEFAULT_SIGNUP, sendJoin, signupOpen, type SignupConfig } from "./signup.js";

type FetchLike = Parameters<typeof sendJoin>[2];
export const MAX_JOIN_BODY = 2048;

export interface Dashboard {
  server: Server;
  url: string;
  port: number;
  token: string;
  close(): Promise<void>;
}

const AREA_COLOR: Record<string, [string, string]> = {
  marketing: ["#E8B25B", "#9A6A14"], engineering: ["#6EA8FE", "#1F5FC4"], design: ["#F08BB4", "#B03A6B"],
  product: ["#B39CFF", "#5B3FD1"], sales: ["#5EDB8F", "#17803F"], security: ["#FF7D7D", "#B42323"],
  operations: ["#4FD8C6", "#0E8273"], finance: ["#F6C744", "#8F6A00"], legal: ["#A9B8CC", "#475569"],
  "customer-success": ["#5CC8FA", "#0B6E9E"], people: ["#FFA066", "#B4510F"],
};

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function sameToken(given: string, token: string): boolean {
  const a = Buffer.from(given, "utf8");
  const b = Buffer.from(token, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** The optional "get new agents first" box. Empty string while sign-up is closed: no dead form. */
export function joinBox(cfg: SignupConfig, token: string): string {
  if (!signupOpen(cfg)) return "";
  return `<section class="join" aria-labelledby="join-h"><h2 id="join-h" style="font-size:16px;margin:0 0 6px">Get new AI agents first</h2>
<p class="sub" style="text-transform:none;margin:0 0 12px">Optional. Nothing is sent until you press the button. It goes to ${esc(cfg.url)}.</p>
<form method="post" action="/join?t=${esc(token)}"><label>Email <input type="email" name="email" required maxlength="254" autocomplete="email"></label>
<label>Name (optional) <input type="text" name="name" maxlength="100" autocomplete="name"></label>
<label>Company (optional) <input type="text" name="company" maxlength="120" autocomplete="organization"></label>
<label class="consent"><input type="checkbox" name="consent" value="yes" required> I agree to get emails about new AI agents and to the <a href="${esc(cfg.privacyUrl)}" target="_blank" rel="noopener noreferrer">privacy notice</a>. I can unsubscribe at any time.</label>
<button type="submit">Send</button></form></section>`;
}

export function renderPage(catalog: Catalog, log: UsageLog, now: Date = new Date(), box = ""): string {
  const sum = summarize(log.read(), now);
  const max = Math.max(1, ...sum.rows.map((r) => r.week));
  const rows = sum.rows
    .map((r) => {
      const s = catalog.byName.get(r.skill);
      const [dark, light] = AREA_COLOR[s?.area ?? ""] ?? ["#B9B4AA", "#45433F"];
      const pct = Math.round((r.week / max) * 100);
      return `<tr><td><span class="dot" style="--c:${dark};--cl:${light}"></span>${esc(s?.title ?? r.skill)}` +
        `<div class="sub">${esc(s ? s.area.replace(/-/g, " ") : "")}</div></td>` +
        `<td class="n">${r.today}</td><td class="n">${r.week}</td>` +
        `<td class="bar"><span style="width:${pct}%;--c:${dark};--cl:${light}"></span></td></tr>`;
    })
    .join("");
  const tools = sum.tools.map((t) => `<li><code>${esc(t.tool)}</code> ${t.week}</li>`).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="same-origin"><title>AI Crew usage</title><style>
:root{--bg:#09090B;--fg:#F6F3EC;--soft:#B9B4AA;--muted:#7C776E;--panel:#15151A;--line:#2A2A31;color-scheme:dark}
@media (prefers-color-scheme:light){:root{--bg:#FBFAF7;--fg:#0E0E11;--soft:#45433F;--muted:#7A766E;--panel:#F1EFEA;--line:#E2DED6;color-scheme:light}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.5 Geist,Inter,"Helvetica Neue",Helvetica,Arial,sans-serif}
main{max-width:880px;margin:0 auto;padding:40px 16px}h1{font-size:28px;margin:0 0 4px;letter-spacing:-.01em}
p.lede{color:var(--soft);margin:0 0 28px}.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;margin-bottom:28px}
.card{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:16px}.card b{display:block;font-size:30px}
.card span{color:var(--muted);font-size:13px}table{width:100%;border-collapse:collapse}th,td{padding:10px 8px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}
th{color:var(--muted);font-weight:500;font-size:13px}.n{text-align:right;font-variant-numeric:tabular-nums;width:72px}
.sub{color:var(--muted);font-size:12px;text-transform:capitalize}.dot{display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--c);margin-right:8px}
.bar{width:34%}.bar span{display:block;height:8px;border-radius:4px;background:var(--c);margin-top:7px}
@media (prefers-color-scheme:light){.dot,.bar span{background:var(--cl)}}
ul{list-style:none;padding:0;display:flex;flex-wrap:wrap;gap:8px 16px;color:var(--soft)}code{font-family:Menlo,Consolas,monospace;font-size:13px}
footer{color:var(--muted);font-size:13px;margin-top:32px}.empty{color:var(--muted);padding:24px 0}
.join{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:16px;margin-top:28px}.join form{display:grid;gap:10px}
.join label{display:grid;gap:4px;color:var(--soft);font-size:14px}.join .consent{display:block}.join input[type=email],.join input[type=text]{font:inherit;padding:8px 10px;border-radius:8px;border:1px solid var(--line);background:var(--bg);color:var(--fg)}
.join button{justify-self:start;font:inherit;padding:8px 16px;border-radius:8px;border:1px solid var(--fg);background:var(--fg);color:var(--bg);cursor:pointer}.join a{color:inherit}
</style></head><body><main>
<h1>Your crew usage</h1><p class="lede">Calls this server answered on this machine. The log stays here and is never sent anywhere.</p>
<div class="cards"><div class="card"><b>${sum.today}</b><span>calls today</span></div>
<div class="card"><b>${sum.week}</b><span>calls in the last 7 days</span></div>
<div class="card"><b>${catalog.skills.length}</b><span>skills in the catalogue</span></div></div>
${rows ? `<table><thead><tr><th>Crew member</th><th class="n">Today</th><th class="n">7 days</th><th></th></tr></thead><tbody>${rows}</tbody></table>` : `<p class="empty">No calls yet. Ask your agent to list or search the crew.</p>`}
${tools ? `<h2 style="font-size:16px;margin-top:28px">By tool, last 7 days</h2><ul>${tools}</ul>` : ""}
${box}
<footer>Catalogue ${esc(catalog.pin.tag)} at ${esc(catalog.pin.commit.slice(0, 7))}. Log file: <code>${esc(log.file)}</code></footer>
</main></body></html>`;
}

/** Splits a request target into path and query without resolving it against the Host header. Throws on anything odd. */
export function parseTarget(raw: string | undefined): { path: string; query: URLSearchParams } {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 2048 || raw[0] !== "/" || raw.startsWith("//")) {
    throw new Error("bad request target");
  }
  const q = raw.indexOf("?");
  const path = q === -1 ? raw : raw.slice(0, q);
  const query = new URLSearchParams(q === -1 ? "" : raw.slice(q + 1));
  return { path, query };
}

const CSP_CLOSED = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const CSP_FORM = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
const HEADERS = {
  "Content-Security-Policy": CSP_CLOSED,
  "X-Content-Type-Options": "nosniff",
  // same-origin, not no-referrer: with no-referrer a browser form POST carries "Origin: null" and the join box would
  // fail its own origin check. Nothing is ever sent to another origin either way.
  "Referrer-Policy": "same-origin",
  "Cache-Control": "no-store",
  "X-Frame-Options": "DENY",
};

function plain(res: ServerResponse, status: number, body: string, extra: Record<string, string> = {}): void {
  if (res.headersSent) {
    res.destroy();
    return;
  }
  res.writeHead(status, { ...HEADERS, ...extra, "Content-Type": "text/plain" }).end(body);
}

function smallPage(res: ServerResponse, status: number, title: string, msg: string, back: string): void {
  const body = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>${esc(title)}</title>
<style>body{margin:0;font:15px/1.5 Geist,Inter,"Helvetica Neue",Helvetica,Arial,sans-serif;background:#09090B;color:#F6F3EC}main{max-width:560px;margin:0 auto;padding:40px 16px}a{color:#8DBBFF}
@media (prefers-color-scheme:light){body{background:#FBFAF7;color:#0E0E11}a{color:#1F5FC4}}</style></head><body><main><h1 style="font-size:22px">${esc(title)}</h1><p>${esc(msg)}</p><p><a href="${esc(back)}">Back to your usage</a></p></main></body></html>`;
  res.writeHead(status, { ...HEADERS, "Content-Type": "text/html; charset=utf-8" }).end(body);
}

function readBody(req: IncomingMessage, max: number): Promise<string | null> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > max) {
        resolve(null);
        req.removeAllListeners("data");
        req.resume();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

export interface DashboardOptions {
  port?: number;
  signup?: SignupConfig;
  fetch?: FetchLike;
  /** CREW_OFFLINE: no sign-up box, a line that says why. */
  offline?: boolean;
  /** --read-only: no sign-up box. */
  readOnly?: boolean;
}

export function startDashboard(catalog: Catalog, log: UsageLog, opts: DashboardOptions = {}): Promise<Dashboard> {
  const token = randomBytes(32).toString("hex");
  const cfg = opts.signup ?? DEFAULT_SIGNUP;
  const fetchFn: FetchLike = opts.fetch ?? netFetch();
  const open = signupOpen(cfg) && !opts.offline && !opts.readOnly;
  let port = 0;
  // POST /join?t=<token>: the dashboard box. Same host and token checks as the page, plus a same-origin check, a size
  // cap and the consent tick. The dashboard forwards the fields once and shows the answer.
  const handleJoin = async (req: IncomingMessage, res: ServerResponse, query: URLSearchParams) => {
    if (!sameToken(query.get("t") ?? "", token)) return plain(res, 404, "Not found\n");
    if (opts.offline) return smallPage(res, 503, "Not sent", OFFLINE, `/?t=${token}`);
    if (!open) return plain(res, 404, "Not found\n");
    const origin = req.headers.origin ?? "";
    if (origin !== `http://127.0.0.1:${port}` && origin !== `http://localhost:${port}`) return plain(res, 403, "Forbidden\n");
    if (!/^application\/x-www-form-urlencoded\b/i.test(req.headers["content-type"] ?? "")) return plain(res, 415, "Unsupported media type\n");
    if (Number(req.headers["content-length"] ?? "0") > MAX_JOIN_BODY) return plain(res, 413, "Too large\n");
    const raw = await readBody(req, MAX_JOIN_BODY);
    if (raw === null) return plain(res, 413, "Too large\n");
    const form = new URLSearchParams(raw);
    const back = `/?t=${token}`;
    if (form.get("consent") !== "yes") return smallPage(res, 400, "Not sent", "Tick the box to agree first. Nothing was sent.", back);
    const email = checkEmail(form.get("email") ?? "");
    if (!email) return smallPage(res, 400, "Not sent", "That does not look like an email address. Nothing was sent.", back);
    const r = await sendJoin(cfg.url, buildPayload(email, form.get("name"), form.get("company")), fetchFn);
    return smallPage(res, r.ok ? 200 : 502, r.ok ? "Almost done" : "Not sent", r.message, back);
  };
  const handle = (req: IncomingMessage, res: ServerResponse): void | Promise<void> => {
    const host = req.headers.host ?? "";
    if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return plain(res, 421, "Wrong host\n");
    if (req.method === "POST" && (req.url ?? "").startsWith("/join?")) {
      let t: { path: string; query: URLSearchParams };
      try {
        t = parseTarget(req.url);
      } catch {
        return plain(res, 400, "Bad request\n");
      }
      if (t.path === "/join") return handleJoin(req, res, t.query);
    }
    if (req.method !== "GET" && req.method !== "HEAD") return plain(res, 405, "Method not allowed\n", { Allow: "GET, HEAD" });
    let target: { path: string; query: URLSearchParams };
    try {
      target = parseTarget(req.url);
    } catch {
      return plain(res, 400, "Bad request\n");
    }
    if (target.path !== "/" || !sameToken(target.query.get("t") ?? "", token)) return plain(res, 404, "Not found\n");
    const box = open ? joinBox(cfg, token) : opts.offline ? `<p class="lede">Offline mode is on (CREW_OFFLINE=1): sign-up is closed and nothing can be sent.</p>` : "";
    const page = renderPage(catalog, log, new Date(), box);
    res
      .writeHead(200, { ...HEADERS, "Content-Security-Policy": open ? CSP_FORM : CSP_CLOSED, "Content-Type": "text/html; charset=utf-8" })
      .end(req.method === "HEAD" ? undefined : page);
  };
  // One bad request must never end the process: anything thrown becomes a 500, logged on this machine only.
  const fail = (res: ServerResponse, err: unknown) => {
    process.stderr.write(`dashboard: request failed: ${(err as Error)?.message ?? String(err)}\n`);
    try {
      plain(res, 500, "Server error\n");
    } catch {
      res.destroy();
    }
  };
  const handler = (req: IncomingMessage, res: ServerResponse) => {
    try {
      const p = handle(req, res);
      if (p) p.catch((err) => fail(res, err));
    } catch (err) {
      fail(res, err);
    }
  };
  const server = createServer(handler);
  // A malformed request line never reaches the handler; answer 400 and close that socket only.
  server.on("clientError", (_err, socket) => {
    if (socket.writable) socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
    else socket.destroy();
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(opts.port ?? 0, "127.0.0.1", () => {
      port = (server.address() as AddressInfo).port;
      resolve({
        server,
        port,
        token,
        url: `http://127.0.0.1:${port}/?t=${token}`,
        close: () => new Promise((r) => server.close(() => r())),
      });
    });
  });
}
