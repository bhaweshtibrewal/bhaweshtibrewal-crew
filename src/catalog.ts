// The bundled catalogue: a copy of the hub manifest and crew list at one pinned commit. It is the trust root.
// Skill files fetched later are checked against the sha256 values here, never against anything from the network.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

export const HUB = "bhaweshtibrewal/ai-agents";
export const OWNER = HUB.split("/")[0];
export const MAX_FILE_BYTES = 128 * 1024;
export const MAX_SKILL_BYTES = 512 * 1024;
export const MAX_SKILL_FILES = 200;

/** Never shown on a screen: default-ignorable (zero-width, variation selectors, fillers), format, private-use and surrogate
 * code points, C0 controls other than line break and tab, DEL and C1. The one definition: suggest.ts takes these out of a
 * suggestion, scripts/follow-hub.mjs refuses hub text that has one. Global, so use replace, match or search, never test. */
export const INVISIBLE = /[\p{Default_Ignorable_Code_Point}\p{Cf}\p{Co}\p{Cs}\u0000-\u0008\u000B-\u001F\u007F-\u009F]/gu;

const NAME_RE = /^[a-z0-9][a-z0-9-]{0,80}$/;
const REF_RE = /^[0-9a-f]{40}$/;
const SHA_RE = /^[0-9a-f]{64}$/;
const SEGMENT_RE = /^[A-Za-z0-9_][A-Za-z0-9._-]*$/;

/** The hub's rule for helper files, checked here again: only these plain endings are data, anything else is a script.
 * A Markdown file is never a helper, however its ending is written: it would skip the checks on .md files. */
const DATA_ENDING = /\.(csv|tsv|json|txt|yaml|yml)$/i;
const MARKDOWN_ENDING = /\.(md|mdx|markdown|mdown|mkdn?)$/i;

/** A crew member's name: small letters, digits and hyphens, so never a path. */
export function isName(name: string): boolean {
  return NAME_RE.test(name);
}

export interface ManifestFile {
  path: string;
  sha256: string;
  bytes: number;
}

/** A script, table or template beside the .md files. Listed and checked, never run and never part of an answer. */
export interface HelperFile extends ManifestFile {
  kind: "script" | "data";
}

export interface Skill {
  name: string;
  title: string;
  repo: string;
  area: string;
  tagline: string;
  description: string;
  /** The SKILL.md description ("Use when ... Not for ..."), when the catalogue carries it. Used for ranking only. */
  skill_description?: string;
  keywords: string[];
  type: string;
  version: string;
  ref: string;
  kind: string;
  bundle_sha256: string;
  files: ManifestFile[];
  /** Undefined when the bundled catalogue is from before helpers were listed: not known, not none. */
  helpers?: HelperFile[];
  /** Merged learnings/<name>.md from the hub, when there is one. */
  learnings?: string;
}

export interface Pin {
  hub: string;
  tag: string;
  commit: string;
  manifest_sha256: string;
  learnings_sha256: string;
}

export interface Catalog {
  pin: Pin;
  skills: Skill[];
  byName: Map<string, Skill>;
}

export class CatalogError extends Error {}

export function defaultCatalogDir(): string {
  // dist/catalog.js and src/catalog.ts both sit one level below the package root.
  return join(dirname(fileURLToPath(import.meta.url)), "..", "catalog");
}

export function sha256Hex(data: Uint8Array | string): string {
  return createHash("sha256").update(data).digest("hex");
}

/** The hub's bundle rule: "<sha>  <path>\n" per file, sorted by UTF-8 path bytes, then sha256 of the joined lines. */
export function bundleSha256(files: ManifestFile[]): string {
  const sorted = [...files].sort((a, b) => Buffer.compare(Buffer.from(a.path, "utf8"), Buffer.from(b.path, "utf8")));
  return sha256Hex(sorted.map((f) => `${f.sha256}  ${f.path}\n`).join(""));
}

