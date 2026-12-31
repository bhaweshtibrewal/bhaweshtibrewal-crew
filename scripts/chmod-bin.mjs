// After the compiler: the search goes beside the compiled files as it is, and the CLI entry becomes executable so npx and a
// global install can run it.
import { chmodSync, copyFileSync } from "node:fs";
copyFileSync(new URL("../src/find.js", import.meta.url), new URL("../dist/find.js", import.meta.url));
chmodSync(new URL("../dist/cli.js", import.meta.url), 0o755);
