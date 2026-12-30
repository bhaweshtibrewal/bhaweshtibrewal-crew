# Changelog

## 0.1.0 (unreleased)

- Package name `bhaweshtibrewal-crew`; registry name `io.github.bhaweshtibrewal/bhaweshtibrewal-crew`.
- `--only <member>[,<member>]` (or `CREW_ONLY`) offers just those crew members as tools, prompts and resources.
- `install_skill` refuses symlinks on the way to the target and writes each file through a fresh temp file and a
  rename. It is marked destructive. It replaces an existing folder only with `confirm` and `overwrite`, after moving
  the old one to `<name>.bak-<timestamp>`.
- The dashboard answers a malformed request with 400 and never lets one request stop it; `--open` opens the link.
- First version of the local MCP server: `list_crew`, `search_crew`, `suggest_crew`, `get_skill` and `install_skill`.
- One prompt per crew member and a `xtarvrse://skill/<name>` resource per skill.
- Bundled catalogue pinned to the hub tag `catalog-v1`, sha256 checks on every file, offline cache.
- Local usage log and a 127.0.0.1 dashboard (`bhaweshtibrewal-crew dashboard`).
- `server.json` for the official MCP registry (not submitted; needs an xtarvrse.com domain proof first).