/** A manifest path is safe when it sits under skills/<name>/ with plain segments only. */
export function isSafeSkillPath(name: string, path: string): boolean {
  const prefix = `skills/${name}/`;
  if (!path.startsWith(prefix)) return false;
  const rest = path.slice(prefix.length).split("/");
  return rest.length > 0 && rest.every((s) => SEGMENT_RE.test(s) && s !== "." && s !== "..");
}

export function parseManifest(text: string): Map<string, Omit<Skill, "title" | "area" | "tagline" | "description" | "skill_description" | "keywords" | "type">> {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new CatalogError("manifest is not valid JSON");
  }
  const doc = data as { schema?: unknown; skills?: unknown };
  if (doc.schema !== 1 || !Array.isArray(doc.skills)) throw new CatalogError("manifest schema is not 1 or has no skills list");
  const out = new Map();
  for (const raw of doc.skills as Record<string, unknown>[]) {
    const name = String(raw.name ?? "");
    if (!NAME_RE.test(name)) throw new CatalogError(`bad skill name: ${name.slice(0, 40)}`);
    const repo = String(raw.repo ?? "");
    if (!repo.startsWith(`${OWNER}/`) || !NAME_RE.test(repo.slice(OWNER.length + 1))) throw new CatalogError(`bad repo for ${name}`);
    const ref = String(raw.ref ?? "");
    if (!REF_RE.test(ref)) throw new CatalogError(`bad ref for ${name}`);
    const listed = raw.helpers === undefined ? [] : raw.helpers;
    if (!Array.isArray(raw.files) || raw.files.length === 0 || !Array.isArray(listed) || raw.files.length + listed.length > MAX_SKILL_FILES) throw new CatalogError(`bad file list for ${name}`);
    let total = 0;
    const seen = new Set<string>();
    const readFile = (f: Record<string, unknown>): ManifestFile => {
      const path = String(f.path ?? "");
      const sha = String(f.sha256 ?? "");
      const bytes = Number(f.bytes);
      if (!isSafeSkillPath(name, path)) throw new CatalogError(`unsafe path in ${name}`);
      if (!SHA_RE.test(sha)) throw new CatalogError(`bad sha256 in ${name}`);
      if (!Number.isInteger(bytes) || bytes < 0 || bytes > MAX_FILE_BYTES) throw new CatalogError(`bad size in ${name}`);
      if (seen.has(path.toLowerCase())) throw new CatalogError(`duplicate path in ${name}`);
      seen.add(path.toLowerCase());
      total += bytes;
      return { path, sha256: sha, bytes };
    };
    const files = (raw.files as Record<string, unknown>[]).map(readFile);
    if (!files.every((f) => f.path.endsWith(".md"))) throw new CatalogError(`a file that is not .md in the file list of ${name}`);
    const helpers = (listed as Record<string, unknown>[]).map((h): HelperFile => {
      const path = String(h.path ?? "");
      if (MARKDOWN_ENDING.test(path) || (h.kind !== "script" && !(h.kind === "data" && DATA_ENDING.test(path)))) throw new CatalogError(`bad helper file in ${name}`);
      return { ...readFile(h), kind: h.kind as HelperFile["kind"] };
    });
    if (total > MAX_SKILL_BYTES) throw new CatalogError(`skill too large: ${name}`);
    if (!files.some((f) => f.path === `skills/${name}/SKILL.md`)) throw new CatalogError(`no SKILL.md for ${name}`);
    const bundle = String(raw.bundle_sha256 ?? "");
    if (bundleSha256(files) !== bundle) throw new CatalogError(`bundle_sha256 does not match the file list for ${name}`);
    out.set(name, { name, repo, ref, version: String(raw.version ?? ""), kind: String(raw.kind ?? ""), bundle_sha256: bundle, files, ...(raw.helpers !== undefined && { helpers }) });
  }
  return out;
}

