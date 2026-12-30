// One open issue per workflow, never a pile of them: `one-issue.mjs open <title> <report.md>` opens it, or rewrites the one that
// is already open (a rewrite mails nobody). `one-issue.mjs close <title>` closes it once all is well again.
// Only an issue opened by the workflow itself counts: anyone may open one with the same title.
import { readFileSync } from "node:fs";

const [action, title, file] = process.argv.slice(2);
const { GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_SERVER_URL, GITHUB_RUN_ID } = process.env;
const api = async (method, path, body) => {
  const r = await fetch(`https://api.github.com/repos/${GITHUB_REPOSITORY}/issues${path}`, {
    method,
    headers: { authorization: `Bearer ${GITHUB_TOKEN}`, accept: "application/vnd.github+json" },
    body: body && JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`${method} issues${path} answered ${r.status}`);
  return r.json();
};
const open = (await api("GET", "?state=open&creator=github-actions%5Bbot%5D&per_page=100")).find((i) => i.title === title && !i.pull_request);
if (action === "find") {
  console.log(open ? "yes" : "no");
} else if (action === "close") {
  if (open) await api("PATCH", `/${open.number}`, { state: "closed", state_reason: "completed" });
  console.log(open ? `closed #${open.number}` : "no open issue");
} else if (action === "open") {
  let report = "A step failed before it could write a report.";
  try {
    report = readFileSync(file, "utf8").slice(0, 5000).replaceAll("@", "(at)");
  } catch {}
  const run = `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}`;
  const body = `${report}\n\nNothing was published. Last seen in [this run](${run}). This issue is rewritten while it lasts and closes by itself.\n`;
  const i = open ? await api("PATCH", `/${open.number}`, { body }) : await api("POST", "", { title, body });
  console.log(`${open ? "updated" : "opened"} #${i.number}`);
} else {
  throw new Error("use open, close or find");
}
