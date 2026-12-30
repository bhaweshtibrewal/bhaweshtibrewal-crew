import { test } from "node:test";
import assert from "node:assert/strict";
import { request } from "node:http";
import { connect } from "node:net";
import { startDashboard, renderPage } from "../dist/dashboard.js";
import { UsageLog, summarize } from "../dist/usage.js";
import { catalogOf, fakeSkill, tempDir } from "./helpers.mjs";

function get(port, path, { host, method = "GET" } = {}) {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, path, method, headers: host ? { Host: host } : {} }, (res) => {
      let body = "";
      res.on("data", (c) => (body += c));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on("error", reject);
    req.end();
  });
}

test("dashboard binds only to 127.0.0.1 and needs the token", async () => {
  const { skill } = fakeSkill();
  const log = new UsageLog(tempDir("data"));
  log.record("get_skill", skill.name);
  const d = await startDashboard(catalogOf(skill), log);
  try {
    assert.equal(d.server.address().address, "127.0.0.1");
    assert.match(d.url, /^http:\/\/127\.0\.0\.1:\d+\/\?t=[0-9a-f]{64}$/);
    const ok = await get(d.port, `/?t=${d.token}`);
    assert.equal(ok.status, 200);
    assert.match(ok.body, /Demo Agent/);
    assert.equal(ok.headers["access-control-allow-origin"], undefined);
    assert.equal((await get(d.port, "/")).status, 404);
    assert.equal((await get(d.port, `/?t=${"0".repeat(64)}`)).status, 404);
    assert.equal((await get(d.port, `/?t=${d.token}`, { host: "evil.example:80" })).status, 421);
    assert.equal((await get(d.port, `/?t=${d.token}`, { method: "POST" })).status, 405);
  } finally {
    await d.close();
  }
});

test("usage summary counts today and the last 7 days per crew member", () => {
  const now = new Date(2026, 11, 30, 12, 0, 0);
  const at = (days) => new Date(now.getTime() - days * 86400000).toISOString();
  const s = summarize(
    [
      { ts: at(0), tool: "get_skill", skill: "a" },
      { ts: at(0), tool: "get_skill", skill: "b" },
      { ts: at(3), tool: "get_skill", skill: "a" },
      { ts: at(10), tool: "get_skill", skill: "a" },
      { ts: at(0), tool: "list_crew" },
    ],
    now,
  );
  assert.equal(s.today, 3);
  assert.equal(s.week, 4);
  assert.deepEqual(s.rows[0], { skill: "a", today: 1, week: 2 });
});

test("page escapes names", () => {
  const { skill } = fakeSkill();
  const log = new UsageLog(tempDir("data"));
  log.record("get_skill", "<script>x</script>");
  const html = renderPage(catalogOf(skill), log);
  assert.ok(!html.includes("<script>x"));
});

function raw(port, text) {
  return new Promise((resolve, reject) => {
    const sock = connect(port, "127.0.0.1", () => sock.write(text));
    let out = "";
    sock.on("data", (c) => (out += c));
    sock.on("end", () => resolve(out));
    sock.on("close", () => resolve(out));
    sock.on("error", reject);
    setTimeout(() => { sock.destroy(); resolve(out); }, 2000);
  });
}

test("malformed requests get 400 and never stop the dashboard", async () => {
  const { skill } = fakeSkill();
  const d = await startDashboard(catalogOf(skill), new UsageLog(tempDir("data")));
  try {
    const host = `127.0.0.1:${d.port}`;
    assert.match(await raw(d.port, "THIS IS NOT HTTP\r\n\r\n"), /^HTTP\/1\.1 400/);
    assert.match(await raw(d.port, `GET //[ HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`), /^HTTP\/1\.1 400/);
    assert.match(await raw(d.port, `GET http://${host}/?t=${d.token} HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`), /^HTTP\/1\.1 400/);
    assert.match(await raw(d.port, `GET /?t=%E0%A4%A HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`), /^HTTP\/1\.1 404/);
    assert.equal((await get(d.port, `/?t=${d.token}`)).status, 200);
  } finally {
    await d.close();
  }
});
