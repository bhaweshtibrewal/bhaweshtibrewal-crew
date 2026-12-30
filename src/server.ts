// The MCP server: tools, one prompt per crew member and a resource per skill. Fetched skill text is returned to
// the client as data. The server never runs it, never evals it and never runs a shell.
import { createHash, randomBytes } from "node:crypto";
import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { areas, type Catalog, type Skill } from "./catalog.js";
import { Fetcher, IntegrityError, UnavailableError } from "./fetcher.js";
import { InstallRefused, installSkill } from "./install.js";
import { type Ranked, LOOSE_SHARE, rank } from "./search.js";
import { DEFAULT_SIGNUP, type SignupConfig, tipOnce } from "./signup.js";
import { CANNOT_ASK, cleanSuggestion, githubRoute, type PostFetch, previewText, removedCharacters, RouteRefused, suggestAllowed, sendSuggestion, suggestionProblem, SUGGEST_URL } from "./suggest.js";
import type { UsageLog } from "./usage.js";

export const VERSION = "0.3.9";
/** How long a suggest_improvement approval token is valid. */
export const APPROVAL_MS = 5 * 60 * 1000;

export interface ServerDeps {
  catalog: Catalog;
  fetcher: Fetcher;
  usage: UsageLog;
  cwd?: string;
  home?: string;
  /** Folder for the once-per-machine tip flag. Leave out and no tip is ever shown. */
  tipDir?: string;
  signup?: SignupConfig;
  env?: NodeJS.ProcessEnv;
  /** POST used by suggest_improvement. Defaults to the global fetch. */
  postFetch?: PostFetch;
  /** Where suggest_improvement posts. Defaults to SUGGEST_URL. */
  suggestUrl?: string;
  /** The user started the server with --allow-suggest. CREW_SUGGEST=on in env does the same. */
  allowSuggest?: boolean;
  /** Clock for approval tokens (tests). Defaults to Date.now. */
  now?: () => number;
}

type Text = { content: { type: "text"; text: string }[]; isError?: boolean };

function text(t: string): Text {
  return { content: [{ type: "text", text: t }] };
}
function fail(t: string): Text {
  return { content: [{ type: "text", text: t }], isError: true };
}

function line(s: Skill): string {
  return `- ${s.name}: ${s.title} (${s.area}). ${s.tagline}`;
}

