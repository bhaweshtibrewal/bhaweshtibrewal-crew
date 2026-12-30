// The company card: COMPANY.md in the user's project, so no crew member has to ask the same questions again.
// It is read and written on this machine only. A cloned project can bring
// somebody else's card, so its text is cleaned, shown as a block of data and never followed.
import { constants } from "node:fs";
import { copyFile, open } from "node:fs/promises";
import { join, parse, resolve } from "node:path";
import { INVISIBLE } from "./catalog.js";
import { ChangedSince, checkPath, fileSha256, InstallRefused, lstatOrNull, NOTHING, stamp, writeSafely } from "./install.js";
import { quoted } from "./show.js";
import { fenceFor } from "./suggest.js";

export const COMPANY_FILE = "COMPANY.md";
export const MAX_COMPANY_BYTES = 32 * 1024;

const SECTIONS: [string, string][] = [
  ["What we sell", "One or two plain sentences."],
  ["Who it is for", "The person who buys it and what made them look for it."],
  ["What they use instead", "The tool, the habit or the person they would use without us."],
  ["Price", "What it costs, for whom and since when."],
  ["Proof and its source", "One claim per line, each with where it comes from. No source means it is not proof yet."],
  ["Voice", "How we sound. Two sentences we wrote and like."],
  ["What we never say", "Words, promises and names to leave out."],
];

export const TEMPLATE = `# Our company

${SECTIONS.map(([title, hint]) => `## ${title}\n\n(${hint})\n`).join("\n")}`;

/** Line ends made plain and invisible characters taken out, so the user sees every character that is written. */
export function cleanCard(text: string): string {
  return text.replace(/\r\n?/g, "\n").replace(INVISIBLE, "").trim() + "\n";
}

/** The sections with nothing of the user's own in them: missing, empty or still the hint. */
export function openSections(card: string): string[] {
  const parts = card.split(/^##[ \t]+/m).slice(1).map((p) => {
    const at = p.indexOf("\n");
    return at < 0 ? [p, ""] : [p.slice(0, at), p.slice(at + 1)];
  });
  return SECTIONS.filter(([title, hint]) => {
    const body = parts.find(([t]) => t.trim().toLowerCase() === title.toLowerCase())?.[1].trim();
    return !body || body === `(${hint})`;
  }).map(([title]) => title);
}

/** A card as a block of data. The fence is longer than any in the text, so the text cannot close it. */
export function asData(card: string): string {
  const fence = fenceFor(card);
  return `${fence}markdown\n${card}${card.endsWith("\n") ? "" : "\n"}${fence}`;
}

/** The project folder, or undefined when the AI tool started this server outside one (Claude Desktop starts it in /). */
export function projectRoot(cwd: string = process.cwd()): string | undefined {
  const root = resolve(cwd);
  return root === parse(root).root ? undefined : root;
}

/** Is there a card? "odd" is a link or a folder with that name, which is never read or written. */
export async function cardState(root: string): Promise<"none" | "file" | "odd"> {
  const st = await lstatOrNull(join(root, COMPANY_FILE));
  return !st ? "none" : st.isFile() ? "file" : "odd";
}

/** What is in the card's place: NOTHING or the sha256 of its bytes. */
export async function cardPrint(root: string): Promise<string> {
  const path = join(root, COMPANY_FILE), state = await cardState(root);
  if (state === "odd") throw new InstallRefused(`Refused: ${quoted(path)} is a link or not a plain file. Nothing was written.`);
  return state === "none" ? NOTHING : fileSha256(path);
}

export async function readCard(root: string): Promise<string> {
  const path = join(root, COMPANY_FILE);
  if ((await cardState(root)) !== "file") throw new InstallRefused(`Refused: ${quoted(path)} is a link or not a plain file. Nothing was read.`);
  const fh = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const st = await fh.stat();
    if (!st.isFile() || st.size > MAX_COMPANY_BYTES) throw new InstallRefused(`${quoted(path)} is over ${MAX_COMPANY_BYTES / 1024} KB. Make it shorter: it should fit on a page or two.`);
    return cleanCard(await fh.readFile("utf8"));
  } finally {
    await fh.close();
  }
}

/** Writes the card. An existing one is replaced only with overwrite, after a copy is kept beside it. Returns the copy's path.
 * expect: what the dry run found there (cardPrint). Anything else there now: nothing is written. */
export async function writeCard(root: string, card: string, overwrite: boolean, expect?: string, now: Date = new Date()): Promise<string | undefined> {
  const path = join(root, COMPANY_FILE);
  await checkPath(root, path);
  if (expect !== undefined && (await cardPrint(root)) !== expect) throw new ChangedSince(`${quoted(path)} changed after it was shown. Nothing was written.`);
  const st = await lstatOrNull(path);
  if (!st) {
    let fh;
    try {
      // O_EXCL: if a card appears in this very moment, the write is refused instead of replacing it.
      fh = await open(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, 0o644);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "EEXIST") throw new InstallRefused(`${quoted(path)} already exists. Nothing was written.`);
      throw err;
    }
    try {
      await fh.writeFile(card);
    } finally {
      await fh.close();
    }
    return undefined;
  }
  if (!st.isFile()) throw new InstallRefused(`Refused: ${quoted(path)} is not a plain file. Nothing was written.`);
  if (!overwrite) throw new InstallRefused(`${quoted(path)} already exists. Nothing was written. Pass overwrite: true as well as confirm: true to replace it (the old card is kept as a backup).`);
  for (let n = 1; ; n++) {
    const backup = join(root, `COMPANY.bak-${stamp(now)}${n > 1 ? `-${n}` : ""}.md`);
    try {
      await copyFile(path, backup, constants.COPYFILE_EXCL);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "EEXIST" && n < 100) continue;
      throw err;
    }
    await writeSafely(root, path, Buffer.from(card), st.mode & 0o777);
    return backup;
  }
}
