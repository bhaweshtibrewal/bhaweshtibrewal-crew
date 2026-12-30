// A note of each install: which folder, which version and the sha256 of every file. One small file per folder in the
// server's own data folder, never inside a project, so a cloned repo cannot bring one along.
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { isName, isSafeSkillPath, MAX_SKILL_FILES, sha256Hex, type ManifestFile, type Skill } from "./catalog.js";

export interface InstallRecord {
  folder: string;
  name: string;
  version: string;
  bundle_sha256: string;
  /** Paths inside the folder. */
  files: ManifestFile[];
}

const fileFor = (dataDir: string, folder: string): string => join(dataDir, "installed", `${sha256Hex(folder)}.json`);

/** Files with paths inside the skill's own folder. */
export function filesInFolder<T extends ManifestFile>(skill: Skill, files: T[]): T[] {
  return files.map((f) => ({ ...f, path: f.path.slice(`skills/${skill.name}/`.length) }));
}

export async function writeRecord(dataDir: string, folder: string, skill: Skill, files: ManifestFile[]): Promise<void> {
  const record: InstallRecord = { folder, name: skill.name, version: skill.version, bundle_sha256: skill.bundle_sha256, files };
  const file = fileFor(dataDir, folder);
  const tmp = `${file}.${randomBytes(6).toString("hex")}.tmp`;
  await mkdir(join(dataDir, "installed"), { recursive: true, mode: 0o700 });
  await writeFile(tmp, JSON.stringify(record), { mode: 0o600, flag: "wx" });
  await rename(tmp, file);
}

/** The record of this folder, or undefined when there is none or it does not read as one. */
export async function readRecord(dataDir: string, folder: string, name: string): Promise<InstallRecord | undefined> {
  try {
    const r = JSON.parse(await readFile(fileFor(dataDir, folder), "utf8")) as InstallRecord;
    const ok =
      r.folder === folder && r.name === name && isName(name) && typeof r.version === "string" && typeof r.bundle_sha256 === "string" &&
      Array.isArray(r.files) && r.files.length > 0 && r.files.length <= MAX_SKILL_FILES &&
      r.files.every((f) => typeof f.path === "string" && isSafeSkillPath(name, `skills/${name}/${f.path}`) && /^[0-9a-f]{64}$/.test(f.sha256) && Number.isInteger(f.bytes));
    return ok ? r : undefined;
  } catch {
    return undefined;
  }
}

export async function dropRecord(dataDir: string, folder: string): Promise<void> {
  await unlink(fileFor(dataDir, folder)).catch(() => {});
}
