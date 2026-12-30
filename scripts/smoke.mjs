// End to end smoke against the live hub: start the built server over stdio with the SDK client, list the crew and
// read two skills (fetched from GitHub at the pinned commits and checked against the manifest). Needs the network.
// Run: npm run build && npm run smoke
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
const home = mkdtempSync(join(tmpdir(), "xsm-smoke-"));
const members = process.argv.slice(2).length ? process.argv.slice(2) : ["technical-writer-agent", "code-reviewer-agent"];

const transport = new StdioClientTransport({ command: process.execPath, args: [cli], env: { ...process.env, CREW_HOME: home } });
const client = new Client({ name: "smoke", version: "0" });
await client.connect(transport);
const text = (r) => r.content.map((c) => c.text).join("");

const list = await client.callTool({ name: "list_crew", arguments: {} });
console.log("list_crew:", text(list).split("\n")[0]);
const eng = await client.callTool({ name: "list_crew", arguments: { area: "engineering" } });
console.log("list_crew engineering:", text(eng).split("\n")[0]);
let failed = list.isError || eng.isError;
for (const name of members) {
  const r = await client.callTool({ name: "get_skill", arguments: { name } });
  const body = text(r);
  const heading = body.split("\n").find((l) => l.startsWith("# ")) ?? "(no heading)";
  console.log(`get_skill ${name}: ${r.isError ? "ERROR " + body : `${body.length} chars, verified, ${heading}`}`);
  failed ||= Boolean(r.isError);
}
await client.close();

// --only with one member: the server must offer that member alone.
const solo = members[0];
const t2 = new StdioClientTransport({ command: process.execPath, args: [cli, "--only", solo], env: { ...process.env, CREW_HOME: home } });
const c2 = new Client({ name: "smoke-only", version: "0" });
await c2.connect(t2);
const onlyList = await c2.callTool({ name: "list_crew", arguments: {} });
const prompts = (await c2.listPrompts()).prompts.map((p) => p.name);
const onlyGet = await c2.callTool({ name: "get_skill", arguments: { name: solo } });
const other = await c2.callTool({ name: "get_skill", arguments: { name: members[1] } });
console.log(`--only ${solo}: ${text(onlyList).split("\n")[0]}; prompts ${prompts.join(",")}; get_skill ${onlyGet.isError ? "ERROR" : "ok"}; other member ${other.isError ? "refused" : "SERVED"}`);
failed ||= Boolean(onlyList.isError || onlyGet.isError || !other.isError || prompts.length !== 1 || prompts[0] !== solo);
await c2.close();
console.log(failed ? "SMOKE FAILED" : "SMOKE OK");
process.exit(failed ? 1 : 0);
