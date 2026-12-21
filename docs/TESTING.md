# Testing

AI Hub has three ways to test, from cheapest to most real:

1. **The smoke test** (`npm test`): automated, simulated AIs, no quota.
2. **Fake mode and demo mode**: the real UI driven by simulated AIs, for checking by eye.
3. **Real runs**: your signed-in AIs, using your quota.

Run the smoke test before every commit. Use real runs only to confirm behaviour the simulation cannot show.

## 1. Smoke test

```powershell
npm test
```

It starts `server.js` with `AIHUB_FAKE=1` on a random free port and a temporary data folder, runs every check, then
stops the server and deletes the folder. A pass prints `smoke OK:` followed by the list of events it saw.

What it checks (`test/smoke.js`):

| Area | Checks |
|---|---|
| Providers | `GET /api/providers` lists all 8 AIs in order, each with `name`, `installed`, `ready`, `version` and `usage {fiveHour, week, note}`. |
| Setup | The first run is not done. The built-in four come first. Extra AIs start with Full control off and carry a risk text. |
| Full control | Refused for built-in AIs (400). Toggles for an extra AI. |
| Your own AIs and connectors | An own AI is added and becomes a provider, then removed. Built-in ids are refused. Connector URLs must be `https://`. |
| Choices | Chosen AIs and connectors are saved; unknown ids are dropped. The connector host is the first chosen MCP-capable AI. Unchosen AIs are disabled. |
| A full run | Events arrive in order: plan, task running, review, challenge, revision, done, final, run end. Every event carries `chatId`, `runId` and `ts`. A dependent task starts only after its dependency is done. |
| Storage | The chat, its messages and its run events are saved and listed. |
| Mid-run message | A message sent during a run joins it (no 409), emits `user_note`, and reaches the final check. Activity lines are emitted. |
| Security | A foreign `Host` header gets 403. A foreign `Origin` on POST gets 403; the local origin is allowed. Path traversal (`/..%5c..%5cserver.js`) is refused. |

## 2. Fake mode and demo mode

**Fake mode** runs the real server and UI with simulated AIs:

```powershell
$env:PORT = '4319'; $env:AIHUB_FAKE = '1'; $env:AIHUB_FAKE_DELAY = '800'; $env:AIHUB_DATA = "$env:TEMP\aihub-fake"
node server.js
```

Open <http://127.0.0.1:4319>. `AIHUB_FAKE_DELAY` slows each step so you can watch progress, the live view and the
task map. `AIHUB_FAKE_ONLY=codex,gemini` simulates only some AIs, to test runs without Claude (lead fallback).
Use a separate `AIHUB_DATA` folder so your real chats are not touched.

**Demo mode** runs entirely in the browser: open <http://127.0.0.1:4317/?demo=1>. The page answers its own API calls
with simulated data, so nothing reaches the server or any AI.

## 3. Manual checklist

Use fake mode for these unless the row says "real".

| # | Check | Expected |
|---|---|---|
| 1 | First start with an empty data folder | Setup opens with AIs and Connectors tabs. |
| 2 | Untick and tick AIs quickly | Each click responds at once. Ticks are not lost when the background refresh arrives. |
| 3 | Turn on Full control for an extra AI | A warning with its risk text appears first. Cancel leaves it off. |
| 4 | Add your own AI and connector, then remove them | Cards appear and disappear; `http://` connector URLs are refused. |
| 5 | Send a request | Plan, tasks, reviews, files changed, final answer, usage update. |
| 6 | Type during a run | The button reads "Add to run"; the note appears and the final answer mentions it. |
| 7 | Edit a sent message | The run stops, later messages vanish, a new run starts. |
| 8 | Stop a run, then Resume | Finished tasks are kept; only the rest runs. |
| 9 | Paste and drag an image | A thumbnail appears in your message. |
| 10 | Attach a folder | The chat moves under that project in the sidebar; "+" starts a new chat there. |
| 11 | Task map with 8 AIs | No planets overlap; unchosen AIs are not drawn. |
| 12 | Task map during a run | Moons spin, streams arc and land with a ring, bubbles do not cover each other, done tasks become stars, the gold ring fills. |
| 13 | Hover and click a moon | A tooltip shows the task; clicking scrolls to the task in the chat and flashes it. |
| 14 | Close the task map | Drawing pauses (no work in the background). |
| 15 | Real: run with two or more signed-in AIs | Tasks go to the right AIs; reviews happen; usage bars move. |
| 16 | Real: a coding task on a small project | Files are changed in the folder and listed; the tests in it pass. |
| 17 | Desktop app | `npm run app` opens the window; closing it leaves the tray icon; Quit stops the server. |

## 4. What has been verified, and what has not

Status at the time of writing (December 2026). Update this table when you verify something.

| Feature | Status |
|---|---|
| Smoke test | Passes. |
| Real three-AI run (Claude, ChatGPT, Gemini) | Verified, after fixes for Gemini web research and failed-task reassignment. |
| Real code edit on a sample project (bug fix, new function, passing test) | Verified with ChatGPT doing the work and Claude reviewing. |
| Real fix round from the final check | Verified. |
| Copilot sign-in detection and usage note | Verified (sign-in found; usage reports that Copilot is not enabled on the test account). |
| A real Copilot task | **Not verified**: the test account has no Copilot access. |
| Grok, Kimi, Vibe, Kiro | **Not verified**: none installed. Their commands come from vendor docs. Advisor and Full-control folder handling was verified with a stand-in AI. |
| Connector sign-in and use | **Not verified** end to end. Codex lists the connector as "Not logged in" before sign-in, as expected. Lovable's OAuth may not support Claude Code. |
| Edit-while-running and network-drop resume with real AIs | **Not verified** with real AIs; verified in fake mode. |
| "Singularity" task map | Verified in fake mode with 8 and with 4 chosen AIs: about 1.6-1.9 ms per frame, no console errors. Reduced-motion and keyboard focus not verified in a browser. |
| Desktop installer | Rebuilt 2026-12-21 and released as v1.0.0. The unpacked app starts and serves the API (simulated mode). **Not verified:** the NSIS install and uninstall steps. Unsigned. |
| Gemini terms of use | **Not confirmed** by Google. |
