'use strict';
// plan -> execute -> cross-review -> (one) revise -> final check.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const P = require('./providers');

const DATA = process.env.AIHUB_DATA || path.join(__dirname, 'data');
const MAX_TASKS = 6;
const clip = (s, n) => (String(s).length > n ? String(s).slice(0, n) + '\n[...truncated]' : String(s));

// ---------- specialist council + fact rules (every worker) ----------
// Each worker leads its own small council, using its own CLI's subagent tool. Method from MOAA's
// specialist-council skill; Claude loads the real plugin, Codex and Gemini get the method in the prompt.
const COUNCIL_TOOL = {
  claude: 'Use the specialist-council skill (Skill tool, "specialist-council:specialist-council") and dispatch its council-<role> agents with the Agent tool.',
  codex: 'Run each specialist as a real subagent with your spawn_agent tool and collect their results (wait_agent).',
  gemini: 'Run each specialist as a real subagent with define_subagent + invoke_subagent.',
};
const FACT_RULES = `Accuracy rules (no hallucinations):
- Every factual claim, number, quote, link, API or file reference must come from a source you actually opened or a check you actually ran in this task. Never invent URLs, figures, versions, function names or file contents.
- If you cannot verify something, say so and mark it UNVERIFIED instead of guessing.
- End with three short sections: Result, Evidence (what you opened, ran or checked, and the outcome), Open questions.`;
// Workers act like Claude Code: they change the project files themselves.
const EDIT_RULES = `Working on files:
- You have edit access to the working folder. When the task is to build, fix, change or improve something, make the actual changes in the project files (code, config, docs) yourself. Do not stop at a plan or a report.
- Read the relevant files first and follow the project's existing style. Keep changes focused on the task.
- After editing, run the project's own checks where possible (syntax check, tests, a quick run) and fix what fails.
- In your answer, list every file you created, changed or deleted, with one line each on what changed.`;
function councilNote(provider) {
  if (provider === 'claude' && !fs.existsSync(P.COUNCIL_DIR)) return `${EDIT_RULES}\n\n${FACT_RULES}`;
  return `Specialist council mode: you lead this task. Size it first.
- Trivial one-step task (a rename, a one-line answer): do it yourself and say so in one line.
- Any other task: do the work (yourself or with specialists), then ALWAYS run at least one independent checker subagent (fact-checker for research, challenger/test engineer for code and files) that re-verifies your result from the files and sources, without seeing your reasoning. Fix what it finds before you answer, and report what it checked.
- Multi-part, ambiguous or high-stakes task: form a council of 2-3 specialists fitted to the task (for example builder, challenger, researcher/fact-checker, designer, test engineer). Split mode for independent parts (each specialist owns separate files); ensemble mode when competing approaches matter (same brief, different methods, no sharing drafts). Give each a self-contained brief: role, deliverable, acceptance criteria, owned files, and "return Result / Evidence / Open questions".
- ${COUNCIL_TOOL[provider]} Never role-play several personas in one reply and call them agents.
- Give each subagent the cheapest model that can do its part: scouting/searching ${P.tier(provider, 'scout') || 'a low-effort model'}, routine execution and checking ${P.tier(provider, 'execute') || 'a medium model'}. Keep the strongest model for the one hard decision, if any.
- Then adjudicate: re-check decisive evidence yourself, resolve disagreements with evidence, integrate only compatible results, and verify the assembled result before you answer.

${EDIT_RULES}

${FACT_RULES}`;
}

// ---------- plan ----------
function planSchema(avail) {
  const str = { type: 'string' };
  return {
    type: 'object',
    properties: {
      summary: str,
      tasks: {
        type: 'array', maxItems: MAX_TASKS, minItems: 1,
        items: {
          type: 'object',
          properties: { id: str, title: str, provider: { type: 'string', enum: avail }, model: str, effort: str, prompt: str, dependsOn: { type: 'array', items: str } },
          required: ['id', 'title', 'provider', 'model', 'effort', 'prompt', 'dependsOn'],
        },
      },
    },
    required: ['summary', 'tasks'],
  };
}

