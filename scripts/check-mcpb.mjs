// Starts the server from an unpacked Claude Desktop extension the way its manifest says and compares the tools it offers.
// Usage: npm ci && node scripts/check-mcpb.mjs <unpacked extension>
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const dir = resolve(process.argv[2]);
const m = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
const { command, args, env = {} } = m.server.mcp_config;
const client = new Client({ name: "check-mcpb", version: "0" });
await client.connect(
  new StdioClientTransport({
    command: command === "node" ? process.execPath : command,
    args: args.map((a) => a.replaceAll("${__dirname}", dir)),
    cwd: tmpdir(),
    env: { ...process.env, ...env, CREW_HOME: mkdtempSync(join(tmpdir(), "mcpb-")) },
  }),
);
const tools = (await client.listTools()).tools.map((t) => t.name).sort().join();
const list = await client.callTool({ name: "list_crew", arguments: {} });
const { version } = client.getServerVersion();
await client.close();
const wrong = [];
if (version !== m.version) wrong.push(`the server says ${version}, the manifest ${m.version}`);
if (tools !== m.tools.map((t) => t.name).sort().join()) wrong.push(`the server offers ${tools}`);
if (list.isError || !/^\d+ crew members/.test(list.content[0].text)) wrong.push("list_crew gave no list");
if (wrong.length) throw new Error(wrong.join("; "));
console.log(`extension ${m.version} starts and offers ${tools}`);
