// Marks the CLI entry as executable after a build so npx and a global install can run it.
import { chmodSync } from "node:fs";
chmodSync(new URL("../dist/cli.js", import.meta.url), 0o755);