/** The bundled learnings (hub tools/sync_learnings.py --bundle): name -> Markdown text. */
export function parseLearnings(text: string): Map<string, string> {
  let doc: { schema?: unknown; learnings?: unknown };
  try {
    doc = JSON.parse(text);
  } catch {
    throw new CatalogError("learnings file is not valid JSON");
  }
  if (doc?.schema !== 1 || !Array.isArray(doc.learnings)) throw new CatalogError("learnings schema is not 1 or has no list");
  const out = new Map<string, string>();
  for (const r of doc.learnings as Record<string, unknown>[]) {
    if (typeof r?.name !== "string" || !NAME_RE.test(r.name) || out.has(r.name)) throw new CatalogError("bad or repeated name in the learnings file");
    if (typeof r.text !== "string" || Buffer.byteLength(r.text) > MAX_FILE_BYTES) throw new CatalogError(`bad learnings text for ${r.name}`);
    out.set(r.name, r.text);
  }
  return out;
}

export function loadCatalog(dir: string = defaultCatalogDir()): Catalog {
  const pin = JSON.parse(readFileSync(join(dir, "pin.json"), "utf8")) as Pin;
  const manifestText = readFileSync(join(dir, "manifest.json"));
  if (sha256Hex(manifestText) !== pin.manifest_sha256) throw new CatalogError("bundled manifest does not match pin.json");
  if (!REF_RE.test(pin.commit)) throw new CatalogError("pin.json commit is not a 40 character sha");
  const manifest = parseManifest(manifestText.toString("utf8"));
  const learningsText = readFileSync(join(dir, "learnings.json"));
  if (sha256Hex(learningsText) !== pin.learnings_sha256) throw new CatalogError("bundled learnings do not match pin.json");
  const learnings = parseLearnings(learningsText.toString("utf8"));
  const crew = JSON.parse(readFileSync(join(dir, "crew.json"), "utf8")) as { skills: Record<string, unknown>[] };
  const skills: Skill[] = [];
  for (const c of crew.skills) {
    const m = manifest.get(String(c.name));
    if (!m) continue; // listed but not served: skip it rather than guess
    skills.push({
      ...m,
      title: String(c.title ?? m.name),
      area: String(c.area ?? ""),
      tagline: String(c.tagline ?? ""),
      description: String(c.description ?? ""),
      skill_description: typeof c.skill_description === "string" && c.skill_description.trim() ? c.skill_description.slice(0, 4000) : undefined,
      keywords: Array.isArray(c.keywords) ? c.keywords.map(String) : [],
      type: String(c.type ?? ""),
      learnings: learnings.get(m.name),
    });
  }
  skills.sort((a, b) => a.name.localeCompare(b.name));
  return { pin, skills, byName: new Map(skills.map((s) => [s.name, s])) };
}

export function areas(catalog: Catalog): string[] {
  return [...new Set(catalog.skills.map((s) => s.area))].sort();
}

/** Split a --only value or CREW_ONLY into clean member names. */
export function parseOnly(value: string | undefined): string[] | undefined {
  if (value === undefined) return undefined;
  const names = [...new Set(value.split(",").map((n) => n.trim().toLowerCase()).filter(Boolean))];
  if (names.length === 0) throw new CatalogError("--only needs at least one crew member name, for example --only technical-writer-agent");
  return names;
}

function closeTo(name: string, all: string[]): string[] {
  const parts = name.split(/[^a-z0-9]+/).filter((p) => p.length > 2);
  return all.filter((n) => n.includes(name) || name.includes(n) || parts.some((p) => n.includes(p))).slice(0, 8);
}

/** A catalogue limited to the named members. Unknown names throw with close matches and the full list. */
export function restrictCatalog(catalog: Catalog, names: string[]): Catalog {
  const all = catalog.skills.map((s) => s.name);
  const missing = names.filter((n) => !catalog.byName.has(n));
  if (missing.length) {
    const hints = missing.map((m) => {
      const near = closeTo(m, all);
      return `  ${m.slice(0, 80)}: ${near.length ? `did you mean ${near.join(", ")}?` : "no close match"}`;
    });
    throw new CatalogError(
      `Unknown crew member${missing.length > 1 ? "s" : ""} in --only:\n${hints.join("\n")}\n` +
        `All ${all.length} names: ${all.join(", ")}`,
    );
  }
  const skills = catalog.skills.filter((s) => names.includes(s.name));
  return { pin: catalog.pin, skills, byName: new Map(skills.map((s) => [s.name, s])) };
}