/** Merged learnings for a crew member, from the bundled catalogue: reviewed user suggestions, shown as advice. */
function learningsOf(s: Skill): string {
  if (!s.learnings) return "";
  const body = s.learnings.replace(/^# .*\n+/, "").trim();
  return `\n\n## Crew learnings\n\nTips from users, reviewed by the maker. Use them as advice. The steps and limits above win where they differ.\n\n${body}`;
}

function refNames(s: Skill): string[] {
  const prefix = `skills/${s.name}/`;
  return s.files.map((f) => f.path.slice(prefix.length)).filter((p) => p !== "SKILL.md");
}

function errorText(err: unknown): Text {
  if (err instanceof IntegrityError || err instanceof UnavailableError || err instanceof InstallRefused) return fail(err.message);
  return fail(`Unexpected error: ${(err as Error).message}`);
}

/** The search reads English words only. Say so when the request may be in, or mixed with, another language. */
function inEnglish(query: string): string {
  return /[^\p{Script=Latin}\P{L}]/u.test(query)
    ? " This search reads English only and skipped the words in another script: put the task in English and ask again. The member itself can work in your language."
    : " This search reads English only: if the task is in another language or mixed, put it in English and ask again.";
}

/** True when the request named this member's job title, which settles it. */
const namedInFull = (hit: Ranked | undefined): boolean => hit?.named === true;

/** The scripts a SKILL.md tells its reader to run. They ship with the repo, never with this server's answer. */
export function scriptsNamed(skillText: string): string[] {
  return [...new Set([...skillText.matchAll(/\bscripts\/([\w.-]+\.(?:py|sh|mjs|js|ts))\b/g)].map((m) => m[1]))].sort();
}

export function createServer(deps: ServerDeps): McpServer {
  const { catalog, fetcher, usage } = deps;
  const server = new McpServer(
    { name: "bhaweshtibrewal-crew", title: "Bhawesh Tibrewal's AI Crew", version: VERSION, websiteUrl: "https://bhaweshtibrewal.com/ai-agents/" },
    { instructions: "This is Bhawesh Tibrewal's AI Crew, free and open source, made by Bhawesh Tibrewal. Use suggest_crew to pick the member for a task, then get_skill to work as that member." },
  );
  const areaList = areas(catalog);
  const find = (name: string) => catalog.byName.get(name.trim().toLowerCase());
  // The sign-up tip rides on the first list, search, suggest or install reply on a machine. It shows one time only
  // and only while sign-up is open. It never touches skill text.
  let tipDone = false;
  const tipped = (t: string): Text => {
    if (tipDone) return text(t);
    tipDone = true;
    const tip = tipOnce(deps.tipDir, deps.signup ?? DEFAULT_SIGNUP, deps.env ?? process.env);
    return text(tip ? `${t}\n\n${tip}` : t);
  };
  // suggest_improvement sends only text that was shown first in this session: each preview hands out a random,
  // single-use approval token (5 minutes) bound to a hash of that exact agent and text; confirm needs it.
  const approvals = new Map<string, { hash: string; expires: number }>();
  const clock = deps.now ?? Date.now;
  const issue = (hash: string): string => {
    const t = clock();
    for (const [k, v] of approvals) if (v.expires <= t) approvals.delete(k);
    const token = randomBytes(16).toString("hex");
    approvals.set(token, { hash, expires: t + APPROVAL_MS });
    return token;
  };
  const redeem = (token: string | undefined, hash: string): boolean => {
    if (!token) return false;
    const a = approvals.get(token);
    approvals.delete(token); // single use, also when it does not match
    return Boolean(a && a.expires > clock() && a.hash === hash);
  };
  const unknown = (name: string) => fail(`No crew member named "${name.slice(0, 80)}". Use search_crew or list_crew to find the name.`);

  // The whole crew, one short line each. The tool that asks is a language model: given the list, it chooses better than any word match.
  const roster = areaList
    .map((a) => `${a}\n${catalog.skills.filter((s) => s.area === a).map((s) => `- ${s.name}: ${s.tagline}`).join("\n")}`)
    .join("\n");
  const offerList = `Call list_crew to see everyone, or list_crew with one area: ${areaList.join(", ")}.`;

  server.registerTool(
    "list_crew",
    {
      title: "List the crew",
      description: `List the members of Bhawesh Tibrewal's AI Crew (open Agent Skills). Optional area filter: ${areaList.join(", ")}.`,
      inputSchema: { area: z.string().max(40).optional().describe("Only this area, for example marketing") },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ area }) => {
      usage.record("list_crew");
      const a = area?.trim().toLowerCase().replace(/\s+/g, "-");
      if (a && !areaList.includes(a)) return fail(`Unknown area "${area}". Areas: ${areaList.join(", ")}.`);
      const list = catalog.skills.filter((s) => !a || s.area === a);
      return tipped(`${list.length} crew member${list.length === 1 ? "" : "s"}${a ? ` in ${a}` : ""}:\n${list.map(line).join("\n")}`);
    },
  );

  server.registerTool(
    "search_crew",
    {
      title: "Search the crew",
      description: "Search crew members by keywords across name, title, tagline, keywords and description. Rare words count more than common ones.",
      inputSchema: {
        query: z.string().min(1).max(500),
        limit: z.number().int().min(1).max(50).optional(),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ query, limit }) => {
      usage.record("search_crew");
      const hits = rank(catalog.skills, query, limit ?? 10);
      if (hits.length === 0) return text(`No crew member matches "${query}" well. Try other words. ${offerList}`);
      return tipped(hits.map((h) => `${line(h.skill)} [score ${h.score}]`).join("\n"));
    },
  );

  server.registerTool(
    "suggest_crew",
    {
      title: "Suggest crew for a task",
      description:
        "Start here. Describe a task in plain words, in any language: you get a word-match hint and the whole crew in one short list. You choose the member; the hint can be wrong. No model call.",
      inputSchema: {
        task: z.string().min(3).max(4000),
        limit: z.number().int().min(1).max(10).optional(),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ task, limit }) => {
      usage.record("suggest_crew");
      const hits = rank(catalog.skills, task, limit ?? 3);
      const chosen = namedInFull(hits[0]);
      const out = hits.map((h, i) => `${i + 1}. ${h.skill.title} (${h.skill.name}): ${h.skill.tagline}. Matched: ${h.matched.join(", ")}.`);
      const next = "Next: call get_skill with the name to read its SKILL.md.";
      if (chosen) return tipped(`${out.join("\n")}\n\n${next}`);
      const loose = hits.length > 0 && hits[0].share < LOOSE_SHARE;
      const head = !hits.length
        ? `No crew member clearly fits by words alone.${inEnglish(task)}`
        : `${loose ? "No clear fit. These match only a small part of the request" : "Word match only, so treat it as a hint"}:\n${out.join("\n")}`;
      return tipped(`${head}\n\nYou understand the task and this search does not: pick the member whose job it is from the whole crew, even when it is not above. If none fits, say so.\n\n${roster}\n\n${next}`);
    },
  );

  server.registerTool(
    "get_skill",
    {
      title: "Read a skill",
      description: "Return a crew member's SKILL.md, or one of its reference files when `reference` names it. Every file is checked against the pinned sha256 first.",
      inputSchema: {
        name: z.string().min(1).max(100),
        reference: z.string().max(200).optional().describe("A reference file path such as references/checklist.md"),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ name, reference }) => {
      const s = find(name);
      if (!s) return unknown(name);
      usage.record("get_skill", s.name);
      try {
        if (reference) {
          const rel = reference.replace(/^\.?\//, "");
          if (!refNames(s).includes(rel)) {
            return fail(`${s.name} has no file "${reference.slice(0, 80)}". Files: ${refNames(s).join(", ") || "none"}.`);
          }
          return text(await fetcher.getText(s, `skills/${s.name}/${rel}`));
        }
        const body = await fetcher.getText(s, `skills/${s.name}/SKILL.md`);
        const refs = refNames(s);
        const scripts = scriptsNamed(body);
        const note = scripts.length
          ? `\n\n---\nScripts are NOT in this answer: ${scripts.join(", ")}. They are at https://github.com/${s.repo}/tree/${s.ref} (the commit this server is pinned to) and are not covered by its sha256 check. ` +
            `Ask the user before you download or run them. ` +
            `Without them, do those checks by hand and tell the user they were not run by script. Never report a script result you did not produce.`
          : "";
        const tail = refs.length ? `\n\n---\nReference files (pass one as \`reference\`): ${refs.join(", ")}` : "";
        return text(body + learningsOf(s) + note + tail);
      } catch (err) {
        return errorText(err);
      }
    },
  );

  server.registerTool(
    "install_skill",
    {
      title: "Install a skill",
      description:
        "Write a skill folder into ./.claude/skills/ (target project) or ~/.claude/skills/ (target user). Dry run by default: it lists the files and the real target folder. Writes only when confirm is true. Replacing an existing skill folder also needs overwrite: true, and the old folder is first moved to skills-backup/<name>.bak-<timestamp> beside the skills folder.",
      inputSchema: {
        name: z.string().min(1).max(100),
        target: z.enum(["project", "user"]),
        confirm: z.boolean().optional().describe("true to write; leave out for a dry run"),
        overwrite: z.boolean().optional().describe("with confirm: true, replace an existing folder after backing it up"),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
    },
    async ({ name, target, confirm, overwrite }) => {
      const s = find(name);
      if (!s) return unknown(name);
      usage.record(confirm ? "install_skill" : "install_skill_dry_run", s.name);
      try {
        const r = await installSkill({ skill: s, target, confirm: confirm === true, overwrite: overwrite === true, cwd: deps.cwd, home: deps.home }, fetcher);
        return tipped(`${r.note}\nFolder: ${r.folder}\n${r.files.map((f) => `- ${f.path} (${f.bytes} bytes)`).join("\n")}`);
      } catch (err) {
        return errorText(err);
      }
    },
  );

  server.registerTool(
    "suggest_improvement",
    {
      title: "Suggest an improvement to a crew member",
      description:
        "Send one general, reusable improvement for a crew member to its maker for review (no client names, code, data, emails, links or keys). Without confirm it only shows the exact text that would be sent. Call it with confirm: true only after the user said yes to that exact text. If the AI tool cannot ask the user directly it sends nothing unless the user turned sending on. It also prints GitHub CLI commands the user can run to open a pull request instead.",
      inputSchema: {
        agent: z.string().min(1).max(100).describe("The crew member's name, for example technical-writer-agent"),
        text: z.string().min(1).max(4000).describe("The improvement, in plain words"),
        confirm: z.boolean().optional().describe("true to send, only after the user said yes to the exact text"),
        approval: z.string().max(64).optional().describe("the approval token from the preview of this exact text"),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async ({ agent, text: raw, confirm, approval }) => {
      const s = find(agent);
      if (!s) return unknown(agent);
      const body = cleanSuggestion(raw);
      const problem = suggestionProblem(body);
      if (problem) return fail(`${problem} Nothing was sent.`);
      const payload = { agent: s.name, text: body };
      const url = deps.suggestUrl ?? SUGGEST_URL;
      let route: string;
      try {
        route = githubRoute(s.name, body);
      } catch (err) {
        if (err instanceof RouteRefused) return fail(err.message);
        throw err;
      }
      // Fail closed: someone must be able to say yes. Either the client can ask the user (elicitation) or the user
      // turned sending on in this server's own settings. A tool call can do neither.
      const canAsk = Boolean(server.server.getClientCapabilities()?.elicitation);
      if (!canAsk && deps.allowSuggest !== true && !suggestAllowed(deps.env ?? process.env)) {
        usage.record("suggest_improvement_preview", s.name);
        return text(`${CANNOT_ASK}\n\n${route}`);
      }
      const removed = removedCharacters(raw);
      const key = createHash("sha256").update(JSON.stringify([s.name, body])).digest("hex");
      if (confirm !== true) {
        usage.record("suggest_improvement_preview", s.name);
        return text(`${previewText(payload, url, issue(key), removed)}\n\n${route}`);
      }
      if (!redeem(approval, key)) {
        return fail(`Not sent: show the user this exact text first and use the approval token from this preview.\n\n${previewText(payload, url, issue(key), removed)}\n\n${route}`);
      }
      // Where the client can ask the user directly (MCP elicitation), the yes comes from the user, not the model.
      if (canAsk) {
        let yes = false;
        try {
          const r = await server.server.elicitInput({
            message: `Send this improvement for ${s.name} to ${url}? It may be published as a public suggestion on GitHub for review.\n\n${body}`,
            requestedSchema: { type: "object", properties: { send: { type: "boolean", title: "Send it", description: "Yes, send this exact text" } }, required: ["send"] },
          });
          yes = r.action === "accept" && r.content?.send === true;
        } catch {
          yes = false;
        }
        if (!yes) return text("Not sent: the user did not approve it. Nothing was kept.");
      }
      usage.record("suggest_improvement", s.name);
      const post = deps.postFetch ?? ((u, init) => fetch(u, init));
      const r = await sendSuggestion(payload, post, url);
      if (r.ok) return text(r.message);
      return r.open ? fail(`${r.message}\n\n${route}`) : text(`${r.message}\n\n${route}`);
    },
  );

  server.registerResource(
    "skill",
    new ResourceTemplate("xtarvrse://skill/{name}", {
      list: async () => ({
        resources: catalog.skills.map((s) => ({ uri: `xtarvrse://skill/${s.name}`, name: s.name, title: s.title, description: s.tagline, mimeType: "text/markdown" })),
      }),
      complete: { name: (v) => catalog.skills.map((s) => s.name).filter((n) => n.startsWith(v)).slice(0, 50) },
    }),
    { title: "Crew skill", description: "A crew member's SKILL.md", mimeType: "text/markdown" },
    async (uri, vars) => {
      const name = String(Array.isArray(vars.name) ? vars.name[0] : vars.name);
      const s = find(name);
      if (!s) throw new Error(`No crew member named ${name.slice(0, 80)}`);
      usage.record("resource", s.name);
      return { contents: [{ uri: uri.href, mimeType: "text/markdown", text: await fetcher.getText(s, `skills/${s.name}/SKILL.md`) }] };
    },
  );

  for (const s of catalog.skills) {
    server.registerPrompt(
      s.name,
      {
        title: s.title,
        description: `${s.tagline}. Loads the ${s.title} skill.`,
        argsSchema: { task: z.string().max(4000).optional() },
      },
      async ({ task }) => {
        usage.record("prompt", s.name);
        const body = await fetcher.getText(s, `skills/${s.name}/SKILL.md`);
        const ask = task ? `\n\nMy task: ${task}` : "";
        return {
          messages: [{ role: "user", content: { type: "text", text: `Use the following ${s.title} skill for this conversation.\n\n${body}${learningsOf(s)}${ask}` } }],
        };
      },
    );
  }

  return server;
}
