// The only file that opens a connection. Every address this server can reach is in OUTBOUND, and the same list is in the
// table of SECURITY.md and README.md (test/network.test.mjs compares them). CREW_OFFLINE=1 closes all of them.

/** The sign-up and suggestion service (opened 30 Dec 2026). Empty would close sign-up again. */
export const SIGNUP_URL = "https://signup.xtarvrse.com";
/** Agent files are read from here, at pinned commits. */
export const FILES_URL = "https://raw.githubusercontent.com/";

export const OUTBOUND: readonly string[] = [FILES_URL, `${SIGNUP_URL}/join`, `${SIGNUP_URL}/suggest`];

/** An on/off setting from the environment. These switches make the server do less, so any value but a clear no means on. */
export function isOn(value: string | undefined): boolean {
  return !["", "0", "false", "no", "off"].includes((value ?? "").trim().toLowerCase());
}

/** A switch that makes the server do more: only a clear yes counts, so a typo or an unfilled setting leaves it off. */
export function isYes(value: string | undefined): boolean {
  return ["1", "true", "yes", "on"].includes((value ?? "").trim().toLowerCase());
}

export const isOffline = (env: NodeJS.ProcessEnv = process.env): boolean => isOn(env.CREW_OFFLINE);

export const OFFLINE = "Offline mode is on (CREW_OFFLINE=1), so this server uses no network. Nothing was sent. Take CREW_OFFLINE out of the settings to send.";

export class NetRefused extends Error {}

const declared = (url: string): boolean => OUTBOUND.some((a) => (a.endsWith("/") ? url.startsWith(a) : url === a));

/** The global fetch, for the addresses in OUTBOUND only and never in offline mode. A redirect is an error: it could lead elsewhere. */
export function netFetch(env: NodeJS.ProcessEnv = process.env): (url: string, init?: RequestInit) => Promise<Response> {
  return async (url, init) => {
    if (isOffline(env)) throw new NetRefused(OFFLINE);
    if (!declared(url)) throw new NetRefused("refused: this address is not one the server may reach");
    return fetch(url, { ...init, redirect: "error" });
  };
}
