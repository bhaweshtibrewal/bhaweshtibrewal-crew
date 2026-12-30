// Where the server keeps its cache and its usage log. Everything stays on this machine.
import { homedir } from "node:os";
import { join } from "node:path";

export const APP = "bhaweshtibrewal-crew";

export interface Dirs {
  cache: string;
  data: string;
}

/** OS cache and data folders. CREW_HOME puts both under one folder (used by tests). */
export function defaultDirs(env: NodeJS.ProcessEnv = process.env, platform: string = process.platform): Dirs {
  const override = env.CREW_HOME;
  if (override) return { cache: join(override, "cache"), data: join(override, "data") };
  const home = homedir();
  if (platform === "darwin") {
    return { cache: join(home, "Library", "Caches", APP), data: join(home, "Library", "Application Support", APP) };
  }
  if (platform === "win32") {
    const local = env.LOCALAPPDATA || join(home, "AppData", "Local");
    return { cache: join(local, APP, "Cache"), data: join(local, APP, "Data") };
  }
  return {
    cache: join(env.XDG_CACHE_HOME || join(home, ".cache"), APP),
    data: join(env.XDG_DATA_HOME || join(home, ".local", "share"), APP),
  };
}