const PLAN_EFFORTS = ['low', 'medium', 'high'];
function planPrompt({ text, cwd, folder, files, avail, history, prior, lead }) {
  const prov = avail.map((id) => {
    const m = P.MODELS[id], t = P.TIERS[id];
    const models = t ? `scout=${t.scout}, execute=${t.execute}, assess=${t.assess}, top=${t.top}` : '(leave model empty)';
    const efforts = PLAN_EFFORTS.slice(0, PLAN_EFFORTS.indexOf(P.MAX_EFFORT[id] || 'high') + 1);
    return `- ${id}: ${P.STRENGTHS[id]}. models by cost tier: ${models}; efforts: ${efforts.join(', ')}`;
  }).join('\n');
  const hist = history && history.length
    ? `\nConversation so far (oldest first):\n${history.map((h) => `[${h.role}] ${clip(h.text, 2500)}`).join('\n\n')}\n` : '';
  const pri = prior
    ? `\nThe previous run in this chat did not finish (${prior.status}). Its plan: ${prior.summary}\nTask status:\n` +
      prior.tasks.map((t) => `- ${t.id} [${t.status}] ${t.provider}: ${t.title}` + (t.output ? '\n  output: ' + clip(t.output, 1500).replace(/\n/g, '\n  ') : '')).join('\n') +
      '\nIf the user is asking to continue, plan ONLY the unfinished work; do not redo finished tasks (their outputs are above and their files are already in the folder).\n'
    : '';
  return `You are the orchestrator of "AI Hub", a team of AI agents. Split the user's request into tasks and assign each task to the best-suited AI.

Available providers (only these may be used):
${prov}

Rules:
- At most ${MAX_TASKS} tasks. A trivial request must be exactly 1 task. A direct change to the project (edit, fix, add a feature) needs 1-2 implementation tasks, not a research pipeline.
- Workers edit the project files themselves, like Claude Code. When the user wants something built, fixed or improved, the plan must end in tasks that change the actual files; research or report tasks only when the user asks for them or when an implementation task truly needs them first. Get to real changes early.
- Independent tasks run in parallel; use dependsOn (task ids) only for real dependencies. Give parallel tasks DISJOINT files so they do not conflict.
- Each task prompt must be self-contained: the worker sees only that prompt plus the outputs of its dependencies.
- Cost tiers (the user's subscriptions have limits): scout tier for searching/reading/simple edits, execute tier for normal implementation, assess tier for hard analysis, top tier for at most ONE task that truly needs the strongest model. Effort "high" only for hard tasks; "medium" is the default; never more than "high".
${quotaRule(avail, lead)}
${connectorRule(avail)}- Each worker leads its own specialist council (it can run 2-3 subagents of its own), so prefer a few substantial tasks over many tiny ones.
- Every task is reviewed by another AI and always by ${name(lead)} (the orchestrator), then ${name(lead)} does a final check.
- Working folder: ${folder ? cwd : '(none attached; scratch folder ' + cwd + ')'}
- Attached files: ${files.length ? files.join(', ') : '(none)'}
${hist}${pri}
User request:
<<<
${text}
>>>

Respond with ONLY a JSON object: {"summary": string, "tasks": [{"id": "t1", "title": string, "provider": string, "model": string, "effort": string, "prompt": string, "dependsOn": [ids]}]}`;
}

// Connectors (Canva, Lovable...) load only on one AI's runs: route work that needs them there.
function connectorRule(avail) {
  const host = avail.find((id) => P.connectorsFor(id).length);
  if (!host) return '';
  const list = P.connectorsFor(host).map((c) => `${c.name} (${c.does})`).join('; ');
  return `- Connected services, usable ONLY by ${host}: ${list}. Give any task that needs one of them to ${host}, and name the service in its prompt.\n`;
}
const name = (id) => (P.getProviders().find((p) => p.id === id) || { name: id }).name;
// Scarce quotas (ChatGPT, Gemini) only get work their strength needs; the lead (or the roomiest AI) takes the rest.
function quotaRule(avail, lead) {
  const scarce = avail.filter((id) => P.SCARCE.has(id) && id !== lead);
  if (!scarce.length || avail.length < 2) return '- Keep cost down: scout or execute tier at "low" effort unless the work is genuinely hard.';
  const roomy = avail.filter((id) => !scarce.includes(id));
  return `- Quota budget: the ${scarce.map(name).join(' and ')} quotas run out fast. Give ${scarce.join(' or ')} a task only when their listed strength clearly matters and ${roomy.map(name).join(' or ') || 'the others'} would be noticeably worse. Default them to the scout or execute tier at "low" effort; "medium" only for genuinely hard work.${roomy.length ? ' Everything else goes to ' + roomy.join(' or ') + '.' : ''}`;
}

