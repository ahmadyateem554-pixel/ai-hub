# AI Hub — Master Plan

A local desktop-style web app that turns your three existing subscriptions (Claude, ChatGPT, Gemini) into one team.
You type one request. Claude (the orchestrator) plans it, assigns each piece to the AI best suited for it, the AIs
review and challenge each other's work, and Claude does the final check before you see the answer.

## 1. Core principle: no extra cost

AI Hub never uses paid API keys. It drives the official command-line agents, which sign in with your subscription:

| Seat | Tool | Signs in with |
|---|---|---|
| Orchestrator + worker | Claude Code CLI (`claude`) | Claude Pro/Max account |
| Worker | OpenAI Codex CLI (`codex`) | ChatGPT Plus/Pro account |
| Worker | Google Antigravity CLI (`agy`) | Google AI Pro/Ultra account |

Note: Google ended Gemini CLI access for subscription users on 2026-06-18; Antigravity CLI is the replacement.
The UI still labels this seat "Gemini" (internal id `gemini`).

Every call counts against the same 5-hour / weekly allowances you already have. The usage tabs at the top show how
much is left so the orchestrator (and you) can avoid hitting a wall.

## 2. How a request flows

```
You ──► Claude Orchestrator (best Claude model, high effort)
          │ 1. PLAN: split request into tasks, pick AI + model + effort per task, set dependencies
          ▼
        Tasks run (independent tasks in parallel, each in your attached folder)
          │ 2. EXECUTE: Claude / Codex / Gemini each do their assigned task, with their own tools & plugins.
          │    Each worker leads its own specialist council (2-3 subagents for multi-part work, solo for short
          │    tasks): Claude via the specialist-council plugin, Codex via spawn_agent, Gemini via invoke_subagent.
          │    Every worker follows the accuracy rules: sourced claims only, unverified = marked UNVERIFIED.
          ▼
        Reviews: every task output is reviewed by a different non-Claude AI (when one exists) AND always by
        Claude, even when others agreed. A failed Claude review counts as a challenge.
          │ 3. CHALLENGE: reviewer returns AGREE or CHALLENGE + concrete issues
          │ 4. REVISE: challenged work goes back to its author once (bounded, no endless debate)
          ▼
        Claude Orchestrator final check
          │ 5. VERIFY + INTEGRATE: checks results against your request, resolves disagreements, writes answer
          │ 6. FIX ROUND (once): concrete problems go back to the task's worker as a FIXES list; Claude re-checks
          ▼
        You
```

Cost tiers: the planner gives every task a tier and AI Hub enforces it (table in README). ChatGPT and Gemini stop at
mid-size models (gpt-reserve, gpt-6.2-sol; Gemini 4 Hydrogen / Neon) with effort capped at medium; Claude keeps
haiku → fable with effort up to high. ChatGPT cross-reviews only above the scout tier. Workers edit the attached folder's files themselves and run its
checks; AI Hub snapshots the folder before and after each task and reports the changed files.

Resume: a stopped or interrupted run (or a "continue" message) keeps finished tasks and reruns only the rest from the
stored plan; other follow-ups get the last 8 chat messages. Editing a sent message cancels the active run, drops
that message and everything after it, and runs again.

Routing is decided by the orchestrator per request from a strengths profile (editable in `providers.js`), e.g.
Claude: architecture, careful code edits, long reasoning, final QA. Codex: implementation and refactors, test
running, terminal-heavy work. Gemini: very long context (whole repos/docs), web-grounded research, multimodal and
image work. Unavailable or exhausted providers are excluded automatically.

## 3. Screen layout

```
┌───────────┬──────────────────────────────────────────────┬───────────────┐
│ AI HUB    │ [ Claude ◔ ] [ ChatGPT ◑ ] [ Gemini ◕ ]       │  TASK MAP     │
│ + New     │   5-hour ▓▓▓▓░░ 62%   Week ▓▓░░░░ 31%  reset │  live graph:  │
│ Chats     ├──────────────────────────────────────────────┤  orchestrator │
│  · …      │                                              │  ⇄ providers  │
│  · …      │   chat area (your messages, final answers,   │  ⇄ tasks,     │
│           │   collapsible per-task logs)                 │  animated     │
│           │                                              │  links for    │
│ Providers │                                              │  assign /     │
│ status    ├──────────────────────────────────────────────┤  review /     │
│           │ [📁 folder] [📎 files]  message…      [Send] │  challenge    │
└───────────┴──────────────────────────────────────────────┴───────────────┘
```

## 4. Architecture (fewest moving parts)

- `server.js` — Node.js built-ins only (no npm install). HTTP server on `127.0.0.1:4317`, Server-Sent Events for live
  updates, JSON file storage in `data/`.
- `providers.js` — one adapter per CLI: detect install, run a prompt headless with streaming output, read usage.
- `orchestrator.js` — plan → execute → cross-review → revise → final check.
- `public/` — `index.html`, `style.css`, `app.js` (vanilla, no build step). The task map ("Singularity") is a
  Canvas 2D renderer with additive light, plus a layer of transparent buttons over every body and moon for hover,
  focus and click. It draws only while the map panel and the tab are visible.
