// What is installed, and taking one crew member out again. Removing never deletes: the whole folder moves to
// skills-backup/ beside the skills folder. Only a folder this server knows is touched: at least one file in it still has the
// sha256 of the install record or of the catalogue. A link anywhere on the way or inside the folder is refused.
import { constants } from "node:fs";
import { open, readdir, rename } from "node:fs/promises";
import { join } from "node:path";
import { type Catalog, isName, type ManifestFile, sha256Hex } from "./catalog.js";
import { backupPlace, checkPath, InstallRefused, lstatOrNull, type Target, targetBase, trustedRoot } from "./install.js";
import { dropRecord, filesInFolder, readRecord } from "./records.js";
import { quoted } from "./show.js";

/** More than any crew member has. A folder over this is somebody's own work, not a skill to tidy away. */
const MAX_ENTRIES = 2000;

export interface Place {
  target: Target;
  /** The whole catalogue, also when the server offers only a part of it. */
  catalog: Catalog;
  cwd?: string;
  home?: string;
  /** Where the install records are. */
  dataDir?: string;
}

export interface FoundFile {
  path: string;
  bytes: number;
  /** changed: other content than was installed. added: not part of the skill. */
  state: "same" | "changed" | "added";
}

export interface Found {
  name: string;
  /** The real path. */
  folder: string;
  /** How this server knows the folder. Undefined: it does not, so it leaves it alone. */
  known?: "record" | "catalogue";
  version?: string;
  /** The catalogue has another version than the one installed. */
  newer?: string;
  files: FoundFile[];
  missing: string[];
  /** True when a file was changed, added or is gone. */
  touched: boolean;
  /** Changes with the folder's path, its list of files and each file's size, time and state. */
  print: string;
}

interface Entry {
  path: string;
  bytes: number;
  mtime: number;
}

async function walk(top: string, rel = "", out: Entry[] = []): Promise<Entry[]> {
  for (const name of (await readdir(join(top, rel))).sort()) {
    const path = rel ? `${rel}/${name}` : name;
    const st = await lstatOrNull(join(top, path));
    if (!st) continue;
    if (st.isDirectory()) await walk(top, path, out);
    else if (st.isFile()) out.push({ path, bytes: st.size, mtime: st.mtimeMs });
    else throw new InstallRefused(`Refused: ${quoted(path)} in ${quoted(top)} is a link or not a plain file. Nothing was moved.`);
    if (out.length > MAX_ENTRIES) throw new InstallRefused(`Refused: ${quoted(top)} holds more than ${MAX_ENTRIES} files, so it is not only a skill. Nothing was moved.`);
  }
  return out;
}

async function sameContent(path: string, want: ManifestFile): Promise<boolean> {
  const fh = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    return sha256Hex(await fh.readFile()) === want.sha256;
  } finally {
    await fh.close();
  }
}

async function compare(folder: string, entries: Entry[], want: ManifestFile[], optional: ManifestFile[] = []): Promise<Pick<Found, "files" | "missing" | "touched">> {
  const files: FoundFile[] = [];
  for (const e of entries) {
    const w = [...want, ...optional].find((f) => f.path === e.path);
    const state = !w ? "added" : w.bytes === e.bytes && (await sameContent(join(folder, e.path), w)) ? "same" : "changed";
    files.push({ path: e.path, bytes: e.bytes, state });
  }
  const missing = want.filter((w) => !entries.some((e) => e.path === w.path)).map((w) => w.path);
  // Finder drops .DS_Store by itself: it moves along, but it is not a change somebody made.
  const touched = missing.length > 0 || files.some((f) => f.state !== "same" && !/(^|\/)\.DS_Store$/.test(f.path));
  return { files, missing, touched };
}

