// Shared test helpers: a fake skill with known file bytes and a fake fetch that serves them.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OWNER, bundleSha256, sha256Hex } from "../dist/catalog.js";

export function tempDir(label = "t") {
  return mkdtempSync(join(tmpdir(), `xsm-${label}-`));
}

export function fakeSkill(name = "demo-agent", kind = "instructions") {
  const bodies = {
    [`skills/${name}/SKILL.md`]: `---\nname: ${name}\n---\n# Demo\nUse this skill to test.\n`,
    [`skills/${name}/references/checklist.md`]: "# Checklist\n- one\n- two\n",
  };
  const files = Object.entries(bodies).map(([path, body]) => ({ path, sha256: sha256Hex(body), bytes: Buffer.byteLength(body) }));
  const skill = {
    name, title: "Demo Agent", repo: `${OWNER}/${name}`, area: "operations", tagline: "A demo skill",
    description: "Used by tests.", keywords: ["demo"], type: "crew", version: "0.1.0",
    ref: "a".repeat(40), kind, bundle_sha256: bundleSha256(files), files,
  };
  return { skill, bodies };
}

export function fakeFetch(bodies, { tamper = false, calls = [] } = {}) {
  return async (url) => {
    calls.push(url);
    const key = Object.keys(bodies).find((p) => url.endsWith("/" + p));
    if (!key) return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) };
    const body = tamper ? bodies[key].replace("Use", "Run") : bodies[key];
    const buf = Buffer.from(body);
    return { ok: true, status: 200, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) };
  };
}

export function catalogOf(...skills) {
  return { pin: { hub: "h", tag: "catalog-v1", commit: "b".repeat(40), manifest_sha256: "" }, skills, byName: new Map(skills.map((s) => [s.name, s])) };
}

/** Installs the way an AI tool has to: a dry run, then the same call with its one-time code. */
export async function installTwice(call, args) {
  const dry = await call("install_skill", args);
  const text = dry.text ?? dry.content[0].text;
  return call("install_skill", { ...args, confirm: true, approval: codeIn(text) });
}

/** The one-time code a dry run hands out. */
export function codeIn(text) {
  return /approval: "([0-9a-f]{32})"/.exec(text)?.[1];
}
