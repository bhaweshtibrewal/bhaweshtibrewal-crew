# Changelog

## 0.4.31

- New crew catalogue (`catalog-v45`): 117 agents.
- Updated members (1): Secrets Security Engineer Agent.

## 0.4.30

- New crew catalogue (`catalog-v44`): 117 agents.
- Updated members (11): Attack Surface Auditor Agent, Backend Engineer Agent, Chief Technology Officer Agent, Data
  Analyst Agent, Developer Relations Lead Agent, Open Source Program Manager Agent, Outbound Automation Engineer
  Agent, Platform Engineering Lead Agent, Sales Enablement Manager Agent, Supply Chain Security Analyst Agent, Talent
  Operations Agent.

## 0.4.29

- New crew catalogue (`catalog-v43`): 117 agents.
- Updated members (1): Developer Relations Lead Agent.

## 0.4.28

- New crew catalogue (`catalog-v42`): 117 agents.
- 53 members updated.

## 0.4.27

- New crew catalogue (`catalog-v41`): 117 agents.
- 28 members updated.

## 0.4.26

- New crew catalogue (`catalog-v40`): 117 agents.
- Updated members (1): UI Engineer Agent.

## 0.4.25

- New crew catalogue (`catalog-v39`): 117 agents.
- Updated members (4): Backend Engineer Agent, Content Writer Agent, Research Coordinator Agent, UI Engineer Agent.

## 0.4.24

- New crew catalogue (`catalog-v38`): 117 agents.
- Updated members (7): Compliance Manager Agent, Design QA Reviewer Agent, Head of SEO Agent, QA Lead Agent,
  Spreadsheet Automation Engineer Agent, UX Writer Agent, VP Go-to-Market Agent.

## 0.4.23

- New crew catalogue (`catalog-v37`): 117 agents.
- Updated members (8): Contracts Manager Agent, Customer Success Lead Agent, Finance Manager Agent, Marketing
  Measurement Engineer Agent, Pricing Analyst Agent, Sales Engineer Agent, Social Media Manager Agent, Website
  Strategist Agent.

## 0.4.22

- New crew catalogue (`catalog-v36`): 117 agents.
- Updated members (3): AI Performance Coach Agent, AI Search Strategist Agent, AI Visibility Analyst Agent.

## 0.4.21

- New crew catalogue (`catalog-v35`): 117 agents.
- Updated members (3): Agency Work Reviewer Agent, Agent Fleet Dispatcher Agent, Frontier Mode.

## 0.4.20

- New crew catalogue (`catalog-v34`): 117 agents.
- Updated members (5): Code Reviewer Agent, Go-to-Market Strategist Agent, Homepage Messaging Strategist Agent,
  Product Marketing Manager Agent, Social Content Creator Agent.

## 0.4.19

- New crew catalogue (`catalog-v33`): 117 agents.
- Updated members (5): Chief of Staff Agent, Fact Checker Agent, Generative Image Director Agent, Launch Video
  Producer Agent, Presentation Designer Agent.

## 0.4.18

- New crew catalogue (`catalog-v32`): 117 agents.
- Updated members (6): Brand Designer Agent, Event Highlight Editor Agent, Frontier Mode, Product Designer Agent, SEO
  Specialist Agent, Usage Metering Engineer Agent.

## 0.4.17

- New crew catalogue (`catalog-v30`): 117 agents.
- Updated members (1): Token Usage Analyst Agent.

## 0.4.16

- New crew catalogue (`catalog-v29`): 117 agents.
- 104 members updated.

## 0.4.15

- New crew catalogue (`catalog-v28`): 117 agents.
- Updated members (1): Opinion Police Agent.

## 0.4.14

- New crew catalogue (`catalog-v27`): 117 agents.
- Updated members (1): Opinion Police Agent.

## 0.4.13

- New crew catalogue (`catalog-v26`): 117 agents.
- Updated members (1): Opinion Police Agent.

## 0.4.12

- New crew catalogue (`catalog-v25`): 117 agents.
- Updated members (1): Opinion Police Agent.

## 0.4.11

- New crew catalogue (`catalog-v24`): 117 agents.
- Updated members (1): Opinion Police Agent.

## 0.4.10

- New crew catalogue (`catalog-v23`): 117 agents.
- New members: Opinion Police Agent.

## 0.4.9

- New crew catalogue (`catalog-v22`): 116 agents.
- 115 members updated.

## 0.4.8

- New crew catalogue (`catalog-v20`): 116 agents.
- Updated members (2): Fact Checker Agent, Sales Development Representative Agent.

## 0.4.7

- New crew catalogue (`catalog-v19`): 116 agents.
- Updated members (4): Contracts Manager Agent, Finance Manager Agent, Launch Planner Agent, Pricing Analyst Agent.

## 0.4.6

- New crew catalogue (`catalog-v18`): 116 agents.
- Updated members (1): Finance Manager Agent.

## 0.4.5

