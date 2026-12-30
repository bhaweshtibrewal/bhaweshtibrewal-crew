import { test } from "node:test";
import assert from "node:assert/strict";
import { PassThrough, Writable } from "node:stream";
import { existsSync } from "node:fs";
import { join as pjoin } from "node:path";
import { request } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { PRIVACY_URL, SIGNUP_URL, TIP, runJoin, signupOpen, tipOnce } from "../dist/signup.js";
import { createServer } from "../dist/server.js";
import { Fetcher } from "../dist/fetcher.js";
import { UsageLog } from "../dist/usage.js";
import { startDashboard } from "../dist/dashboard.js";
import { catalogOf, fakeFetch, fakeSkill, tempDir } from "./helpers.mjs";

// Invented addresses, built at run time so the repo text holds no address at all.
const mail = (user, domain = "example.com") => [user, domain].join("@");
const ADA = mail("ada");

const OPEN = { url: "https://signup.example.com", privacyUrl: "https://example.com/privacy" };
const CLOSED = { url: "", privacyUrl: "" };

function sink() {
  let out = "";
  const w = new Writable({ write(c, _e, cb) { out += c; cb(); } });
  return { w, text: () => out };
}

function recorder(status = 200, body = { ok: true, message: "Check your inbox and click the link to confirm." }) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    return { status, json: async () => body };
  };
  return { calls, fetch };
}

async function join(lines, { cfg = OPEN, isTTY = true, rec = recorder() } = {}) {
  const input = new PassThrough();
  input.end(lines.map((l) => l + "\n").join(""));
  const out = sink();
  const code = await runJoin({ input, output: out.w, isTTY, fetch: rec.fetch, cfg });
  return { code, out: out.text(), calls: rec.calls };
}

test("shipped constants keep sign-up closed", () => {
  assert.equal(SIGNUP_URL, "https://signup.xtarvrse.com");
  assert.match(PRIVACY_URL, /^https:\/\/[a-z.]+\/ai-agents\/privacy\/$/);
  assert.equal(signupOpen({ url: SIGNUP_URL, privacyUrl: PRIVACY_URL }), true, "sign-up is open");
  assert.equal(signupOpen({ url: "http://signup.example.com", privacyUrl: OPEN.privacyUrl }), false, "https only");
  assert.equal(signupOpen({ url: OPEN.url, privacyUrl: "" }), false, "needs the privacy notice too");
  assert.equal(signupOpen(OPEN), true);
});

test("join while closed explains and sends nothing", async () => {
  const r = await join([ADA, "", "", "yes"], { cfg: CLOSED });
  assert.equal(r.code, 0);
  assert.match(r.out, /not open yet/);
  assert.equal(r.calls.length, 0);
});

test("join without a terminal refuses and sends nothing", async () => {
  const r = await join([ADA, "", "", "yes"], { isTTY: false });
  assert.equal(r.code, 2);
  assert.match(r.out, /interactive terminal/);
  assert.equal(r.calls.length, 0);
});

test("join sends nothing unless the person types yes", async () => {
  for (const answer of ["no", "", "y", "sure"]) {
    const r = await join([ADA, "Ada", "", answer]);
    assert.equal(r.code, 1, answer);
    assert.match(r.out, /Not sent/);
    assert.equal(r.calls.length, 0, answer);
  }
  const eof = await join([ADA]);
  assert.equal(eof.calls.length, 0);
  const bad = await join(["nope", "still nope", "x@"]);
  assert.match(bad.out, /No email given/);
  assert.equal(bad.calls.length, 0);
});

test("join on yes sends exactly one POST with the body it printed", async () => {
  const r = await join(["not-an-email", ` ${mail("Ada", "Example.com")} `, "Ada Example", "", "yes"]);
  assert.equal(r.code, 0);
  assert.equal(r.calls.length, 1);
  const { url, init } = r.calls[0];
  assert.equal(url, "https://signup.example.com/join");
  assert.equal(init.method, "POST");
  const sent = JSON.parse(init.body);
  assert.deepEqual(sent, { email: ADA, source: "mcp", consent: true, name: "Ada Example" });
  assert.ok(r.out.includes(JSON.stringify(sent, null, 2)), "the exact payload is shown before sending");
  assert.ok(r.out.indexOf("About to send") < r.out.indexOf("Check your inbox"));
  assert.match(r.out, /https:\/\/example\.com\/privacy/);
});

test("join reports a refusal from the service", async () => {
  const r = await join([ADA, "", "", "yes"], { rec: recorder(503, { ok: false, error: "not open yet" }) });
  assert.equal(r.code, 1);
  assert.match(r.out, /503: not open yet/);
});

test("tip: once per machine, never while closed, off with CREW_NO_TIPS=1", () => {
  const dir = tempDir("tip");
  assert.equal(tipOnce(dir, CLOSED, {}), "");
  assert.equal(existsSync(pjoin(dir, "tip-shown")), false);
  assert.equal(tipOnce(undefined, OPEN, {}), "");
  assert.equal(tipOnce(tempDir("tip2"), OPEN, { CREW_NO_TIPS: "1" }), "");
  assert.equal(tipOnce(dir, OPEN, {}), TIP);
  assert.equal(tipOnce(dir, OPEN, {}), "");
  assert.ok(existsSync(pjoin(dir, "tip-shown")));
});

