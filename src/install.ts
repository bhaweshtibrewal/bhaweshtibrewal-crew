// Writes a skill folder into .claude/skills/ (project) or ~/.claude/skills/ (user), only with confirm: true. Without it
// this is a dry run that lists what would be written. server.ts passes confirm only after the one-time code of that dry
// run came back. Every file is fetched and verified before the first one is written. Helper files (scripts, tables) are
// written only with includeScripts, never as executables.
//
// Symlinks are refused: every existing path component from the trusted root (the working folder or the home
// folder) down to each destination is checked with lstat, and the real path of the deepest existing folder must
// stay inside the real path of the root. Each file is written to a fresh temp file in the same folder, opened with
// O_CREAT | O_EXCL | O_NOFOLLOW, then renamed into place. An existing skill folder is replaced only with
// overwrite: true, and it is first moved aside to skills-backup/<name>.bak-<timestamp>.
import { constants } from "node:fs";
import { lstat, mkdir, open, realpath, rename, unlink } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { homedir } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { type HelperFile, INVISIBLE, type ManifestFile, type Skill } from "./catalog.js";
import type { Fetcher } from "./fetcher.js";
import { filesInFolder, writeRecord } from "./records.js";

export type Target = "project" | "user";

export interface InstallRequest {
  skill: Skill;
  target: Target;
  confirm?: boolean;
  overwrite?: boolean;
  /** Write the helper files too. */
  includeScripts?: boolean;
  cwd?: string;
  home?: string;
  /** Where to note the install, so installed_crew and remove_skill know the folder later. */
  dataDir?: string;
  now?: Date;
}

export interface InstallResult {
  written: boolean;
  dryRun: boolean;
  folder: string;
  /** What is written, helpers included when they were asked for. Paths inside the folder. */
  files: ManifestFile[];
  /** The helper files this member has, written or not. Undefined: the catalogue does not say. */
  helpers?: HelperFile[];
  /** A folder of this name is there already. */
  present: boolean;
  backup?: string;
}

export class InstallRefused extends Error {}

const SKILLS_DIR = [".claude", "skills"];
// O_NOFOLLOW is not defined on Windows; there O_EXCL alone already refuses an existing path.
const WRITE_FLAGS = constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0);

export function trustedRoot(target: Target, cwd: string = process.cwd(), home: string = homedir()): string {
  return resolve(target === "user" ? home : cwd);
}

export function targetBase(target: Target, cwd: string = process.cwd(), home: string = homedir()): string {
  return join(trustedRoot(target, cwd, home), ...SKILLS_DIR);
}

function inside(child: string, parent: string): boolean {
  return child === parent || child.startsWith(parent.endsWith(sep) ? parent : parent + sep);
}

export async function lstatOrNull(p: string) {
  try {
    return await lstat(p);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}

/**
 * Walks from root down to dest. Refuses any existing component that is a symlink. Refuses a file where a folder
 * is needed. Then checks the real path of the deepest existing component against the real path of root.
 * Returns the real path dest resolves to (existing part resolved, the rest appended).
 */
export async function checkPath(root: string, dest: string): Promise<string> {
  const rel = relative(root, dest);
  if (rel.startsWith("..") || resolve(root, rel) !== dest) throw new InstallRefused(`unsafe path ${dest}`);
  const parts = rel === "" ? [] : rel.split(sep);
  let cur = root;
  let deepest = root;
  let rest: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    cur = join(cur, parts[i]);
    const st = await lstatOrNull(cur);
    if (!st) {
      rest = parts.slice(i);
      break;
    }
    if (st.isSymbolicLink()) throw new InstallRefused(`Refused: ${cur} is a symlink. Nothing was written.`);
    if (i < parts.length - 1 && !st.isDirectory()) throw new InstallRefused(`Refused: ${cur} is not a folder. Nothing was written.`);
    deepest = cur;
  }
  const realRoot = await realpath(root);
  const realDeepest = await realpath(deepest);
  if (!inside(realDeepest, realRoot)) throw new InstallRefused(`Refused: ${deepest} resolves outside ${root}. Nothing was written.`);
  return rest.length ? join(realDeepest, ...rest) : realDeepest;
}

/** Creates each missing folder one level at a time, checking every level again after it exists. */
async function makeDirs(root: string, dir: string): Promise<void> {
  const parts = relative(root, dir).split(sep).filter(Boolean);
  let cur = root;
  for (const p of parts) {
    cur = join(cur, p);
    try {
      await mkdir(cur);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
    }
    const st = await lstat(cur);
    if (st.isSymbolicLink() || !st.isDirectory()) throw new InstallRefused(`Refused: ${cur} is not a plain folder. Stopped.`);
  }
}

