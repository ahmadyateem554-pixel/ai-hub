# Setup

This guide takes you from nothing to a working AI Hub. It covers the source install, the desktop app, signing in to
each AI, connectors, extra AIs, environment variables and troubleshooting.

## 1. Requirements

| Need | Notes |
|---|---|
| Windows 10 or 11 | The launcher, folder picker and sign-in windows use PowerShell. The server itself is plain Node.js. |
| Node.js 20 or newer | <https://nodejs.org>. Check with `node -v`. |
| At least one AI account | See the table in section 4. Two or more give you real cross-review. |
| Git (optional) | To clone the repo and keep it in sync. |
| GitHub CLI `gh` (optional) | Only for the Copilot usage meter (`gh auth login` once). |

AI Hub has **no runtime npm dependencies**. `npm install` only fetches Electron and electron-builder, which are
needed for the desktop app and the installer.

## 2. Install from source

```powershell
git clone https://github.com/<owner>/ai-hub.git
cd ai-hub
npm install
npm start
```

Open <http://127.0.0.1:4317>. You can also double-click `start.cmd`: it starts the server and opens the browser after
two seconds.

To try the interface first without any AI or quota, open <http://127.0.0.1:4317/?demo=1>.

## 3. Desktop app

```powershell
npm run app     # run in a desktop window
npm run dist    # build the installer: dist\AI Hub Setup <version>.exe
```

- The app runs the same server inside it, on port 4317 if it is free, otherwise on any free port.
- Closing the window keeps AI Hub running in the tray, so a long run is not cut off. Right-click the tray icon and
  choose Quit to stop it.
- The desktop app stores its data in your app-data folder, not in the project folder.
- The installer is **not code-signed**. Windows SmartScreen may warn: choose "More info", then "Run anyway".
- Links to other websites open in your normal browser, never inside the app.

## 4. Connect your AIs

The Setup screen opens by itself on the first run. Later, open it with **⚙ Setup** at the bottom left.

1. On the **AIs** tab, tick every AI you have an account for.
2. Click **Install** for each one. A visible PowerShell window runs the vendor's own installer. Accept the vendor's
   terms there yourself.
3. Click **Sign in**. The vendor's own sign-in opens (browser or device code). Finish it there.
4. Setup checks every few seconds and marks the card **Connected**.
5. Click **Start using AI Hub** once at least one AI is connected. You can add the rest later.

### Main AIs (full support)

Full support means live progress, usage meters, file-change tracking and model tiers.

| AI | Account | Install command (run for you in a visible window) | Sign in |
|---|---|---|---|
| Claude | Claude Pro, Max, Team or Enterprise | `winget install Anthropic.ClaudeCode` | `claude auth login` |
| ChatGPT | Any paid ChatGPT plan | `winget install OpenAI.Codex` (or the Codex desktop app) | `codex login` |
| Gemini | A Google account | `irm https://antigravity.google/cli/install.ps1 \| iex` | `agy login` |
| Copilot | Any GitHub account (free: about 50 requests a month) | `winget install GitHub.Copilot` | `copilot login` |

Notes:

- **Gemini** uses Google's Antigravity CLI (`agy`). Google ended Gemini CLI access for subscription users on
  2026-06-18, so the old `gemini` CLI is not used. The UI still calls this seat "Gemini".
- **Copilot**: AI Hub finds the real CLI in `%LOCALAPPDATA%\GitHubCopilotCLI` and skips the VS Code `copilot-shim`
  that can come first on PATH. The Copilot account must have Copilot turned on at
  <https://github.com/settings/copilot> (Copilot Free is enough).

### Who leads

The lead plans, reviews every task and does the final check. The order is Claude, then ChatGPT, then Gemini, then
Copilot. The first one that is chosen, installed and signed in leads.

### Extra AIs (Full control off by default)

| AI | Account | Install | Sign in | Command per task |
|---|---|---|---|---|
| Grok Build | SuperGrok or X Premium+ | `irm https://x.ai/cli/unified/install.ps1 \| iex` | `grok login --device-auth` | `grok -p {prompt} --no-auto-update` |
| Kimi Code | Kimi Code membership | opens kimi.com/code | `kimi`, then `/login` | `kimi -p {prompt}` |
| Mistral Vibe | Le Chat Pro or Team | installs `uv`, then `uv tool install --python 3.14 mistral-vibe` | `vibe --setup` | `vibe -p {prompt}` |
| Kiro | AWS Builder ID (free tier) | opens kiro.dev/docs/cli | `kiro-cli login` | `kiro-cli chat --no-interactive {prompt}` |

These commands come from the vendors' documentation and are marked **Untested**: nobody has run them end to end yet.

- **Full control off** (the default): the AI answers from an empty temporary folder that is deleted afterwards. It
  never sees or changes your project.