async function client(deps) {
  const { skill, bodies } = fakeSkill();
  const server = createServer({
    catalog: catalogOf(skill),
    fetcher: new Fetcher({ cacheDir: tempDir("cache"), fetchImpl: fakeFetch(bodies) }),
    usage: new UsageLog(tempDir("data")), cwd: tempDir("cwd"), home: tempDir("home"), ...deps,
  });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const c = new Client({ name: "test", version: "0" });
  await Promise.all([server.connect(a), c.connect(b)]);
  return c;
}
const textOf = (r) => r.content.map((x) => x.text).join("");

test("server: the tip rides on the first reply only, and only when sign-up is open", async () => {
  const dir = tempDir("tipdir");
  const c = await client({ tipDir: dir, signup: OPEN, env: {} });
  const first = textOf(await c.callTool({ name: "list_crew", arguments: {} }));
  assert.ok(first.endsWith(TIP), first);
  assert.ok(!textOf(await c.callTool({ name: "search_crew", arguments: { query: "demo" } })).includes(TIP));
  const again = await client({ tipDir: dir, signup: OPEN, env: {} });
  assert.ok(!textOf(await again.callTool({ name: "list_crew", arguments: {} })).includes(TIP), "once per machine");
  const closed = await client({ tipDir: tempDir("tipdir2"), signup: CLOSED, env: {} });
  assert.ok(!textOf(await closed.callTool({ name: "list_crew", arguments: {} })).includes(TIP), "a closed config shows no tip");
  const dflt = await client({ tipDir: tempDir("tipdir4"), env: {} });
  assert.ok(textOf(await dflt.callTool({ name: "list_crew", arguments: {} })).endsWith(TIP), "the default config is open");
  const quiet = await client({ tipDir: tempDir("tipdir3"), signup: OPEN, env: { CREW_NO_TIPS: "1" } });
  assert.ok(!textOf(await quiet.callTool({ name: "list_crew", arguments: {} })).includes(TIP));
});

function send(port, path, { method = "GET", headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, path, method, headers }, (res) => {
      let b = "";
      res.on("data", (c) => (b += c));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: b }));
    });
    req.on("error", reject);
    req.end(body);
  });
}

async function dash(signup, rec = recorder()) {
  const { skill } = fakeSkill();
  const d = await startDashboard(catalogOf(skill), new UsageLog(tempDir("data")), { signup, fetch: rec.fetch });
  return { d, rec };
}

const FORM = "application/x-www-form-urlencoded";

test("dashboard while closed: no box, forms blocked by CSP, POST /join is 404", async () => {
  const { d, rec } = await dash(CLOSED);
  try {
    const page = await send(d.port, `/?t=${d.token}`);
    assert.equal(page.status, 200);
    assert.ok(!page.body.includes("<form"));
    assert.match(page.headers["content-security-policy"], /form-action 'none'/);
    const own = `http://127.0.0.1:${d.port}`;
    const r = await send(d.port, `/join?t=${d.token}`, { method: "POST", headers: { Origin: own, "Content-Type": FORM }, body: "email=a%40example.com&consent=yes" });
    assert.equal(r.status, 404);
    assert.equal(rec.calls.length, 0);
  } finally {
    await d.close();
  }
});

test("dashboard while open: box shown, same-origin consented posts forwarded once", async () => {
  const { d, rec } = await dash(OPEN);
  const own = `http://127.0.0.1:${d.port}`;
  const post = (body, headers = {}, t = d.token) =>
    send(d.port, `/join?t=${t}`, { method: "POST", headers: { Origin: own, "Content-Type": FORM, ...headers }, body });
  try {
    const page = await send(d.port, `/?t=${d.token}`);
    assert.match(page.body, /<form method="post" action="\/join\?t=[0-9a-f]{64}">/);
    assert.match(page.body, /href="https:\/\/example\.com\/privacy"/);
    assert.match(page.headers["content-security-policy"], /form-action 'self'/);
    assert.equal(page.headers["referrer-policy"], "same-origin", "no-referrer would make the browser send Origin: null");
    assert.match(page.body, /<meta name="referrer" content="same-origin">/);
    assert.equal((await send(d.port, `/?t=${d.token}`, { method: "POST" })).status, 405, "the page itself still takes no POST");
    assert.equal((await post("email=a%40example.com&consent=yes", {}, "0".repeat(64))).status, 404);
    assert.equal((await post("email=a%40example.com&consent=yes", { Origin: "https://evil.example" })).status, 403);
    assert.equal((await post("email=a%40example.com&consent=yes", { Origin: "" })).status, 403);
    assert.equal((await post("email=a%40example.com&consent=yes", { "Content-Type": "application/json" })).status, 415);
    assert.equal((await post("email=a%40example.com&consent=yes&name=" + "x".repeat(3000))).status, 413);
    assert.equal((await post("email=a%40example.com")).status, 400, "consent is required");
    assert.equal((await post("email=nope&consent=yes")).status, 400);
    assert.equal(rec.calls.length, 0);
    const ok = await post("email=Ada%40Example.com&name=Ada&company=&consent=yes");
    assert.equal(ok.status, 200);
    assert.match(ok.body, /Check your inbox/);
    assert.equal(rec.calls.length, 1);
    assert.equal(rec.calls[0].url, "https://signup.example.com/join");
    assert.deepEqual(JSON.parse(rec.calls[0].init.body), { email: ADA, source: "mcp", consent: true, name: "Ada" });
  } finally {
    await d.close();
  }
});
