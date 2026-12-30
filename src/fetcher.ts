// Reads skill files from raw.githubusercontent.com at the pinned commit. Every file is checked against the bundled
// manifest (sha256 and byte count) before it is cached or used, and checked again on every cache read.
// The cache is content addressed: <cacheDir>/files/<sha256>. Offline mode reads the cache only.
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { FILES_URL, netFetch } from "./net.js";
import { type ManifestFile, type Skill, MAX_FILE_BYTES, isSafeSkillPath, sha256Hex } from "./catalog.js";

export type FetchLike = (url: string, init?: { signal?: AbortSignal; headers?: Record<string, string> }) => Promise<{
  ok: boolean;
  status: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}>;

export interface FetcherOptions {
  cacheDir: string;
  offline?: boolean;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
}

export class IntegrityError extends Error {}
export class UnavailableError extends Error {}

export function rawUrl(skill: Skill, file: ManifestFile): string {
  if (!isSafeSkillPath(skill.name, file.path)) throw new IntegrityError(`unsafe path for ${skill.name}`);
  const path = file.path.split("/").map(encodeURIComponent).join("/");
  return `${FILES_URL}${skill.repo}/${skill.ref}/${path}`;
}

function matches(file: ManifestFile, data: Uint8Array): boolean {
  return data.byteLength === file.bytes && sha256Hex(data) === file.sha256;
}

export class Fetcher {
  private readonly dir: string;
  private readonly offline: boolean;
  private readonly fetchImpl: FetchLike;
  private readonly timeoutMs: number;

  constructor(opts: FetcherOptions) {
    this.dir = join(opts.cacheDir, "files");
    this.offline = Boolean(opts.offline);
    this.fetchImpl = opts.fetchImpl ?? netFetch();
    this.timeoutMs = opts.timeoutMs ?? 15000;
  }

  private cachePath(file: ManifestFile): string {
    return join(this.dir, file.sha256);
  }

  private async fromCache(file: ManifestFile): Promise<Buffer | undefined> {
    try {
      const data = await readFile(this.cachePath(file));
      return matches(file, data) ? data : undefined; // a changed cache file is ignored, then fetched again
    } catch {
      return undefined;
    }
  }

  /** Returns the verified bytes of one manifest file, or throws IntegrityError / UnavailableError. */
  async get(skill: Skill, file: ManifestFile): Promise<Buffer> {
    if (![...skill.files, ...(skill.helpers ?? [])].some((f) => f.path === file.path && f.sha256 === file.sha256)) {
      throw new IntegrityError(`${file.path} is not in the manifest for ${skill.name}`);
    }
    const cached = await this.fromCache(file);
    if (cached) return cached;
    if (this.offline) throw new UnavailableError(`${file.path} is not cached yet and offline mode is on (CREW_OFFLINE=1)`);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
    let data: Buffer;
    try {
      const res = await this.fetchImpl(rawUrl(skill, file), { signal: ctrl.signal });
      if (!res.ok) throw new UnavailableError(`GitHub returned ${res.status} for ${file.path}`);
      data = Buffer.from(await res.arrayBuffer());
    } catch (err) {
      if (err instanceof UnavailableError) throw err;
      throw new UnavailableError(`could not reach GitHub for ${file.path}: ${(err as Error).message}`);
    } finally {
      clearTimeout(timer);
    }
    if (data.byteLength > MAX_FILE_BYTES || !matches(file, data)) {
      throw new IntegrityError(`refused ${file.path}: its sha256 or size does not match the pinned manifest`);
    }
    await mkdir(this.dir, { recursive: true });
    const tmp = `${this.cachePath(file)}.${randomBytes(6).toString("hex")}.tmp`;
    await writeFile(tmp, data, { mode: 0o600 });
    await rename(tmp, this.cachePath(file));
    return data;
  }

  async getText(skill: Skill, path: string): Promise<string> {
    const file = skill.files.find((f) => f.path === path);
    if (!file) throw new IntegrityError(`${path} is not in the manifest for ${skill.name}`);
    return (await this.get(skill, file)).toString("utf8");
  }

  /** Fetches and verifies every file of a skill, its helpers only when asked, before returning any of them. */
  async getAll(skill: Skill, helpers = false): Promise<Map<string, Buffer>> {
    const out = new Map<string, Buffer>();
    for (const f of [...skill.files, ...(helpers ? (skill.helpers ?? []) : [])]) out.set(f.path, await this.get(skill, f));
    return out;
  }
}
