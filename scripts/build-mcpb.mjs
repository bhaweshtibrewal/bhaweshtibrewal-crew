// Turns the unpacked npm package into a Claude Desktop extension folder: writes manifest.json from mcpb/manifest.json, with the
// version and description of that package, so there is nothing to bump by hand.
// Usage: node scripts/build-mcpb.mjs <unpacked npm package> [expected version]
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [dir, expected] = process.argv.slice(2);
if (!dir) throw new Error("usage: node scripts/build-mcpb.mjs <unpacked npm package> [expected version]");
const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
const manifest = JSON.parse(readFileSync(new URL("../mcpb/manifest.json", import.meta.url), "utf8"));
if (pkg.name !== manifest.name) throw new Error(`this is ${pkg.name}, not ${manifest.name}`);
if (expected && pkg.version !== expected) throw new Error(`the package is ${pkg.version}, expected ${expected}`);
manifest.version = pkg.version;
manifest.description = pkg.description;
writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
// The lock file pins the libraries that go into the bundle. npm leaves it out of a published package.
copyFileSync(new URL("../package-lock.json", import.meta.url), join(dir, "package-lock.json"));
console.log(`manifest.json written for ${pkg.name} ${pkg.version}`);