- **Full control on**: tick the box on its card and read the risk warning. The AI then runs in your project folder,
  with its extra arguments added (for Grok: `--always-approve`, which approves every action without asking). Untick it
  any time.
- Reviewers always run without project access, even with Full control on.

### Add your own AI

In Setup, AIs tab, click **+ Add your own AI**. Give it an id (2-20 lowercase letters or digits), a name, an install
command, a sign-in command and a run command. In the run command, `{prompt}` is replaced by the task; without it, the
task is sent on standard input. The AI must print its answer and exit. Your own entries are stored in
`data/custom.json` and can be edited or removed from their card. The built-in ids cannot be overwritten.

## 5. Connectors (optional)

Connectors let one of your AIs use an online service during a run. They are official remote MCP servers that sign in
with OAuth.

| Connector | What it does | Note |
|---|---|---|
| Canva | Create and edit designs | |
| Lovable | Build and change Lovable apps | Uses your Lovable credits. |
| Hugging Face | Search models, datasets, Spaces and papers | |
| Linear | Read and update issues and projects | |

1. Open Setup, **Connectors** tab, and tick the ones you want.
2. Click **Sign in** on each one. A window opens with the host AI's own sign-in for that connector.
   - When ChatGPT hosts: `codex mcp login` runs for you.
   - When Claude or Copilot hosts: type `/mcp`, choose the connector, then **Authenticate**.
3. Connectors are used through **one host AI**: the first of Claude, ChatGPT, Copilot that you picked and installed.
   They are loaded only on AI Hub's own runs. Your own Claude, Codex and Copilot settings are not changed.

**+ Add your own connector** takes any `https://` MCP URL from the vendor's own documentation.

## 6. Optional extras

- **Claude usage via the status line:** `tools/claude-statusline.js` saves Claude's rate limits for the usage tab. Add
  `"statusLine": {"type": "command", "command": "node <path-to-ai-hub>\\tools\\claude-statusline.js"}` to your own
  Claude Code settings if you want it. Without it, AI Hub reads usage from its own Claude runs.
- **Specialist council for Claude:** Claude loads the specialist-council plugin from `AIHUB_COUNCIL_DIR` (default
  `%USERPROFILE%\OneDrive\Desktop\Claude\MOAA\plugins\specialist-council`). If the folder does not exist, Claude runs
  in safe mode without plugins. Codex and Gemini get the same method in their instructions and need nothing installed.
- **Copilot usage meter:** run `gh auth login` once. AI Hub reads premium requests used this month from GitHub.

## 7. Environment variables

| Variable | Default | Effect |
|---|---|---|
| `PORT` | `4317` | Server port. |
| `AIHUB_DATA` | `./data` | Where chats, uploads, `setup.json` and `custom.json` are stored. |
| `AIHUB_IDLE_MINUTES` | `60` | Stop an AI that prints nothing for this many minutes (a hung CLI). There is no total time limit. |
| `AIHUB_COUNCIL_DIR` | see above | Folder of the specialist-council plugin for Claude. |
| `AIHUB_FAKE` | off | `1` = simulated AIs. No CLI is called and no quota is used. Used by `npm test`. |
| `AIHUB_FAKE_DELAY` | `15` | Milliseconds per simulated step, to watch the UI move. |
| `AIHUB_FAKE_ONLY` | all | For example `codex,gemini`: simulate only these AIs, to test runs without Claude. |
| `GH_TOKEN`, `GITHUB_TOKEN`, `COPILOT_GITHUB_TOKEN` | none | Read only to tell whether Copilot is signed in. Never stored. |

Example (PowerShell):

```powershell
$env:PORT = '4319'; $env:AIHUB_FAKE = '1'; $env:AIHUB_FAKE_DELAY = '800'; node server.js
```

## 8. Troubleshooting

| Problem | Fix |
|---|---|
| Setup card stays "Not signed in" | Press **Sign in** again and finish in the browser. For Copilot, also turn on Copilot at github.com/settings/copilot. |
| Copilot "Sign in" opens nothing | Update to the latest AI Hub. Older builds ran the VS Code shim instead of the real CLI. |
| Copilot usage says "not enabled on this GitHub account" | Turn on Copilot Free at <https://github.com/settings/copilot>. |
| Copilot usage is empty | Run `gh auth login` once. |
| `agy` install does nothing in PowerShell | Run the install command in a normal PowerShell window yourself. Check the execution policy and that the script URL loads. |
| Port 4317 is busy | Set `PORT` to another number, or close the other AI Hub. The desktop app picks a free port by itself. |
| A run stopped (internet drop, restart) | Press **Resume** on the run card, or type "continue". Finished tasks are kept. |
| SmartScreen blocks the installer | The installer is not code-signed. Choose "More info", then "Run anyway", or run from source. |
| A web page cannot reach the server | Only `127.0.0.1` and `localhost` are allowed, on purpose. |
