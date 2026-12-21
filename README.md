<p align="center"><img src="build/icon.png" alt="AI Hub logo" width="128"></p>

# AI Hub

One chat for the AIs you already pay for. Pick the ones you have (Claude, ChatGPT, Gemini, GitHub Copilot and more),
sign in once, and they work as a team:

- The strongest connected AI is the **lead**. It plans the job and splits it into tasks.
- Each task goes to the AI best suited for it.
- The AIs review and challenge each other's work.
- The lead does a final check before you get the answer.

AI Hub drives each AI through its own official command-line app on your computer, signed in with your own account.
It uses **no API keys and adds no extra bill**: all usage counts against the plans you already have.

> **Sync rule for maintainers:** push and sync **every** change to this public repository, however small: code,
> docs, a renamed button, a changed default, a fixed typo. Log the change in [CHANGELOG.md](CHANGELOG.md) and, when a
> choice was made, in [docs/DECISIONS.md](docs/DECISIONS.md). Run `npm test` first. Nothing stays only on one machine.
> See [Keeping the repo in sync](#keeping-the-repo-in-sync).

---

## Contents

1. [What it does](#what-it-does)
2. [Quick start](#quick-start)
3. [Documentation](#documentation)
4. [How a request flows](#how-a-request-flows)
5. [Project layout](#project-layout)
6. [Testing](#testing)
7. [Safety and privacy](#safety-and-privacy)
8. [Terms of use](#terms-of-use)
9. [Keeping the repo in sync](#keeping-the-repo-in-sync)
10. [License](#license)

---

## What it does

| Feature | Summary |
|---|---|
| Team of AIs | Claude, ChatGPT (Codex), Gemini (Antigravity `agy`) and GitHub Copilot as full seats. Grok Build, Kimi Code, Mistral Vibe, Kiro and any CLI AI you add yourself as extra seats. |
| Lead fallback | Claude leads when connected, otherwise ChatGPT, then Gemini, then Copilot. With one AI, that AI does everything, still with a review and a final check. |
| Cross-review | Every task is reviewed by the lead, plus ChatGPT when it did not write the task. A challenge sends the work back once for revision. |
| Final check and fix round | The lead checks the whole result. It can send one round of exact fixes back to the workers, then checks again. |
| Specialist councils | Each AI leads its own small team of subagents for non-trivial tasks, with at least one independent checker. |
| Real file edits | Workers edit the project folder you attach, run its checks and tests, and AI Hub lists every changed file. |
| Usage meters | 5-hour and weekly usage per AI at the top of the screen, read from each CLI. |
| Model tiers | Strong models only where they pay off. The ChatGPT and Gemini quotas are protected. |
| Live view | One plain-English line per task ("Editing cart.js", "Running tests"), a progress bar with a rough time left. |
| Task map | "Singularity": an animated canvas map. The lead is a blazing core with an accretion disk, the AIs are lit 3D planets, tasks are moons, and messages are streams of light. |
| Chat tools | Edit a sent message, add a message to a running run, paste or drag images, resume after a stop or a lost connection, chats grouped by project folder. |
| Connectors | Canva, Lovable, Hugging Face, Linear and any OAuth remote MCP server you add. |
| Setup wizard | The first run shows a picker. Install and sign-in open in a visible window, so you accept each vendor's terms yourself. |
| Desktop app | An Electron wrapper with a tray icon and a Windows installer. |

## Quick start

**Needs:** Windows 10/11, [Node.js 20+](https://nodejs.org), and an account with at least one supported AI.

```powershell
git clone https://github.com/<owner>/ai-hub.git
cd ai-hub
npm install
npm start
```

Open <http://127.0.0.1:4317>. The Setup screen opens by itself the first time:

1. Tick every AI you have an account for.
2. Click **Install**, then **Sign in**, for each one. A PowerShell window opens with the vendor's own installer or
   sign-in page. Finish it there.
3. Click **Start using AI Hub** once at least one AI is connected.

Other ways to start:

| Command | What it does |
|---|---|
| `npm start` or `start.cmd` | Runs the server at 127.0.0.1:4317 and (start.cmd) opens your browser. |
| `npm run app` | Opens AI Hub in its own desktop window (Electron). |
| `npm run dist` | Builds the Windows installer into `dist\`. |
| `npm test` | Runs the smoke test with simulated AIs. No quota is used. |
| <http://127.0.0.1:4317/?demo=1> | A simulated run in the browser. No quota is used. |

Full instructions: [docs/SETUP.md](docs/SETUP.md).

## Documentation

| Document | What is in it |
|---|---|
| [docs/SETUP.md](docs/SETUP.md) | Install, sign-in per AI, connectors, extra AIs, desktop app, environment variables, troubleshooting. |
| [docs/USAGE.md](docs/USAGE.md) | Every screen and button: chats, projects, runs, editing, mid-run messages, task map, usage meters, Setup. |
| [docs/TESTING.md](docs/TESTING.md) | Automated smoke test, fake and demo modes, the manual test checklist, what is and is not verified. |
| [PLAN.md](PLAN.md) | Architecture, request flow, the full REST and Server-Sent-Events contract. |
| [docs/DECISIONS.md](docs/DECISIONS.md) | Every decision, change, strategy tried and rejected, round by round. |
| [CHANGELOG.md](CHANGELOG.md) | What changed in each round, in short. |
| [CONTRIBUTING.md](CONTRIBUTING.md) | How to add an AI or a connector, and the contribution and sync rules. |
| [catalog.json](catalog.json) | The list of AIs and connectors offered in Setup. Edit it to add more. |

## How a request flows

```
You ──► Lead AI (plans with its "assess" model)
          │ 1. PLAN: tasks, an AI + model tier + effort per task, dependencies
          ▼
        Workers (independent tasks run in parallel, in your project folder)
          │ 2. EXECUTE: each worker leads its own specialist council, edits files, runs checks
          ▼
        Reviews (read-only): the lead reviews every task; ChatGPT also reviews tasks it did not write
          │ 3. AGREE or CHALLENGE  →  4. one revision round for challenged work
          ▼
        Lead final check (read-only)
          │ 5. verify against your request  →  6. one fix round sent back to the workers, then re-check
          ▼
        You (answer, changed-files list, usage update)
```

A failed task is reassigned to the lead once instead of stopping the run. Details: [PLAN.md](PLAN.md).

## Project layout

```
ai-hub/
├── server.js            HTTP server on 127.0.0.1, REST + Server-Sent Events, JSON storage in data/
├── orchestrator.js      plan → execute → review → revise → final check → fix round
├── providers.js         one adapter per AI CLI: detect, run, stream activity, read usage; model tiers
├── catalog.json         AIs and connectors offered in Setup (data, no code)
├── public/              the web UI (vanilla HTML/CSS/JS, no build step)
│   ├── index.html
│   ├── style.css
│   └── app.js           chat, Setup wizard, usage tabs, live view, "Singularity" task map
├── electron/main.js     desktop shell: hosts server.js, window, tray
├── test/smoke.js        end-to-end smoke test with fake AIs
├── tools/
│   ├── make-icon.js     draws build/icon.png
│   └── claude-statusline.js  optional Claude Code status line that also saves Claude usage
├── build/icon.png       app icon
├── start.cmd            double-click launcher
├── PLAN.md              architecture and API contract
├── CHANGELOG.md         change history
├── CONTRIBUTING.md      how to extend
└── docs/                SETUP, USAGE, TESTING, DECISIONS
```

Runtime data (chats, uploads, your Setup choices) is written to `data/` (or the app-data folder for the desktop app)
and is never committed.

## Testing

```powershell
npm test
```

This starts the server with simulated AIs on a random port and runs a full request: plan, work, reviews, a challenge
and revision, a fix round, the final answer and the usage update. It also checks Setup, Full control, custom AIs and
connectors, the CSRF guard and the edit and resume features. It uses no quota and needs no sign-in.

Manual checks and what has and has not been verified with the real AIs: [docs/TESTING.md](docs/TESTING.md).

## Safety and privacy

- The server listens on `127.0.0.1` only. Requests from other websites are refused (Host allowlist plus Origin check).
- AI Hub never asks for, reads or stores your passwords or tokens. Each CLI keeps its own login.
- **No permission-bypass flags** are used anywhere (`--dangerously-skip-permissions`, `--yolo` and the like).
  - Claude workers run in Claude Code's `auto` mode. Its safety classifier blocks risky actions.
  - Codex workers use `workspace-write`.
  - Reviewers and the final check are read-only.
- Extra AIs (Grok, Kimi, Vibe, Kiro, your own) start with **Full control off**. They answer from an empty temporary
  folder and never see your project. You can turn Full control on per AI after reading its risk warning. Reviews
  always run without project access.
- Installs and sign-ins run in a visible PowerShell window. AI Hub never accepts terms for you. winget runs without
  accept flags.
- AI Hub does not change your own Claude, Codex, Copilot or Antigravity settings. Connectors and the council plugin
  are loaded per run only.

## Terms of use

Each AI's own terms apply. Read them before you use a seat.

- **Claude:** Anthropic allows signing in to the unmodified Claude Code with your own plan. AI Hub only launches that
  official binary on your machine.
- **ChatGPT:** Codex usage counts against your ChatGPT plan limits. No specific rule on scripted use was found.
- **Gemini:** an unofficial Google forum reply says using `agy` as a worker under another orchestrator is not allowed
  on consumer plans. Confirm with Google before relying on the Gemini seat.
- **Copilot:** counts against your GitHub Copilot plan (the free plan has about 50 premium requests a month).

## Keeping the repo in sync

This repository is the single source of truth for AI Hub. **Every change is pushed, however small.**

1. Make the change.
2. Run `npm test`. It must pass.
3. Add a line to [CHANGELOG.md](CHANGELOG.md) under "Unreleased".
4. If you made a choice (a default, a model, a flag, a wording, an approach you tried and dropped), add it to
   [docs/DECISIONS.md](docs/DECISIONS.md): what, why, the alternatives, how it was tested, what was not verified.
5. Commit and push:

   ```powershell
   git add -A
   git commit -m "short description of the change"
   git push
   ```

Never commit `data/`, `dist/`, `node_modules/`, receipts, local notes or anything with a password, token or email
address. The `.gitignore` already keeps these out; check `git status` before every commit.

## License

[MIT](LICENSE).