- `start.cmd` — double-click launcher that starts the server and opens the browser.

### Security
- Binds to `127.0.0.1` only; rejects requests whose `Origin`/`Host` is not localhost (stops websites from
  triggering agents that can edit files).
- Agents run with edit permission confined to the attached folder; no "skip all permissions" flags.
- No credentials are stored by AI Hub; each CLI keeps its own login.

## 5. Interface contract (backend ⇄ frontend)

REST (JSON):
- `GET  /api/providers` → `[{id, name, installed, version, ready, usage:{fiveHour, week, note}}]`
  where `fiveHour`/`week` = `{usedPct: number|null, resetsAt: ISO|null}` or `null` when unknown.
- `GET  /api/chats` → `[{id, title, updatedAt, folder}]` newest first (UI groups by folder)
- `POST /api/chats` → `{id}`
- `GET  /api/chats/:id` → `{id, title, messages:[{role:'user'|'assistant', text, runId?, ts}], runs:{[runId]: event[]}}`
- `DELETE /api/chats/:id`
- `POST /api/chats/:id/messages` body `{text, folder?, files?: string[]}` → `{runId, folder}`; while a run is active the
  message joins it → `{runId, joined: true}`, or, when too late, `{runId, queued: true}` and starts a follow-up run
- `POST /api/chats/:id/edit` body `{index, text}` → cancels the active run, truncates, reruns → `{runId}`
- `PATCH /api/chats/:id` body `{folder}` → sets the chat's project folder
- `GET  /api/uploads/:name` → an uploaded image (images only)
- `POST /api/runs/:runId/cancel`
- `POST /api/pick-folder` → `{path|null}` (native Windows folder dialog)
- `POST /api/upload?name=<filename>` raw body → `{path}`
- `GET  /api/events` → SSE stream; each `data:` line is one JSON event (below)

SSE events (all carry `chatId`, `runId`, `ts`):
- `{type:'run_start', text, folder, resume}`
- `{type:'plan', summary, request, tasks:[{id, title, provider, model, effort, dependsOn:[], prompt}]}`
- `{type:'task_status', taskId, status:'queued'|'running'|'review'|'revising'|'done'|'failed'}`
- `{type:'task_log', taskId, provider, text}` (streaming chunk)
- `{type:'link', from, to, kind:'assign'|'deliver'|'review'|'challenge'|'agree'|'final', label}`
  node ids: `'user'`, `'orchestrator'`, any provider id (`'claude'`, `'codex'`, `'gemini'`, `'copilot'`, extra AIs), or a task id
- `{type:'review', taskId, reviewer, verdict:'agree'|'challenge', notes}`
- `{type:'task_output', taskId, text}` (task's final output, used for resume)
- `{type:'files_changed', taskId, added, modified, deleted}` (per task, and once with taskId 'run' for the whole run)
- `{type:'task_activity', taskId, provider, role:'work'|'review'|'revise'|'fix'|'final', text}` (plain-English step)
- `{type:'user_note', text, files, n}` (a message the user added mid-run)
- `{type:'lead', provider}` (who plans, reviews every task and does the final check this run)
- `{type:'final', text}`
- `{type:'error', message}`
- `{type:'run_end', status:'done'|'failed'|'cancelled'|'interrupted'}` (interrupted = written at server start for runs that never ended); carries `pendingNotes` (mid-run messages too late for this run)
- `{type:'usage', providers}` (same shape as `/api/providers`, pushed after each run)

## 6. Build phases

1. **Done:** adapters for Claude, Codex, Gemini (agy), Copilot and generic CLI AIs; orchestrator loop with reviews,
   revisions and a fix round; chat UI; usage tabs; live view; task map; folder and file attach; image paste; edit
   after send; mid-run messages; resume; Setup wizard; connectors; desktop app. History: `docs/DECISIONS.md`.
2. **Next:** per-chat session resume for each CLI, approval prompts surfaced in the UI, cost/limit-aware scheduling
   (defer tasks when a provider is near its 5-hour cap), real tests of the extra AIs and connectors, a signed
   installer.

## 7. Setup (one time)

See `docs/SETUP.md`.


## Setup and providers (any mix of AIs)

- `GET /api/setup` → `{done, chosen, catalog:[{id, name, by, plan, installed, ready}], connectors, chosenConnectors, connectorHost, signedConnectors}`;
  `POST /api/setup {chosen, connectors, done}` saves the pick in `data/setup.json` (unknown ids are dropped).
  `POST /api/setup/connector/:id/login` opens the host AI's own sign-in for that connector. The catalog lives in `catalog.json`.
- `POST /api/setup/:id/install|login` opens the catalog's fixed command in a visible PowerShell window; the user
  finishes the vendor's own installer or sign-in there. Nothing typed for them, no terms accepted for them.
- Only chosen, installed and signed-in AIs are used. Lead = first of `LEAD_ORDER` (claude, codex, gemini, copilot).
- Desktop app: `electron/main.js` hosts `server.js` on 4317 (or a free port), data in the user's app-data folder,
  tray icon keeps runs alive when the window closes.
