# Changelog

Short record of what changed, newest first. The reasons, the alternatives and the tests behind every change are in
[docs/DECISIONS.md](docs/DECISIONS.md).

**Rule:** every change, however small, gets a line here and is pushed to the public repo.

## Unreleased

- Logo shown at the top of the README and as the browser-tab icon (`public/icon.png`, a copy of `build/icon.png`).

## 2026-12-21: v1.0.0 release

- Rebuilt the Windows installer (`AI Hub Setup 1.0.0.exe`, about 116 MB, unsigned) with the current catalog,
  connectors and Singularity map, and attached it to GitHub release `v1.0.0`.

## 2026-12-21: Public repository and full documentation

- Published the project as a public GitHub repository under the MIT licence.
- New docs: `docs/SETUP.md`, `docs/USAGE.md`, `docs/TESTING.md`, `docs/DECISIONS.md`, this changelog, `CLAUDE.md`
  (rules for people and AI agents working on the repo).
- README rewritten: overview, quick start, documentation index, safety, terms, and the "push every change" rule.
- `.gitignore` extended to keep local tool state and notes out (`.claude-flow/`, `.env`).
- `PLAN.md` updated: task-map renderer, provider node ids, build status.

## 2026-12-17 to 2026-12-21: "Singularity" task map

- Replaced the SVG solar-system map with a Canvas 2D renderer: the lead AI is a blazing core with a particle accretion
  disk, corona, jets and a gold progress ring; the other AIs are lit 3D planets on a tilted, perspective orbit,
  depth-sorted around the core; tasks are moons (spinning, drone in review, star when done); messages are particle
  streams on arcs with shockwave rings; nebula, parallax stars, shooting stars, mouse-driven camera tilt.
- Fixed: planets overlapping (they are now spread evenly), and AIs not chosen in Setup being drawn.
- Speech bubbles stack instead of covering each other; the core label is drawn on top with its own background.
- Accessibility: transparent buttons over every body and moon (hover, focus, click to jump), reduced motion holds the
  scene still, drawing pauses while the map or the tab is hidden.

## 2026-12-17: Setup tabs, your own AIs and connectors, Full control, faster Setup, Copilot usage

- Setup has two tabs, **AIs** and **Connectors**, with "+ Add your own" on both; your entries can be edited and
  removed. Built-in ids are protected; connector URLs must be `https://`.
- Grok Build, Kimi Code, Mistral Vibe and Kiro are back in the list, with **Full control off** by default: they answer
  from an empty temporary folder. A per-AI Full control switch, behind a risk warning, lets them work in the project.
- Setup lag fixed: provider detection is cached (stale-while-revalidate, warmed at server start) and saves are
  optimistic and debounced. Setup calls went from 4.5-8.5 s to about 10-110 ms.
- Copilot usage: premium requests used this month, read from GitHub through `gh`.

## 2026-12-17: Copilot sign-in fix, connectors, catalog.json

- Copilot "Sign in" did nothing: the VS Code `copilot-shim` came first on PATH. AI Hub now skips the shim, adds the
  real CLI folder to PATH and runs `copilot login` by absolute path. Sign-in is detected from the stored credential.
- New connectors through one host AI: Canva, Lovable, Hugging Face, Linear (official remote MCP servers, OAuth).
- The list of AIs and connectors moved into `catalog.json`; `CONTRIBUTING.md` explains how to add more.
- Chinese AIs that need an API key instead of an account sign-in (Qwen, DeepSeek, GLM, MiniMax) were checked and
  left out.

## 2026-12-17: Any mix of AIs, Setup wizard, Copilot seat, desktop app

- First-run Setup wizard: pick your AIs, then Install and Sign in through visible windows; AI Hub adapts to what is
  connected.
- Lead fallback: Claude, then ChatGPT, then Gemini, then Copilot leads.
- New Copilot seat (GitHub Copilot CLI).
- Electron desktop app with tray icon and a Windows NSIS installer.

## 2026-12-16: Refinements round

- Messages can be added to a running run; they reach unstarted tasks, reviewers and the final check.
- Removed the 30-minute total timeout; an AI is stopped only after 60 minutes with no output (`AIHUB_IDLE_MINUTES`).
- Readable live view: one plain line per task, a "Right now" box, steps list, raw output folded away.
- Cheaper models for ChatGPT and Gemini (mid-size tiers, effort capped at medium, scarce-quota rule in the planner).
- Task map became an interactive solar system (later replaced by "Singularity").

## 2026-12-08: Seven fixes

- Edit a sent message (cancels and reruns), progress bar with rough time left, chats grouped by project folder,
  model tiers (top/assess/execute/scout), image paste and drag, resume after a stop or lost connection, real file
  edits with a changed-files list.
- The final check can send one round of exact fixes back to the workers, then checks again.

## 2026-12-04: First build and councils

- First working version: Claude, Codex and Gemini (Antigravity `agy`) adapters, orchestrator (plan, execute,
  cross-review, revise, final check), chat UI, usage tabs, task map, folder and file attach, chat history, cancel.
- Every seat leads its own specialist council; Claude reviews every task.
- Gemini told to use its own web and file tools (its shell web fetch was blocked); a failed task is reassigned to
  the lead once.
- Claude workers run in Claude Code `auto` mode so they can run checks; Claude usage meter added.
