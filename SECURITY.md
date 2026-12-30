# Security

## Reporting a problem

Please open a private security advisory on this repository (Security, then Report a vulnerability). Do not open a
public issue for a security problem. You will get a reply within 7 days.

## What this server does and does not do

- It runs on your machine over stdio. It opens no network port, except the dashboard command, which listens on
  127.0.0.1 on a random port and needs a random 64 character token in the link.
- It reaches the addresses in the table below and no other. A redirect to another address is refused.
- The catalogue (`catalog/manifest.json`) ships inside the package and is checked against `catalog/pin.json` at start.
  Every skill file is checked against its sha256 and byte count from that manifest before it is cached, returned or
  written. A file that does not match is refused. Cache files are checked again on every read.
- Skill text is returned to your agent as data. The server never runs it, never evaluates it and never starts a shell.
- Some agents come with helper scripts or tables. They are never run or returned. When this version's catalogue lists them, they are shown
  with their sha256 and `install_skill` can write them, only with `include_scripts: true` and never as executables. It refuses one with
  characters nobody can see. Without that list it writes none.
- `install_skill` never writes on a first call. It writes only what the dry run showed, only into `.claude/skills/` in the current folder or
  in your home folder, and never writes a skill that adds hooks. It notes the folder, the version and the sha256 of each file
  in the server's own data folder on your machine.
- `remove_skill` deletes nothing. It moves one folder from `.claude/skills/` to `.claude/skills-backup/`. At least one
  file in it must still match the sha256 in this server's install record or in the catalogue, so a copy you made by hand from the same
  files counts too. It refuses paths, links and folders with changed files, unless
  you ask to keep the changes in the backup.
- `install_skill`, `remove_skill` and `company_card` act only with `confirm: true` and a one-time code from the dry run. The code is bound to
  exactly what was shown and to what is on disk: the sha256 of the card that is there, or a listing of the folder that would go. It is
  valid for 5 minutes. If anything changed since, nothing is written and there is a new preview.
- Where the AI tool can ask you directly (MCP elicitation), you are asked too and only a yes counts. Where it cannot, these three tools
  write nothing, unless you started the server with `--allow-writes` (`CREW_ALLOW_WRITES=1`).
- If your AI tool cannot ask you directly, the code proves only that a preview came first, not that you
  said yes. Keep your tool's permission prompt on. A tool can also be set up to answer the
  question by itself, for example with a hook. This server cannot see that.
- Paths, file names and error messages are printed on one line, in quotes when they hold more than plain characters and with hidden
  characters shown as `?`, also in the question to you.
- `COMPANY.md` can come from somebody else's project. Its text is cleaned, kept inside a block it cannot close and marked as
  not checked by anyone. `get_skill` never includes it.
- The usage log is a local JSONL file. No telemetry is sent anywhere.
- `--read-only` (`CREW_READ_ONLY=1`) leaves out `install_skill`, `remove_skill`, `suggest_improvement`, the writing half of `company_card`
  and the tip. `join` refuses. It beats `--allow-writes` and `--allow-suggest`. The server then writes only its own cache and usage log.

## Every address it can reach

| Address | What is sent | When |
|---|---|---|
| `https://registry.npmjs.org/` | The package name and version you ask for. Sent by `npx`, not by this server | When `npx` starts the server and has to look up or download the package |
| `https://raw.githubusercontent.com/` | A plain read of one public file. The address names the agent, the file and the pinned commit | The first time an agent's file is needed. After that it comes from the cache on your machine |
| `https://signup.xtarvrse.com/join` | Your email, your name and company if you typed them, the word `mcp` as the source and your consent | Only when you type `yes` in `join` or press Send in the dashboard |
| `https://signup.xtarvrse.com/suggest` | The agent's name and the exact text you saw | Only when `suggest_improvement` is called with the one-time code of the text you were shown, after your yes |

As with any web request, these services see your IP address. The list is in `src/net.ts`, the only file that opens a connection. A test fails
when that list and this table differ.

`CREW_OFFLINE=1` closes all of them except the first: `npx` runs before this server, so use `npx --offline` for that one.

Links it only shows you and never opens: `https://bhaweshtibrewal.com` and `https://github.com`. The dashboard is a page on `127.0.0.1`.

## Supported versions

Only the latest release gets fixes.
