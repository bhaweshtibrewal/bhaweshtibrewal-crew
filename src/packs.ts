// Starter packs: a short list of crew members for one kind of user. The lists live in catalog/packs.json.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type Catalog, CatalogError, defaultCatalogDir, restrictCatalog, type Skill } from "./catalog.js";

export interface Pack {
  name: string;
  title: string;
  /** Who it is for, in a few words. */
  about: string;
  members: string[];
}

export function loadPacks(dir: string = defaultCatalogDir()): Pack[] {
  const doc = JSON.parse(readFileSync(join(dir, "packs.json"), "utf8")) as { schema?: unknown; packs?: Pack[] };
  if (doc.schema !== 1 || !Array.isArray(doc.packs)) throw new CatalogError("packs.json schema is not 1 or has no packs list");
  return doc.packs;
}

export function findPack(packs: Pack[], name: string): Pack {
  const pack = packs.find((p) => p.name === name.trim().toLowerCase());
  if (!pack) throw new CatalogError(`No starter pack named "${name.slice(0, 40)}". Packs: ${packs.map((p) => p.name).join(", ")}.`);
  return pack;
}

/** A catalogue limited to one pack, in the order the pack gives. */
export function packCatalog(catalog: Catalog, pack: Pack): Catalog {
  const only = restrictCatalog(catalog, pack.members);
  return { ...only, skills: packMembers(only, pack) };
}

/** The pack's members this catalogue has, in the pack's order. */
export function packMembers(catalog: Catalog, pack: Pack): Skill[] {
  return pack.members.flatMap((n) => catalog.byName.get(n) ?? []);
}