- New crew catalogue (`catalog-v17`): 116 agents.
- Updated members (2): Launch Planner Agent, Pricing Analyst Agent.

## 0.4.4

- New crew catalogue (`catalog-v16`): 116 agents.
- Updated members (3): Contracts Manager Agent, Finance Manager Agent, Pricing Analyst Agent.

## 0.4.3

- New crew catalogue (`catalog-v15`): 116 agents.
- Updated members (4): Contracts Manager Agent, Customer Support Agent, Finance Manager Agent, Homepage Messaging
  Strategist Agent.

## 0.4.2

- Finding a crew member takes any sentence: typos, half sentences and problems in place of job names. It uses the same search as the website.
  In 80 sentences written by somebody who did not build it, the right member came first 71 times and stood in the first three 77 times.
  2 answers were wrong and sounded sure.
- When two jobs stand in one sentence it names both. When nothing fits it says so and shows the three nearest.
- `list_crew` shows "Which one?" lines for areas with many similar members.
- New crew catalogue (`catalog-v10`): 116 agents.
- Updated members (9): Backend Engineer Agent, Chief Technology Officer Agent, Context Engineer Agent, Contracts
  Manager Agent, Core Product Manager Agent, Developer Relations Lead Agent, Head of SEO Agent, Marketing Measurement
  Engineer Agent, Sales Engineer Agent.

## 0.4.1

- New crew catalogue (`catalog-v9`): 116 agents.
- 108 members updated.

## 0.4.0

- `--pack founder` (or `CREW_PACK=founder`) loads seven crew members for one person with a product: positioning, homepage, launch,
  sales, support, product and finance. `list_crew` shows the pack first.
- New tool `company_card`: one `COMPANY.md` in your project with what you sell, for whom, what they use instead, price, proof, voice
  and what you never say. It writes only after your yes to the exact text, keeps a backup before it replaces a card and sends nothing anywhere.
- `get_skill` tells your AI tool to read the card with `company_card` before it asks you questions, or to offer to make it. A cloned project
  can carry somebody else's card, so the text is cleaned and marked as not checked by anyone.
- New tool `installed_crew`: which crew members are installed, which version each one is and whether its files were changed.
- New tool `remove_skill`: takes an installed crew member out again. It shows the files first, needs your yes and moves the folder to a backup.
  Nothing is deleted. It leaves alone every folder in which no file matches the install record or the catalogue and stops when you changed files, unless you want those in the backup too.
- `install_skill`, `remove_skill` and `company_card` need a one-time code that stands for exactly what was shown, so nothing else can be
  installed, moved or written. No AI tool can install on its first call any more: that call lists the files and the folder.
- The code also stands for what is on your disk. If the card or the folder that would be replaced changed since the preview, nothing is
  written and you get a new preview.
- Where your AI tool cannot ask you directly, these three tools write nothing and say how to copy the files by hand, unless you start the
  server with `--allow-writes` (or `CREW_ALLOW_WRITES=1`). The Claude Desktop extension has a switch for it. README says which tools can ask.
- Paths, names and error messages are printed on one line with hidden characters shown as `?`.
- `--read-only` (or `CREW_READ_ONLY=1`) leaves out everything that installs, removes, writes a card or sends. `join` refuses too. The README
  starts with it.
- `CREW_OFFLINE=1` now stops all network use, `join`, the dashboard's sign-up box and `suggest_improvement` included. Each says so. Any value
  but `0`, `no`, `false` or `off` turns it on.
- README and SECURITY list every address the server can reach, what is sent and when. The code refuses any other address. Before this,
  SECURITY.md said that GitHub was the only one, which left out sign-up and suggestions.
- Helper scripts and tables: `get_skill`, the prompts and the resources say which ones an agent has and that nothing was run. When the
  catalogue lists them with a sha256, `install_skill` shows them apart and writes them only with `include_scripts: true`.
- `suggest_crew`, `search_crew` and `list_crew` now say when to use which: a task, a word you know or a look around.
- "A customer wants a refund" and other refund or complaint requests now find the customer support agent. Questions about what refunds cost
  still go to the chief financial officer agent.
- Resource addresses are now `crew://skill/<name>`. The old `xtarvrse://skill/<name>` ones still answer in 0.4 and go away in 0.5.0.
- "Plan a launch in two weeks with no budget" now finds the launch planner: limits such as "in two weeks" and "with no budget" no
  longer count as the job, and a request that holds every word of a job title counts for that member.
- README: free for commercial use in plain words, a command with a fixed version and how to check where the package was built.
- New crew catalogue (`catalog-v8`): 116 agents.
- 116 members updated.

## 0.3.9

- New crew catalogue (`catalog-v7`): 116 agents.
- 116 members updated.

## 0.3.8

- `suggest_crew` hands your AI tool the whole crew in one short list and asks it to choose. The word match stays as a hint. In our own test
  the word match alone put the right member first for 45 of 96 everyday requests; with the list, a small model chose right for 72 of 93.
