#!/usr/bin/env node
// npx bhaweshtibrewal-crew                       start the MCP server on stdio
// npx bhaweshtibrewal-crew --only a,b            the same, limited to those crew members
// npx bhaweshtibrewal-crew --pack founder        the same, limited to a starter pack
// npx bhaweshtibrewal-crew --read-only           the same, without the tools that install, write, remove or send
// npx bhaweshtibrewal-crew dashboard [--open]    show the local usage dashboard (prints a 127.0.0.1 link)
// npx bhaweshtibrewal-crew join                  opt in to news about new agents (asks first, sends only on "yes")
// stdout belongs to the MCP protocol, so every message from this file goes to stderr.
import { spawn } from "node:child_process";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { ArgsError, parseArgs } from "./args.js";
import { CatalogError, loadCatalog, parseOnly, restrictCatalog } from "./catalog.js";
import { startDashboard } from "./dashboard.js";
import { Fetcher } from "./fetcher.js";
import { isOffline, netFetch } from "./net.js";
import { findPack, loadPacks, packCatalog } from "./packs.js";
import { defaultDirs } from "./paths.js";
import { createServer, VERSION } from "./server.js";
import { runJoin } from "./signup.js";
import { UsageLog } from "./usage.js";

const HELP = `bhaweshtibrewal-crew ${VERSION}

Usage:
  bhaweshtibrewal-crew                    start the MCP server on stdio (what your agent runs)
  bhaweshtibrewal-crew --only <a>[,<b>]   offer only those crew members (tools, prompts, resources)
  bhaweshtibrewal-crew --pack founder     offer only the founder starter pack: seven members for one person with a product
  bhaweshtibrewal-crew --read-only        only read: no installing, no removing, no writing of the company card,
                                          no suggestions, no join and no tips (it beats both --allow options)
  bhaweshtibrewal-crew --allow-writes     let install_skill, remove_skill and company_card write in an AI tool that cannot
                                          ask you directly (off by default). Keep that tool's own permission prompt on
  bhaweshtibrewal-crew --allow-suggest    let suggest_improvement send after you approve the text in chat, for AI tools
                                          that cannot ask you directly (off by default)
  bhaweshtibrewal-crew dashboard          show your local usage at a 127.0.0.1 link
  bhaweshtibrewal-crew dashboard --open   the same, and open the link in your browser
  bhaweshtibrewal-crew join               get new AI agents first: asks for your email, shows what it sends, sends only on "yes"
  bhaweshtibrewal-crew --version
  bhaweshtibrewal-crew --help

Environment:
  CREW_ONLY=<a>[,<b>]   same as --only (the flag wins when both are set)
  CREW_PACK=founder     same as --pack founder (a flag wins over both variables)
  CREW_SUGGEST=on       same as --allow-suggest
  CREW_ALLOW_WRITES=1   same as --allow-writes
  CREW_READ_ONLY=1      same as --read-only
  CREW_OFFLINE=1        never use the network: agents come from the cache, join and suggestions send nothing
  CREW_HOME=<dir>       keep the cache, the usage log and the install records under <dir>
  CREW_NO_TIPS=1        never show the one-time sign-up tip
`;

/** What a person sees who runs the bare command. The server itself is for an AI tool, so say whose it is and how to connect it. */
function welcome(count: number): string {
  return `Bhawesh Tibrewal's AI Crew: ${count} free, open-source AI agents, each one the lead for its own job.
Made by Bhawesh Tibrewal. MCP server ${VERSION}.

This command is started by your AI tool, not by hand. Connect it once.

New here? This one is a fixed version that only reads, with seven agents for a founder:
  claude mcp add crew -- npx -y bhaweshtibrewal-crew@${VERSION} --read-only --pack founder

The whole crew, which can also install an agent after your yes:
  Claude Code      claude mcp add crew -- npx -y bhaweshtibrewal-crew
  Codex            codex mcp add crew -- npx -y bhaweshtibrewal-crew
  Other MCP apps   command: npx   arguments: -y bhaweshtibrewal-crew

Then ask your AI tool: "Which crew member should do this?"

ChatGPT, Gemini or Claude in a browser cannot run it. Paste this into the chat instead:
  Read https://bhaweshtibrewal.com/ai-agents/ and pick the right agent for my task.

All commands: npx bhaweshtibrewal-crew --help
`;
}