export async function writeSafely(root: string, dest: string, data: Uint8Array, mode = 0o644): Promise<void> {
  await makeDirs(root, dirname(dest));
  await checkPath(root, dest);
  const tmp = join(dirname(dest), `.${basename(dest)}.${randomBytes(6).toString("hex")}.tmp`);
  const fh = await open(tmp, WRITE_FLAGS, mode);
  try {
    await fh.writeFile(data);
  } catch (err) {
    await fh.close();
    await unlink(tmp).catch(() => {});
    throw err;
  }
  await fh.close();
  try {
    await rename(tmp, dest);
  } catch (err) {
    await unlink(tmp).catch(() => {});
    throw err;
  }
}

export function stamp(d: Date): string {
  return d.toISOString().replace(/\.\d+Z$/, "Z").replace(/[-:]/g, "");
}

/** A free name in skills-backup/ beside the skills folder. Never inside it, or the agent would load the old copy as a second skill. */
export async function backupPlace(root: string, folder: string, now: Date): Promise<string> {
  const base = join(dirname(dirname(folder)), "skills-backup");
  await checkPath(root, base);
  await mkdir(base, { recursive: true });
  await checkPath(root, base);
  const first = join(base, `${basename(folder)}.bak-${stamp(now)}`);
  let place = first;
  for (let n = 2; (await lstatOrNull(place)) !== null; n++) place = `${first}-${n}`;
  await checkPath(root, place);
  return place;
}

/** Text a person can check: UTF-8 without invisible characters. */
function readable(data: Uint8Array): boolean {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(data).replaceAll("\r\n", "\n").search(INVISIBLE) < 0;
  } catch {
    return false;
  }
}

export async function installSkill(req: InstallRequest, fetcher: Fetcher): Promise<InstallResult> {
  const { skill } = req;
  if (skill.kind !== "instructions") {
    // A plugin with hooks: hand back the two Claude Code lines that install it whole (skill + hooks), never a bare folder.
    const market = skill.repo.split("/")[1];
    throw new InstallRefused(
      `${skill.name} also changes how your agent behaves (kind: ${skill.kind}), so it is never written by this tool. ` +
        `Its hooks come with the plugin. Install it in Claude Code with these two lines:\n` +
        `/plugin marketplace add ${skill.repo}\n/plugin install ${skill.name}@${market}\n` +
        `Read "What this plugin changes" in its README first: https://github.com/${skill.repo}`,
    );
  }
  const root = trustedRoot(req.target, req.cwd, req.home);
  const folder = join(root, ...SKILLS_DIR, skill.name);
  const helpers = skill.helpers && filesInFolder(skill, skill.helpers);
  const files: ManifestFile[] = [...filesInFolder(skill, skill.files), ...(req.includeScripts ? (helpers ?? []) : [])];
  const dests = files.map((f) => {
    const dest = resolve(folder, f.path);
    if (!dest.startsWith(folder + sep)) throw new InstallRefused(`unsafe path ${f.path}`);
    return dest;
  });

  // Checked in the dry run too, so the dry run shows the real target and any refusal before confirm.
  const realFolder = await checkPath(root, folder);
  for (const d of dests) await checkPath(root, d);
  const present = (await lstatOrNull(folder)) !== null;

  if (!req.confirm) return { written: false, dryRun: true, folder: realFolder, files, helpers, present };
  if (present && !req.overwrite) {
    throw new InstallRefused(`${realFolder} already exists. Pass overwrite: true as well as confirm: true to replace it (the old folder is kept as a backup).`);
  }
  const data = await fetcher.getAll(skill, req.includeScripts); // throws before any write if one file fails its check
  const bodies = files.map((x) => data.get(`skills/${skill.name}/${x.path}`)!);
  for (const [i, x] of files.entries()) {
    if (i < skill.files.length) continue;
    const helper = helpers![i - skill.files.length];
    if (helper.kind === "data" && bodies[i].subarray(0, 2).toString() === "#!") throw new InstallRefused(`Refused: ${x.path} is listed as data but is a script. Nothing was written.`);
    if (!readable(bodies[i])) {
      throw new InstallRefused(`Refused: ${x.path} is not plain text or has characters nobody can see. Nothing was written. Without include_scripts the member installs without its helper files.`);
    }
  }

  let backup: string | undefined;
  if (present) {
    backup = await backupPlace(root, folder, req.now ?? new Date());
    await rename(folder, backup);
  }
  for (const [i, body] of bodies.entries()) await writeSafely(root, dests[i], body);
  // Without the note the folder is still known by the sha256 of its files, so a failed note never fails the install.
  if (req.dataDir) await writeRecord(req.dataDir, realFolder, skill, files).catch(() => {});
  return { written: true, dryRun: false, folder: realFolder, files, helpers, present, backup };
}
