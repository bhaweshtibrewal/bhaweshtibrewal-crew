// How text this server did not write (paths, names, error messages) is printed: on one line and without a character
// nobody can see, so a folder or file name can never pass for a line of this server's own answer.
import { INVISIBLE } from "./catalog.js";

/** Invisible characters and the two Unicode line breaks made visible as "?". Plain line breaks stay. */
export function visible(text: string): string {
  return text.replace(INVISIBLE, "?").replace(/[\u2028\u2029]/g, "?");
}

/** In quotes, on one line. */
export function inQuotes(text: string): string {
  return JSON.stringify(visible(text));
}

/** A path, safe to print: a plain one as it is, any other in quotes. */
export function quoted(path: string): string {
  return /^[\w./\\:~-]+$/.test(path) ? path : inQuotes(path);
}
