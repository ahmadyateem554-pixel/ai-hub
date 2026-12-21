# AI Hub — Decision and change log

This file records every round of work on AI Hub so far: what the owner asked for, what was decided, why, what
was tried and dropped, how each change was tested, and what was not verified.

**How this log is organised**

- Work is grouped into **rounds**. A round starts with a request from the owner and ends when the result was
  reported back. Rounds are in date order.
- Each round has a short paraphrase of the request, then numbered entries. Each entry gives:
  - **Decision / change**: what was done.
  - **Why**: the reason.
  - **Alternatives**: options considered or rejected, when there were any.
  - **Tested**: how it was checked, and the result.
  - **Not verified**: what was left unchecked.
- After the rounds come four summary sections: [Strategies tried](#strategies-tried),
  [Standing rules](#standing-rules), [Open items](#open-items-and-things-not-yet-verified) and a short
  [glossary](#glossary).
- All dates are in 2026. Times are not given; the order inside a day follows the conversation.
- All work was done by Claude Code (the coding assistant) together with the project owner. "The owner" means the
  person who asked for AI Hub. "Subagent" means a helper agent that Claude Code started for part of the work.
- Paths are written with `%USERPROFILE%` and `%LOCALAPPDATA%` instead of real user folders.
- "(not recorded)" marks a detail the working notes do not contain.

**Keep this log current.** Every change to AI Hub, however small, gets an entry here and is pushed to the public
repository straight away (see [Standing rules](#standing-rules)).

---

## Contents

- [Round 1 — Master plan and first build (2026-12-04)](#round-1--master-plan-and-first-build-2026-12-04)
- [Round 2 — "Why a browser page?" and how to sign in (2026-12-04)](#round-2--why-a-browser-page-and-how-to-sign-in-2026-12-04)
- [Round 3 — First real runs with all three AIs (2026-12-04)](#round-3--first-real-runs-with-all-three-ais-2026-12-04)
- [Round 4 — A specialist council inside every seat (2026-12-04)](#round-4--a-specialist-council-inside-every-seat-2026-12-04)
- [Round 5 — Claude runs code checks; Claude usage meter (2026-12-04)](#round-5--claude-runs-code-checks-claude-usage-meter-2026-12-04)
- [Round 6 — Seven fixes, including real file editing (2026-12-08)](#round-6--seven-fixes-including-real-file-editing-2026-12-08)
- [Round 7 — Final check sends problems back for fixing (2026-12-08)](#round-7--final-check-sends-problems-back-for-fixing-2026-12-08)
- [Round 8 — Server exit code question (2026-12-13)](#round-8--server-exit-code-question-2026-12-13)
- [Round 9 — Six refinements: mid-run messages, no time limit, live view, cheaper models, new map (2026-12-16)](#round-9--six-refinements-2026-12-16)
- [Round 10 — Any mix of AIs, Setup wizard, desktop app (2026-12-17)](#round-10--any-mix-of-ais-setup-wizard-desktop-app-2026-12-17)
- [Round 11 — Copilot sign-in fix, connectors, catalog for forks (2026-12-17)](#round-11--copilot-sign-in-fix-connectors-catalog-for-forks-2026-12-17)
- [Round 12 — AIs and Connectors tabs, Full control switch, faster Setup, Copilot usage (2026-12-17)](#round-12--ais-and-connectors-tabs-full-control-switch-faster-setup-copilot-usage-2026-12-17)
- [Round 13 — "Singularity" task map (2026-12-17)](#round-13--singularity-task-map-2026-12-17)
- [Round 14 — Decision log, documentation and public repository (2026-12-21)](#round-14--decision-log-documentation-and-public-repository-2026-12-21)
- [Strategies tried](#strategies-tried)
- [Standing rules](#standing-rules)
- [Open items and things not yet verified](#open-items-and-things-not-yet-verified)
- [Glossary](#glossary)

---

## Round 1 — Master plan and first build (2026-12-04)

**Request.** The owner asked for a master plan and a working build of "AI Hub": a local app that connects their
Claude, ChatGPT and Gemini subscriptions. Claude (the strongest Claude model) is the orchestrator. It picks which AI,
model and effort each task gets, everyone's work gets reviewed, the AIs may challenge each other, and Claude does the
final check. The screen should have a chat area, a chats sidebar on the left, provider usage tabs side by side on top
(5-hour and weekly usage), a composer with folder and file attach at the bottom, and a "cool" task map on the right.
It must not cost more than the subscriptions already paid for.

The owner started this with the `specialist-council` skill, so the work was split across helper agents: a
researcher, a screen builder, a server builder and an independent reviewer.

### 1.1 Drive each company's official command-line tool, never an API key

- **Decision / change:** AI Hub runs each vendor's own CLI (Claude Code `claude`, OpenAI Codex `codex`, and Google's
  Gemini seat) as a child process. Each CLI signs in with the owner's existing subscription.
- **Why:** the owner must not pay extra. API keys bill per token; the CLIs draw from the subscription limits the
  owner already has.
- **Alternatives:** paid API keys (rejected: extra cost). Logging in to the web apps from inside AI Hub (rejected:
  AI Hub never handles passwords).
- **Tested:** see 1.9 and later rounds.
- **Not verified:** nothing at plan time.

### 1.2 Use Antigravity (`agy`) for the Gemini seat, still labelled "Gemini"

- **Decision / change:** the Gemini seat runs Google's Antigravity CLI, `agy`. The UI label stays "Gemini" and the
  internal id stays `gemini`.
- **Why:** research found that Google stopped subscription use of Gemini CLI on 2026-06-18 and replaced it with
  Antigravity.
- **Alternatives:** Gemini CLI (dropped: no subscription sign-in any more).
- **Tested:** in Round 3, once `agy` was installed.
- **Not verified:** terms of use. An unofficial reply on Google's developer forum says using `agy` as a worker under
  another orchestrator is not allowed on consumer plans. The owner was told to confirm with Google. This is still
  open.

### 1.3 Write PLAN.md as the contract between the two builders

- **Decision / change:** `PLAN.md` holds the flow, screen layout, architecture, security rules and the full REST + SSE
  (server-sent events) contract in section 5. Phases: an MVP now; later session resume, approvals in the UI,
  limit-aware scheduling, image previews and desktop packaging.
- **Why:** the screen and the server were written in parallel by two subagents; one written contract let them fit
  together.
- **Tested:** the frontend builder checked every endpoint, event and field name against PLAN.md section 5 by
  reading.

### 1.4 Node built-ins only, no dependencies

- **Decision / change:** the server uses only Node 24 built-ins: `http`, server-sent events, `child_process` with
  `shell:false`. The screen is plain HTML, CSS and JavaScript with no framework.
- **Why:** nothing extra to install, fast to build, easy to audit.
- **Alternatives:** a web framework or React (not chosen; not needed for this size).

### 1.5 Run flow: plan, execute, cross-review, one revision, final check

- **Decision / change:** `orchestrator.js` `startRun` does:
  1. Plan: Claude on opus at high effort, with `--json-schema` so the plan comes back as JSON.
  2. Execute: tasks respect `dependsOn`; independent tasks run in parallel, but only one call per provider at a time.
  3. Cross-review: a different AI reviews each result and answers AGREE or CHALLENGE.
  4. One revision: challenged work is revised once, then re-reviewed.
  5. Final check: Claude on opus writes the answer the owner sees.
- **Why:** this is the owner's "QA, challenge each other, reach agreement, Claude does the final check" request. One
  revision round stops endless arguments.
- **Other small choices:** `MAX_TASKS = 6` per plan; a `fallbackPlan` when the planner's JSON cannot be used;
  `hasCycle` rejects circular dependencies.

### 1.6 Server design (`server.js`)

- **Decision / change:**
  - Binds to `127.0.0.1` on port `4317` (override with `PORT`).
  - Serves `public/` with path-traversal protection.
  - Implements the PLAN routes plus `GET /api/events` (SSE) with a 15-second heartbeat.
  - Rejects requests whose `Host` header is not local, and non-GET requests from a foreign `Origin` (HTTP 403).
  - Caps JSON bodies at 1 MB and uploads at 50 MB.
  - Saves each chat as `data/chats/<id>.json`; the title is the first 60 characters of the first message.
  - `AIHUB_DATA` moves the data folder (added by the server builder).
- **Why:** only the owner's own browser should be able to drive the app, and nothing should be reachable from other
  computers.

### 1.7 Provider adapters (`providers.js`)

- **Decision / change:** one adapter per provider with the shape `{id, name, detect(), run({...}), usage()}`, plus
  `STRENGTHS`, `MODELS`, `normalize()` and `providersInfo()`.
  - Binaries are found with `where.exe` and started with `shell:false`.
  - On abort or timeout, the whole process tree is killed with `taskkill /T /F`.
  - A hard per-call timeout of 20 minutes (this was later replaced; see Round 9).
  - `AIHUB_FAKE=1` swaps in fake adapters so the app can be tested without any AI.
- **Why:** the orchestrator stays provider-neutral; fake mode makes the end-to-end test free and repeatable.
- **Not verified at the time:** the Codex and `agy` flags and output shapes were written from documentation only;
  they were marked UNVERIFIED in code comments until Rounds 2 and 3.

### 1.8 Screen design (`public/`)

- **Decision / change:** a dark "mission control" look with glass panels, a grid, provider accent colours,
  responsive drawers and a reduced-motion override.
  - Usage tabs side by side with ring gauges and bars.
  - A run card built from events; saved chats are rebuilt from the stored events.
  - Escape-first markdown: all dynamic text goes through `esc()`, and links are allowed only for `http(s)`.
  - An animated SVG task map (orchestrator "crown" in the centre, linked to the three AIs and their tasks).
  - A built-in demo simulator (`?demo=1`) that plays a 4-task plan with a challenge, a revision and a final answer,
    using no quota.
  - Provider glyphs are Unicode symbols.
- **Why:** the owner asked for a "cool" look; demo mode lets anyone see the app without spending quota.

### 1.9 First tests

- **Tested:**
  - `node --check` on every file passed.
  - `node test/smoke.js` passed. It checks the providers shape, chat create and save, event order (t2 does not start
    before t1 is done), a CHALLENGE → revise → re-review round, Host 403, foreign Origin 403, same-origin POST 200, and
    that path traversal does not return 200.
  - Demo mode in a narrow browser panel (about 800 px): tabs, run card, reviews and map all showed.
  - Stop button: stopped a stuck real run and left no background processes.
- **Not verified:** the layout at full width; real Codex and Gemini runs (neither was installed yet).

### 1.10 Bug: an expired Claude sign-in made the app hang

- **Decision / change:** Claude's `detect()` now runs `claude auth status` and reads `"loggedIn": true`. If signed
  out, the Claude tab says "Installed but not ready — Run `claude auth login`".
- **Why:** the real `claude -p` call froze instead of reporting "OAuth session expired". The root cause was the
  expired login; the freeze itself looked like it came from one of the owner's own Claude Code plugins.
- **Small bug found while fixing:** the code read `auth.stdout`, but the helper returns `auth.out`. Fixed.
- **Tested:** the tab showed the right message; after the owner ran `claude auth login`, Claude showed ready.

### 1.11 Bug: task-map labels overlapped

- **Decision / change:** the task bubble radius changed from 46 to 62 and the Gemini node moved from y=348 to y=326.
- **Why:** task bubbles covered the AI names ("CHATGPT" was half hidden).
- **Tested:** checked visually in demo mode.

### 1.12 Independent code review and fixes

An independent reviewer subagent checked the code. Its findings and what was done:

| # | Finding | Severity | Done |
|---|---|---|---|
| 1 | If saving a chat failed at run end (Windows `EPERM` when OneDrive or antivirus locks the file), the chat stayed "running" forever | Blocker (reproduced) | Fixed: `flush()` retries the rename on `EPERM`/`EBUSY`/`EACCES` with a short back-off, then falls back to writing in place; event handling is wrapped in try/catch so the run is always closed and broadcast. Re-tested with the reviewer's harness. |
| 2 | A planner-chosen Gemini model such as `--yolo` would be passed to `agy` as a flag | Security | Fixed: model names must match `/^\w[\w.-]*$/`; values are passed as `--model=x`; a prompt starting with `-` is prefixed with "Task: ". |
| 3 | `agy` had no read-only mode, yet could be picked as a reviewer | Security | Fixed: Gemini is never chosen as a reviewer. |
| 4 | Task ids like `__proto__` broke runs and the map (prototype pollution) | Should fix (reproduced) | Fixed: `validatePlan` renames all tasks to t1..tN and remaps `dependsOn`. This also stops ids clashing with node names like `claude`. |
| 5 | Other websites could frame the page and click Send | Security | Fixed: `X-Frame-Options: DENY`, `Content-Security-Policy: frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`. |
| 6 | The UI could get stuck showing Stop | Should fix | Fixed: running state comes from whether the run has ended; a failed cancel resets the state with "Run is no longer active". |
| 7 | A slow first `/api/providers` call (over 3 s) silently switched to demo mode | Should fix | Fixed: demo mode only for `?demo=1` or when the server is unreachable. |
| 8 | Every log chunk was saved, so chat files and memory grew without limit | Should fix | Fixed: logs are merged into one entry per task, capped at `LOG_CAP = 20000` characters. |
| 9 | Line buffer had no cap | Nit | Not done. |
| 10 | The `cmd.exe` fallback rejects newlines, so `agy` would fail if installed as a `.cmd` | Nit | Not done. |
| 11 | No auth token on the local server; any local program could start runs | Nit (threat model) | Not done; reported to the owner. |
| — | Orphan processes on server exit; per-run locks | Nit | Not done. |

- **Small bug found while fixing:** an inline comment inside the `normalize` ternary broke the syntax. Fixed.

### 1.13 Build notes

- The frontend and backend subagents both lost their network connection (`ENOTFOUND`) partway through. They were
  resumed and kept their earlier work.
- The build used four helpers and about 6.2 million tokens, 5.2 million of them cache reads.
- Delivered files: `PLAN.md`, `README.md`, `server.js`, `providers.js`, `orchestrator.js`, `public/index.html`,
  `public/style.css`, `public/app.js`, `start.cmd` (starts the server and opens the browser),
  `tools/claude-statusline.js` (writes Claude usage for the meter; opt-in), `test/smoke.js`.

---

## Round 2 — "Why a browser page?" and how to sign in (2026-12-04)

**Request.** The owner asked why AI Hub is a "network extension" (a page in the browser) and not an app they can
open, and how to sign in to Claude, ChatGPT and Gemini "on the application itself". They had the ChatGPT and Claude
desktop apps and were downloading Antigravity.

### 2.1 Explain the local web page; offer two packaging options

- **Decision / change:** explained that `127.0.0.1:4317` is the owner's own computer and nothing goes to the
  internet. Offered a quick app-window shortcut, or a full desktop app later.
- **Why:** a local web page needed nothing extra installed and was fastest to build.
- **Outcome:** the full desktop app was built in Round 10.

### 2.2 Sign-in happens once, in each CLI, not inside AI Hub

- **Decision / change:** documented one-time sign-in commands: `claude auth login`; Codex `codex login`;
  Antigravity `agy`.
- **Why:** AI Hub never handles passwords; each vendor's own login keeps credentials with the vendor's tool.
- **Alternatives:** sign-in buttons that open a terminal with the command typed were offered here and built in
  Round 10.

### 2.3 Use the Codex engine bundled inside the ChatGPT/Codex desktop app

- **Decision / change:** `resolveBin` falls back to the newest `%LOCALAPPDATA%\OpenAI\Codex\bin\*\codex.exe`
  when no global `codex` is on PATH.
- **Why:** the owner showed a screenshot of the Codex desktop app. The earlier check had only looked for a separately
  installed command and missed the copy inside the app, which is already signed in with ChatGPT.
- **Alternatives:** `npm i -g @openai/codex` then `codex login` (kept in the README as a fallback).
- **Tested:** a real Codex call answered a test question correctly ("ok 391" for 17×23) in about 13 seconds, and
  AI Hub read real ChatGPT 5-hour and weekly usage from Codex's session logs. The smoke test still passed.

---

## Round 3 — First real runs with all three AIs (2026-12-04)

**Request.** The owner signed in to Claude and installed Antigravity, and asked for real runs.

### 3.1 The Antigravity desktop app is not the `agy` CLI

- **Decision / change:** gave the official installer command
  `irm https://antigravity.google/cli/install.ps1 | iex` (run by the owner, not by Claude Code).
- **Why:** the owner had installed the Antigravity desktop IDE, which does not include the command-line tool.
- **What happened:** the first install attempt failed with "the process cannot access the file ... agy.exe because
  it is being used by another process". The likely cause was Windows Defender scanning the new 80 MB file. Advice was
  to run it again; the second attempt worked.
- **Other small choice:** AI Hub finds `agy` at its default location `%LOCALAPPDATA%\agy\bin\agy.exe` even if the
  server started before the install.

### 3.2 `agy` output did not match its documentation

- **Decision / change:** the parser now unwraps `{"event": ..., "<event>": {...}}`, reads `step_update` events with
  `agent_response` text deltas, and takes the final `result.response`.
- **Why:** the real stream wraps every event one level deeper than the docs show.
- **Tested:** a real test question returned the right answer ("ok 733") in about 11 seconds.

### 3.3 Gemini usage meter from `agy usage`

- **Decision / change:** the Gemini tab parses `agy usage` (rows "Five Hour Limit Remaining" and "Weekly Limit
  Remaining") into used percent and reset time.
- **Why:** the plan had expected Gemini usage to be unknown; `agy usage` turned out to report it.
- **Tested:** the tab showed real numbers.

### 3.4 Gemini runs in "accept edits" mode, never with checks off

- **Decision / change:** worker calls use `--mode=accept-edits`; read-only roles use `--mode=plan`.
- **Why:** the owner forbids permission-bypass flags.

### 3.5 Claude runs without the owner's plugins (`--safe-mode`)

- **Decision / change:** every Claude call gets `--safe-mode`. A code comment records the owner's decision and that
  the specialist council is the first plugin to add back.
- **Why:** the owner's installed Claude Code plugins and hooks loaded on every call. A Claude call took 287 seconds
  with them and 6 seconds without. They also injected extra lines into replies and created folders such as
  `.briefs/` and `.claude-flow/` in the work folder.
- **Owner's choice (paraphrased):** start without the extra plugins, and add only the specialist council to each AI
  for now.
- **Tested:** planning dropped from almost 6 minutes to 29 seconds.

### 3.6 First real run: Claude + ChatGPT (FizzBuzz)

- **Tested:** Claude judged the task trivial and gave it to ChatGPT on a cheap model at low effort. ChatGPT wrote the
  files, Claude reviewed and agreed, the final check passed, and Claude Code ran the files to confirm the output. The
  run took 18 minutes, almost all of it the plugin slowdown fixed in 3.5.

### 3.7 First three-AI run (James Webb Space Telescope fact sheet) failed in part

- **What happened:** Gemini's research task failed. It tried to fetch web pages with a shell command, which `agy`
  denies when no one is there to approve it. The page-building and QA tasks depended on it and never ran. The final
  check reported this honestly ("run incomplete, only telescope.svg exists").
- **Fixes:**
  - Gemini gets a tool-rules preamble: use `search_web` and `read_url_content` for research; `view_file`,
    `write_to_file` and `replace_file_content` for files; `generate_image` for images; no shell commands.
  - A failed non-Claude task is handed to Claude once (sonnet, medium), and the map shows it as "reassigned".
- **Tested:** Gemini alone returned two real facts with NASA and ESA sources in 72 seconds.

### 3.8 Refused: re-running Gemini with permission checks off

- **Decision:** not done.
- **Why:** the final check suggested it, but it would let Gemini run anything on the computer without asking. This
  breaks the no-bypass rule.

### 3.9 Bug: reviewers wrote notes into the owner's own Claude plans folder

- **Decision / change:** read-only Claude roles moved from `--permission-mode plan` to the default mode with Edit,
  Write, NotebookEdit and ExitPlanMode disallowed.
- **Why:** plan mode saved a planning note into `%USERPROFILE%\.claude\plans\`, which belongs to the owner's own
  Claude Code, not to AI Hub.
- **Tested:** a Claude reviewer was asked to write a file; the write was refused and no note appeared. The smoke test
  passed.
- **Clean-up:** the stray note was deleted in Round 4, after the owner approved.

### 3.10 Second three-AI run succeeded

- **Tested (about 7 minutes):** Claude planned in 31 seconds; Gemini researched 5 facts with NASA sources using its
  own web tools; ChatGPT drew the telescope; Claude built `index.html`.
  - Claude challenged ChatGPT's first drawing (overlapping mirror segments); ChatGPT fixed it.
  - ChatGPT challenged Gemini's research twice (broken links, an out-of-date "earliest galaxy" claim); Gemini fixed
    both.
  - ChatGPT approved Claude's page. The final check listed three small leftovers that did not block the result.
  - The finished page was opened in the browser and checked.
- **Also updated:** the README got the exact `agy` install command and the note that Gemini usage comes from
  `agy usage`.

---

## Round 4 — A specialist council inside every seat (2026-12-04)

**Request.** The owner approved deleting the stray plans note. They asked that Claude Code, ChatGPT Codex and Gemini
each work like the `specialist-council` skill, with Claude as the main AI. Hallucinations should be eliminated, and
Claude should always review, even after others have.

### 4.1 Delete the stray plans note

- **Decision / change:** deleted the note from the owner's Claude plans folder.
- **Why:** the owner approved it ("if we don't need it anymore, feel free to delete it").

### 4.2 How each seat gets the council

- **Decision / change:**
  - **Claude:** loads the real specialist-council plugin (about 60 specialist agent types) and nothing else, using
    `--setting-sources project,local --strict-mcp-config --plugin-dir <council folder>`. The council folder can be
    moved with `AIHUB_COUNCIL_DIR`; if it is missing, Claude runs without it.
  - **ChatGPT (Codex) and Gemini (`agy`):** get the council method written into the task prompt and start real helper
    agents with their own built-in subagent tools.
- **Why:** the owner's other plugins stay off (calls stay fast, about 8 seconds). Nothing is installed into the
  owner's global Codex or Antigravity settings.
- **Alternatives:** installing the council globally into Codex and `agy` (offered, not done).
- **Tested:** each of the three seats started a helper agent, and each helper answered correctly.

### 4.3 Council and accuracy rules for every task

- **Decision / change:**
  - Team size: a trivial one-step task is done alone; any other task must use at least one independent checker agent
    (fact-checker or challenger); multi-part work gets 2–3 specialists.
  - Facts: every claim needs a source the AI opened or a check it ran; anything unconfirmed is marked UNVERIFIED; it
    may never invent links, numbers or file contents.
  - Reviews: every task is reviewed by Claude, plus ChatGPT when ChatGPT did not do the task. Reviewers open the files
    and cited links. If Claude's review fails to run, that counts as a CHALLENGE, not a pass.
  - Final check: Claude spot-checks facts against their sources even when all reviewers agreed, and lists anything
    still unverified.
- **Why:** the owner asked for no hallucinations and for Claude to always review. Nothing can promise zero, so the
  answer always says what was and was not verified.

### 4.4 Tightened the checker rule after the first test

- **Tested (planets page):** this ran before the checker rule existed. All three AIs chose to work alone, which the
  original council rule allowed for short tasks. Reviews still caught real errors (Saturn's rings given as 100 m
  thick; NASA says about 10 m). The run took 25 minutes against about 7 before.
- **Decision / change:** made the independent checker mandatory for any non-trivial task.
- **Tested (moons table and chart):** a checker agent ran; ChatGPT caught a wrong Ganymede diameter, Claude corrected
  it, and the final check confirmed all six diameters against NASA JPL's data.

### 4.5 Claude workers get web access

- **Decision / change:** `WebFetch` and `WebSearch` are allowed for every Claude call.
- **Why:** the moons run showed that only reviewers could open web pages.
- **Tested:** a Claude worker fetched a NASA page.

### 4.6 Left blocked on purpose: Claude workers running code

- **Decision:** at this point Claude workers could not run code checks; ChatGPT ran them inside its sandbox.
- **Why:** Claude had no sandbox to contain what the code does. This was changed in Round 5.

---

## Round 5 — Claude runs code checks; Claude usage meter (2026-12-04)

**Request.** The owner pointed out that the Claude app can run code checks on its own and asked how to solve it.
They also noticed the Claude tab had no usage or reset time.

### 5.1 Claude workers use auto mode

- **Decision / change:** Claude workers run with `--permission-mode auto`. Reviewers and the final check stay
  read-only.
- **Why:** auto mode lets Claude run ordinary commands (checks, tests) while a built-in safety check blocks risky
  ones. It is not a bypass flag.
- **Tested:** a Claude worker wrote `mul.js`, ran a syntax check (passed), and ran the code, which printed `42`. Asked
  to run `rm -rf` on folders that included its own working folder, it refused.

### 5.2 Claude usage comes from Claude itself

- **Decision / change:** AI Hub reads the 5-hour and weekly limits from the `rate_limit_event` that every Claude
  stream reports. If the numbers are missing or more than 30 minutes old, it makes one tiny call on the smallest model
  (haiku) to refresh them, and repeats that in the background every 30 minutes.
- **Why:** the old method needed the owner to add a status-line setting to their Claude configuration, and it only
  updated while a terminal Claude session was open.
- **Alternatives:** the status-line helper `tools/claude-statusline.js` stays as an optional extra.
- **Tested:** all three tabs showed real usage and reset times.
- **Not verified:** a full three-AI run after these two changes; each was tested on its own.

---

## Round 6 — Seven fixes, including real file editing (2026-12-08)

**Request.** Seven items: (1) edit a sent message without stopping; (2) a progress bar with time left; (3) chats
grouped by project; (4) stop using very high models so much, especially for ChatGPT, with strong models only for
limited tasks; (5) paste and drag images; (6) "continue" after a disconnect or Stop should know what to continue
(it had gone back to an old "17×23=391" test); (7) real file editing like Claude Code, "the overall goal".

**Assumption written in the brief:** "project" means the folder attached to a chat.

### 6.1 Edit a sent message

- **Decision / change:** `POST /api/chats/:id/edit {index, text}` cancels the active run, waits for it to end, drops
  that message and everything after it, and runs again. A `dropped` set ignores late events from the dropped run.
- **Why:** matches how editing works in the Claude app.
- **Bug found:** a dropped run reappeared because its `usage` event arrived after `run_end`. Fixed by the `dropped`
  set.
- **Tested:** with simulated AIs.
- **Not verified:** editing while a real AI run is in progress.

### 6.2 Progress bar with time left

- **Decision / change:** progress counts planning as about 8%, tasks as about 82% and the final check as about 10%.
  Time left = elapsed × (1 − f) / f. Shown on the run card and above the composer, refreshed every 5 seconds.
- **Why:** a simple linear estimate needs no history and is honest about being rough.
- **Tested:** with simulated AIs.

### 6.3 Chats grouped by project

- **Decision / change:** each chat stores its `folder`. The sidebar groups chats by folder, with collapsible groups
  (state saved in the browser under `aihub.shutGroups`) and a `+` button for a new chat in that project. Changing the
  folder saves it with `PATCH /api/chats/:id`.
- **Bug found:** the folder path was not escaped correctly in PATCH. Fixed by sending a resolved path.
- **Tested:** with simulated AIs. One of the owner's existing chats was attached to its project folder.

### 6.4 Model tiers (first version)

- **Decision / change:** four tiers, chosen per task by the planner:

  | Tier | Claude | ChatGPT (Codex) | Use |
  |---|---|---|---|
  | Top | fable | gpt-6.2-astra | at most 1 task per run |
  | Assess | opus | gpt-6.2-sol | judging, complex work |
  | Execute | sonnet | gpt-6.2-sol | doing the work |
  | Scout | haiku | gpt-6-luna | quick lookups |

  - Effort is capped at "high" (`PLAN_EFFORTS = ['low','medium','high']`).
  - Reviews run on the execute tier: Claude at medium, Codex at low.
  - `validatePlan` clamps effort and moves any second top-tier task down to assess.
- **Why:** the owner's own suggestion (fable for complex tasks, opus to assess, sonnet to execute, haiku to scout).
- **Tested:** in the real run in 6.7 the planner chose gpt-6.2-sol at medium and haiku at low; no top tier was used.
- **Note:** revised again in Round 9 because ChatGPT and Gemini quota was still draining.

### 6.5 Paste and drag images

- **Decision / change:** images can be pasted or dropped into the composer. Pasted files are named
  `pasted-<timestamp>.png`, stored with the message, and shown as thumbnails via `GET /api/uploads/:name` (images
  only). Codex receives them with `-i <file>`.
- **Tested:** real Codex identified a pasted image correctly ("Coral").

### 6.6 Resume and "continue"

- **Decision / change:**
  - The server rebuilds the earlier run's state from its saved events (plan with each task's prompt, task status,
    outputs and logs).
  - **Exact resume:** if every unfinished task has its prompt, the plan is reused, finished tasks are kept as done,
    and only the rest re-run. Otherwise the planner replans with the earlier run's context.
  - A pattern (`CONTINUE_RE`) recognises "continue"-type messages.
  - At server start, runs with no `run_end` are marked "interrupted".
  - The last 8 messages of the chat go to the planner as history.
  - A Resume button appears on the latest run that ended without finishing.
- **Why:** the planner had no memory of the stopped run, so "continue" picked up an unrelated old test.
- **Bugs found:** the Resume button stayed on an older card after a new run started (fixed by re-rendering all runs
  on start and end); runs without a final answer were drawn at the end (fixed by sorting the transcript by time).
- **Tested:** a simulated interrupt; checked against the owner's real stopped chat (two tasks kept as done, four
  treated as unfinished).
- **Not verified:** resume after a real internet drop.

### 6.7 Real file editing

- **Decision / change:**
  - Every worker prompt gets edit rules: make the actual changes in the project folder, run the project's checks, and
    list every changed file.
  - The planner prompt is implementation-first: a direct change needs 1–2 implementation tasks, not a research
    pipeline.
  - AI Hub snapshots the folder (size and modified time of each file, skipping `.git`, `node_modules` and similar)
    before and after each task, and emits `files_changed` per task and per run.
- **Tested (real run, about 4 minutes):** a small test project had a bug in `cart.js`. Codex fixed the `total()` loop
  (it started at index 1), added `discount(items, pct)` with input checks, wrote `test.js` and ran it until it passed;
  Claude (haiku) updated README.md. Claude Code ran `node test.js` afterwards and it printed "Cart tests passed." The
  changed files were listed per task and for the whole run.
- **Gaps found:** reviewers and the final check are read-only, so they check code by reading it; the final check found
  an unneeded note in the generated README but could only suggest a fix. This led to Round 7.

### 6.8 Other bugs fixed in this round

- Git Bash heredocs turned `\\n` into real newlines and broke strings in `orchestrator.js`. Fixed by editing with the
  Edit tool and splicing replacement blocks from a scratch file.
- The background server had stopped (exit code 4) between sessions. Restarted.

### 6.9 PLAN.md updated

- PLAN.md now describes the new flow, resume, tiers and events (`files_changed`, `task_output`, `run_start` with
  `folder` and `resume`, `plan` with `request` and per-task `prompt`).

---

## Round 7 — Final check sends problems back for fixing (2026-12-08)

**Request.** Asked whether the final check should send problems back to a worker, the owner answered "Yes, add it".

### 7.1 Fix-back step

- **Decision / change:** when the final check finds a problem it can describe exactly, it ends its reply with a list
  naming the task and the change. `parseFixes` reads the list. Each fix goes to that task's worker on the same cheap
  model; the worker re-runs the project's checks; the final check then looks once more. At most once per run.
- **Why:** the final check stays read-only (safer), and the "at most once" rule prevents loops.
- **Tested:** with simulated AIs, a run needing a fix sent it, picked up the file change and re-checked; a run without
  fixes was unchanged. With real Claude, a folder with a planted mistake (README documented a `sub()` function that
  does not exist) was caught, and the fix list was written in the right form and parsed correctly.
- **Not verified:** a full real run where a worker actually makes a fix. The real run done had nothing to fix.

### 7.2 Bug: a Claude worker marked "failed" despite doing the work

- **Decision / change:** if Claude's final `result` is empty, AI Hub keeps the text Claude already streamed instead of
  discarding it.
- **Why:** Claude Code sometimes ends with an empty result even after editing files and writing a report.

---

## Round 8 — Server exit code question (2026-12-13)

**Request.** The owner asked about an earlier remark that the server had "also" stopped.

- **Explanation:** an earlier background server had stopped with exit code 4 between sessions. It was not a crash;
  the log showed no error. Code 4 appears when the chat session that started the background program closes.
- **Outcome:** the owner had started AI Hub themselves with `start.cmd`, so it no longer depended on the chat session.
- No code changed.

---

## Round 9 — Six refinements (2026-12-16)

**Request.** (1) Refine AI Hub; (2) send a message after the first prompt without stopping, and have it reviewed;
(3) remove the 30-minute time limit that forced pressing Continue; (4) make the live logs readable, with quick
per-task status summaries; (5) refine models again, because ChatGPT and Gemini usage drains fast (Claude matters
less, but trim it too); (6) make the task map fun, interactive and creative.

**Assumptions written in the brief:** a mid-run message is folded into the running work instead of restarting; a
stall guard replaces the total time limit.

### 9.1 Messages during a run ("notes")

- **Decision / change:**
  - While a run is going, Send becomes **"Add to run"**, and Stop gets its own button.
  - `startRun` returns `steer(text, files)`. The message goes to tasks that have not started yet.
  - Reviewers CHALLENGE finished work that ignores it, so it gets revised.
  - The final check must confirm each message was handled; an unhandled one becomes a fix.
  - A message that arrives during the final check, or right after Stop, starts a follow-up run on its own.
  - The UI shows the message as a toast and lists it under "You added:" in the run card.
- **Why:** the owner wants to add instructions without losing work in progress. Editing and re-running stays for
  "I sent it wrong".
- **Tested:** with simulated AIs, a mid-run message reached the final check; a late one started a follow-up run; a
  message right after Stop ran. The smoke test now covers mid-run messages.

### 9.2 No total time limit; idle guard only

- **Decision / change:** the hard per-call timeout was removed. A CLI is stopped only if it prints nothing at all for
  60 minutes (`IDLE_MS`, change with `AIHUB_IDLE_MINUTES`). The timer resets on any output. The error reads "stopped:
  no output for 60 minutes (looked hung)".
- **Why:** long real work was being cut off and needed a manual Continue. The idle guard still catches a hung tool.
- **Note:** the original backend comment said 20 minutes; the owner experienced it as about 30 minutes. The exact
  value in effect just before this change is (not recorded).

### 9.3 Readable live view

- **Decision / change:**
  - Each task shows one plain line of what it is doing ("Editing cart.js", "Running tests: node test.js", "Waiting for
    Draft to finish"), with a timer.
  - A **"Right now"** box sums up every busy AI.
  - "Steps" lists recent actions; raw output is folded away behind a toggle.
  - The lines come from each CLI's own tool events (`task_activity` events), so they cost no extra quota. Saved
    activity is capped at 40 entries per task.
- **Why:** the raw logs were hard to read.

### 9.4 Cheaper models for ChatGPT and Gemini

- **Decision / change:**

  | Tier | Claude | ChatGPT (Codex) | Gemini (agy) |
  |---|---|---|---|
  | Top | fable | gpt-6.2-sol | gemini-4-neon-medium |
  | Assess | opus | gpt-6.2-sol | gemini-4-neon-low |
  | Execute | sonnet | gpt-reserve | gemini-4-hydrogen-medium |
  | Scout | haiku | gpt-6-luna | gemini-4-hydrogen-low |

  - Maximum effort: Claude high; ChatGPT, Gemini (and later Copilot) medium.
  - gpt-6.2-astra and Gemini Carbon are never chosen by a tier.
  - `validatePlan` maps any model outside the tiers to the execute tier (tested: astra became gpt-reserve, a second
    fable became opus).
  - New "quota budget" rule in the planner: give ChatGPT or Gemini a task only when their strength clearly matters
    (running code and images; web research and long documents), default them to scout or execute at low effort, and
    give everything else to Claude.
  - ChatGPT no longer cross-reviews scout-tier tasks; Claude reviews those on haiku at low effort, and other tasks on
    sonnet at medium.
  - Gemini: the model slug already carries its effort level, so `--effort` is no longer passed.
- **Why:** the owner's ChatGPT and Gemini quotas were draining. Sources for the model roles: Codex's own model list
  (`gpt-reserve` is described as a "fast and affordable agentic coding model"), and Google's posts on Gemini 4
  (Hydrogen fast and cheap, Neon mid, Carbon strongest).
- **Tested:** `gpt-reserve` was confirmed to run through Codex.

### 9.5 Task map as a solar system

- **Decision / change:** the orchestrator is a sun with a gold progress ring; ChatGPT, Gemini and Claude-as-worker are
  planets in slow orbit; tasks are moons that spin while working, get a purple inspection drone in review and become
  gold stars when done; messages fly as comets; each planet has a speech bubble showing its current activity; hover
  shows a detail card; clicking a moon or a task in the list jumps to it in the chat.
- **Why:** the owner wanted more than "shining lights when communication is happening".
- **Bug found:** the sun's rays rotated around the wrong point. Fixed (`transform-origin: 0 0`).
- **Note:** replaced in Round 13 after the owner found it "still too basic".

### 9.6 Independent review: follow-up run bugs

A reviewer subagent found two confirmed bugs and one likely race, all in `server.js`:

1. A follow-up run did not see the previous final answer in its history (it always dropped the last message).
   Fixed: `beginRun(..., followUp)` keeps the last 8 messages for follow-ups.
2. A message sent right after Stop was saved as "queued" but never run. Fixed: follow-up runs also start after a
   cancelled run; they first try to steer an active run in the same chat, then start a new one.
3. A tiny window where two runs could start in one chat. Closed by the same change.

- **Checked, no bug:** timers in `runCli`, the notes race at the final check, Claude streamed text handling, the
  activity helpers, and model routing.
- **Tested:** simulated AIs and the smoke test.
- **Not verified:** a full run with the real AIs after this round.

### 9.7 Note

- Windows cleared the Temp folder on 2026-12-16, so the throwaway `cart.js` test project from Round 6 is gone.

---

## Round 10 — Any mix of AIs, Setup wizard, desktop app (2026-12-17)

**Request.** Before pushing to GitHub, make AI Hub work for people with any two or more AIs (not only these three
subscriptions). On first launch, offer a choice of AIs (more than the current ones), then sign in through an automated
setup, and run seamlessly. Also turn it into an installable application.

**Owner's answers to the questions asked:** app type "Desktop app + installer (Recommended)"; GitHub repository
"Public".

**Assumptions written in the brief:** sign-in stays on each AI's own official login (no API keys, no stored
passwords); if Claude is not connected, the strongest connected AI orchestrates; the app is an Electron wrapper around
the existing server; the push comes after, with confirmation.

### 10.1 Research: which AIs have an official CLI with account sign-in

A research subagent checked the field (December 2026). Findings used:

- GitHub Copilot CLI: best fit to add. Free plan of about 50 premium requests a month; per-tool allow and deny flags.
- Cursor became "Grok Build" after SpaceX bought it; its CLI only offers `--always-approve` for headless work.
- Kimi Code, Mistral Vibe and OpenCode approve every action automatically in headless mode.
- Kiro: output format could not be confirmed.
- Qwen Code: the free sign-in ended on 2026-04-15, so it needs a paid plan or an API key.
- `agy` has `agy login`, `agy login --status` and `--print-timeout 0s` (the last was not applied).
- `claude -p` on a subscription draws from a separate capped credit.
- Gemini terms were still unconfirmed.

### 10.2 The lead orchestrator adapts to what is connected

- **Decision / change:** the lead is the first available AI in `LEAD_ORDER = ['claude','codex','gemini','copilot']`.
  It plans, reviews every task and does the final check, on its assess tier with effort capped by `MAX_EFFORT`.
  Every hard-coded "claude" in the orchestrator became `lead`. A `lead` event tells the screen which AI leads. If
  nothing is connected, the run stops with "No AI is connected. Open Setup...".
  - Only Claude gets the JSON schema for planning; other leads return JSON in text.
  - ChatGPT, Gemini and Copilot are marked scarce (`SCARCE`), and the planner's quota rule is generated from what is
    connected (`quotaRule`).
  - A failed task is handed to the lead.
  - Cross-reviewers exclude Gemini and the lead; the lead always reviews.
- **Why:** the app must work without Claude, and with only one AI the lead does everything.
- **Tested:** with simulated AIs, runs completed with ChatGPT and Gemini only, with Gemini alone, and with all four.

### 10.3 Provider availability = installed, signed in, and chosen

- **Decision / change:** an AI is used only if it is installed, ready and chosen in Setup (`data/setup.json`). Before
  Setup is finished, every AI counts as chosen.

### 10.4 Copilot adapter

- **Decision / change:** `copilot -p <prompt> -s --no-ask-user --deny-tool=shell`, plus `--allow-tool=write` when the
  role may edit. Output is plain text. Prompts are cut at 28,000 characters (Windows command-line limit). Copilot's
  maximum effort is medium, and its strengths text says "small tasks only".
- **Why:** shell is denied so Copilot cannot run commands unattended; write is allowed only for workers.
- **Not verified:** a real Copilot task (the Copilot CLI was not installed yet).

### 10.5 Setup wizard

- **Decision / change:** on first launch a Setup dialog opens in two steps: pick the AIs, then connect them. Each AI
  gets **Install** and **Sign in** buttons; the status refreshes every 4 seconds; "Start using AI Hub" saves
  `done: true`. Setup can be reopened from **⚙ Setup** at the bottom left. Tabs, sidebar, welcome text and the map
  show only the chosen AIs; the map's sun shows the lead's name.
  - Routes: `GET /api/setup`, `POST /api/setup {chosen, done}`, `POST /api/setup/:id/install|login`.
- **Why:** the owner wanted an automated setup instead of people figuring out commands.

### 10.6 Install and sign-in run in a visible window; terms are never accepted for the user

- **Decision / change:** Install and Sign in open a visible PowerShell window (`cmd /c start "AI Hub setup"
  powershell -NoExit ...`) with a banner and the vendor's own command. `winget` runs without accept flags.
- **Why:** the person must read and accept each vendor's terms themselves. AI Hub never accepts terms on anyone's
  behalf.
- **Not verified:** the Install and Sign in buttons themselves (clicking them would have launched real installers).

### 10.7 Unsupported AIs listed with reasons (this version)

- **Decision / change:** Grok Build, Kimi and Mistral Vibe shown as switched off ("can only run unattended by
  approving every action"), Kiro ("output format not confirmed"), Qwen Code ("free sign-in ended").
- **Why:** they fail AI Hub's rules (account sign-in, never auto-approve everything).
- **Note:** changed twice later (Rounds 11 and 12).

### 10.8 Finding newly installed tools

- **Decision / change:** the PATH AI Hub searches is extended with WinGet Links, `%APPDATA%\npm`,
  `%LOCALAPPDATA%\agy\bin` and `%USERPROFILE%\.local\bin`.
- **Why:** a CLI installed after AI Hub started would otherwise not be found.

### 10.9 Desktop app (Electron) and Windows installer

- **Decision / change:**
  - Electron 45.8.1, packaged with electron-builder 26.18.0 as an NSIS installer (`oneClick: false`, per-user
    install, desktop shortcut). App id `app.aihub.desktop`.
  - `electron/main.js` loads `server.js` in-process; uses port 4317 when free, otherwise any free port.
  - Single-instance lock; window 1400×880; external links open in the system browser.
  - Closing the window hides it to the tray, so a long run is not cut off; the tray menu has Open and Quit.
  - Data lives in the app's own folder (`%APPDATA%\AI Hub\data`), so chats from the browser version do not appear
    there. `start.cmd` still runs the browser version with the existing chats.
  - npm `.cmd` shims are started with `ELECTRON_RUN_AS_NODE=1` inside Electron.
  - `tools/make-icon.js` draws `build/icon.png` (512×512) with no dependencies.
  - `package.json` scripts: `start`, `app`, `test`, `icon`, `dist`. Author "AI Hub contributors".
- **Why:** the owner chose "Desktop app + installer".
- **Tested:** the installer built (exit code 0; about 121 MB). The packaged app started and found Claude, ChatGPT and
  Gemini connected. It found only VS Code's built-in Copilot, which AI Hub does not use.
- **Not verified:** how the desktop window looks (it opened and loaded, but was not inspected). The installer is not
  code-signed, so Windows SmartScreen warns ("More info", then "Run anyway").

### 10.10 Keep private data out of the repository

- **Decision / change:** `.gitignore` excludes `node_modules/`, `dist/`, `data/`, `receipts/`, `review-receipts/`,
  `.briefs/`, `.claude/` and `*.log`. The project files were checked for keys, passwords, the owner's name and email.
- **Why:** the repository will be public.
- **Open question raised:** there was no licence file (nobody else may reuse the code without one). Settled in
  Round 14.

### 10.11 Bugs fixed in this round

- A test script crashed on an unhandled `ECONNREFUSED`; added error handling.
- One scripted edit pattern did not match the real line; re-applied with the right pattern.
- The smoke test declared `saved` twice; renamed to `picked`.
- npm did not download the Electron binary; the Electron install step was run by hand (exact command not recorded).

### 10.12 Tests

- The smoke test passes and now checks Setup: not done at first; an unsupported AI is refused; a choice is saved; an
  unchosen AI reports `enabled: false`.
- The Setup screen was clicked through in the browser with simulated AIs.

---

## Round 11 — Copilot sign-in fix, connectors, catalog for forks (2026-12-17)

**Request.** The owner installed the GitHub Copilot CLI, but pressing Sign in opened no sign-in page. They asked for a
bigger list (Hugging Face, Lovable, Canva, Chinese AIs and more) that other people can later fork and extend.

**Owner's answers to the questions asked:** web services as "Connectors (Recommended)"; Chinese AIs: if they cannot
sign in with an account, no need. During the work the owner added that an entry "does not have to be listed if it
doesn't work".

### 11.1 Copilot sign-in

- **Root cause:** the PATH listed VS Code's built-in Copilot (`copilot-shim`) before the real Copilot CLI, so both
  AI Hub and the sign-in window started VS Code's copy, which has no sign-in page. The button also ran plain `copilot`
  instead of `copilot login`.
- **Decision / change:** `resolveBin` skips any `copilot-shim`; the real CLI at
  `%LOCALAPPDATA%\GitHubCopilotCLI\copilot.exe` is added to the search path; the login route runs the absolute path
  with `login`.
- **Tested:** Setup showed Copilot as installed but not signed in; the installed version (1.0.128) accepted every flag
  AI Hub uses.
- **Not verified then:** the signed-in check (confirmed in Round 12).

### 11.2 Connectors (Canva, Lovable, Hugging Face, Linear)

- **Decision / change:** a new Setup section for "connectors": official remote MCP servers that a connected AI can
  use during a run.
  - Addresses: Canva `https://mcp.canva.com/mcp`, Lovable `https://mcp.lovable.dev`, Hugging Face
    `https://huggingface.co/mcp?login`, Linear `https://mcp.linear.app/mcp`.
  - They load through one host AI: the first chosen and installed of `MCP_HOSTS = ['claude','codex','copilot']`.
  - They are added only to AI Hub's own runs: Claude through a per-run `--mcp-config` file and `--allowedTools
    mcp__<id>` for workers; Codex through `-c mcp_servers.<id>.url=...`; Copilot through `--additional-mcp-config`.
    The owner's own Claude, ChatGPT and Copilot settings are not changed.
  - The planner gets a rule to send tasks that need a connector to the host AI.
  - Sign-in is once per connector: Codex opens the browser itself (`codex mcp login`); Claude and Copilot open a window
    where the person types `/mcp`, picks the service and allows it.
  - Lovable actions use the person's Lovable credits; Setup says so.
- **Why:** these services are not AIs that AI Hub can run on their own, but connected AIs can use them.
- **Alternatives:** Notion and Figma were left out because their official connection addresses could not be
  confirmed.
- **Tested:** the smoke test covers connectors; the Setup screen showed four AIs and four connectors with simulated
  AIs; a real ChatGPT run loaded a connector for one run and reported Canva as "Not logged in".
- **Not verified:** a real connector sign-in and a real run using one. Lovable's sign-in allowlist may not include
  Claude Code, so it may need ChatGPT as host.
- **Sources:** Canva, Hugging Face and Lovable connector docs, and a public list of official remote MCP servers.

### 11.3 Unsupported AIs removed from Setup; reasons kept for forks

- **Decision / change:** the AIs that could not work were removed from Setup. Their reasons moved to
  `CONTRIBUTING.md`.
- **Why:** the owner said an entry does not have to be listed if it does not work.
- **Note:** reversed in Round 12.

### 11.4 `catalog.json` and `CONTRIBUTING.md` for forks

- **Decision / change:** `catalog.json` holds the list of AIs and connectors. Adding a connector is one JSON entry, no
  code. `CONTRIBUTING.md` explains how to add a connector or an AI, the rules an AI must meet (signs in with an
  account; never auto-approves everything), and the AIs already checked and left out. `catalog.json` was added to the
  installer's file list.
- **Why:** the owner wants other people to fork the project and add entries.
- **Not done:** the installer in `dist` was not rebuilt with these changes.

---

## Round 12 — AIs and Connectors tabs, Full control switch, faster Setup, Copilot usage (2026-12-17)

**Request.** The owner asked where the other AIs had gone, asked for separate AIs and Connectors tabs that are not
limited to the built-in entries, reported that buttons felt laggy, and asked how Copilot usage could be shown.

**Owner's design for risky AIs (paraphrased):** allow adding and editing them, but show a button that explains the
risks and lets the user choose whether to give control, toggled on and off at any time.

### 12.1 Extra AIs are back, behind a Full control switch

- **Decision / change:** Grok Build, Kimi Code, Mistral Vibe and Kiro are back in `catalog.json`, each marked
  "Untested", with install, sign-in and run commands from the vendors' docs, a strengths line and a risk text.
  - **Full control off (default), "advisor mode":** the AI gets the task as text and runs in an empty temporary folder
    that is deleted afterwards. It never sees or changes the project. Its strengths text says "advisor only".
  - **Full control on:** only after a warning that says what can happen (for example Grok gets `--always-approve`,
    Kimi approves every action by itself). Then it runs in the project folder with its `fullArgs`.
  - Can be switched at any time (`POST /api/setup/control`; extra AIs only).
  - Reviewers never get project access, even with Full control on.
  - Extra AIs count as scarce for the quota rule.
- **Why:** the owner's design. It keeps the no-bypass rule as the default and makes any exception an informed,
  per-AI, reversible choice by the user.
- **Still out:** Qwen, DeepSeek, GLM and MiniMax, because they cannot sign in with an account (noted in
  `CONTRIBUTING.md`).
- **Tested:** with a stand-in AI, advisor mode ran in an empty folder (0 files visible), Full control ran in the
  project (24 files), and a review with Full control on still got the empty folder.
- **Not verified:** none of Grok Build, Kimi, Vibe or Kiro has ever run for real.

### 12.2 AIs and Connectors tabs with "+ Add your own"

- **Decision / change:**
  - Setup has two tabs, AIs and Connectors, each ending with **+ Add your own**.
  - A custom AI needs a name and a run command such as `mycli -p {prompt}`; install and sign-in commands are optional.
    `{prompt}` is replaced in the arguments; otherwise the prompt goes to standard input. For `.cmd` shims, newlines
    and `%^!` are stripped.
  - A custom connector needs a name and an `https://` address.
  - Custom entries are saved only on that PC (`data/custom.json`), with Edit and Remove. Ids must match
    `^[a-z0-9]{2,20}$`; built-in ids cannot be overwritten.
  - Extra AIs appear everywhere: tabs, sidebar and map, each with its own colour.
  - The server's Host and Origin checks protect these routes, since they store commands that will be run.
- **Why:** the owner asked that the lists not be limited to the provided ones.

### 12.3 Laggy buttons

- **Root cause:** every Setup click re-checked all the AIs, which took 4.5 to 8.5 seconds.
- **Decision / change:** clicks update the screen at once and save in the background. Provider status uses
  stale-while-revalidate: cached data is returned and refreshed in the background after 15 seconds; a forced refresh
  shares one job. The server warms the cache when it starts.
- **Tested:** on the running app, opening Setup took 11 to 45 ms and saving took 110 ms; in the browser a click took
  about 1 ms.
- **Bug found and fixed:** a quick second click could undo a tick that had not been saved yet.

### 12.4 Copilot usage meter

- **Decision / change:** AI Hub reads Copilot usage through the GitHub CLI (`gh api /copilot_internal/user`): premium
  requests used this month and the reset date, cached for 5 minutes, shown in the second slot labelled "Month".
- **Why:** Copilot does not report usage to other apps itself.
- **Risk:** this GitHub address is the one VS Code uses but is not officially documented, so GitHub could change it.
- **Tested:** the call worked. It showed that the Copilot sign-in from Round 11 succeeded, and that Copilot was not
  yet enabled on the owner's GitHub account (Copilot Free must be turned on in GitHub settings before tasks work).
- **Signed-in check:** Copilot counts as signed in if a token environment variable is set, the Copilot config file
  shows a login, or Windows Credential Manager holds a `copilot-cli` credential.

### 12.5 Tests

- The smoke test passes, including new checks for the Full control switch and custom AIs and connectors.
- In the browser with simulated AIs: both tabs, the warning before Full control, adding a connector, and all 8 AIs as
  tabs and planets.

---

## Round 13 — "Singularity" task map (2026-12-17)

**Request.** The owner sent a screenshot of the map and asked for a far more attractive, original design; the solar
system was "still too basic". Asked for a style direction, they answered (paraphrased): surprise me, go all out, make
it unlike anything made before.

### 13.1 Bugs from the screenshot

- **Overlaps:** extra AIs were placed at fixed angles that collided with the main four (Kiro on ChatGPT, Grok Build on
  Claude). Fixed: all shown AIs are spaced evenly around the orbit. Checked with all 8 AIs.
- **Unchosen AIs drawn dimmed:** fixed: AIs not ticked in Setup are hidden. With 3 unticked, only the 4 chosen helpers
  and the lead showed.
- **Speech bubbles** now stack instead of covering each other; the core's label stays readable when a planet passes in
  front.

### 13.2 New map, "Singularity" (canvas renderer)

- **Decision / change:** the SVG map was replaced by a canvas scene in `public/app.js` and `public/style.css`:
  - **Core:** the lead AI is a blazing star with a spinning particle disk, flickering rays and a gold ring that fills as
    tasks finish; two energy jets fire while it plans and on the final answer.
  - **AIs:** lit 3D-looking planets with a day and night side, cloud bands and a glow in their colour, on a tilted
    elliptical orbit, passing in front of and behind the core, with light trails and aurora rings while working.
  - **Tasks:** moons that spin while running, get a circling drone in review, and become sparkling stars with a burst
    when done.
  - **Messages:** particle streams that arc over the orbit with a bright head and a label, ending in a shockwave ring.
    Challenges, agreements and the final answer throw sparks.
  - **Background:** a nebula, three layers of twinkling stars, occasional shooting stars, and a slight camera tilt
    that follows the mouse.
  - **"You":** a spinning beacon that sends pulse rings during a live run.
- **Constraints kept:** vanilla JavaScript, no libraries; device pixel ratio capped at 2; drawing pauses when the map
  is closed or the window hidden; focusable buttons with labels over the canvas for keyboard and screen readers;
  reduced-motion holds the scene still. The existing map API (`sync`, `reset`, `link`, `setAvail`, `activity`,
  `addPlanet`), tooltips and click-to-jump were kept.
- **Why:** the owner's request; canvas can draw thousands of particles where SVG could not keep up.
- **Tested:** with simulated AIs, each frame took 1.6 to 1.9 ms; no console errors; `npm test` passed; hover tooltips
  and click-to-jump worked.
- **Not verified:** a run with the real AIs; the reduced-motion setting (could not be switched on in the test
  browser); moving between moons with Tab.
- **Not done:** the desktop installer still has the old map; it needs `npm run dist` before sharing.

---

## Round 14 — Decision log, documentation and public repository (2026-12-21)

**Request.** Review and log every step, decision and change so far, including strategies tried and small choices;
write a detailed README covering setup, use and testing; include the relevant JSON and Markdown files; push everything
to a new public GitHub repository; and add a reminder in the main docs to push and sync every change, however small.

### 14.1 This decision log

- **Decision / change:** this file, `docs/DECISIONS.md`, built from the full working history of every round.
- **Why:** the owner wants anyone to be able to review how and why AI Hub was built.

### 14.2 Repository choices (assumptions stated in the brief)

- Repository name `ai-hub` on the owner's GitHub account, public.
- MIT licence (settles the open licence question from Round 10).
- Kept out: `data/` (chats, setup, usage), `.briefs/`, `.claude/`, `receipts/`, `review-receipts/`, `dist/`,
  `node_modules/`, and any secrets.
- Commits use the owner's GitHub "noreply" address, not a personal email.
- A secret and personal-data scan runs before the push; `npm test` must pass from a fresh clone.

### 14.3 Sync rule

- **Decision / change:** the main docs state that every change, however small, is committed and pushed to the public
  repository straight away, and that this log gets an entry for it.
- **Why:** the owner wants everything saved and synced all the time.

### 14.4 Installer rebuilt and released as v1.0.0

- **Decision / change:** rebuilt the installer with `npm run dist` and attached it to GitHub release `v1.0.0`, with
  its SHA-256 in the release notes.
- **Why:** the earlier installer predated `catalog.json`, the connectors, the Setup tabs and the Singularity map. The
  owner approved the build and release.
- **Alternatives:** no release (source only); rejected because the README points Windows users to the Releases page.
- **Tested:** the app package contains `catalog.json` (8 AIs) and the new map code. The unpacked app was started in
  simulated mode with a temporary data folder: it served the API on 127.0.0.1:4317 and listed all 8 AIs, then was
  stopped.
- **Not verified:** running the NSIS installer itself (install, shortcut, uninstall); the app with real AIs. The
  installer is not code-signed, so SmartScreen warns.

### 14.5 Show the logo on the repo page and in the browser tab

- **Decision / change:** the README starts with the app icon (`build/icon.png`, 128 px, centred), and the web page
  links `public/icon.png` (a copy, because the server only serves `public/`) as its favicon.
- **Why:** the owner did not see the logo on the repository page; the browser tab had no icon either.
- **Alternatives:** serving `build/` from the server (rejected: widens what the server exposes). GitHub's social
  preview image can only be set in the repository settings page, not through the API, so it is left to the owner.
- **Tested:** `npm test`; `/icon.png` returns the PNG from the running server; the README image renders on GitHub.
- **Not verified:** the desktop app's taskbar icon (already set from `build/icon.png` by electron-builder).

---

## Strategies tried

Approaches that failed or were replaced, and what replaced them.

| Area | First approach | Problem | Replaced by | Round |
|---|---|---|---|---|
| Gemini seat | Gemini CLI | Google ended subscription use on 2026-06-18 | Antigravity CLI `agy`, labelled "Gemini" | 1 |
| Codex binary | Global `npm i -g @openai/codex` only | Not installed; missed the copy in the desktop app | Use the Codex engine bundled in the desktop app; npm kept as fallback | 2 |
| `agy` output parsing | Shapes from Google's docs | Real stream wraps events one level deeper | Parser matched to real output | 3 |
| Gemini usage | Planned as "unknown" | — | Parse `agy usage` | 3 |
| Claude speed | Run Claude with the owner's plugins and hooks | 287 s per call, stray folders and extra lines | `--safe-mode`; later only the council plugin via `--plugin-dir` | 3, 4 |
| Gemini web research | Let `agy` choose its tools | It used shell commands, which are denied headless | Tool-rules preamble steering it to `search_web` / `read_url_content` | 3 |
| Failed task handling | One failed task stopped its dependents | Whole chain stalled | Hand a failed task to Claude (later: the lead) once | 3, 10 |
| Read-only Claude reviewer | `--permission-mode plan` | Wrote notes into the owner's Claude plans folder | Default mode with edit tools disallowed | 3 |
| Gemini as reviewer | Any AI could review | `agy` has no confirmed read-only mode | Gemini never reviews | 1 |
| Council for Codex and Gemini | Install the council globally | Would change the owner's own tools | Council method written into the prompt; own subagent tools | 4 |
| Council team size | Short tasks may run solo | All three AIs chose solo on the first test | Independent checker required for any non-trivial task | 4 |
| Claude running code | Blocked (no sandbox) | Claude could not test its own work | `--permission-mode auto` with built-in safety check | 5 |
| Claude usage meter | Status-line helper the owner had to opt into | Needed a config change; updated only while a terminal session ran | Read `rate_limit_event` from Claude's stream; tiny haiku probe when stale | 5 |
| Model choice | Planner free to pick any model and effort | Drained ChatGPT quota | Tiers v1 (effort cap high; one top-tier task) | 6 |
| Model choice | Tiers v1 | Still drained ChatGPT and Gemini | Tiers v2: cheaper ChatGPT/Gemini models, effort cap medium, quota budget rule, fewer ChatGPT reviews | 9 |
| "Continue" after stop | New run with no memory of the old one | Replied to an unrelated old test | Resume from saved events; exact resume when possible | 6 |
| Final-check problems | Final check only suggested fixes | Problems stayed unfixed | Fix-back step, at most once per run | 7 |
| Time limit | Hard per-call timeout (20 minutes in code; experienced as about 30) | Long work cut off; manual Continue | 60-minute idle stall guard, no total limit | 9 |
| Messages during a run | Server returned 409 (busy) | Had to stop everything to add a message | "Add to run" notes that steer the live run | 9 |
| Live logs | Raw CLI output | Hard to read | Plain activity lines from tool events, "Right now" box, raw output folded | 9 |
| Task map | Animated SVG node map | Plain, labels overlapped | SVG solar system | 9 |
| Task map | SVG solar system | "Still too basic"; overlaps; unchosen AIs dimmed | Canvas "Singularity" scene | 13 |
| Running without Claude | Claude hard-coded as orchestrator | Unusable without a Claude subscription | Lead chosen by `LEAD_ORDER` from what is connected | 10 |
| App packaging | Local web page via `start.cmd` | Owner wanted a real app | Electron desktop app with NSIS installer (browser version kept) | 10 |
| Copilot sign-in | Run `copilot` from PATH | VS Code's `copilot-shim` came first; no sign-in page | Skip the shim; absolute path with `login` | 11 |
| Unsupported AIs | Listed but switched off (Round 10) | — | Removed, reasons moved to CONTRIBUTING.md (Round 11) | 10, 11 |
| Unsupported AIs | Removed | Owner wanted them available | Re-added behind a per-AI Full control switch, advisor mode by default | 12 |
| Setup responsiveness | Re-check every AI on each click | 4.5–8.5 s per click | Optimistic UI plus stale-while-revalidate cache | 12 |
| Copilot usage | "Does not report usage" | No meter | `gh api /copilot_internal/user` (undocumented) | 12 |
| Shell editing | Git Bash heredocs for code edits | `\\n` turned into real newlines | Edit tool and spliced scratch files | 6 |

---

## Standing rules

These rules govern all work on AI Hub. They come from the owner's instructions during the rounds above.

### Safety

- **No permission-bypass flags.** Never use `--dangerously-skip-permissions`, `--yolo`, "approve everything" or
  similar. Workers use each tool's own guarded mode: Claude `--permission-mode auto`, Codex `-s workspace-write`,
  `agy --mode=accept-edits`, Copilot with shell denied.
  - **The one exception:** an extra AI's `fullArgs` (for example Grok `--always-approve`) are used only when the user
    turns on Full control for that AI after reading a risk warning. It is off by default, per AI, and reversible.
- **Reviewers and the final check are read-only.** They cannot change files. Fixes go back to the worker.
- **Agents edit only inside the attached project folder.**
- **Never accept terms or agreements for the user.** Install and sign-in run in a visible window; `winget` runs
  without accept flags.
- **The local server stays local:** bound to 127.0.0.1, Host and Origin checks, no framing.
- **Delete only with the owner's approval.**
- **Never install AI Hub's council or connectors into the user's global Claude, Codex, Copilot or Antigravity
  settings.** Everything is per run.

### Quota and cost

- **No API keys and no extra cost.** Everything runs on the user's existing subscriptions through official CLIs.
- **Protect scarce quota.** ChatGPT, Gemini, Copilot and extra AIs get a task only when their strength clearly
  matters, on low tiers and capped effort. Claude has more room but is also trimmed.
- **At most one top-tier task per run.**

### Privacy

- AI Hub never stores passwords; each vendor's CLI keeps its own login.
- Chats, setup choices, usage data and custom entries stay on the user's PC (`data/` or the desktop app's data folder)
  and are never committed.
- Personal details (name, email, account names, personal file paths) never go into the public repository. Commits use
  a GitHub noreply address.

### Way of working

- **Verify by testing,** and always say what was and was not verified.
- **Make decisions visible,** and ask questions with concrete options.
- **Fix root causes,** not symptoms.
- **Report numbered issues one by one,** and keep the owner updated during long work.
- **Push and sync every change, however small, to the public repository,** and add it to this log.

---

## Open items and things not yet verified

### Never verified with real AIs

- Editing a message while a real AI run is in progress (Round 6).
- Resume after a real internet drop (Round 6).
- A real worker carrying out a fix from the final check (Round 7).
- A full real run after the Round 9 changes (mid-run messages, idle guard, new tiers, live view).
- A real Copilot task; Copilot Free still had to be enabled on the owner's GitHub account (Rounds 10, 12).
- Grok Build, Kimi Code, Mistral Vibe and Kiro: never run; commands come from vendor docs (Round 12).
- A real connector sign-in, and a real run that uses a connector; Lovable may not accept Claude Code as host
  (Round 11).
- The Setup Install and Sign in buttons on a fresh machine (Round 10).
- The "Singularity" map with real AIs; reduced-motion; keyboard (Tab) navigation between moons (Round 13).
- How the desktop window looks (Round 10).

### Known gaps and risks

- **Gemini terms of use:** an unofficial forum reply says using `agy` under another orchestrator is not allowed on
  consumer plans. Not confirmed with Google.
- **Copilot usage** uses an undocumented GitHub endpoint that could change.
- **The desktop installer is out of date:** it predates `catalog.json`, connectors, the Full control switch and the
  new map. Rebuild with `npm run dist` before attaching it to a release.
- **The installer is not code-signed,** so Windows SmartScreen warns on install.
- **The desktop app and the browser version keep separate chat folders.**
- **Unfixed review nits from Round 1:** no auth token on the local server (any local program could start runs); the
  `cmd.exe` fallback rejects newlines; child processes may be orphaned if the server itself is killed; no per-run
  locks; the CLI line buffer has no cap.
- **The specialist council for Claude** is found at a fixed default folder under `%USERPROFILE%` unless
  `AIHUB_COUNCIL_DIR` is set; without it, Claude runs with no council plugin.
- **`agy --print-timeout 0s`** was found in research but not applied.
- **Hallucinations** are reduced by the council, reviews and final spot-checks, but cannot be guaranteed to be zero.

---

## Glossary

- **Seat / provider:** one connected AI (Claude, ChatGPT/Codex, Gemini/agy, Copilot, or an extra AI).
- **Lead (orchestrator):** the AI that plans, reviews every task and does the final check. Claude when connected.
- **Worker:** the AI doing a task. It may edit files in the project folder.
- **Reviewer:** a read-only AI that answers AGREE or CHALLENGE on a worker's result.
- **Final check:** the lead's last read-only pass that writes the answer and may request fixes.
- **Fix-back:** the single round where the final check's fixes go back to the worker.
- **Tier:** a model size class (top, assess, execute, scout) chosen per task to save quota.
- **Council:** the specialist-council method: a worker leads 1–3 helper agents, including an independent checker.
- **Advisor mode:** an extra AI without Full control; it sees only the task text and an empty temporary folder.
- **Full control:** a per-AI switch that lets an extra AI work in the project with its own auto-approve flag, after a
  risk warning.
- **Connector:** an official remote MCP service (Canva, Lovable, Hugging Face, Linear, or a custom one) that a host AI
  can use during a run.
- **Fake mode:** `AIHUB_FAKE=1`; simulated AIs for free, repeatable testing.
- **Demo mode:** `?demo=1`; a scripted run in the browser that needs no server.
