// Command line parsing for the CLI. Kept apart from cli.ts so it can be tested without starting anything.
export interface Args {
  cmd?: string;
  only?: string;
  open: boolean;
  /** The user's own yes to sending suggestions where the AI tool cannot ask them. */
  allowSuggest?: boolean;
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
    else if (a === "--only") {
      const v = argv[++i];
      if (v === undefined || v.startsWith("--")) throw new ArgsError("--only needs a value, for example --only technical-writer-agent");
      out.only = v;
    } else if (a.startsWith("--only=")) out.only = a.slice("--only=".length);
    else if (a.startsWith("-")) throw new ArgsError(`Unknown option "${a.slice(0, 40)}".`);
    else if (out.cmd === undefined) out.cmd = a;
    else throw new ArgsError(`Unexpected argument "${a.slice(0, 40)}".`);
  }
  if (out.only === undefined && env.CREW_ONLY !== undefined && env.CREW_ONLY.trim() !== "") out.only = env.CREW_ONLY;
  return out;
}
