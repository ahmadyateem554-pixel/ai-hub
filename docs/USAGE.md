# Using AI Hub

## The screen

```
┌────────────┬────────────────────────────────────────────────┬──────────────┐
│ AI HUB     │ [Claude ◔] [ChatGPT ◑] [Gemini ◕] [Copilot ◔]… │  TASK MAP    │
│ + New chat │  5-HOUR ▓▓▓▓░░ 25%     WEEK ▓▓░░░░ 10%   resets │  (canvas)    │
│ Chats      ├────────────────────────────────────────────────┤              │
│  ▾ project │                                                │  task list   │
│    · chat  │   chat: your messages, run cards, answers      │              │
│ Providers  ├────────────────────────────────────────────────┤  legend      │
│ ⚙ Setup    │ [📁 Folder] [📎 Files]  message…        [Send]  │              │
└────────────┴────────────────────────────────────────────────┴──────────────┘
```

- **Left:** new chat, chats grouped by project folder, provider status, and the Setup button.
- **Top:** one tab per AI with its 5-hour and weekly usage. Click a tab to see its bars and reset times.
- **Middle:** the chat. Each request gets a run card with its tasks, reviews, files and progress.
- **Right:** the task map and the task list. Toggle it with **Task map**. On narrow windows it starts closed.

## Sending a request

1. Optional: click **📁 Folder** to attach a project folder. The folder stays with the chat.
2. Optional: click **📎 Files**, paste images with Ctrl+V, or drag files into the chat.
3. Type what you want and press Enter (Shift+Enter for a new line), or click **Send**.

The lead writes a plan. You see each task with its AI, model and effort. Then:

- Tasks run, in parallel when they do not depend on each other.
- Each task shows one plain line of what it is doing right now, for example "Editing cart.js", "Running tests: node
  test.js" or "Waiting for Draft to finish". A **Right now** box sums up every busy AI.
- **Steps** lists recent actions. **Raw output** holds the full CLI output, folded away.
- Reviews appear under each task: **agrees** (green) or **challenges** (amber) with the reason.
- Each task lists the files it added (+), changed (~) or deleted (−). The whole run has a list too. Parallel tasks
  share the folder, so one change can appear under two tasks.
- The final answer appears last, followed by a usage update.

## During a run

| Action | How | What happens |
|---|---|---|
| Add to the run | Type while it runs. The Send button becomes **Add to run**. | The message joins the run without stopping it. Tasks that have not started get it. Reviewers challenge work that ignores it. The final check confirms it was handled. If it arrives while the final answer is being written, a follow-up run starts by itself. |
| Stop | **Stop** button | Cancels the run. |
| Edit a sent message | Hover the message, click **✎ Edit**, save | Stops the current run, removes that message and everything after it, and runs again from the edited text. |
| Watch progress | Bar on the run card and above the composer | Shows the stage and a rough time left, estimated from progress so far. |

## After a run

- **Resume:** a stopped or interrupted run (internet drop, server restart) gets a **Resume** button. Typing "continue"
  does the same. Finished tasks are kept and only the unfinished ones run again, from the stored plan.
- **Follow-ups:** any other message starts a new run that sees the last 8 chat messages.
- **No time limit:** a run takes as long as it needs. An AI is stopped only if it prints nothing for 60 minutes
  (`AIHUB_IDLE_MINUTES`).

## Projects

The folder attached to a chat is its project. The sidebar groups chats by project. The **+** next to a project starts
a new chat in the same folder. Workers edit files only inside that folder.

## The task map ("Singularity")

| Element | Meaning |
|---|---|
| Blazing core in the centre | The lead AI. The particle disk spins around it, white-hot at the inner edge. |
| Gold ring around the core | Progress: the share of tasks that are done. |
| Twin jets from the core | The lead is planning, or the final answer has just arrived. |
| Lit planets on the tilted orbit | The other AIs you chose. They pass in front of and behind the core. Only chosen AIs are shown, spread evenly so they never overlap. A dimmed planet is chosen but not connected. |
| Aurora rings around a planet | That AI is working. |
| Moons | Tasks, numbered. They spin fast while running, slowly while queued. |
| Small drone around a moon | The task is in review. |
| Sparkling star | The task is done. |
| Red moon | The task failed. |
| Particle stream arcing over the orbit | A message: task sent (blue), work delivered (white), review (violet), challenge (red), agree (green), final answer (gold). A shockwave ring shows where it lands. |
| Speech bubbles | What each AI is doing now. |
| Hexagon beacon at the top | You. It sends pulses while a run is live. |

Hover or focus any body for details. Click a moon, or a task in the list below the map, to jump to that task in the
chat. Moving the mouse tilts the camera slightly. With "reduce motion" turned on in Windows, the map holds still.

## Usage meters

| AI | Source |
|---|---|
| ChatGPT | Codex's own session logs (`~/.codex/sessions`), read after each run. |
| Claude | Claude Code's own replies carry the 5-hour and weekly limits. If the numbers are over 30 minutes old, AI Hub makes one tiny Haiku call to refresh them. |
| Gemini | `agy usage`. |
| Copilot | GitHub's Copilot quota through `gh` (premium requests used this month, shown in the "Month" slot). |

## Model tiers

The planner gives each task a tier. AI Hub enforces it, so a plan cannot ask for an expensive model by name.

| Tier | Claude | ChatGPT (Codex) | Gemini (agy) | Used for |
|---|---|---|---|---|
| Scout | haiku | gpt-6-luna | gemini-4-hydrogen-low | searching, reading, simple edits |
| Execute | sonnet | gpt-reserve | gemini-4-hydrogen-medium | normal implementation |
| Assess | opus | gpt-6.2-sol | gemini-4-neon-low | hard analysis, planning, final check |
| Top | fable | gpt-6.2-sol | gemini-4-neon-medium | at most one task per run |

- Highest effort: Claude high, ChatGPT medium, Gemini medium, Copilot medium.
- ChatGPT and Gemini quotas are treated as scarce. They get a task only when their strength clearly matters
  (ChatGPT: running and testing code, images; Gemini: web research, very long documents, images), by default at low
  effort. Everything else goes to Claude.
- Models outside the table (for example gpt-6.2-astra or Gemini Carbon) are never used. A plan that asks for one gets
  the execute tier instead.
- Reviews: Claude reviews on haiku for scout tasks and sonnet otherwise. ChatGPT cross-reviews only tasks above the
  scout tier, on gpt-reserve at low effort.
- Copilot runs on its own default model and gets only small tasks.
- The tables live in `providers.js` (`TIERS`, `MAX_EFFORT`, `MODELS`).

## Specialist councils

Each AI leads its own small team, following the specialist-council method. Trivial one-step tasks are done alone.
Every other task gets at least one independent checker subagent before the AI answers. Multi-part work gets 2-3
specialists.

- Claude loads only the specialist-council plugin. Your other Claude plugins, hooks and MCP servers stay off on AI Hub
  runs.
- Codex and Gemini get the method in their task instructions and use their own subagent tools (`spawn_agent`,
  `invoke_subagent`).

Accuracy rule for every worker: back each claim with a source it opened or a check it ran, and mark the rest
UNVERIFIED. Reviewers open the files and cited links to look for made-up facts. This reduces hallucinations; it cannot
guarantee there are none.

## Setup screen

- **AIs tab:** tick, Install, Sign in, Full control (extra AIs only), Edit and Remove (your own entries), and
  **+ Add your own AI**.
- **Connectors tab:** tick, Sign in, and **+ Add your own connector**.
- Changes save by themselves. The footer shows how many chosen AIs are connected.

Details: [SETUP.md](SETUP.md).