/** Looks at one folder in the skills folder. Null when it is not there. Throws InstallRefused for a bad name or a link. */
export async function inspectSkill(at: Place, name: string): Promise<Found | null> {
  if (!isName(name)) throw new InstallRefused(`${quoted(name.slice(0, 80))} is not the name of a crew member. Give the name only, for example code-reviewer-agent, never a path. Nothing was moved.`);
  const root = trustedRoot(at.target, at.cwd, at.home);
  const path = join(targetBase(at.target, at.cwd, at.home), name);
  const folder = await checkPath(root, path);
  const st = await lstatOrNull(path);
  if (!st) return null;
  if (!st.isDirectory()) throw new InstallRefused(`Refused: ${quoted(path)} is not a folder. Nothing was moved.`);
  const entries = await walk(folder);
  const skill = at.catalog.byName.get(name);
  const record = at.dataDir ? await readRecord(at.dataDir, folder, name) : undefined;
  let seen = await compare(folder, entries, record?.files ?? []);
  // A record alone is not enough: the folder may have been swapped for somebody's own since. One file has to be ours still.
  const ours = (c: Pick<Found, "files">): boolean => c.files.some((f) => f.state === "same" && f.bytes > 0);
  let known: Found["known"] = record && ours(seen) ? "record" : undefined;
  let from: { version: string; bundle_sha256: string } | undefined = known && record;
  if (skill && (!known || seen.touched)) {
    const c = await compare(folder, entries, filesInFolder(skill, skill.files), filesInFolder(skill, skill.helpers ?? [])); // helpers are there only when asked for
    // Known by its record, the catalogue has to match in full to win. Otherwise a single file of the skill shows where the folder is from.
    if (known ? !c.touched : ours(c)) [seen, from, known] = [c, skill, "catalogue"];
  }
  const print = sha256Hex(JSON.stringify([folder, known, entries, seen.files.map((f) => f.state), seen.missing]));
  const newer = skill && from && from.bundle_sha256 !== skill.bundle_sha256 ? skill.version : undefined;
  return { name, folder, known, version: from?.version, newer, ...seen, print };
}

export interface Listing {
  base: string;
  found: Found[];
  /** Crew names this server could not look into, each with the reason. */
  refused: string[];
  /** Folders that are not from this crew. */
  others: number;
}

/** Every crew member in one skills folder. Reads only. */
export async function listInstalled(at: Place): Promise<Listing> {
  const base = targetBase(at.target, at.cwd, at.home);
  const out: Listing = { base, found: [], refused: [], others: 0 };
  try {
    await checkPath(trustedRoot(at.target, at.cwd, at.home), base);
    if (!(await lstatOrNull(base))) return out;
  } catch (err) {
    if (!(err instanceof InstallRefused)) throw err;
    out.refused.push(`${quoted(base)} is a link or not reached by plain folders, so this server does not read or write there.`);
    return out;
  }
  for (const e of (await readdir(base, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    if (e.isFile() || e.name.startsWith(".")) continue;
    const crew = at.catalog.byName.has(e.name);
    if (!isName(e.name) || (e.isSymbolicLink() && !crew)) {
      out.others++;
      continue;
    }
    try {
      const f = await inspectSkill(at, e.name);
      if (f && (f.known || crew)) out.found.push(f);
      else out.others++;
    } catch (err) {
      if (!crew) out.others++;
      else if (err instanceof InstallRefused) out.refused.push(`${e.name}: it is a link or holds one, so this server leaves it alone.`);
      else throw err;
    }
  }
  return out;
}

/** Moves the folder to the backup place, if it is still exactly what `print` stood for. Returns where it is now. */
export async function removeSkill(at: Place, name: string, print: string, now: Date = new Date()): Promise<string> {
  const f = await inspectSkill(at, name);
  if (!f || !f.known || f.print !== print) throw new InstallRefused(`${name} changed after it was shown. Nothing was moved. Start again with a dry run.`);
  const path = join(targetBase(at.target, at.cwd, at.home), name);
  const backup = await backupPlace(trustedRoot(at.target, at.cwd, at.home), path, now);
  await rename(path, backup);
  if (at.dataDir) await dropRecord(at.dataDir, f.folder);
  return backup;
}
