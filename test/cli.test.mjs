import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const CLI = new URL("../dist/cli.js", import.meta.url).pathname;
const start = () => spawn(process.execPath, [CLI], { env: { ...process.env, CREW_HOME: mkdtempSync(join(tmpdir(), "crew-")) } });
const collect = (stream) => {
  const got = { text: "" };
  stream.on("data", (d) => (got.text += d));
  return got;
};

test("run with nothing connected, it says whose crew it is on stderr and keeps stdout clean", async () => {
  const p = start();
  const out = collect(p.stdout), err = collect(p.stderr);
  p.stdin.end();
  await new Promise((r) => p.on("close", r));
  assert.match(err.text, /^Bhawesh Tibrewal's AI Crew: \d+ free, open-source AI agents/);
  assert.match(err.text, /claude mcp add crew -- npx -y bhaweshtibrewal-crew/);
  const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(/claude mcp add .*/.exec(err.text)[0], `claude mcp add crew -- npx -y bhaweshtibrewal-crew@${version} --read-only --pack founder`, "the first command shown is the careful one");
  assert.match(err.text, /https:\/\/bhaweshtibrewal\.com\/ai-agents\//);
  assert.equal(out.text, "");
});

test("an AI tool that speaks gets the maker's name and no welcome text", async () => {
  const p = start();
  const out = collect(p.stdout), err = collect(p.stderr);
  p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } }) + "\n");
  await new Promise((r) => setTimeout(r, 3200));
  p.kill();
  const info = JSON.parse(out.text.split("\n")[0]).result;
  assert.equal(info.serverInfo.title, "Bhawesh Tibrewal's AI Crew");
  assert.match(info.instructions, /made by Bhawesh Tibrewal/);
  assert.equal(err.text, "");
});
