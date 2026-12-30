# Security

## Reporting a problem

Please open a private security advisory on this repository (Security, then Report a vulnerability). Do not open a
public issue for a security problem. You will get a reply within 7 days.

## What this server does and does not do

- It runs on your machine over stdio. It opens no network port, except the dashboard command, which listens on
  127.0.0.1 on a random port and needs a random 64 character token in the link.
- The only network calls are reads from `raw.githubusercontent.com` for skill files at pinned commits.
- The catalogue (`catalog/manifest.json`) ships inside the package and is checked against `catalog/pin.json` at start.
  Every skill file is checked against its sha256 and byte count from that manifest before it is cached, returned or
  written. A file that does not match is refused. Cache files are checked again on every read.
- Skill text is returned to your agent as data. The server never runs it, never evaluates it and never starts a shell.
- `install_skill` writes only when the call passes `confirm: true`, only into `.claude/skills/` in the current folder or
  in your home folder, and never writes a skill that adds hooks. It notes the folder, the version and the sha256 of each file
  in the server's own data folder on your machine.
- `remove_skill` deletes nothing. It moves one folder from `.claude/skills/` to `.claude/skills-backup/`. The folder must be one it has
  a record of or whose files match a sha256 in the catalogue. It refuses paths, links and folders with changed files, unless
  you ask to keep the changes in the backup.
- `remove_skill` and `company_card` act only with `confirm: true` and a one-time code from the dry run. The code is bound to
  exactly what was shown and is valid for 5 minutes. Where the AI tool can ask you directly, you are asked too.
- `COMPANY.md` can come from somebody else's project. Its text is cleaned, kept inside a block it cannot close and marked as
  not checked by anyone. `get_skill` never includes it.
- The usage log is a local JSONL file. No telemetry is sent anywhere.

## Supported versions

Only the latest release gets fixes.
