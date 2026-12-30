// What leaves the machine: the table people read, the list in the code and the code itself say the same, and offline is offline.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { PassThrough } from "node:stream";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { startDashboard } from "../dist/dashboard.js";
import { Fetcher, rawUrl } from "../dist/fetcher.js";
import { isOffline, netFetch, OFFLINE, OUTBOUND } from "../dist/net.js";
import { createServer } from "../dist/server.js";
import { runJoin, TIP } from "../dist/signup.js";
import { SUGGEST_URL } from "../dist/suggest.js";
import { UsageLog } from "../dist/usage.js";
import { catalogOf, fakeSkill, tempDir } from "./helpers.mjs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const table = (p) => [...read(p).matchAll(/^\| `(https:\/\/[^`]+)` \| (.+) \| (.+) \|$/gm)].map((m) => m.slice(1, 4));
const NPM = "https://registry.npmjs.org/";
const sources = readdirSync(new URL("../src", import.meta.url)).map((f) => [f, read(`src/${f}`)]);

test("README and SECURITY carry the same table, and it is exactly what the code can reach, plus npm for npx", () => {
  const rows = table("SECURITY.md");
  assert.deepEqual(rows.map((r) => r[0]).sort(), [NPM, ...OUTBOUND].sort());
  assert.deepEqual(table("README.md"), rows);
});

test("every address in the code is in that table or among the links that are only shown", () => {
  const shown = [.../^Links it only shows you and never opens: (.*)$/m.exec(read("SECURITY.md"))[1].matchAll(/`(https:\/\/[^`]+)`/g)].map((m) => new URL(m[1]).host);
  const known = new Set([...table("SECURITY.md").map((r) => new URL(r[0]).host), ...shown]);
  let seen = 0;
  for (const [file, code] of sources) {
    for (const [, host] of code.matchAll(/\b(?:https?|wss?):\/\/([^\s/"'`<>)\\]+)/g)) {
      if (/^(127\.0\.0\.1|localhost)\b/.test(host)) continue;
      seen++;
      assert.ok(known.has(host), `${file} holds ${host}, which SECURITY.md does not name`);
    }
  }
  assert.ok(seen > 5);
});

test("only net.ts opens a connection", () => {
  for (const [file, code] of sources) {
    if (file !== "net.ts") assert.doesNotMatch(code, /(?<![\w.])fetch\(|globalThis|XMLHttpRequest|WebSocket|EventSource|sendBeacon/, file);
    const modules = [...code.matchAll(/^import (?!type )[^;]*?from "(?:node:)?(https?|http2|net|tls|dgram|dns|dns\/promises|undici|axios)";/gm)].map((m) => m[0]);
    assert.deepEqual(modules, file === "dashboard.ts" ? ['import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";'] : [], file);
    assert.doesNotMatch(code, /\bimport\(|\brequire\(/, file);
  }
});

/** Runs fn with the global fetch replaced by a recorder. */
async function recorded(fn) {
  const real = globalThis.fetch, calls = [];
  globalThis.fetch = async (url, init) => (calls.push([url, init]), { ok: false, status: 404, json: async () => ({}), arrayBuffer: async () => new ArrayBuffer(0) });
  try {
    await fn(calls);
  } finally {
    globalThis.fetch = real;
  }
}

test("an address outside the table is refused, a redirect is never followed", () =>
  recorded(async (calls) => {
    const go = netFetch({});
    for (const url of ["https://example.com/", "https://raw.githubusercontent.com.evil.test/x", "http://raw.githubusercontent.com/x", `${SUGGEST_URL}/more`, `${SUGGEST_URL}?x=1`]) await assert.rejects(go(url), /refused/, url);
    assert.equal(calls.length, 0);
    await go(SUGGEST_URL, { method: "POST" });
    await go(rawUrl(fakeSkill().skill, fakeSkill().skill.files[0]));
    assert.deepEqual(calls.map((c) => c[1].redirect), ["error", "error"]);
  }));

test("CREW_OFFLINE stops every call: files, join, the dashboard box and suggestions, each with a clear message", () =>
  recorded(async (calls) => {
    const env = { CREW_OFFLINE: "1", CREW_SUGGEST: "on" }, { skill } = fakeSkill();
    assert.ok(isOffline(env) && isOffline({ CREW_OFFLINE: "true" }) && !isOffline({}) && !isOffline({ CREW_OFFLINE: "0" }));
    for (const url of OUTBOUND) await assert.rejects(netFetch(env)(url), /Offline mode is on/);
    await assert.rejects(new Fetcher({ cacheDir: tempDir("cache"), offline: true }).getAll(skill), /offline mode is on \(CREW_OFFLINE=1\)/);

    const output = new PassThrough(), input = new PassThrough();
    input.end("a@example.com\n\n\nyes\n");
    assert.equal(await runJoin({ input, output, isTTY: true, fetch: netFetch({}), offline: true }), 1);
    assert.equal(String(output.read()), `${OFFLINE}\n`, "it does not even ask for the email");

    const d = await startDashboard(catalogOf(skill), new UsageLog(tempDir("data")), { offline: true, fetch: netFetch({}) });
    const real = await import("node:http");
    const ask = (method, path, body) => new Promise((done, fail) => {
      const headers = { origin: `http://127.0.0.1:${d.port}`, "content-type": "application/x-www-form-urlencoded" };
      const r = real.request({ host: "127.0.0.1", port: d.port, method, path, headers }, (res) => {
        let text = "";
        res.on("data", (c) => (text += c)).on("end", () => done({ status: res.statusCode, text }));
      });
      r.on("error", fail).end(body);
    });
    const page = await ask("GET", `/?t=${d.token}`);
    assert.ok(page.text.includes("Offline mode is on (CREW_OFFLINE=1)") && !page.text.includes("<form"));
    const post = await ask("POST", `/join?t=${d.token}`, "email=a@example.com&consent=yes");
    assert.deepEqual([post.status, post.text.includes("Nothing was sent")], [503, true]);
    await d.close();

    const server = createServer({ catalog: catalogOf(skill), fetcher: new Fetcher({ cacheDir: tempDir("cache"), offline: true }), usage: new UsageLog(tempDir("data")), env, tipDir: tempDir("tip"), allowSuggest: true, cwd: tempDir("cwd") });
    const client = new Client({ name: "t", version: "1" });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(a), client.connect(b)]);
    for (const confirm of [undefined, true]) {
      const r = await client.callTool({ name: "suggest_improvement", arguments: { agent: skill.name, text: "Ask for the deadline before you start.", confirm } });
      assert.deepEqual([r.isError, r.content[0].text], [true, OFFLINE]);
    }
    assert.ok(!(await client.callTool({ name: "list_crew", arguments: {} })).content[0].text.includes(TIP), "no tip about join while join cannot work");
    await client.close();
    assert.equal(calls.length, 0);
  }));
