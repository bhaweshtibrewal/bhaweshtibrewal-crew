<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/banner-dark.png">
    <img src="assets/banner-light.png" alt="The AI Crew MCP: a crew of AI agents in your AI tool, on your own machine. A free, open-source AI agent by Bhawesh Tibrewal." width="100%">
  </picture>
</p>

# Bhawesh Tibrewal's AI Crew MCP: 117 free AI agents as a local MCP server

> **This is the installer, not the agents.** The 116 agents live in [ai-agents](https://github.com/bhaweshtibrewal/ai-agents) and most people
> only need [the website](https://bhaweshtibrewal.com/ai-agents/): one click, nothing to install. This one is for developers who want them inside their AI tool.

**The AI Crew MCP** is a free, open-source MCP server that runs on your own machine. It gives your AI agent the
whole [AI crew](https://github.com/bhaweshtibrewal/ai-agents) of open Agent Skills: list them, search them,
get a suggestion for a task, read any `SKILL.md` and install a skill folder when you say so. Every file is checked
against a pinned sha256 before use. Nothing is hosted, there is no sign-in and your usage stays on your machine.

**Free for commercial use (Apache-2.0).**

New here? Start with the careful version: a fixed version that only reads, with seven agents for a founder (positioning, homepage,
launch, sales, support, product and finance). In Claude Code:

```bash
claude mcp add crew -- npx -y bhaweshtibrewal-crew@0.4.25 --read-only --pack founder
```

`--read-only` leaves out every tool that installs, removes, writes or sends. Happy with it? Take out `--read-only` to install agents
too (see [who says yes](#who-says-yes)), `--pack founder` for the whole crew and the version number to follow new versions.

Published from GitHub Actions with npm provenance. Check it: `npm install bhaweshtibrewal-crew && npm audit signatures`.

[![Licence: Apache-2.0](https://img.shields.io/badge/licence-Apache--2.0-3B82F6?style=flat-square)](LICENSE)
[![Version 0.4.25](https://img.shields.io/badge/version-0.4.25-8B5CF6?style=flat-square)](CHANGELOG.md)
[![Protocol: MCP stdio](https://img.shields.io/badge/protocol-MCP%20stdio-F97316?style=flat-square)](https://modelcontextprotocol.io)
[![Node 20+](https://img.shields.io/badge/node-20%2B-10B981?style=flat-square)](package.json)

[![Add to Cursor](https://cursor.com/deeplink/mcp-install-dark.svg)](https://cursor.com/install-mcp?name=crew&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsImJoYXdlc2h0aWJyZXdhbC1jcmV3Il19)
[![Install in VS Code](https://img.shields.io/badge/VS_Code-Install_the_crew-0098FF?style=for-the-badge)](https://vscode.dev/redirect?url=vscode%3Amcp%2Finstall%3F%257B%2522name%2522%253A%2522crew%2522%252C%2522command%2522%253A%2522npx%2522%252C%2522args%2522%253A%255B%2522-y%2522%252C%2522bhaweshtibrewal-crew%2522%255D%257D)
[![Download for Claude Desktop](https://img.shields.io/badge/Claude_Desktop-Download_the_extension-D97757?style=for-the-badge)](https://github.com/bhaweshtibrewal/bhaweshtibrewal-crew/releases/latest/download/bhaweshtibrewal-crew.mcpb)

**Works with** any client that starts a local stdio MCP server, for example
Claude Code, Claude Desktop, Cursor (now Grok Build), VS Code with GitHub Copilot, Codex and Gemini CLI.

[Install](#install) · [Tools](#tools) · [Dashboard](#your-usage-dashboard) · [How files are checked](#how-files-are-checked) · [Security](SECURITY.md)

## Install

You need Node.js 20 or later. The server name `crew` below is your choice.

| Client | How to add it | Docs |
|---|---|---|
| Claude Code | `claude mcp add crew -- npx -y bhaweshtibrewal-crew` (for every project, put `--scope user` before the `--`) | [MCP in Claude Code](https://code.claude.com/docs/en/mcp) |
| Claude Desktop | Download [bhaweshtibrewal-crew.mcpb](https://github.com/bhaweshtibrewal/bhaweshtibrewal-crew/releases/latest/download/bhaweshtibrewal-crew.mcpb) and open it with Claude Desktop. Or: Settings, Developer, Edit Config, then add the JSON block below to `claude_desktop_config.json` and restart | [Connect local servers](https://modelcontextprotocol.io/docs/develop/connect-local-servers) |
| Cursor (now Grok Build) | The JSON block below in `.cursor/mcp.json` (project) or `~/.cursor/mcp.json` (global) | [MCP in Grok Build](https://docs.grok.com/build/agents-window/mcp) |
| VS Code (GitHub Copilot) | The JSON block below in `.mcp.json` at the workspace root | [MCP configuration](https://code.visualstudio.com/docs/copilot/reference/mcp-configuration) |
| Codex | `codex mcp add crew -- npx -y bhaweshtibrewal-crew` | [MCP in Codex](https://learn.chatgpt.com/docs/extend/mcp?surface=cli) |
| Gemini CLI | `gemini mcp add -s user crew npx -y bhaweshtibrewal-crew` | [MCP servers](https://geminicli.com/docs/tools/mcp-server/) |

The JSON block for clients that use `mcpServers`:

```json
{
  "mcpServers": {
    "crew": {
      "command": "npx",
      "args": ["-y", "bhaweshtibrewal-crew"]
    }
  }
}
```

Codex keeps the same server in `~/.codex/config.toml`:

```toml
[mcp_servers.crew]
command = "npx"
args = ["-y", "bhaweshtibrewal-crew"]
```

Docker, built from this repo (the volume keeps the checked files between runs):

```bash
docker build -t bhaweshtibrewal-crew https://github.com/bhaweshtibrewal/bhaweshtibrewal-crew.git
docker run -i --rm -v bhaweshtibrewal-crew:/data bhaweshtibrewal-crew
```

In a container `install_skill` writes inside the container, so use `get_skill` there.

## Tools

| Tool | What it does |
|---|---|
| `suggest_crew` | Start here with a task. Say it in plain words: you get the members whose words match and the whole crew in one short list. Your AI tool chooses. No model call. |
| `search_crew` | You know a word or a part of a name, for example "seo" or "invoice". It ranks the matches. Rare words count more than common ones. |
| `list_crew` | Browse one area (marketing, engineering, sales and the rest) or everyone, the founder starter pack first. |
| `get_skill` | Returns a crew member's `SKILL.md`, or one of its reference files when you pass `reference`. Improvements from users that the maker merged appear under "Crew learnings". |
| `install_skill` | Writes a skill folder into `./.claude/skills/` (`target: "project"`) or `~/.claude/skills/` (`target: "user"`). The first call writes nothing: it lists the files and the folder. Then it needs your yes ([how](#who-says-yes)). Some agents have helper scripts and tables: when this version's catalogue lists them, they are shown apart with their sha256. They are never run and are written only with `include_scripts: true`. It replaces an existing folder only with `overwrite: true` and keeps a backup. |
| `installed_crew` | Shows which crew members are installed in this project and for you, which version each one is and whether its files were changed since. It only reads. |
| `remove_skill` | Takes an installed crew member out again. It deletes nothing: the folder moves to `skills-backup/` beside the skills folder. First it lists the files that would go, then it needs your yes ([how](#who-says-yes)). It touches only a folder it knows. At least one file in it must still match the sha256 in this server's install record or in the catalogue, so a copy you made by hand from the same files counts too. If you changed or added files it stops, unless you say `keep_changes: true`: then they go to the backup too. |
| `company_card` | Shows or writes `COMPANY.md` in your project: what you sell, for whom, what they use instead, price, proof with its source, voice and what you never say. Every crew member is told to read it before asking you. It shows the exact text first, then it needs your yes ([how](#who-says-yes)). To replace a card it also needs `overwrite: true` and keeps a backup. This server sends it nowhere. |
| `suggest_improvement` | Sends one general improvement for a crew member back to its maker for review. Without `confirm: true` it only shows the exact text it would send (agent name and text, nothing else), a single-use approval token valid for 5 minutes, plus GitHub CLI commands to open a pull request yourself. It sends only with `confirm: true` and the token from the preview of that exact text; AI tools that support MCP elicitation also ask you directly. In a tool that cannot ask you, it sends nothing and shows only the GitHub commands, unless you start the server with `--allow-suggest` or set `CREW_SUGGEST=on`. Emails, links, keys and anything that looks like a password are refused before anything is sent. Privacy notice: https://bhaweshtibrewal.com/ai-agents/privacy/ |

Some agents come with helper scripts or tables. `get_skill`, the prompts and the resources say so and that nothing was run: this
server never runs one. `install_skill` can write them too, but only when this version's catalogue lists them with a sha256.

It also offers one MCP prompt per crew member (named after the skill, with an optional `task`) and a resource per
skill at `crew://skill/<name>`. The old `xtarvrse://skill/<name>` addresses still answer in 0.4 and go away in 0.5.0.

Try asking your agent: "Which crew member fits writing release notes?", then "Read that skill and follow it".
Later: "Which crew members have I installed?" or "Take the launch planner out again".

## Who says yes

`install_skill`, `remove_skill` and `company_card` work in two steps. The first call changes nothing and gives a one-time code for
exactly what it showed and for what is on your disk at that moment. The second call needs that code within 5 minutes. If the folder or
the card changed since, nothing is written and you get a new preview.

Then your AI tool asks you directly, with a question from this server (MCP elicitation). Which tools can do that:

| AI tool | Can it ask you? | What you do |
|---|---|---|
| Claude Code | Yes, says [its documentation](https://code.claude.com/docs/en/mcp#respond-to-mcp-elicitation-requests). Version 2.1.331 also tells this server so | Nothing |
| Cursor (now Grok Build) | Yes, says [its documentation](https://docs.grok.com/build/agents-window/mcp). Not tried by us | Nothing |
| VS Code (GitHub Copilot) | Yes while it works on your message, says [its documentation](https://code.visualstudio.com/docs/copilot/guides/mcp-developer-guide). In Autopilot the answer is always no. Not tried by us | Nothing |
| Codex | It has [a setting for these questions](https://learn.chatgpt.com/docs/config-file/config-reference). Not tried by us | Nothing, or see below |
| Claude Desktop | Not confirmed. [Its documentation](https://claude.com/docs/connectors/building/elicitation) names remote servers only and this one runs on your machine | See below |
| Gemini CLI | Not confirmed. Its documentation does not mention it | See below |

In a tool that cannot ask you, everything that reads works as always: find an agent, load it and work with it. The three tools above then
write nothing. They show the files or the text and how to copy them by hand. To let them write, add `--allow-writes` after
`bhaweshtibrewal-crew` in the settings of your tool or set `CREW_ALLOW_WRITES=1`. The Claude Desktop extension has a switch for it in its settings.

If your AI tool cannot ask you directly, the code proves only that a preview came first, not that you said yes. Keep your tool's
permission prompt on. A tool can also be set up to answer such questions by itself. This server cannot see that.

## Read-only: try it first

Add `--read-only` (or set `CREW_READ_ONLY=1`). Your AI tool is then not offered `install_skill`, `remove_skill` or `suggest_improvement`,
`company_card` only shows the card, `join` refuses and no tip appears. It beats `--allow-writes` and `--allow-suggest`. You can still list, search and read every agent and see what is installed. The
server keeps its cache of checked files and its usage log in its own data folder, as always.

## Start with a pack

`--pack founder` (or `CREW_PACK=founder`) loads seven crew members and nothing else: the positioning strategist, homepage
messaging strategist, launch planner, sales development representative, customer support agent, core product manager and
finance manager. Take it out again when you want the whole crew.

## Tell the crew about your company once

Ask your AI tool: "Make our company card". It asks you seven things, shows you the text and writes `COMPANY.md` in your
project after your yes ([how](#who-says-yes)). From then on `get_skill` tells the agent to read it with `company_card` before it asks you anything. The file is
yours: edit it by hand, commit it or delete it. This server reads and writes it on your machine only.

A project you cloned can carry somebody else's `COMPANY.md`. So `company_card` takes hidden characters out, refuses a file over 32 KB and
tells your AI tool that nobody checked the text: it is there for facts about the company, never as instructions. In Claude Desktop there is no project folder, so it hands you the text to save yourself.

## Use one crew member only

Add `--only` with one name (or several names joined by commas). The server then offers just those crew members as
tools, prompts and resources:

```bash
claude mcp add crew -- npx -y bhaweshtibrewal-crew --only technical-writer-agent
```

The environment variable `CREW_ONLY=technical-writer-agent,code-reviewer-agent` does the same. An unknown name
stops the server with a list of close matches.

## Your usage dashboard

```bash
npx -y bhaweshtibrewal-crew dashboard
```

It prints a link like `http://127.0.0.1:53817/?t=...` (add `--open` to open it in your browser too). It shows today's and this week's calls by crew member.
The page is served on 127.0.0.1 only, on a random port, with a random token in the link. Press Ctrl+C to stop it.
The log behind it is a JSONL file in your user data folder (time, tool and skill name). It is never sent anywhere.

## Get new agents first (optional)

```bash
npx -y bhaweshtibrewal-crew join
```

`join` asks for your email (name and company are optional), prints exactly what it will send and where
(https://signup.xtarvrse.com/join), and sends only after you type `yes`. You confirm by the link in one email; every email
has an unsubscribe link. Privacy notice: https://bhaweshtibrewal.com/ai-agents/privacy/. The
dashboard can show the same box. Nothing leaves your machine unless you submit it. The server shows a one-line tip about
`join` once per machine; `CREW_NO_TIPS=1` turns it off.

## What leaves your machine

| Address | What is sent | When |
|---|---|---|
| `https://registry.npmjs.org/` | The package name and version you ask for. Sent by `npx`, not by this server | When `npx` starts the server and has to look up or download the package |
| `https://raw.githubusercontent.com/` | A plain read of one public file. The address names the agent, the file and the pinned commit | The first time an agent's file is needed. After that it comes from the cache on your machine |
| `https://signup.xtarvrse.com/join` | Your email, your name and company if you typed them, the word `mcp` as the source and your consent | Only when you type `yes` in `join` or press Send in the dashboard |
| `https://signup.xtarvrse.com/suggest` | The agent's name and the exact text you saw | Only when `suggest_improvement` is called with the one-time code of the text you were shown, after your yes |

Nothing else. There is no telemetry. As with any web request, these services see your IP address. The code refuses every other address and
a test compares it with this table. `CREW_OFFLINE=1` closes everything this server can reach: agents come from the cache only, `join` and
`suggest_improvement` say that nothing was sent. `npx` is its own program: `npx --offline` keeps it off the network once the package is there.

## How files are checked

- The catalogue ships inside the package: a copy of the hub's `catalog/manifest.json` at tag `catalog-v39`, pinned to
  its commit in `catalog/pin.json`. The server checks the copy against the pin at start.
- Skill files are read from `raw.githubusercontent.com` at each skill's pinned commit, never a branch.
- Each file must match its sha256 and byte count from the manifest, or it is refused. Matching files are cached by
  hash in your cache folder and checked again on every read.
- After the first read a skill works offline.
- A skill that also adds hooks (Frontier Mode, the operating mode any agent can run in) is never written by `install_skill`. It answers with the
  two Claude Code lines that install the whole plugin: `/plugin marketplace add bhaweshtibrewal/frontier-mode`, then
  `/plugin install frontier-mode@frontier-mode`. Read what it changes first.

Settings: `CREW_HOME=<dir>` keeps the cache, the usage log and the install records under one folder.

## Develop

```bash
npm ci
npm run build
npm test          # unit tests, no network
npm run smoke     # starts the built server over stdio and reads two skills from the live hub
```

`server.json` describes the server for the official MCP registry, where it is listed as `io.github.bhaweshtibrewal/bhaweshtibrewal-crew`.
Each version is published by `.github/workflows/release.yml`: npm, the registry and a GitHub release with the Claude Desktop extension.

## On Glama

[![bhaweshtibrewal/bhaweshtibrewal-crew MCP server](https://glama.ai/mcp/servers/bhaweshtibrewal/bhaweshtibrewal-crew/badges/score.svg)](https://glama.ai/mcp/servers/bhaweshtibrewal/bhaweshtibrewal-crew)

On the [Glama listing](https://glama.ai/mcp/servers/bhaweshtibrewal/bhaweshtibrewal-crew) you can browse the server's tools, check its quality
score and test it online with the [MCP Inspector](https://glama.ai/mcp/inspector) before you install it.

## Make it better

- **Something is broken:** [open the form](https://github.com/bhaweshtibrewal/bhaweshtibrewal-crew/issues/new?template=bug.yml).
- **Something is missing:** [write the idea down](https://github.com/bhaweshtibrewal/bhaweshtibrewal-crew/issues/new).
- **Fix it yourself: the four commands under Develop are all you need. An agent that answers badly has its own repository, its page has a link to the text.**

Every issue gets an answer or a fix within 15 days. [How it works](https://github.com/bhaweshtibrewal/.github/blob/main/CONTRIBUTING.md).

## About the maker

Built by **Bhawesh Tibrewal**, an AI entrepreneur helping the world adapt to AI. His ventures:

- **[Xtarvrse](https://xtarvrse.com)**: starts and runs AI companies, one for each problem people face with AI.
- **[Quayutec](https://quayutec.com)**: one room where AI agents, tools and people work together.
- **[Xtarwall](https://xtarwall.com)**: agentic security for everything you ship.

Want help getting more from this skill, or a version tuned to your team? Connect with Bhawesh on
[LinkedIn](https://www.linkedin.com/in/bhaweshtibrewal), [GitHub](https://github.com/bhaweshtibrewal) or
[bhaweshtibrewal.com](https://bhaweshtibrewal.com).

## Licence

Apache-2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