/** Opens a 127.0.0.1 link in the default browser. No shell: the URL is passed as one argument. */
function openBrowser(url: string): void {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/\?t=[0-9a-f]+$/.test(url)) return;
  const [cmd, args] =
    process.platform === "darwin" ? ["open", [url]] : process.platform === "win32" ? ["explorer.exe", [url]] : ["xdg-open", [url]];
  try {
    const child = spawn(cmd, args, { stdio: "ignore", detached: true, shell: false });
    child.on("error", () => process.stderr.write("Could not open a browser. Open the link above yourself.\n"));
    child.unref();
  } catch {
    process.stderr.write("Could not open a browser. Open the link above yourself.\n");
  }
}

async function main(argv: string[]): Promise<void> {
  const args = parseArgs(argv);
  if (args.help) {
    process.stderr.write(HELP);
    return;
  }
  if (args.version) {
    process.stderr.write(`${VERSION}\n`);
    return;
  }
  if (args.cmd && args.cmd !== "dashboard" && args.cmd !== "join") {
    process.stderr.write(`Unknown command "${args.cmd.slice(0, 40)}".\n\n${HELP}`);
    process.exitCode = 2;
    return;
  }
  if (args.cmd === "join") {
    process.exitCode = await runJoin({
      input: process.stdin,
      output: process.stderr,
      isTTY: Boolean(process.stdin.isTTY),
      fetch: netFetch(),
      offline: isOffline(),
      readOnly: args.readOnly,
    });
    return;
  }
  const dirs = defaultDirs();
  const full = loadCatalog();
  const only = parseOnly(args.only);
  const packs = loadPacks();
  const pack = args.pack === undefined ? undefined : findPack(packs, args.pack);
  const catalog = pack ? packCatalog(full, pack) : only ? restrictCatalog(full, only) : full;
  const usage = new UsageLog(dirs.data);
  if (args.cmd === "dashboard") {
    const d = await startDashboard(full, usage, { offline: isOffline(), readOnly: args.readOnly });
    process.stderr.write(`Your crew usage: ${d.url}\nOnly this machine can open it. Press Ctrl+C to stop.\n`);
    if (args.open) openBrowser(d.url);
    return;
  }
  if (process.stdin.isTTY) {
    // a person typed it: there is no AI tool on the other end, so explain and leave instead of waiting in silence
    process.stderr.write(welcome(full.skills.length));
    return;
  }
  const fetcher = new Fetcher({ cacheDir: dirs.cache, offline: isOffline() });
  const server = createServer({ catalog, fetcher, usage, packs, pack, crewSize: full.skills.length, full, dataDir: dirs.data, tipDir: dirs.data, allowSuggest: args.allowSuggest, allowWrites: args.allowWrites, readOnly: args.readOnly });
  await server.connect(new StdioServerTransport());
  // An AI tool speaks at once. If nothing comes, something ran the bare command without a terminal: say whose server this is.
  const introduce = (tail: string) => process.stderr.write(`${welcome(full.skills.length)}\n${tail}\n`);
  const quiet = setTimeout(() => introduce("Waiting for an AI tool to connect."), 2500);
  const alone = () => {
    clearTimeout(quiet);
    introduce("Nothing connected, so it stopped.");
  };
  process.stdin.once("data", () => {
    clearTimeout(quiet);
    process.stdin.off("end", alone);
  });
  process.stdin.once("end", alone);
}

main(process.argv.slice(2)).catch((err) => {
  const known = err instanceof ArgsError || err instanceof CatalogError;
  process.stderr.write(`bhaweshtibrewal-crew: ${(err as Error).message}\n${known ? "Run with --help for usage.\n" : ""}`);
  process.exit(known ? 2 : 1);
});
