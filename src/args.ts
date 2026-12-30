// Command line parsing for the CLI. Kept apart from cli.ts so it can be tested without starting anything.
import { isOn, isYes } from "./net.js";

export interface Args {
  cmd?: string;
  only?: string;
  /** A starter pack by name. */
  pack?: string;
  open: boolean;
  /** The user's own yes to sending suggestions where the AI tool cannot ask them. */
  allowSuggest?: boolean;
  /** The user's own yes to installing, removing and writing the card where the AI tool cannot ask them. */
  allowWrites?: boolean;
  /** Offer nothing that installs, writes, removes or sends. */
  readOnly?: boolean;
  help: boolean;
  version: boolean;
}

export class ArgsError extends Error {}

export function parseArgs(argv: string[], env: NodeJS.ProcessEnv = process.env): Args {
  const out: Args = { open: false, help: false, version: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h" || a === "help") out.help = true;
    else if (a === "--version" || a === "-v") out.version = true;
    else if (a === "--open") out.open = true;
    else if (a === "--allow-suggest") out.allowSuggest = true;
    else if (a === "--allow-writes") out.allowWrites = true;
    else if (a === "--read-only") out.readOnly = true;
    else if (a === "--only") {
      const v = argv[++i];
      if (v === undefined || v.startsWith("--")) throw new ArgsError("--only needs a value, for example --only technical-writer-agent");
      out.only = v;
    } else if (a.startsWith("--only=")) out.only = a.slice("--only=".length);
    else if (a === "--pack") {
      const v = argv[++i];
      if (v === undefined || v.startsWith("--")) throw new ArgsError("--pack needs a name, for example --pack founder");
      out.pack = v;
    } else if (a.startsWith("--pack=")) out.pack = a.slice("--pack=".length);
    else if (a.startsWith("-")) throw new ArgsError(`Unknown option "${a.slice(0, 40)}".`);
    else if (out.cmd === undefined) out.cmd = a;
    else throw new ArgsError(`Unexpected argument "${a.slice(0, 40)}".`);
  }
  if (isOn(env.CREW_READ_ONLY)) out.readOnly = true;
  if (isYes(env.CREW_ALLOW_WRITES)) out.allowWrites = true;
  // A flag beats both environment variables. Two choices of the same kind would leave it unclear what is loaded, so that is refused.
  if (out.only === undefined && out.pack === undefined) {
    if (env.CREW_ONLY?.trim()) out.only = env.CREW_ONLY;
    if (env.CREW_PACK?.trim()) out.pack = env.CREW_PACK;
    if (out.only !== undefined && out.pack !== undefined) throw new ArgsError("Set CREW_ONLY or CREW_PACK, not both.");
  } else if (out.only !== undefined && out.pack !== undefined) throw new ArgsError("Use --only or --pack, not both.");
  return out;
}