- That also works for tasks written in any language.
- When a member's scripts are not part of the answer, the note now names the exact commit and asks the user before anything is downloaded.

## 0.3.7

- Name a job title and that member comes first: "fact checker" no longer answers with the market research analyst.
- `get_skill` says when a member's scripts are not part of the answer, how to get them and to report a check done by hand as such.
- A task in another language or a mix now gets "put it in English and ask again" instead of a bare "no fit".
- The first version published by GitHub itself, with npm provenance.

## 0.3.6

- Run by hand, `npx bhaweshtibrewal-crew` used to start and print nothing. It now says whose crew this is, how to connect it to
  Claude Code, Codex and other MCP apps and what to paste into a chat in the browser, then leaves.
- AI tools now receive the maker's name and website with the server details.

## 0.3.5

- `suggest_crew` and `search_crew` pick better. Rare words count more than common ones such as "page" or "message", an
  agent's "Use when" text counts for it and its "Not for" text against it. When nothing fits they say so and offer the
  list instead of naming a weak match. Still plain word matching: no model call, no network.
- New crew catalogue (`catalog-v5`): 116 agents with the new Supply Chain Security Analyst, eight upgraded members and each agent's own `SKILL.md` description, used for ranking only.

## 0.3.4

- New crew catalogue (`catalog-v4`): every agent's description now starts with the tasks it is for, and says what it does not do.
- The crew hub is now `bhaweshtibrewal/ai-agents`. The old address forwards.

## 0.3.3

- `suggest_improvement` sends only when someone can say yes: the AI tool asks you directly (MCP elicitation) or you
  started the server with `--allow-suggest` or `CREW_SUGGEST=on`. Otherwise it sends nothing and shows only the GitHub
  commands.
- More secret shapes are refused on your machine (`DB_PASSWORD=`, `client_secret=`, quoted keys, `Bearer` tokens).
- Every invisible (default-ignorable) character is removed, the text is normalised again and the preview lists what was
  removed as escapes.
- Suggestions now go to one place, `learnings/<name>.md` in the crew hub. The GitHub commands match.
- `get_skill` and the prompts show merged learnings under "Crew learnings", from a bundled file checked against the pin.

## 0.3.2

- Security fixes to `suggest_improvement` (0.3.1 was never published; it is folded in here):
  - Every preview hands out a random, single-use approval token (valid 5 minutes) bound to that exact agent and text.
    `confirm: true` sends only with the matching `approval` token; a used, expired or mismatched token sends nothing and
    shows a fresh preview.
  - Where the AI tool supports MCP elicitation, the tool also asks the user directly before sending.
  - The text is normalised (NFKC) and invisible format, private-use and control characters are removed before the
    checks, the preview and the send.
  - The GitHub CLI route uses a random end marker for every call and a code fence longer than any backtick run in the
    text.

## 0.3.1 (unreleased, folded into 0.3.2)

- New tool `suggest_improvement` (agent, text, confirm): send one general improvement for a crew member back for review.
  Without `confirm: true` it only shows the exact text; with it, it posts `{agent, text}` to
  https://signup.xtarvrse.com/suggest. Emails, links and keys are refused on your machine first. While suggestions are
  not open yet it says so and shows GitHub CLI commands to open a pull request yourself (the server never runs them).
- `confirm: true` sends only text that the same session showed first; otherwise it shows the text again and sends
  nothing.
- Bundled catalogue moved to hub tag `catalog-v3`: every crew member's SKILL.md now has "Improve the crew".

## 0.3.0

- Sign-up is open: `join`, the dashboard box and the one-time tip post to https://signup.xtarvrse.com (double opt-in,
  unsubscribe link in every email). Privacy notice: https://bhaweshtibrewal.com/ai-agents/privacy/.
- Bundled catalogue moved to hub tag `catalog-v2`: every crew member's SKILL.md now has "Bring in another crew member".
- Includes the unreleased 0.2.1 wording below (0.2.1 was never published; it is folded into 0.3.0).

## 0.2.1 (unreleased, folded into 0.3.0)

- Wording: the crew is 115 AI agents, each one the lead for its own job. Frontier Mode is the operating mode any agent
  can run in (package description, server.json and README).

## 0.2.0

- `bhaweshtibrewal-crew join`: opt in to news about new crew members. It asks for your email (name and company are
  optional), prints exactly what it will send and where, and sends only after you type `yes`. Needs an interactive
  terminal.
- The local dashboard can show an optional "Get new AI agents first" box. It posts to the dashboard itself (same
  token, host and origin checks), which forwards the fields once.
- A one-line tip about `join` on the first list, search, suggest or install reply on a machine, shown once (a flag file
  in the data folder). `CREW_NO_TIPS=1` turns it off.
- Sign-up is not open yet: the endpoint URL is empty, so `join` says so and sends nothing, the dashboard shows no box
  and no tip is shown. Nothing leaves your machine unless you submit it.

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