function extractJson(res) {
  if (!res) return null;
  if (res.structured && typeof res.structured === 'object') return res.structured;
  const t = String(res.text || '').replace(/```(?:json)?/gi, '');
  const direct = (() => { try { return JSON.parse(t); } catch { return null; } })();
  if (direct && typeof direct === 'object') return direct;
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(t.slice(a, b + 1)); } catch { return null; }
}

function hasCycle(tasks) {
  const indeg = new Map(tasks.map((t) => [t.id, t.dependsOn.length]));
  const q = tasks.filter((t) => !t.dependsOn.length).map((t) => t.id);
  let seen = 0;
  while (q.length) {
    const id = q.pop();
    seen++;
    for (const t of tasks) if (t.dependsOn.includes(id)) { indeg.set(t.id, indeg.get(t.id) - 1); if (indeg.get(t.id) === 0) q.push(t.id); }
  }
  return seen !== tasks.length;
}

function validatePlan(obj, avail, lead = avail[0]) {
  if (!obj || !Array.isArray(obj.tasks)) return null;
  const tasks = [];
  // Planner ids are untrusted (repo text can steer it): rename every task to t1..tN so ids can never be
  // `__proto__`, `constructor`, or collide with map node ids like `claude`/`user`.
  const rename = new Map();
  let topUsed = false;
  for (const t of obj.tasks.slice(0, MAX_TASKS)) {
    if (!t || typeof t.prompt !== 'string' || !t.prompt.trim()) continue;
    const id = 't' + (tasks.length + 1);
    const orig = String(t.id ?? '');
    if (orig && !rename.has(orig)) rename.set(orig, id);
    const provider = avail.includes(t.provider) ? t.provider : lead;
    // effort above the provider's cap (ChatGPT/Gemini: medium) is lowered to the cap
    const cap = PLAN_EFFORTS.indexOf(P.MAX_EFFORT[provider] || 'high');
    const want = PLAN_EFFORTS.includes(t.effort) ? PLAN_EFFORTS.indexOf(t.effort) : 1;
    const n = P.normalize(provider, t.model, PLAN_EFFORTS[Math.min(want, cap)]);
    // only the tier models (no gpt-6.2-astra etc.): anything else becomes the execute tier
    if (P.TIERS[provider] && !Object.values(P.TIERS[provider]).includes(n.model)) n.model = P.TIERS[provider].execute;
    // Usage cap: one top-tier task per run; extra ones drop to the assess tier.
    const tier = P.TIERS[provider];
    if (tier && n.model === tier.top) { if (topUsed) n.model = tier.assess; topUsed = true; }
    tasks.push({ id, title: String(t.title || id).slice(0, 80), provider, model: n.model, effort: n.effort, prompt: t.prompt, dependsOn: Array.isArray(t.dependsOn) ? t.dependsOn.map(String) : [] });
  }
  if (!tasks.length) return null;
  for (const t of tasks) t.dependsOn = [...new Set(t.dependsOn.map((d) => rename.get(d)))].filter((d) => d && d !== t.id);
  if (hasCycle(tasks)) for (const t of tasks) t.dependsOn = [];
  return { summary: String(obj.summary || '').slice(0, 500), tasks };
}

function fallbackPlan(text, lead) {
  const n = P.normalize(lead, P.tier(lead, 'execute'), 'medium');
  return { summary: `Planner unavailable; running as a single ${name(lead)} task.`, tasks: [{ id: 't1', title: text.slice(0, 60), provider: lead, ...n, prompt: text, dependsOn: [] }] };
}

// ---------- verdict ----------
function parseVerdict(text) {
  const lines = String(text || '').split('\n');
  const idx = lines.findIndex((l) => /VERDICT:\s*(AGREE|CHALLENGE)/i.test(l));
  if (idx < 0) return { verdict: 'agree', notes: String(text || '').trim() || '(no verdict returned)' };
  const verdict = /CHALLENGE/i.test(/VERDICT:\s*(AGREE|CHALLENGE)/i.exec(lines[idx])[1]) ? 'challenge' : 'agree';
  return { verdict, notes: lines.filter((_, i) => i !== idx).join('\n').trim() };
}

// ---------- file change tracking ----------
// A cheap snapshot (size + mtime) of the working folder, so the UI and the final check can see exactly which
// files each task created, changed or deleted.
const SKIP_DIRS = new Set(['.git', 'node_modules', '.venv', 'venv', '__pycache__', '.next', 'dist', 'build', '.cache', '.pytest_cache']);
function snapshot(root, cap = 20000) {
  const out = new Map();
  const walk = (dir, rel) => {
    let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (out.size >= cap) return;
      const r = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(path.join(dir, e.name), r); }
      else if (e.isFile()) { try { const st = fs.statSync(path.join(dir, e.name)); out.set(r, st.size + ':' + st.mtimeMs); } catch { /* vanished */ } }
    }
  };
  walk(root, '');
  return out;
}
function diffSnap(a, b) {
  const added = [], modified = [], deleted = [];
  for (const [k, v] of b) { if (!a.has(k)) added.push(k); else if (a.get(k) !== v) modified.push(k); }
  for (const k of a.keys()) if (!b.has(k)) deleted.push(k);
  return { added, modified, deleted };
}
const changeCount = (c) => c.added.length + c.modified.length + c.deleted.length;
const changeText = (c) => [...c.added.map((f) => '+ ' + f), ...c.modified.map((f) => '~ ' + f), ...c.deleted.map((f) => '- ' + f)].slice(0, 200).join('\n');
const IMAGE_RE = /\.(png|jpe?g|gif|webp|bmp)$/i;

// ---------- run ----------
function startRun({ chatId, text, folder, files = [], history = [], prior = null, resume = false, emit: rawEmit }) {
  const runId = crypto.randomBytes(5).toString('hex');
  const ctrl = new AbortController();
  const emit = (ev) => { try { rawEmit({ ...ev, chatId, runId, ts: Date.now() }); } catch (e) { console.error('emit failed:', e.message); } };
  // Messages the user sends while the run is working ("notes"). Accepted until the last final check has started its
  // answer; later ones come back in run_end as pendingNotes for the server to start a follow-up run.
  const live = { notes: [], closed: false };
  setImmediate(() => execute({ text, folder, files, history, prior, resume, emit, signal: ctrl.signal, live }).catch((e) => console.error('run crashed:', e)));
  const steer = (note, noteFiles = []) => {
    if (live.closed || ctrl.signal.aborted) return false;
    live.notes.push({ text: note, files: noteFiles, ts: Date.now() });
    emit({ type: 'user_note', text: note, files: noteFiles, n: live.notes.length });
    return true;
  };
  return { runId, cancel: () => ctrl.abort(), steer };
}

async function execute({ text, folder, files, history, prior, resume, emit, signal, live = { notes: [], closed: false } }) {
  let status = 'done', pendingNotes = [];
  // The user's mid-run messages, as prompt text. Read at call time, so every later prompt sees every note so far.
  const notesText = () => live.notes.length
    ? '\n\nMessages the user sent while the team was working (oldest first). They refine or change the request; where they conflict with the original request, the newest message wins:\n' +
      live.notes.map((n, i) => `${i + 1}. ${n.text}${n.files.length ? ' [attached: ' + n.files.join(', ') + ']' : ''}`).join('\n')
    : '';
  const check = () => { if (signal.aborted) throw new Error('cancelled'); };
  const link = (from, to, kind, label) => emit({ type: 'link', from, to, kind, label });
  const states = {}; // taskId -> {t, ok, output, reviews}
  const setStatus = (t, s) => emit({ type: 'task_status', taskId: t.id, status: s });
  // Plain-English activity lines for the live view ("Editing cart.js"), deduplicated per task and role.
  const lastAct = {};
  const actFor = (taskId, provider, role) => (text) => {
    const k = taskId + ':' + role + ':' + provider;
    if (!text || lastAct[k] === text) return;
    lastAct[k] = text;
    emit({ type: 'task_activity', taskId, provider, role, text: String(text).slice(0, 160) });
  };
  try {
    emit({ type: 'run_start', text, folder: folder || null, resume: !!resume });
    link('user', 'orchestrator', 'assign', 'request');
    const cwd = folder && fs.existsSync(folder) && fs.statSync(folder).isDirectory() ? folder : path.join(DATA, 'scratch');
    fs.mkdirSync(cwd, { recursive: true });
    const info = await P.providersInfo();
    const avail = info.filter((i) => i.installed && i.ready && i.enabled).map((i) => i.id);
    if (!avail.length) throw new Error('No AI is connected. Open Setup (the gear at the bottom left) and connect at least one.');
    // The lead plans, reviews every task and does the final check: Claude when connected, else the next in LEAD_ORDER.
    const lead = P.pickLead(avail);
    emit({ type: 'lead', provider: lead });
    // lead roles run on its assess tier, effort capped at what the provider allows
    const leadN = P.normalize(lead, P.tier(lead, 'assess'), P.MAX_EFFORT[lead] || 'high');
    const adapters = Object.fromEntries(P.getProviders().map((p) => [p.id, p]));
    const images = files.filter((f) => IMAGE_RE.test(f));
    // Exact resume: the user said "continue" and every unfinished task of the stopped run still has its prompt.
    const exact = !!(resume && prior && prior.tasks.length && prior.tasks.every((t) => t.status === 'done' || t.prompt));
    const ctx = { text, cwd, folder, files, avail, history, prior, lead };
    const earlier = prior && !exact ? prior.tasks.filter((t) => t.status === 'done' && t.output) : [];
    const goal = exact && prior.request ? `${prior.request}\n\n(Resumed with: ${text})` : text;
    const header = `Original user request:\n${goal}\n\nWorking folder (stay inside it): ${cwd}\nAttached files: ${files.length ? files.join(', ') : '(none)'}${images.length ? '\nAttached images (open them to see them): ' + images.join(', ') : ''}` +
      (earlier.length ? '\n\nWork already finished in this chat (do not redo it):\n' + earlier.map((t) => `### ${t.title} (${t.provider})\n${clip(t.output, 4000)}`).join('\n\n') : '');
    const before = snapshot(cwd);

    // 1. PLAN (skipped on an exact resume: the stopped run's plan is reused and finished tasks are kept)
    let plan = null;
    if (exact) {
      plan = { summary: 'Resuming the stopped run: ' + prior.summary, tasks: prior.tasks.map((t) => ({ ...t, ...P.normalize(t.provider, t.model, t.effort), dependsOn: t.dependsOn || [] })) };
    } else link('orchestrator', lead, 'assign', 'planning');
    // Claude takes a JSON schema; a second attempt without it in case the flag is rejected. Others answer in JSON text.
    for (const useSchema of (exact ? [] : lead === 'claude' ? [true, false] : [false])) {
      const res = await adapters[lead].run({ prompt: planPrompt(ctx), cwd, model: leadN.model, effort: leadN.effort, signal, readOnly: true, role: 'plan', schema: useSchema ? planSchema(avail) : undefined });
      check();
      plan = validatePlan(extractJson(res), avail, lead);
      if (plan) break;
    }
    if (!plan) plan = fallbackPlan(text, lead);
    const tasks = plan.tasks;
    // prompts are stored with the plan so a stopped run can be resumed exactly
    emit({ type: 'plan', summary: plan.summary, request: goal, tasks: tasks.map(({ id, title, provider, model, effort, dependsOn, prompt }) => ({ id, title, provider, model, effort, dependsOn, prompt })) });
    for (const t of tasks) {
      const kept = exact && t.status === 'done';
      states[t.id] = { t, ok: kept, output: kept ? t.output || '' : '', reviews: [], error: '' };
      if (kept) { setStatus(t, 'done'); if (t.output) emit({ type: 'task_output', taskId: t.id, text: clip(t.output, 20000) }); continue; }
      link('orchestrator', t.provider, 'assign', t.title);
      link('orchestrator', t.id, 'assign', t.title);
      setStatus(t, 'queued');
    }

    // 2-4. EXECUTE + REVIEW (max 1 running call per provider)
    const locks = {};
    const withLock = (pid, fn) => {
      const prev = locks[pid] || Promise.resolve();
      let release;
      const mine = new Promise((r) => { release = r; });
      locks[pid] = prev.then(() => mine);
      return prev.then(async () => { try { return await fn(); } finally { release(); } });
    };
    const call = (t, o) => withLock(o.provider, async () => { check(); return adapters[o.provider].run({ cwd, signal, ...o }); });
    // Every task: one cross-review by a non-Claude AI other than the author (when there is one), plus a review
    // by Claude ALWAYS, even when others already reviewed. Reviewers must be truly read-only; agy has no known
    // read-only flag yet, so Gemini never reviews.
    const crossFor = (author) => avail.find((p) => p !== 'gemini' && p !== lead && p !== author);
    // Quota: a ChatGPT cross-review costs ChatGPT quota, so scout-tier (simple) tasks get Claude's review only.
    const isScout = (t) => P.TIERS[t.provider] && t.model === P.TIERS[t.provider].scout;
    const reviewersFor = (t) => [...new Set([isScout(t) ? null : crossFor(t.provider), lead].filter(Boolean))];

    const reviewOne = async (t, st, reviewer) => {
      link(reviewer, t.id, 'review', 'reviewing');
      const prompt = `REVIEW. You are reviewing work another AI did on one sub-task. Do NOT modify any files.\n\n${header}\n\nTask (${t.title}):\n${t.prompt}\n\nOutput produced by ${t.provider}:\n${clip(st.output, 30000)}${notesText()}\n\nCheck correctness, completeness and fit with the request.${live.notes.length ? ' If the output ignores one of the user messages above that applies to this task, that is a CHALLENGE: name the message.' : ''} Hunt for hallucinations: open the files in the working folder and the cited links/sources to confirm claims, numbers, quotes, links, APIs and file contents. Any fabricated, wrong or unverifiable claim presented as fact is a CHALLENGE. Say which claims you verified and how.\nReply format: the first line must be exactly "VERDICT: AGREE" or "VERDICT: CHALLENGE". Then concise notes (concrete issues if challenging).`;
      // Reviews run on the execute tier at modest effort: they are many, and the final check is the strong pass.
      const n = reviewer === lead ? P.normalize(lead, P.tier(lead, isScout(t) ? 'scout' : 'execute'), isScout(t) || P.SCARCE.has(lead) ? 'low' : 'medium')
        : P.normalize(reviewer, P.tier(reviewer, 'execute'), 'low');
      const res = await call(t, { provider: reviewer, prompt, model: n.model, effort: n.effort, readOnly: true, role: 'review', onActivity: actFor(t.id, reviewer, 'review') });
      check();
      // A missing Claude review is never silently passed: it counts as a challenge.
      const v = res.ok && res.text ? parseVerdict(res.text)
        : { verdict: reviewer === lead ? 'challenge' : 'agree', notes: `Reviewer ${reviewer} unavailable (${res.error || 'no output'}); not independently reviewed.` };
      emit({ type: 'review', taskId: t.id, reviewer, verdict: v.verdict, notes: v.notes });
      link(reviewer, t.id, v.verdict, v.verdict);
      st.reviews.push({ reviewer, ...v });
      return { reviewer, ...v };
    };
    const review = async (t, st) => {
      const vs = await Promise.all(reviewersFor(t).map((r) => reviewOne(t, st, r)));
      const ch = vs.filter((v) => v.verdict === 'challenge');
      return ch.length ? { verdict: 'challenge', notes: ch.map((v) => `[${v.reviewer}] ${v.notes}`).join('\n\n') } : { verdict: 'agree', notes: '' };
    };

    const runTask = async (t, getP) => {
      const st = states[t.id];
      if (st.ok) return st; // kept from the stopped run
      try {
        const deps = await Promise.all(t.dependsOn.map(getP));
        check();
        if (deps.some((d) => !d.ok)) { st.error = 'a dependency failed'; setStatus(t, 'failed'); return st; }
        const depText = deps.length ? '\n\nOutputs of the tasks you depend on:\n' + deps.map((d) => `### ${d.t.id} - ${d.t.title} (${d.t.provider})\n${clip(d.output, 20000)}`).join('\n\n') : '';
        // a function: reassignment to Claude changes t.provider, and with it the council instructions
        const work = () => `${t.prompt}\n\n---\n${councilNote(t.provider)}\n\n${header}${notesText()}${depText}`;
        let streamed = false, snap0 = null;
        const attempt = () => withLock(t.provider, async () => {
          check();
          setStatus(t, 'running');
          snap0 = snap0 || snapshot(cwd);
          return adapters[t.provider].run({ prompt: work(), cwd, model: t.model, effort: t.effort, signal, role: 'task', images, onActivity: actFor(t.id, t.provider, 'work'), onText: (chunk) => { streamed = true; emit({ type: 'task_log', taskId: t.id, provider: t.provider, text: chunk }); } });
        });
        let res = await attempt();
        check();
        // A failed worker should not sink the whole chain: hand the task to Claude once.
        if ((!res.ok || !res.text) && t.provider !== lead) {
          emit({ type: 'task_log', taskId: t.id, provider: t.provider, text: `\n${t.provider} failed (${res.error || 'no output'}); reassigning to ${name(lead)}.\n` });
          Object.assign(t, { provider: lead }, P.normalize(lead, P.tier(lead, 'execute'), 'medium'));
          link('orchestrator', lead, 'assign', `reassigned: ${t.title}`);
          link('orchestrator', t.id, 'assign', 'reassigned to ' + lead);
          res = await attempt();
          check();
        }
        if (!res.ok || !res.text) { st.error = res.error || 'no output'; emit({ type: 'task_log', taskId: t.id, provider: t.provider, text: `Failed: ${st.error}` }); setStatus(t, 'failed'); return st; }
        if (!streamed) emit({ type: 'task_log', taskId: t.id, provider: t.provider, text: res.text });
        st.output = res.text;
        for (let round = 0; ; round++) {
          setStatus(t, 'review');
          const v = await review(t, st);
          if (v.verdict === 'agree' || round >= 1) break;
          setStatus(t, 'revising');
          const prompt2 = `REVISE: a reviewer challenged your previous output. Address the notes (fix or remove anything unverified) and return the full corrected output.\n\n${work()}\n\nYour previous output:\n${clip(st.output, 30000)}\n\nReviewer notes:\n${v.notes}`;
          const rv = await call(t, { provider: t.provider, prompt: prompt2, model: t.model, effort: t.effort, role: 'task', images, onActivity: actFor(t.id, t.provider, 'revise'), onText: (chunk) => emit({ type: 'task_log', taskId: t.id, provider: t.provider, text: chunk }) });
          check();
          if (!rv.ok || !rv.text) { emit({ type: 'task_log', taskId: t.id, provider: t.provider, text: `Revision failed: ${rv.error || 'no output'}; keeping original.` }); break; }
          st.output = rv.text;
        }
        st.ok = true;
        // Files are diffed per task. Parallel tasks share the folder, so a change can show under both.
        const ch = diffSnap(snap0 || before, snapshot(cwd));
        if (changeCount(ch)) emit({ type: 'files_changed', taskId: t.id, ...ch });
        emit({ type: 'task_output', taskId: t.id, text: clip(st.output, 20000) });
        setStatus(t, 'done');
        link(t.id, 'orchestrator', 'deliver', t.title);
      } catch (e) {
        st.error = e.message;
        if (!signal.aborted) emit({ type: 'task_log', taskId: t.id, provider: t.provider, text: `Error: ${e.message}` });
        setStatus(t, 'failed');
      }
      return st;
    };
    const promises = {};
    const byId = Object.fromEntries(tasks.map((t) => [t.id, t]));
    const getP = (id) => promises[id] || (promises[id] = runTask(byId[id], getP));
    await Promise.all(tasks.map((t) => getP(t.id)));
    check();

    // 5. FINAL
    const done = Object.values(states).filter((s) => s.ok);
    if (!done.length) throw new Error('All tasks failed: ' + Object.values(states).map((s) => `${s.t.id}: ${s.error}`).join('; '));
    const body = Object.values(states).map((s) => {
      const rv = s.reviews.map((r) => `  - ${r.reviewer}: ${r.verdict.toUpperCase()} ${r.notes}`).join('\n');
      return `### ${s.t.id} - ${s.t.title} (${s.t.provider}) [${s.ok ? 'done' : 'FAILED: ' + s.error}]\n${clip(s.output || '(no output)', 20000)}\nReviews:\n${rv || '  (none)'}`;
    }).join('\n\n');
    const runChanges = diffSnap(before, snapshot(cwd));
    const changesText = changeCount(runChanges)
      ? `Files changed in the working folder during this run (+ added, ~ modified, - deleted):\n${changeText(runChanges)}`
      : 'No files in the working folder changed during this run.';
    link('orchestrator', lead, 'assign', 'final check');
    const doneIds = done.map((s) => s.t.id);
    const finalPromptFor = () => `FINAL CHECK. You are the orchestrator of AI Hub. Your workers finished their tasks and cross-reviewed each other.\n\n${header}\n\nPlan: ${plan.summary}\n\n${body}${notesText()}\n\n${changesText}\n\nYou are the last line against hallucinations, even where every reviewer agreed. Verify the results against the user's request yourself: open the files in the working folder (read-only) and spot-check the key facts, numbers and links against their sources. Resolve any disagreements between workers and reviewers with evidence. Then write the final answer for the user: what was done (name the files that changed), what you verified and how, and anything incomplete, failed or still UNVERIFIED. Never present an unverified claim as fact.${live.notes.length ? ' The user sent messages during the run (above): check each one was handled, and say so in the answer; one that was not handled and can be done by a task\'s worker is a fix.' : ''}`;
    const fixRule = `\n\nYou cannot edit files, but the workers can. If finished work needs a change you can name precisely (a bug, a failing or unrun check, a wrong or unsupported statement in a file, a missing requested piece), do not just suggest it: end your reply with a line "FIXES:" followed by one line per fix, "- <task id>: <exactly what to change, in which file>". Task ids you may use: ${doneIds.join(', ')}. If nothing needs fixing, end with "FIXES: NONE". Listed fixes are made by that task's worker, then you check once more.`;
    const finalRun = (prompt) => adapters[lead].run({ prompt, cwd, model: leadN.model, effort: leadN.effort, signal, readOnly: true, role: 'final', onActivity: actFor('final', lead, 'final') });
    let seen = live.notes.length;
    let fin = await finalRun(finalPromptFor() + fixRule);
    check();
    // 6. FIX ROUND (once): the final check names fixes, each task's own worker makes them, the final check re-verifies.
    const parsed = fin.ok && fin.text ? parseFixes(fin.text, new Set(doneIds)) : { answer: '', fixes: [] };
    if (parsed.fixes.length) {
      const byTask = {};
      for (const f of parsed.fixes) (byTask[f.id] = byTask[f.id] || []).push(f.note);
      const reports = await Promise.all(Object.entries(byTask).map(async ([id, notes]) => {
        const st = states[id], t = st.t;
        setStatus(t, 'revising');
        link('orchestrator', t.id, 'challenge', 'final-check fix');
        const snap = snapshot(cwd);
        const prompt = `FIX: the orchestrator's final check found problems in your finished task. Make exactly these fixes in the working folder, rerun the project's checks, and reply with a short report of what you changed and the check results.\n\nFixes:\n${notes.map((n) => '- ' + n).join('\n')}\n\nYour task was:\n${t.prompt}\n\n---\n${councilNote(t.provider)}\n\n${header}${notesText()}\n\nYour previous output:\n${clip(st.output, 20000)}`;
        const res = await call(t, { provider: t.provider, prompt, model: t.model, effort: t.effort, role: 'task', images, onActivity: actFor(t.id, t.provider, 'fix'), onText: (chunk) => emit({ type: 'task_log', taskId: t.id, provider: t.provider, text: chunk }) });
        check();
        const ch = diffSnap(snap, snapshot(cwd));
        if (changeCount(ch)) emit({ type: 'files_changed', taskId: t.id, ...ch });
        const report = res.ok && res.text ? res.text : `Fix failed: ${res.error || 'no output'}`;
        if (!res.ok || !res.text) emit({ type: 'task_log', taskId: t.id, provider: t.provider, text: '\n' + report });
        setStatus(t, 'done');
        link(t.id, 'orchestrator', 'deliver', 'fix');
        return `### ${t.id} (${t.provider})\nRequested:\n${notes.map((n) => '- ' + n).join('\n')}\nWorker report:\n${clip(report, 10000)}\nFiles changed by the fix: ${changeCount(ch) ? '\n' + changeText(ch) : 'none'}`;
      }));
      link('orchestrator', lead, 'assign', 're-check fixes');
      seen = live.notes.length;
      const recheck = await finalRun(`${finalPromptFor()}\n\nYour first check asked for fixes. The workers made them:\n\n${reports.join('\n\n')}\n\nOpen the changed files and verify each fix. Then write the final answer, including what was fixed and anything still wrong. Do not add a FIXES section.`);
      check();
      if (recheck.ok && recheck.text) fin = recheck;
      else emit({ type: 'error', message: `Re-check after fixes failed (${recheck.error || 'no output'}); showing the first check.` });
    }
    // Notes that arrived while the last final check was already running were not seen by it: they start a follow-up run.
    live.closed = true;
    pendingNotes = live.notes.slice(seen);
    const allChanges = diffSnap(before, snapshot(cwd));
    if (changeCount(allChanges)) emit({ type: 'files_changed', taskId: 'run', ...allChanges });
    let answer = fin.ok && fin.text ? parseFixes(fin.text, new Set()).answer || fin.text : null;
    if (!answer) {
      emit({ type: 'error', message: `Final check failed (${fin.error || 'no output'}); showing raw task outputs.` });
      answer = done.map((s) => `## ${s.t.title}\n${s.output}`).join('\n\n');
    }
    link('orchestrator', 'user', 'final', 'answer');
    emit({ type: 'final', text: answer });
  } catch (e) {
    if (signal.aborted) {
      status = 'cancelled'; // runTask already marked unfinished tasks failed
    } else {
      status = 'failed';
      emit({ type: 'error', message: e.message || String(e) });
    }
  } finally {
    live.closed = true;
    emit({ type: 'run_end', status, pendingNotes: status === 'cancelled' ? [] : pendingNotes });
    try { emit({ type: 'usage', providers: await P.providersInfo(true) }); } catch { /* usage is best effort */ }
  }
}

// Splits the final check's trailing "FIXES:" section from the answer. Lines "- t2: ..." for known ids become fixes;
// other non-empty lines continue the previous fix.
function parseFixes(text, ids) {
  const i = text.lastIndexOf('FIXES:');
  if (i < 0) return { answer: text.trim(), fixes: [] };
  const fixes = [];
  for (const line of text.slice(i + 6).split('\n')) {
    const m = /^\s*[-*]?\s*\**(t\d+)\**\s*[:\-–]\s*(.+)/.exec(line);
    if (m) { if (ids.has(m[1])) fixes.push({ id: m[1], note: m[2].trim() }); else fixes.push(null); } // unknown id: drop it and its continuation
    else if (line.trim() && fixes.length && fixes[fixes.length - 1] && !/^\s*[-*]|^\s*none\b/i.test(line)) fixes[fixes.length - 1].note += ' ' + line.trim();
  }
  return { answer: text.slice(0, i).replace(/[\s*#]+$/, '').trim(), fixes: fixes.filter(Boolean) };
}

module.exports = { startRun, parseVerdict, validatePlan, parseFixes };
