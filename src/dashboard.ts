// A tiny local dashboard: bound to 127.0.0.1 on a random port, one page, a random token in the URL, no CORS.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import type { AddressInfo } from "node:net";
import type { Catalog } from "./catalog.js";
import { summarize, type UsageLog } from "./usage.js";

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

export function renderPage(catalog: Catalog, log: UsageLog, now: Date = new Date()): string {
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
<meta name="referrer" content="no-referrer"><title>Xtarvrse crew usage</title><style>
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
</style></head><body><main>
<h1>Your crew usage</h1><p class="lede">Calls this server answered on this machine. The log stays here and is never sent anywhere.</p>
<div class="cards"><div class="card"><b>${sum.today}</b><span>calls today</span></div>
<div class="card"><b>${sum.week}</b><span>calls in the last 7 days</span></div>
<div class="card"><b>${catalog.skills.length}</b><span>skills in the catalogue</span></div></div>
${rows ? `<table><thead><tr><th>Crew member</th><th class="n">Today</th><th class="n">7 days</th><th></th></tr></thead><tbody>${rows}</tbody></table>` : `<p class="empty">No calls yet. Ask your agent to list or search the crew.</p>`}
${tools ? `<h2 style="font-size:16px;margin-top:28px">By tool, last 7 days</h2><ul>${tools}</ul>` : ""}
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

const HEADERS = {
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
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

export function startDashboard(catalog: Catalog, log: UsageLog, opts: { port?: number } = {}): Promise<Dashboard> {
  const token = randomBytes(32).toString("hex");
  let port = 0;
  const handle = (req: IncomingMessage, res: ServerResponse) => {
    const host = req.headers.host ?? "";
    if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return plain(res, 421, "Wrong host\n");
    if (req.method !== "GET" && req.method !== "HEAD") return plain(res, 405, "Method not allowed\n", { Allow: "GET, HEAD" });
    let target: { path: string; query: URLSearchParams };
    try {
      target = parseTarget(req.url);
    } catch {
      return plain(res, 400, "Bad request\n");
    }
    if (target.path !== "/" || !sameToken(target.query.get("t") ?? "", token)) return plain(res, 404, "Not found\n");
    const page = renderPage(catalog, log);
    res.writeHead(200, { ...HEADERS, "Content-Type": "text/html; charset=utf-8" }).end(req.method === "HEAD" ? undefined : page);
  };
  // One bad request must never end the process: anything thrown becomes a 500, logged on this machine only.
  const handler = (req: IncomingMessage, res: ServerResponse) => {
    try {
      handle(req, res);
    } catch (err) {
      process.stderr.write(`dashboard: request failed: ${(err as Error)?.message ?? String(err)}\n`);
      try {
        plain(res, 500, "Server error\n");
      } catch {
        res.destroy();
      }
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
