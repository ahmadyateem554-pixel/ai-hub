'use strict';
/* AI Hub frontend. Vanilla JS, no deps. Contract: PLAN.md section 5. */
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const IDS = ['claude', 'codex', 'gemini', 'copilot'];
// AIs the user picked in Setup (all of them until Setup is done)
const shown = () => IDS.filter(id => { const p = pById(id); return !p || p.enabled !== false; });
const PROV = {
  claude: { name: 'Claude', glyph: '\u273A' },
  codex: { name: 'ChatGPT', glyph: '\u2B22' },
  gemini: { name: 'Gemini', glyph: '\u2726' },
  copilot: { name: 'Copilot', glyph: '\u25C9' }
};
const pname = id => (PROV[id] ? PROV[id].name : id === 'orchestrator' ? 'Orchestrator' : String(id || '?'));
const STLAB = { queued: 'Queued', running: 'Running', review: 'In review', revising: 'Revising', done: '\u2713 Done', failed: '\u2715 Failed' };
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

const S = {
  demo: false, providers: [], sig: '', tab: 'claude',
  chats: [], chatId: null, msgs: [], runs: {},
  running: false, sending: false, runId: null, mapRun: null,
  folder: null, files: [], open: new Set(), shut: new Set()
};

/* ---------- toast ---------- */
let toastT;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 3500);
}

/* ---------- api ---------- */
async function api(method, path, body) {
  if (S.demo) return demoApi(method, path, body);
  const o = { method, headers: {} };
  if (body !== undefined) { o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(body); }
  const r = await fetch(path, o);
  if (!r.ok) { let m = ''; try { m = (await r.json()).error; } catch (_) { /* not JSON */ } throw new Error(m || method + ' ' + path + ' -> ' + r.status); }
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}
async function upload(file) {
  if (S.demo) return { path: 'C:\\demo\\uploads\\' + file.name };
  const r = await fetch('/api/upload?name=' + encodeURIComponent(file.name), { method: 'POST', body: file });
  if (!r.ok) throw new Error('upload ' + r.status);
  return r.json();
}

/* ---------- markdown (escape first) ---------- */
function inline(s) {
  return s.split(/(`[^`\n]+`)/).map((p, i) => i % 2 ? '<code>' + p.slice(1, -1) + '</code>' : p
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?]|$)/g, '$1<em>$2</em>')
    .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')).join('');
}
function mdBlock(s) {
  const out = []; let list = null, para = [];
  const fp = () => { if (para.length) { out.push('<p>' + inline(para.join('<br>')) + '</p>'); para = []; } };
  const fl = () => { if (list) { out.push('<' + list.t + '>' + list.items.map(i => '<li>' + inline(i) + '</li>').join('') + '</' + list.t + '>'); list = null; } };
  for (const line of s.split('\n')) {
    let m;
    if (!line.trim()) { fp(); fl(); }
    else if ((m = line.match(/^(#{1,4})\s+(.*)$/))) { fp(); fl(); const n = m[1].length + 1; out.push('<h' + n + '>' + inline(m[2]) + '</h' + n + '>'); }
    else if ((m = line.match(/^\s*([-*]|\d+\.)\s+(.*)$/))) {
      fp(); const t = /\d/.test(m[1]) ? 'ol' : 'ul';
      if (list && list.t !== t) fl();
      if (!list) list = { t, items: [] };
      list.items.push(m[2]);
    } else { fl(); para.push(line); }
  }
  fp(); fl();
  return out.join('');
}
function md(src) {
  return String(src ?? '').split(/```[^\n]*\n?([\s\S]*?)```/g)
    .map((p, i) => i % 2 ? '<pre class="code"><code>' + esc(p.replace(/\n$/, '')) + '</code></pre>' : mdBlock(esc(p))).join('');
}

/* ---------- run model ---------- */
const newModel = () => ({ text: '', summary: '', tasks: [], tmap: {}, logs: {}, acts: {}, outs: {}, notes: [], tStart: {}, tDone: {}, reviews: [], files: {}, final: null, error: null, status: 'running', ended: false, t0: 0, tEnd: 0, finalAt: 0 });
function apply(m, ev) {
  if (!m.t0 && ev.ts) m.t0 = ev.ts;
  switch (ev.type) {
    case 'run_start': m.text = ev.text || ''; m.t0 = ev.ts || Date.now(); break;
    case 'lead': m.lead = ev.provider; break;
    case 'files_changed': { // a task can report twice (its work, then a final-check fix): merge
      const o = m.files[ev.taskId] || { added: [], modified: [], deleted: [] }, u = (a, b) => [...new Set([...a, ...(b || [])])];
      m.files[ev.taskId] = ev.taskId === 'run' ? { added: ev.added || [], modified: ev.modified || [], deleted: ev.deleted || [] }
        : { added: u(o.added, ev.added), modified: u(o.modified, ev.modified), deleted: u(o.deleted, ev.deleted) };
      break;
    }
    case 'plan':
      m.summary = ev.summary || '';
      m.tasks = (ev.tasks || []).map(t => ({ ...t, status: 'queued' }));
      m.tmap = Object.fromEntries(m.tasks.map(t => [t.id, t])); break;
    case 'task_status':
      if (m.tmap[ev.taskId]) m.tmap[ev.taskId].status = ev.status;
      if (ev.status === 'running' && !m.tStart[ev.taskId]) m.tStart[ev.taskId] = ev.ts;
      if (ev.status === 'done' || ev.status === 'failed') m.tDone[ev.taskId] = ev.ts; else delete m.tDone[ev.taskId];
      break;
    case 'task_activity': {
      const a = (m.acts[ev.taskId] = m.acts[ev.taskId] || []);
      a.push({ text: ev.text, role: ev.role, provider: ev.provider, ts: ev.ts }); if (a.length > 40) a.shift();
      if (ev.taskId === 'final' && !m.finalAt) m.finalAt = ev.ts;
      break;
    }
    case 'task_output': m.outs[ev.taskId] = ev.text || ''; break;
    case 'user_note': m.notes.push({ text: ev.text, ts: ev.ts }); break;
    case 'task_log': m.logs[ev.taskId] = ((m.logs[ev.taskId] || '') + (ev.text || '')).slice(-30000); break;
    case 'review': m.reviews.push(ev); break;
    case 'final': m.final = ev.text; break;
    case 'error': m.error = ev.message; break;
    case 'run_end': m.status = ev.status; m.ended = true; m.tEnd = ev.ts || Date.now();
      (ev.pendingNotes || []).forEach(n => { const i = m.notes.findIndex(x => x.text === n.text); if (i >= 0) m.notes.splice(i, 1); }); break;
  }
}

/* ---------- progress estimate ---------- */
// Rough: planning ~8%, tasks ~82% (by status), final check ~10%. Time left = elapsed scaled by what is left.
const STW = { queued: 0, running: 0.45, revising: 0.6, review: 0.75, done: 1, failed: 1 };
function progress(m) {
  if (m.ended) return { f: 1, label: ({ done: 'Complete', failed: 'Failed', cancelled: 'Stopped', interrupted: 'Interrupted' }[m.status] || m.status), eta: '' };
  let f, label;
  if (!m.tasks.length) { f = 0.03; label = 'Planning'; }
  else {
    const v = m.tasks.reduce((a, t) => a + (STW[t.status] ?? 0), 0) / m.tasks.length;
    const done = m.tasks.filter(t => t.status === 'done' || t.status === 'failed').length;
    f = 0.08 + 0.82 * v;
    label = done === m.tasks.length ? 'Final check' : done + ' of ' + m.tasks.length + ' tasks done';
  }
  const el = Date.now() - (m.t0 || Date.now());
  let eta = '';
  if (f >= 0.1 && el > 20000) {
    const mins = Math.max(1, Math.round(el * (1 - f) / f / 60000));
    eta = '≈ ' + (mins >= 90 ? Math.round(mins / 60) + ' h' : mins + ' min') + ' left';
  } else eta = 'estimating time…';
  return { f: Math.min(0.99, f), label, eta };
}
function progHTML(m, compact) {
  const p = progress(m);
  return '<div class="prog' + (compact ? ' compact' : '') + (m.ended ? ' ended ' + esc(m.status) : '') + '"><div class="prog-row"><span>' + esc(p.label) + '</span><span>' + esc(m.ended ? '' : p.eta) + '</span></div>' +
    '<div class="prog-track" role="progressbar" aria-label="Run progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.round(p.f * 100) + '"><div class="prog-fill" style="width:' + (p.f * 100).toFixed(1) + '%"></div></div></div>';
}
function filesHTML(c, label) {
  if (!c) return '';
  const rows = [...c.added.map(f => ['+', 'add', f]), ...c.modified.map(f => ['~', 'mod', f]), ...c.deleted.map(f => ['−', 'del', f])];
  if (!rows.length) return '';
  return '<details class="files"><summary>📝 ' + esc(label) + ' — ' + rows.length + ' file' + (rows.length === 1 ? '' : 's') + ' changed</summary><ul>' +
    rows.slice(0, 300).map(r => '<li class="' + r[1] + '"><b>' + r[0] + '</b> ' + esc(r[2]) + '</li>').join('') + '</ul></details>';
}
function getRun(id) { return S.runs[id] || (S.runs[id] = { events: [], m: newModel(), el: null }); }

/* ---------- transcript rendering ---------- */
const tr = $('#transcript');
function stick(fn) {
  const near = tr.scrollHeight - tr.scrollTop - tr.clientHeight < 160;
  fn();
  if (near) tr.scrollTop = tr.scrollHeight;
}
function hero() {
  const ids = shown().filter(avail), lead = ids[0];
  const what = !ids.length ? 'Connect an AI in Setup (\u2699 bottom left) to start.'
    : ids.length === 1 ? 'Describe a goal. ' + pname(lead) + ' plans it, does the work and checks it.'
    : 'Describe a goal. ' + pname(lead) + ' plans, ' + ids.slice(1).map(pname).join(' and ') + ' help, everyone cross-reviews, ' + pname(lead) + ' signs off.';
  tr.innerHTML = '<div class="hero"><div class="orbs">' + (ids.length ? ids : IDS.slice(0, 3)).map(id => '<span class="p-' + id + '">' + PROV[id].glyph + '</span>').join('') +
    '</div><h2>MISSION CONTROL</h2><p>' + esc(what) + '</p></div>';
}
const IMG_RE = /\.(png|jpe?g|gif|webp|bmp)$/i;
const baseName = p => String(p || '').split(/[\\/]/).pop();
// User message with its attachments and an edit button (editing stops the current run and re-runs).
function userBubble(text, idx, files) {
  const d = document.createElement('div'); d.className = 'msg user';
  const body = document.createElement('div'); body.className = 'utext'; body.textContent = text; d.appendChild(body);
  if (files && files.length) {
    const box = document.createElement('div'); box.className = 'uatt';
    files.forEach(f => {
      if (IMG_RE.test(f) && !S.demo) { const im = document.createElement('img'); im.src = '/api/uploads/' + encodeURIComponent(baseName(f)); im.alt = baseName(f); im.loading = 'lazy'; box.appendChild(im); }
      else { const s = document.createElement('span'); s.textContent = '📎 ' + baseName(f); box.appendChild(s); }
    });
    d.appendChild(box);
  }
  if (idx != null) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'edit-btn'; b.textContent = '✎ Edit';
    b.setAttribute('aria-label', 'Edit this message'); b.onclick = () => startEdit(d, idx); d.appendChild(b);
  }
  return d;
}
function startEdit(bubble, idx) {
  const msg = S.msgs[idx]; if (!msg) return;
  bubble.classList.add('editing'); bubble.innerHTML = '';
  const ta = document.createElement('textarea'); ta.className = 'edit-ta'; ta.value = msg.text; ta.rows = Math.min(10, msg.text.split('\n').length + 1);
  const row = document.createElement('div'); row.className = 'edit-row';
  const note = document.createElement('span'); note.className = 'muted'; note.textContent = S.running ? 'Saving stops the current run and starts again.' : 'Saving re-runs from this message.';
  const cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'btn ghost'; cancel.textContent = 'Cancel'; cancel.onclick = renderTranscript;
  const save = document.createElement('button'); save.type = 'button'; save.className = 'btn primary'; save.textContent = 'Save & run';
  save.onclick = async () => {
    const text = ta.value.trim(); if (!text) return;
    save.disabled = true; save.textContent = 'Stopping…';
    try {
      const r = await api('POST', '/api/chats/' + encodeURIComponent(S.chatId) + '/edit', { index: idx, text });
      const cut = msg.ts || 0;
      for (const id of Object.keys(S.runs)) if (((S.runs[id].events[0] || {}).ts || 0) >= cut) delete S.runs[id];
      S.msgs = S.msgs.slice(0, idx); S.msgs.push({ role: 'user', text, files: msg.files || [], ts: Date.now() });
      S.runId = r.runId; S.running = !getRun(r.runId).m.ended; S.mapRun = r.runId; MAP.reset();
      renderTranscript(); updateComposer(); loadChats();
    } catch (e) { toast('Edit failed: ' + e.message); save.disabled = false; save.textContent = 'Save & run'; }
  };
  ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); save.click(); } if (e.key === 'Escape') renderTranscript(); });
  row.append(note, cancel, save); bubble.append(ta, row); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
}
function asstBubble(text) { const d = document.createElement('div'); d.className = 'msg assistant'; d.innerHTML = '<div class="md">' + md(text) + '</div>'; return d; }
function clearHero() { const h = $('.hero', tr); if (h) h.remove(); }

const ROLE = { work: '', review: 'Review', revise: 'Revising', fix: 'Fixing', final: 'Final check' };
const ago = ms => { const s = Math.max(0, Math.round(ms / 1000)); return s < 60 ? s + 's' : s < 3600 ? Math.floor(s / 60) + 'm ' + (s % 60) + 's' : Math.floor(s / 3600) + 'h ' + Math.floor(s % 3600 / 60) + 'm'; };
const sentence1 = t => { const s = String(t || '').replace(/[#*`>_]/g, '').replace(/\s+/g, ' ').trim(); const m = /^.{12,160}?[.!?](\s|$)/.exec(s); return (m ? m[0] : s.slice(0, 160)).trim(); };
const actLabel = a => (a.role && a.role !== 'work' ? (ROLE[a.role] || a.role) + (a.role === 'review' ? ' by ' + pname(a.provider) : '') + ': ' : '') + a.text;
// One plain line saying where a task is right now.
function nowLine(t, m) {
  const acts = m.acts[t.id] || [], last = acts[acts.length - 1];
  if (t.status === 'queued') {
    const wait = (t.dependsOn || []).filter(d => m.tmap[d] && m.tmap[d].status !== 'done');
    return wait.length ? 'Waiting for ' + wait.map(d => m.tmap[d].title || d).join(', ') + ' to finish' : 'Waiting for ' + pname(t.provider) + ' to be free';
  }
  if (t.status === 'done') return m.outs[t.id] ? sentence1(m.outs[t.id]) : 'Finished';
  if (t.status === 'failed') { const l = String(m.logs[t.id] || '').trim().split('\n').pop(); return l ? l.slice(0, 160) : 'Failed'; }
  if (t.status === 'review' && (!last || last.role !== 'review')) return 'Waiting for reviewers';
  return last ? actLabel(last) : (t.status === 'running' ? 'Starting up\u2026' : STLAB[t.status] || t.status);
}
function taskHTML(t, m, runId) {
  const k = runId + ':' + t.id;
  const log = m.logs[t.id] || '', acts = m.acts[t.id] || [];
  const revs = m.reviews.filter(r => r.taskId === t.id);
  const pc = IDS.includes(t.provider) ? t.provider : 'claude';
  const busy = t.status === 'running' || t.status === 'review' || t.status === 'revising';
  const el = m.tStart[t.id] ? ago((m.tDone[t.id] || (m.ended ? m.tEnd : Date.now())) - m.tStart[t.id]) : '';
  return '<li class="task p-' + pc + ' st-' + esc(t.status) + '" data-task="' + esc(k) + '"><div class="t-top"><span class="ptag">' + esc(pname(t.provider)) + '</span><span class="t-title">' + esc(t.title) +
    '</span>' + (el ? '<span class="t-time">' + esc(el) + '</span>' : '') + '<span class="chip st-' + esc(t.status) + '">' + esc(STLAB[t.status] || t.status) + '</span></div>' +
    '<div class="t-now' + (busy ? ' busy' : '') + '">' + (busy ? '<i class="spin" aria-hidden="true"></i>' : '') + '<span>' + esc(nowLine(t, m)) + '</span></div>' +
    '<div class="t-meta">' + esc([t.model, t.effort, (t.dependsOn && t.dependsOn.length) ? 'after ' + t.dependsOn.join(', ') : ''].filter(Boolean).join(' \u00B7 ')) + '</div>' +
    (revs.length ? '<ul class="verdicts">' + revs.map(r => '<li class="verdict ' + (r.verdict === 'agree' ? 'agree' : 'challenge') + '"><b>' +
      (r.verdict === 'agree' ? '\u2713 agrees' : '\u26A0 challenges') + '</b> ' + esc(pname(r.reviewer)) + (r.notes ? ' \u2014 <span>' + esc(sentence1(r.notes)) + '</span>' : '') + '</li>').join('') + '</ul>' : '') +
    filesHTML(m.files[t.id], 'This task') +
    (acts.length ? '<details class="log steps" data-k="' + esc(k + ':steps') + '"' + (S.open.has(k + ':steps') ? ' open' : '') + '><summary>Steps (' + acts.length + ')</summary><ol class="acts">' +
      acts.slice().reverse().map(a => '<li><time>' + esc(ago((m.ended ? m.tEnd : Date.now()) - a.ts)) + ' ago</time>' + esc(actLabel(a)) + '</li>').join('') + '</ol></details>' : '') +
    (log ? '<details class="log raw" data-k="' + esc(k + ':raw') + '"' + (S.open.has(k + ':raw') ? ' open' : '') + '><summary>Raw output</summary><pre>' + esc(log) + '</pre></details>' : '') + '</li>';
}
// "Right now": one line per busy agent, so the whole run reads at a glance.
function nowHTML(m) {
  if (m.ended) return '';
  const rows = m.tasks.filter(t => t.status === 'running' || t.status === 'review' || t.status === 'revising')
    .map(t => '<li><b class="pc-' + esc(IDS.includes(t.provider) ? t.provider : 'claude') + '">' + esc(pname(t.provider)) + '</b> ' + esc(t.title) + ' \u2014 ' + esc(nowLine(t, m)) + '</li>');
  const fa = m.acts.final || [];
  if (!m.tasks.length) rows.push('<li><b class="pc-claude">Claude</b> is planning: splitting your request into tasks</li>');
  else if (!rows.length && m.tasks.every(t => t.status === 'done' || t.status === 'failed')) rows.push('<li><b class="pc-claude">Claude</b> final check \u2014 ' + esc(fa.length ? fa[fa.length - 1].text : 'verifying the results') + '</li>');
  return rows.length ? '<div class="now-box"><div class="now-h">Right now</div><ul>' + rows.join('') + '</ul></div>' : '';
}
function latestRunId() {
  return Object.keys(S.runs).sort((a, b) => ((S.runs[a].events[0] || {}).ts || 0) - ((S.runs[b].events[0] || {}).ts || 0)).pop();
}
function runHTML(m, runId) {
  const stl = m.ended ? ({ done: 'Complete', failed: 'Failed', cancelled: 'Stopped', interrupted: 'Interrupted' }[m.status] || m.status) : 'Running';
  const canResume = m.ended && m.status !== 'done' && !S.running && runId === latestRunId() && m.tasks.length;
  return '<article class="run-card ' + (m.ended ? esc(m.status) : 'running') + '"><div class="rc-head"><i></i>Team run<span class="st">' + esc(stl) + '</span></div>' +
    progHTML(m, false) +
    (m.summary ? '<p class="plan-sum">' + esc(m.summary) + '</p>' : '<p class="plan-sum muted">' + (m.ended ? 'No plan was produced.' : 'Orchestrator is planning\u2026') + '</p>') +
    (m.notes.length ? '<ul class="notes">' + m.notes.map(n => '<li>\uD83D\uDCE8 <b>You added:</b> ' + esc(n.text) + '<span class="muted"> \u2014 sent to the team; reviews and the final check hold the work to it</span></li>').join('') + '</ul>' : '') +
    nowHTML(m) +
    (m.tasks.length ? '<ol class="tasks">' + m.tasks.map(t => taskHTML(t, m, runId)).join('') + '</ol>' : '') +
    filesHTML(m.files.run, 'Whole run') +
    (m.error ? '<div class="err">' + esc(m.error) + '</div>' : '') +
    (canResume ? '<div class="resume-row"><button type="button" class="btn primary resume-btn">\u21bb Resume where it stopped</button><span class="muted">Keeps finished tasks; runs only what is left.</span></div>' : '') + '</article>' +
    (m.final != null ? '<div class="msg assistant"><div class="md">' + md(m.final) + '</div></div>' : '');
}
function renderRun(id) {
  const r = S.runs[id]; if (!r) return;
  stick(() => {
    if (!r.el || !r.el.isConnected) { clearHero(); r.el = document.createElement('div'); r.el.className = 'run-block'; tr.appendChild(r.el); }
    r.el.innerHTML = runHTML(r.m, id);
    r.el.querySelectorAll('details[open] pre').forEach(p => { p.scrollTop = p.scrollHeight; });
  });
}
const pending = new Set(); let raf = 0;
function scheduleRender(id) {
  pending.add(id);
  if (!raf) raf = requestAnimationFrame(() => { raf = 0; const ids = [...pending]; pending.clear(); ids.forEach(renderRun); renderComposerProgress(); });
}
// Compact progress above the composer for the run in progress.
function renderComposerProgress() {
  const box = $('#runProg'); if (!box) return;
  const r = S.running && S.runId && S.runs[S.runId];
  box.hidden = !r;
  if (r) box.innerHTML = progHTML(r.m, true);
}
// Time-left estimates move even when no event arrives.
setInterval(() => { if (S.running && S.runId && S.runs[S.runId]) scheduleRender(S.runId); }, 5000);
tr.addEventListener('click', e => { if (e.target.closest('.resume-btn')) sendText('Continue'); });
tr.addEventListener('toggle', e => {
  const d = e.target; if (!d.matches || !d.matches('details.log')) return;
  const k = d.dataset.k;
  if (d.open) { S.open.add(k); S.shut.delete(k); } else { S.open.delete(k); S.shut.add(k); }
}, true);

function renderTranscript() {
  tr.innerHTML = '';
  for (const id in S.runs) S.runs[id].el = null;
  // One timeline in time order: user messages, runs (with their final answer), stray assistant messages.
  const items = [];
  S.msgs.forEach((msg, i) => {
    if (msg.role === 'user' && msg.note === 'joined' && msg.runId) return;
    if (msg.role === 'user') items.push({ ts: msg.ts || 0, k: 0, el: () => tr.appendChild(userBubble(msg.text, S.demo ? null : i, msg.files)) });
    else if (msg.runId && S.runs[msg.runId]) { if (S.runs[msg.runId].m.final == null && msg.text) S.runs[msg.runId].m.final = msg.text; }
    else items.push({ ts: msg.ts || 0, k: 2, el: () => tr.appendChild(asstBubble(msg.text)) });
  });
  for (const id in S.runs) items.push({ ts: (S.runs[id].events[0] || {}).ts || 0, k: 1, el: () => renderRun(id) });
  items.sort((a, b) => a.ts - b.ts || a.k - b.k).forEach(x => x.el());
  if (!tr.children.length) hero();
  tr.scrollTop = tr.scrollHeight;
}

/* ---------- events ---------- */
function handleEvent(ev) {
  if (!ev || typeof ev !== 'object') return;
  if (ev.type === 'usage') { if (Array.isArray(ev.providers)) setProviders(ev.providers); return; }
  if (!ev.chatId || ev.chatId !== S.chatId || !ev.runId) return;
  const r = getRun(ev.runId); r.events.push(ev); apply(r.m, ev);
  // keep S.msgs in step with the server's message list (edit uses message indexes)
  if (ev.type === 'final' && !S.msgs.some(x => x.role === 'assistant' && x.runId === ev.runId)) S.msgs.push({ role: 'assistant', text: ev.text, runId: ev.runId, ts: ev.ts });
  if (ev.type === 'run_start') { S.runId = ev.runId; S.running = true; S.mapRun = ev.runId; MAP.reset(); updateComposer(); }
  if (ev.runId === S.mapRun) {
    if (ev.type === 'link') MAP.link(ev);
    else if (ev.type === 'task_activity') MAP.activity(ev);
    else if (ev.type === 'lead' || ev.type === 'plan' || ev.type === 'task_status' || ev.type === 'run_start' || ev.type === 'run_end') MAP.sync(r.m);
  }
  if (ev.type === 'run_end') {
    if (ev.runId === S.runId) { S.running = false; updateComposer(); }
    // messages that arrived too late become the follow-up run's request: show them as normal bubbles
    if ((ev.pendingNotes || []).length) {
      ev.pendingNotes.forEach(n => { const x = S.msgs.find(q => q.runId === ev.runId && q.note === 'joined' && q.text === n.text); if (x) { x.note = 'queued'; delete x.runId; } });
      renderTranscript();
    }
    loadChats(); loadProviders();
  }
  // run start/end changes which card may show "Resume": redraw them all
  if (ev.type === 'run_start' || ev.type === 'run_end') Object.keys(S.runs).forEach(scheduleRender);
  else scheduleRender(ev.runId);
}

let es = null, esTimer = 0;
function setConn(cls, txt) { const c = $('#conn'); c.className = 'conn ' + cls; $('b', c).textContent = txt; }
function connectSSE() {
  if (es) es.close();
  setConn('retry', 'connecting');
  es = new EventSource('/api/events');
  es.onopen = () => setConn('live', 'live');
  es.onmessage = e => { try { handleEvent(JSON.parse(e.data)); } catch (_) { /* ignore malformed */ } };
  es.onerror = () => {
    setConn('retry', 'reconnecting');
    if (es.readyState === 2) { clearTimeout(esTimer); esTimer = setTimeout(connectSSE, 3000); }
  };
}

/* ---------- providers / usage ---------- */
const pById = id => S.providers.find(p => p.id === id);
const avail = id => { const p = pById(id); return !!(p && p.installed && p.enabled !== false); };
// An AI the page does not know yet (extra or user-added): name, glyph, colour and a planet on the map.
function register(p) {
  if (IDS.includes(p.id) || !/^[a-z0-9]+$/.test(p.id)) return;
  let h = 0; for (const ch of p.id) h = (h * 31 + ch.charCodeAt(0)) % 360;
  IDS.push(p.id); PROV[p.id] = { name: p.name, glyph: (p.name || p.id).trim()[0].toUpperCase() };
  const st = document.createElement('style');
  st.textContent = '.p-' + p.id + '{--c:hsl(' + h + ' 65% 62%);--g:hsl(' + h + ' 65% 62%)}.pc-' + p.id + '{color:hsl(' + h + ' 65% 62%)}';
  document.head.appendChild(st);
  MAP.addPlanet(p.id, h);
}
function setProviders(list) {
  list.forEach(register);
  const sig = JSON.stringify(list);
  S.providers = list;
  if (sig === S.sig) return;
  S.sig = sig; renderTabs(); renderUsage(); renderProvStatus(); MAP.setAvail();
  if (!S.chatId) hero();
}
async function loadProviders() { try { setProviders(await api('GET', '/api/providers')); } catch (_) { /* keep last */ } }

function ring(pct) {
  const r = 10, c = 2 * Math.PI * r, v = pct == null ? 0 : Math.min(100, Math.max(0, pct));
  return '<svg class="ring" viewBox="0 0 30 30" aria-hidden="true"><circle cx="15" cy="15" r="' + r + '" class="rtrack' + (pct == null ? ' unk' : '') + '"/><circle cx="15" cy="15" r="' + r +
    '" class="rarc" stroke-dasharray="' + (c * v / 100).toFixed(1) + ' ' + c.toFixed(1) + '" transform="rotate(-90 15 15)"/></svg>';
}
function pctOf(u) { return u && typeof u.usedPct === 'number' ? u.usedPct : null; }
function renderTabs() {
  const box = $('#tabs'); const had = box.contains(document.activeElement);
  if (!shown().includes(S.tab)) S.tab = shown()[0] || 'claude';
  box.innerHTML = shown().map(id => {
    const p = pById(id); const u = p && p.usage ? p.usage.fiveHour : null; const pc = pctOf(u);
    const sub = !p || !p.installed ? 'not installed' : pc == null ? '5h unknown' : Math.round(pc) + '% / 5h';
    return '<button class="tab p-' + id + (p && p.installed ? '' : ' off') + '" role="tab" type="button" data-id="' + id + '" aria-selected="' + (S.tab === id) + '" tabindex="' + (S.tab === id ? 0 : -1) +
      '" aria-label="' + esc(pname(id)) + ', 5-hour usage ' + (pc == null ? 'unknown' : Math.round(pc) + ' percent') + '"><span class="glyph-badge">' + PROV[id].glyph + '</span><span><span class="tn">' + esc(pname(id)) +
      '</span><span class="ts">' + esc(sub) + '</span></span>' + ring(pc) + '</button>';
  }).join('');
  if (had) { const s = box.querySelector('[aria-selected=true]'); if (s) s.focus(); }
}
$('#tabs').addEventListener('click', e => { const b = e.target.closest('.tab'); if (b) { S.tab = b.dataset.id; renderTabs(); renderUsage(); } });
$('#tabs').addEventListener('keydown', e => {
  if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
  const L = shown(), i = L.indexOf(S.tab); S.tab = L[(i + (e.key === 'ArrowRight' ? 1 : L.length - 1)) % L.length];
  renderTabs(); renderUsage(); e.preventDefault();
});
function resetText(iso) {
  if (!iso) return '';
  const ms = Date.parse(iso) - Date.now(); if (isNaN(ms)) return '';
  if (ms <= 0) return 'reset due';
  const mins = Math.floor(ms / 60000), d = Math.floor(mins / 1440), h = Math.floor(mins % 1440 / 60), m = mins % 60;
  return 'resets in ' + (d ? d + 'd ' + h + 'h' : h ? h + 'h ' + m + 'm' : m + 'm');
}
function bar(label, u) {
  const pc = pctOf(u);
  const cls = pc == null ? '' : pc >= 85 ? ' hot' : pc >= 60 ? ' warn' : '';
  return '<div class="ubar"><div class="hd"><b>' + label + '</b><span>' + (pc == null ? 'unknown' : Math.round(pc) + '% used') + '</span></div>' +
    '<div class="track' + (pc == null ? ' unk' : '') + '" role="progressbar" aria-label="' + label + ' usage" aria-valuemin="0" aria-valuemax="100"' + (pc == null ? '' : ' aria-valuenow="' + Math.round(pc) + '"') + '>' +
    (pc == null ? '' : '<div class="fill' + cls + '" style="width:' + Math.min(100, Math.max(0, pc)) + '%"></div>') + '</div>' +
    '<div class="rs">' + esc(resetText(u && u.resetsAt) || (pc == null ? 'reset time unknown' : '')) + '</div></div>';
}
function renderUsage() {
  const box = $('#usagePanel'); const p = pById(S.tab);
  box.className = 'usage p-' + S.tab;
  if (!p || !p.installed) {
    box.innerHTML = '<div class="usage-empty"><b>' + esc(pname(S.tab)) + ' is not installed.</b> Open Setup (\u2699 bottom left) to install it.</div>'; return;
  }
  const u = p.usage || {};
  box.innerHTML = (p.ready ? '' : '<div class="usage-empty" style="padding:0"><b>Installed but not ready</b> \u2014 ' + (p.message ? esc(p.message) : 'sign in with the CLI') + ' (see README).</div>') +
    bar('5-hour', u.fiveHour) + bar((u.week && u.week.label) || 'Week', u.week) + (u.note ? '<p class="note">' + esc(u.note) + '</p>' : '');
}
function renderProvStatus() {
  $('#provStatus').innerHTML = shown().map(id => {
    const p = pById(id);
    const c = p && p.installed ? (p.ready ? 'ready' : 'warn') : '';
    const t = !p || !p.installed ? 'not installed' : p.ready ? (p.version || 'ready') : 'not ready';
    return '<li><span class="dot ' + c + '"></span>' + esc(pname(id)) + '<small>' + esc(t) + '</small></li>';
  }).join('');
}

/* ---------- chats ---------- */
// Chats grouped by project (the chat's folder). Collapsed groups are remembered in this browser.
const shutGroups = new Set(JSON.parse(localStorage.getItem('aihub.shutGroups') || '[]'));
const folderName = f => (String(f || '').split(/[\\/]/).filter(Boolean).pop() || f);
async function loadChats() {
  try { S.chats = await api('GET', '/api/chats'); } catch (_) { return; }
  const ul = $('#chatList'); ul.innerHTML = '';
  const groups = new Map();
  for (const c of S.chats) { const k = c.folder || ''; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(c); }
  const keys = [...groups.keys()].sort((a, b) => (a === '') - (b === '') || folderName(a).localeCompare(folderName(b)));
  for (const k of keys) {
    const gli = document.createElement('li'); gli.className = 'group';
    const head = document.createElement('div'); head.className = 'ghead';
    const tog = document.createElement('button'); tog.type = 'button'; tog.className = 'gtoggle';
    const shut = shutGroups.has(k);
    tog.textContent = (shut ? '▸ ' : '▾ ') + (k ? '📁 ' + folderName(k) : 'No project');
    tog.title = k || 'Chats without a folder'; tog.setAttribute('aria-expanded', String(!shut));
    tog.onclick = () => { if (shutGroups.has(k)) shutGroups.delete(k); else shutGroups.add(k); localStorage.setItem('aihub.shutGroups', JSON.stringify([...shutGroups])); loadChats(); };
    head.appendChild(tog);
    if (k) {
      const add = document.createElement('button'); add.type = 'button'; add.className = 'gadd'; add.textContent = '+';
      add.title = 'New chat in ' + folderName(k); add.setAttribute('aria-label', 'New chat in project ' + folderName(k));
      add.onclick = () => { newChat(); S.folder = k; renderChips(); };
      head.appendChild(add);
    }
    const sub = document.createElement('ul'); sub.className = 'gchats'; sub.hidden = shut;
    gli.append(head, sub); ul.appendChild(gli);
    for (const c of groups.get(k)) addChatItem(sub, c);
  }
  document.body.classList.remove('x');
}
function addChatItem(ul, c) {
  {
    const li = document.createElement('li'); if (c.id === S.chatId) li.className = 'active';
    const b = document.createElement('button'); b.className = 'pick'; b.type = 'button'; b.textContent = c.title || 'New chat'; b.title = c.title || '';
    b.onclick = () => openChat(c.id);
    const d = document.createElement('button'); d.className = 'del'; d.type = 'button'; d.textContent = '\u2715'; d.setAttribute('aria-label', 'Delete chat ' + (c.title || ''));
    d.onclick = async e => {
      e.stopPropagation();
      try { await api('DELETE', '/api/chats/' + encodeURIComponent(c.id)); } catch (_) { toast('Delete failed'); return; }
      if (c.id === S.chatId) newChat();
      loadChats();
    };
    li.append(b, d); ul.appendChild(li);
  }
}
function newChat() {
  S.chatId = null; S.msgs = []; S.runs = {}; S.running = false; S.runId = null; S.mapRun = null; S.folder = null;
  MAP.reset(); hero(); updateComposer(); renderChips(); renderComposerProgress(); loadChats(); $('#app').classList.remove('side-open');
}
async function openChat(id) {
  let c;
  try { c = await api('GET', '/api/chats/' + encodeURIComponent(id)); } catch (_) { toast('Could not load chat'); return; }
  S.chatId = id; S.msgs = c.messages || []; S.runs = {}; S.running = false; S.runId = null; S.folder = c.folder || null; renderChips();
  const order = [];
  for (const rid in (c.runs || {})) {
    const r = getRun(rid);
    for (const ev of c.runs[rid]) { r.events.push(ev); apply(r.m, ev); }
    order.push(rid);
  }
  order.sort((a, b) => ((S.runs[a].events[0] || {}).ts || 0) - ((S.runs[b].events[0] || {}).ts || 0));
  const last = order[order.length - 1];
  S.mapRun = last || null; MAP.reset(); if (last) MAP.sync(S.runs[last].m);
  if (last && !S.runs[last].m.ended) { S.running = true; S.runId = last; }
  renderTranscript(); updateComposer(); renderComposerProgress(); loadChats(); $('#app').classList.remove('side-open');
}

/* ---------- composer ---------- */
const input = $('#input'), sendBtn = $('#send'), stopBtn = $('#stop');
const PH_IDLE = input.placeholder, PH_RUN = 'Add a message for the running team (it joins the run, no need to stop)\u2026';
function autosize() { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 200) + 'px'; }
function updateComposer() {
  // Send stays available during a run: the message joins the running team. Stop is its own button.
  sendBtn.textContent = S.running ? 'Add to run' : 'Send';
  sendBtn.setAttribute('aria-label', S.running ? 'Add this message to the running team' : 'Send message');
  sendBtn.disabled = S.sending;
  stopBtn.hidden = !S.running;
  input.placeholder = S.running ? PH_RUN : PH_IDLE;
}
function renderChips() {
  const box = $('#chips'); box.innerHTML = '';
  const mk = (label, title, busy, rm, rmLabel) => {
    const c = document.createElement('span'); c.className = 'fchip' + (busy ? ' busy' : '');
    const s = document.createElement('span'); s.textContent = label; s.title = title; c.appendChild(s);
    const x = document.createElement('button'); x.type = 'button'; x.textContent = '\u2715'; x.setAttribute('aria-label', rmLabel); x.onclick = rm; c.appendChild(x);
    box.appendChild(c);
  };
  if (S.folder) mk('\uD83D\uDCC1 Project: ' + (S.folder.split(/[\\/]/).filter(Boolean).pop() || S.folder), S.folder, false, () => setFolder(null), 'Remove project folder');
  S.files.forEach(f => {
    mk((f.thumb ? '' : '\uD83D\uDCCE ') + f.name + (f.busy ? ' \u2026' : ''), f.path || f.name, f.busy, () => { S.files = S.files.filter(x => x !== f); renderChips(); }, 'Remove file ' + f.name);
    if (f.thumb) { const im = document.createElement('img'); im.src = f.thumb; im.alt = ''; im.className = 'chip-thumb'; box.lastChild.prepend(im); }
  });
}
// The folder belongs to the chat (its project): changing it on an open chat is saved on the server.
async function setFolder(p) {
  S.folder = p; renderChips();
  if (S.chatId && !S.demo) { try { await api('PATCH', '/api/chats/' + encodeURIComponent(S.chatId), { folder: p }); loadChats(); } catch (_) { toast('Could not save the project folder'); } }
}
$('#pickFolder').onclick = async () => {
  try { const r = await api('POST', '/api/pick-folder', {}); if (r && r.path) setFolder(r.path); }
  catch (_) { toast('Folder picker failed'); }
};
$('#pickFiles').onclick = () => $('#fileInput').click();
function addFiles(list) {
  for (const file of list) {
    let name = file.name || 'file';
    // pasted screenshots arrive as "image.png"; give them a unique, readable name
    if (/^image\.(png|jpe?g|gif|webp)$/i.test(name)) name = 'pasted-' + new Date().toISOString().replace(/[:.]/g, '-') + '.' + name.split('.').pop();
    const f = { name, path: null, busy: true, thumb: /^image\//.test(file.type) ? URL.createObjectURL(file) : null }; S.files.push(f);
    const named = name === file.name ? file : new File([file], name, { type: file.type });
    upload(named).then(r => { f.path = r.path; f.busy = false; renderChips(); })
      .catch(() => { S.files = S.files.filter(x => x !== f); renderChips(); toast('Upload failed: ' + name); });
  }
  renderChips();
}
$('#fileInput').onchange = e => { addFiles(e.target.files); e.target.value = ''; };
input.addEventListener('paste', e => {
  const files = [...(e.clipboardData ? e.clipboardData.files : [])];
  if (files.length) { e.preventDefault(); addFiles(files); }
});
// Drag files or images anywhere onto the chat area or the composer.
const dropZone = $('.center');
let dragDepth = 0;
dropZone.addEventListener('dragenter', e => { if ([...e.dataTransfer.types].includes('Files')) { dragDepth++; dropZone.classList.add('dropping'); } });
dropZone.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; dropZone.classList.remove('dropping'); } });
dropZone.addEventListener('dragover', e => { if ([...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
dropZone.addEventListener('drop', e => {
  dragDepth = 0; dropZone.classList.remove('dropping');
  if (e.dataTransfer.files.length) { e.preventDefault(); addFiles(e.dataTransfer.files); input.focus(); }
});
async function stopRun() {
  if (!S.running) return;
  // A failed cancel means the server no longer knows the run (finished, or server restarted): unstick the UI.
  try { await api('POST', '/api/runs/' + encodeURIComponent(S.runId) + '/cancel', {}); }
  catch (_) { toast('Run is no longer active'); S.running = false; S.runId = null; updateComposer(); }
}
stopBtn.onclick = stopRun;
async function send() {
  const text = input.value.trim();
  if (!text) return;
  await sendText(text, true);
}
async function sendText(text, fromInput) {
  if (S.sending) return;
  if (S.running && S.demo) { toast('The demo cannot take messages mid-run'); return; }
  if (S.files.some(f => f.busy)) { toast('Wait for uploads to finish'); return; }
  S.sending = true; updateComposer();
  try {
    if (!S.chatId) { const c = await api('POST', '/api/chats', {}); S.chatId = c.id; S.msgs = []; S.runs = {}; }
    const fp = S.files.map(f => f.path).filter(Boolean);
    const midRun = S.running;
    S.msgs.push({ role: 'user', text, files: fp, ts: Date.now(), note: midRun ? 'joined' : undefined });
    const idx = S.msgs.length - 1;
    // mid-run messages show inside the run card (user_note event), not as a separate bubble
    if (!midRun) stick(() => { clearHero(); tr.appendChild(userBubble(text, S.demo ? null : idx, fp)); });
    const body = { text }; if (S.folder) body.folder = S.folder;
    if (fp.length) body.files = fp;
    if (fromInput) { input.value = ''; autosize(); }
    S.files = []; renderChips();
    const r = await api('POST', '/api/chats/' + encodeURIComponent(S.chatId) + '/messages', body);
    if (midRun) {
      S.msgs[idx].runId = r.runId;
      if (r.queued) { S.msgs[idx].note = 'queued'; toast('The run is finishing: your message will start a follow-up run right after.'); }
      else toast('Added to the running team.');
    } else { S.runId = r.runId; S.running = !getRun(r.runId).m.ended; } // run_end may already have arrived over SSE
    loadChats();
  } catch (e) { toast('Send failed: ' + e.message); }
  finally { S.sending = false; updateComposer(); }
}
sendBtn.onclick = send;
input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } });
input.addEventListener('input', autosize);
$('#newChat').onclick = newChat;

/* ---------- panels ---------- */
const app = $('#app');
function setMap(open) { app.classList.toggle('map-open', open); $('#mapToggle').setAttribute('aria-expanded', String(open)); }
$('#mapToggle').onclick = () => setMap(!app.classList.contains('map-open'));
$('#mapClose').onclick = () => setMap(false);
$('#sideToggle').onclick = () => app.classList.toggle('side-open');
if (matchMedia('(max-width:1100px)').matches) setMap(false);

/* ---------- Task map: "Singularity" ----------
   The lead AI is a blazing core with a particle accretion disk and energy jets; the other AIs are lit 3D planets on a
   tilted orbit (depth-sorted, perspective); tasks are moons; messages are light streams arcing over the plane.
   Canvas 2D with additive light, no libraries. Accessible: a transparent button sits over every body and moon (focus,
   hover, Enter), the task list below mirrors the map, and prefers-reduced-motion freezes the motion. */
const MAP = (() => {
  const panel = $('#mapPanel'), old = $('#mapSvg');
  const wrap = document.createElement('div'); wrap.className = 'map-stage';
  const cv = document.createElement('canvas'); cv.setAttribute('aria-hidden', 'true');
  const hits = document.createElement('div'); hits.className = 'map-hits';
  wrap.append(cv, hits); old.replaceWith(wrap);
  const ctx = cv.getContext('2d');
  const W = 360, H = 440, CX = 180, CY = 246, ORBIT = 138, F = 640, YOU = { x: 180, y: 34 };
  const KIND = {
    assign: { c: '#5ec8ff', t: 'task sent' }, deliver: { c: '#e6ecff', t: 'work delivered' }, review: { c: '#b794ff', t: 'review' },
    challenge: { c: '#ff6b57', t: 'challenge' }, agree: { c: '#3ddc97', t: 'agree' }, final: { c: '#ffd166', t: 'final answer' }
  };
  const COL = { claude: '#e8875f', codex: '#19c39a', gemini: '#8a97ff', copilot: '#ef6fbd' };
  const norm = (() => { const c = document.createElement('canvas').getContext('2d'); return s => { c.fillStyle = '#000'; c.fillStyle = s; return c.fillStyle; }; })();
  const rgbCache = {};
  const rgb = hex => rgbCache[hex] || (rgbCache[hex] = (h => [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)])(norm(hex).replace('#', '')));
  const rgba = (hex, a) => { const [r, g, b] = rgb(hex); return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')'; };
  const mix = (hex, to, q) => { const a = rgb(hex), b = rgb(to); return 'rgb(' + a.map((v, i) => Math.round(v + (b[i] - v) * q)).join(',') + ')'; };
  const colOf = id => COL[id] || '#9aa6c8';

  let model = null, runKey = null, lead = 'claude', lastT = 0, k = 1, ox = 0, oy = 0, dpr = 1, cw = 0, chh = 0;
  const mouse = { x: 0, y: 0, tx: 0, ty: 0 };
  let finalFlash = -99, shoot = null, nextShoot = 4;
  const nodes = {}, moons = {}, streams = [], waves = [], sparks = [], says = {}, placed = [];
  const order = () => shown().filter(id => IDS.includes(id) && id !== lead);
  const now = () => performance.now() / 1000;
  const rnd = (a, b) => a + Math.random() * (b - a);

  // ---- static layers: stars and nebula (nebula rebuilt on resize or a new lead) ----
  const stars = [0, 1, 2].flatMap(l => Array.from({ length: [110, 55, 22][l] }, () => ({ x: rnd(-20, W + 20), y: rnd(-20, H + 20), r: [0.45, 0.8, 1.25][l] * rnd(0.7, 1.3), l, p: rnd(0, 6.28), s: rnd(0.6, 2.2), c: Math.random() < 0.18 ? '#ffd9b0' : Math.random() < 0.3 ? '#bcd0ff' : '#ffffff' })));
  let neb = null;
  function buildNebula() {
    neb = document.createElement('canvas'); neb.width = Math.ceil(W * k * dpr); neb.height = Math.ceil(H * k * dpr);
    const n = neb.getContext('2d'); n.scale(k * dpr, k * dpr); n.globalCompositeOperation = 'lighter';
    const blob = (x, y, r, c, a) => { const g = n.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, rgba(c, a)); g.addColorStop(1, rgba(c, 0)); n.fillStyle = g; n.fillRect(0, 0, W, H); };
    blob(70, 120, 190, '#5b2a9e', 0.28); blob(300, 330, 210, '#0f6c8c', 0.26); blob(260, 90, 150, '#9e3a5a', 0.18);
    blob(110, 380, 160, '#2a3fa8', 0.2); blob(CX, CY, 120, colOf(lead), 0.12);
    for (let i = 0; i < 26; i++) blob(rnd(0, W), rnd(0, H), rnd(30, 80), ['#7a4bd8', '#1aa3c4', '#d0507a', '#3d63e0'][i % 4], rnd(0.03, 0.07));
  }

  // ---- accretion disk ----
  const disk = Array.from({ length: 460 }, () => { const r = 26 + Math.pow(Math.random(), 1.7) * 52; return { r, a: rnd(0, 6.28), y: rnd(-1.2, 1.2) * (1 - (r - 26) / 60), w: 1.9 * Math.pow(26 / r, 1.5), s: rnd(0.5, 1.4) }; });

  // ---- camera ----
  let tilt = 0.8, spin = 0;
  function proj(x, y, z) { // world (x right, y up, z toward viewer) -> screen, with perspective
    const ct = Math.cos(tilt), st = Math.sin(tilt);
    const up = y * ct - z * st, depth = z * ct + y * st, s = F / (F - depth);
    return { x: CX + mouse.x * 6 + x * s, y: CY + mouse.y * 4 - up * s, s, d: depth };
  }

  // ---- accessible hit targets ----
  function hit(id, label, onAct) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'map-hit'; b.setAttribute('aria-label', label);
    b.addEventListener('mouseenter', () => tip(id)); b.addEventListener('mouseleave', untip);
    b.addEventListener('focus', () => tip(id)); b.addEventListener('blur', untip);
    if (onAct) b.addEventListener('click', onAct);
    hits.appendChild(b); return b;
  }
  function place(b, x, y, r) {
    const L = (ox + (x - r) * k).toFixed(0), T = (oy + (y - r) * k).toFixed(0), Z = (2 * r * k).toFixed(0);
    if (b._k !== L + ',' + T + ',' + Z) { b._k = L + ',' + T + ',' + Z; b.style.cssText = 'left:' + L + 'px;top:' + T + 'px;width:' + Z + 'px;height:' + Z + 'px'; }
  }
  nodes.user = { x: YOU.x, y: YOU.y, r: 12, b: hit('user', 'You: your request') };
  nodes.orchestrator = { x: CX, y: CY, r: 24, b: hit('orchestrator', 'Orchestrator') };
  function addPlanet(id, hue) {
    if (hue != null && !COL[id]) COL[id] = norm('hsl(' + hue + ' 65% 62%)');
    if (!nodes[id]) nodes[id] = { x: CX, y: CY, r: 15, s: 1, d: 0, ang: 0, b: hit(id, pname(id)) };
  }
  IDS.forEach(id => addPlanet(id));

  // ---- tooltip ----
  const tipEl = document.createElement('div'); tipEl.className = 'map-tip'; tipEl.hidden = true; panel.appendChild(tipEl);
  function tipHTML(id) {
    if (moons[id] && model && model.tmap[id]) {
      const t = model.tmap[id];
      return '<b>' + esc(t.title) + '</b><div class="mt-row"><span class="chip st-' + esc(t.status) + '">' + esc(STLAB[t.status] || t.status) + '</span> ' + esc(pname(t.provider)) + ' · ' + esc(t.model || '') + ' ' + esc(t.effort || '') + '</div><div>' + esc(nowLine(t, model)) + '</div><small>Click to open this task in the chat</small>';
    }
    if (id === 'user') return '<b>You</b><div>' + (model ? esc(trunc(model.text, 140)) : 'Your requests start here.') + '</div>';
    if (id === 'orchestrator') {
      const done = model ? model.tasks.filter(t => t.status === 'done').length : 0;
      return '<b>' + esc(pname(lead)) + ', orchestrator</b><div>' + (!model ? 'Waiting for a request.' : !model.tasks.length && !model.ended ? 'Planning: splitting the request into tasks.' : done + ' of ' + model.tasks.length + ' tasks done') + '</div><small>Plans, assigns, reviews every task and does the final check. The golden halo shows progress.</small>';
    }
    const mine = model ? model.tasks.filter(t => t.provider === id) : [];
    return '<b>' + esc(pname(id)) + '</b>' + (avail(id) ? '' : ' <span class="muted">(not connected)</span>') + '<div>' + (mine.length ? mine.map(t => esc(t.title) + ' — ' + esc(STLAB[t.status] || t.status)).join('<br>') : 'No tasks in this run.') + '</div>' + (says[id] ? '<small>Now: ' + esc(says[id].text) + '</small>' : '');
  }
  let tipId = null;
  function tip(id) { tipId = id; tipEl.innerHTML = tipHTML(id); tipEl.hidden = false; placeTip(); }
  function untip() { tipId = null; tipEl.hidden = true; }
  function placeTip() {
    if (!tipId) return;
    const p = where(tipId); if (!p) return;
    const r = wrap.getBoundingClientRect(), pr = panel.getBoundingClientRect();
    let x = r.left - pr.left + ox + p.x * k + panel.scrollLeft;
    const y = r.top - pr.top + oy + (p.y + (p.r || 8) + 6) * k + panel.scrollTop;
    x = Math.max(8, Math.min(x - 114, pr.width - 236));
    tipEl.style.left = x + 'px'; tipEl.style.top = y + 'px';
  }
  function trunc(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
  const where = id => moons[id] || nodes[id] || (id === 'final' ? nodes.orchestrator : null);
  function jump(id) {
    if (!S.mapRun) return;
    const el = document.querySelector('[data-task="' + CSS.escape(S.mapRun + ':' + id) + '"]');
    if (el) { el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' }); el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }
  }

  // ---- data ----
  function setLead(id) { if (id && id !== lead) { lead = id; neb = null; nodes.orchestrator.b.setAttribute('aria-label', pname(id) + ', orchestrator'); } }
  function sync(m) {
    model = m;
    if (m && m.lead) setLead(m.lead);
    const key = m ? (m.t0 || 0) : null;
    if (key !== runKey) { runKey = key; for (const id in says) delete says[id]; }
    const list = m ? m.tasks : [];
    const seen = new Set(list.map(t => t.id));
    for (const id in moons) if (!seen.has(id)) { moons[id].b.remove(); delete moons[id]; }
    const per = {};
    list.forEach((t, n) => {
      const pv = IDS.includes(t.provider) ? t.provider : lead;
      per[pv] = (per[pv] || 0) + 1;
      let mo = moons[t.id];
      if (!mo) { mo = moons[t.id] = { x: CX, y: CY, r: 7, phase: n * 2.1, spin: 0, num: n + 1, b: hit(t.id, '', () => jump(t.id)) }; mo.b.classList.add('moon'); }
      if (mo.status && mo.status !== t.status && t.status === 'done') burst(mo, '#fff3c4', 12);
      mo.prov = pv; mo.i = per[pv] - 1; mo.status = t.status;
      mo.b.setAttribute('aria-label', 'Task ' + (n + 1) + ': ' + t.title + ', ' + (STLAB[t.status] || t.status));
    });
    for (const id in moons) moons[id].n = per[moons[id].prov] || 1;
    $('#mapTasks').innerHTML = list.map((t, n) => '<li class="p-' + (IDS.includes(t.provider) ? t.provider : 'claude') + '" data-jump="' + esc(t.id) + '"><span class="kn">' + (n + 1) + '</span><span class="kt" title="' + esc(t.title) + '">' + esc(t.title) +
      '</span><span class="chip st-' + esc(t.status) + '">' + esc(STLAB[t.status] || t.status) + '</span></li>').join('');
    if (m && m.ended && !m._flashed) { m._flashed = true; finalFlash = now(); }
    if (tipId) tipEl.innerHTML = tipHTML(tipId);
  }
  $('#mapTasks').addEventListener('click', e => { const li = e.target.closest('[data-jump]'); if (li) jump(li.dataset.jump); });
  function reset() { streams.length = 0; waves.length = 0; sparks.length = 0; for (const id in says) delete says[id]; sync(null); }
  function activity(ev) {
    const who = ev.taskId === 'final' ? 'orchestrator' : IDS.includes(ev.provider) && ev.provider !== lead ? ev.provider : 'orchestrator';
    const text = (ev.role === 'review' ? 'reviewing: ' : '') + String(ev.text || '').replace(/^💬\s*/, '');
    says[who] = { text, t: now() };
    if (tipId === who) tipEl.innerHTML = tipHTML(who);
  }
  function burst(at, color, n) {
    if (reduced || !at) return;
    for (let i = 0; i < n; i++) { const a = rnd(0, 6.28), v = rnd(18, 70); sparks.push({ x: at.x, y: at.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.6, t: now(), life: rnd(0.6, 1.3), c: color }); }
    if (sparks.length > 400) sparks.splice(0, sparks.length - 400);
  }
  function link(ev) {
    const K = KIND[ev.kind]; if (!K) return;
    const from = ev.from === lead ? 'orchestrator' : ev.from, to = ev.to === lead ? 'orchestrator' : ev.to;
    if (!where(from) || !where(to)) return;
    streams.push({ from, to, t0: now(), dur: ev.kind === 'final' ? 1.9 : 1.25, kind: ev.kind, c: K.c, label: trunc(ev.label || K.t, 22), seed: Math.random() * 9 });
    if (streams.length > 30) streams.shift();
  }
  function setAvail() { IDS.forEach(id => addPlanet(id)); }
  function busy() {
    const s = new Set();
    if (model) { model.tasks.forEach(t => { if (t.status === 'running' || t.status === 'revising' || t.status === 'review') s.add(t.provider === lead ? 'orchestrator' : t.provider); }); if (!model.ended) s.add('orchestrator'); }
    return s;
  }
  const arc = (A, B, u) => { // bezier arcing above the orbital plane
    const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2, len = Math.hypot(B.x - A.x, B.y - A.y);
    const cx = mx + (mx - CX) * 0.25, cy = my - (len * 0.42 + 26), v = 1 - u;
    return { x: v * v * A.x + 2 * v * u * cx + u * u * B.x, y: v * v * A.y + 2 * v * u * cy + u * u * B.y };
  };

  // ---- layout ----
  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    cw = wrap.clientWidth; chh = wrap.clientHeight;
    if (!cw || !chh) return false;
    cv.width = Math.round(cw * dpr); cv.height = Math.round(chh * dpr);
    k = Math.min(cw / W, chh / H); ox = (cw - W * k) / 2; oy = (chh - H * k) / 2; neb = null;
    return true;
  }
  new ResizeObserver(() => resize()).observe(wrap);
  wrap.addEventListener('pointermove', e => { const r = wrap.getBoundingClientRect(); mouse.tx = ((e.clientX - r.left) / r.width - 0.5) * 2; mouse.ty = ((e.clientY - r.top) / r.height - 0.5) * 2; });
  wrap.addEventListener('pointerleave', () => { mouse.tx = 0; mouse.ty = 0; });

  // ---- drawing helpers ----
  function glow(x, y, r, c, a) { const g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, rgba(c, a)); g.addColorStop(0.4, rgba(c, a * 0.35)); g.addColorStop(1, rgba(c, 0)); ctx.fillStyle = g; ctx.fillRect(x - r, y - r, 2 * r, 2 * r); }
  function dot(x, y, r, c) { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x, y, Math.max(0.1, r), 0, 6.2832); ctx.fill(); }
  function text(s, x, y, size, c, a, weight) { const ga = ctx.globalAlpha; ctx.globalAlpha = a; ctx.fillStyle = c; ctx.font = (weight || 700) + ' ' + size + 'px ui-monospace, "Cascadia Mono", Consolas, monospace'; ctx.textAlign = 'center'; ctx.fillText(s, x, y); ctx.globalAlpha = ga; }
  function star4(x, y, r, c, rot) { ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.fillStyle = c; ctx.beginPath(); for (let i = 0; i < 8; i++) { const rr = i % 2 ? r * 0.28 : r, a = i * Math.PI / 4; ctx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * rr, Math.sin(a) * rr); } ctx.closePath(); ctx.fill(); ctx.restore(); }

  function drawPlanet(id, n, t, isBusy) {
    const c = colOf(id), r = n.r, on = avail(id), A = on ? 1 : 0.38;
    ctx.globalAlpha = A; ctx.globalCompositeOperation = 'lighter';
    glow(n.x, n.y, r * (isBusy ? 3.4 + 0.4 * Math.sin(t * 3) : 2.6), c, isBusy ? 0.55 : 0.32);
    ctx.globalCompositeOperation = 'source-over';
    const lx = CX - n.x, ly = CY - n.y, ll = Math.hypot(lx, ly) || 1; // lit from the core
    const g = ctx.createRadialGradient(n.x + lx / ll * r * 0.45, n.y + ly / ll * r * 0.45, r * 0.1, n.x, n.y, r * 1.05);
    g.addColorStop(0, mix(c, '#ffffff', 0.55)); g.addColorStop(0.45, c); g.addColorStop(1, mix(c, '#05060c', 0.82));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(n.x, n.y, r, 0, 6.2832); ctx.fill();
    ctx.save(); ctx.beginPath(); ctx.arc(n.x, n.y, r, 0, 6.2832); ctx.clip(); // cloud bands
    ctx.globalAlpha = A * 0.16; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = r * 0.12;
    for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.ellipse(n.x + Math.sin(t * 0.25 + i) * r * 0.1, n.y + i * r * 0.38, r * 1.3, r * 0.18, 0, 0, 6.2832); ctx.stroke(); }
    ctx.restore(); ctx.globalAlpha = A;
    ctx.strokeStyle = rgba(c, 0.85); ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(n.x, n.y, r + 0.8, 0, 6.2832); ctx.stroke();
    if (id === 'gemini') { ctx.strokeStyle = 'rgba(199,205,255,.55)'; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.ellipse(n.x, n.y, r * 1.7, r * 0.42, -0.32, 0, 6.2832); ctx.stroke(); }
    if (isBusy && !reduced) { // aurora rings
      ctx.globalCompositeOperation = 'lighter';
      for (let j = 0; j < 3; j++) { ctx.strokeStyle = rgba(c, 0.5 - j * 0.14); ctx.lineWidth = 1.6; ctx.setLineDash([3 + j * 2, 7]); ctx.lineDashOffset = -t * (30 + j * 12); ctx.beginPath(); ctx.ellipse(n.x, n.y, r + 7 + j * 5, (r + 7 + j * 5) * 0.42, t * 0.4 + j, 0, 6.2832); ctx.stroke(); }
      ctx.setLineDash([]); ctx.globalCompositeOperation = 'source-over';
    }
    text(PROV[id] ? PROV[id].glyph : '?', n.x, n.y + r * 0.32, Math.round(r * 0.95), '#ffffff', 0.92 * A, 700);
    text((PROV[id] ? PROV[id].name : id).toUpperCase(), n.x, n.y + r + 13, 9, mix(c, '#ffffff', 0.45), on ? 0.95 : 0.5, 700);
    ctx.globalAlpha = 1;
  }

  function drawMoon(mo, t) {
    const c = colOf(mo.prov), st = mo.status;
    if (st === 'done') { ctx.globalCompositeOperation = 'lighter'; glow(mo.x, mo.y, 12, '#ffe9a8', 0.5); ctx.globalCompositeOperation = 'source-over'; star4(mo.x, mo.y, 6.5, '#fff6d6', t * 0.4 + mo.phase); }
    else if (st === 'failed') { ctx.globalCompositeOperation = 'lighter'; glow(mo.x, mo.y, 12, '#ff4d3d', 0.45); ctx.globalCompositeOperation = 'source-over'; dot(mo.x, mo.y, 4.5, '#ff6b57'); }
    else {
      const live = st === 'running' || st === 'revising' || st === 'review', p = live ? 0.75 + 0.25 * Math.sin(t * 6 + mo.phase) : 0.45;
      ctx.globalCompositeOperation = 'lighter'; glow(mo.x, mo.y, live ? 15 : 9, c, 0.6 * p); ctx.globalCompositeOperation = 'source-over';
      dot(mo.x, mo.y, live ? 5.2 : 4, mix(c, '#ffffff', live ? 0.5 : 0.15));
      if (st === 'review' && !reduced) { const a = t * 4; dot(mo.x + Math.cos(a) * 11, mo.y + Math.sin(a) * 6, 1.8, '#d8c6ff'); }
    }
    text(String(mo.num), mo.x, mo.y - 9, 8, '#e9edf8', 0.75, 600);
  }

  function drawCore(t, isBusy, prog) {
    const c = colOf(lead), planning = model && !model.ended && !model.tasks.length, fl = now() - finalFlash, flash = fl < 2.2 && !reduced ? 1 - fl / 2.2 : 0;
    ctx.globalCompositeOperation = 'lighter';
    glow(CX, CY, 120 + flash * 60, c, 0.22 + flash * 0.3);
    glow(CX, CY, 64, '#ffcf7a', 0.35 + (isBusy ? 0.1 * Math.sin(t * 2.4) : 0) + flash * 0.4);
    const jet = Math.max(planning ? 0.8 : 0, flash); // jets while planning and on the final answer
    if (jet > 0) {
      for (const dir of [-1, 1]) {
        const len = 150 * jet * (0.85 + 0.15 * Math.sin(t * 9)), g = ctx.createLinearGradient(CX, CY, CX, CY + dir * len);
        g.addColorStop(0, 'rgba(255,240,200,' + 0.75 * jet + ')'); g.addColorStop(0.4, rgba(c, 0.4 * jet)); g.addColorStop(1, rgba(c, 0));
        ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(CX - 5, CY); ctx.lineTo(CX - 1.2, CY + dir * len); ctx.lineTo(CX + 1.2, CY + dir * len); ctx.lineTo(CX + 5, CY); ctx.fill();
      }
    }
    const R = 22; ctx.lineWidth = 1.4; // corona
    for (let i = 0; i < 56; i++) {
      const a = i / 56 * 6.2832, n = Math.sin(a * 5 + t * 1.7) + Math.sin(a * 11 - t * 2.3) * 0.6 + Math.sin(a * 3 + t * 0.9) * 0.8;
      const len = 7 + (n + 2.4) * 3.2 * (isBusy ? 1.3 : 0.9) + flash * 14;
      ctx.strokeStyle = 'rgba(255,' + (190 + (i % 5) * 10) + ',120,' + (0.18 + 0.1 * Math.max(0, n)) + ')';
      ctx.beginPath(); ctx.moveTo(CX + Math.cos(a) * (R + 1), CY + Math.sin(a) * (R + 1)); ctx.lineTo(CX + Math.cos(a) * (R + len), CY + Math.sin(a) * (R + len)); ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
    const g = ctx.createRadialGradient(CX - 6, CY - 6, 2, CX, CY, R);
    g.addColorStop(0, '#fffbea'); g.addColorStop(0.5, '#ffd27a'); g.addColorStop(1, mix(c, '#ff9a3c', 0.4));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(CX, CY, R, 0, 6.2832); ctx.fill();
    ctx.globalCompositeOperation = 'lighter'; // progress halo
    ctx.strokeStyle = 'rgba(255,209,102,.16)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(CX, CY, R + 13, 0, 6.2832); ctx.stroke();
    if (prog > 0) for (const [w, a] of [[7, 0.18], [3, 0.55], [1.4, 1]]) { ctx.strokeStyle = 'rgba(255,214,120,' + a + ')'; ctx.lineWidth = w; ctx.beginPath(); ctx.arc(CX, CY, R + 13, -Math.PI / 2, -Math.PI / 2 + prog * 6.2832); ctx.stroke(); }
    ctx.globalCompositeOperation = 'source-over';
  }

  function drawDisk(t, front) {
    const c = rgb(colOf(lead)), ct = Math.cos(tilt), st = Math.sin(tilt);
    ctx.globalCompositeOperation = 'lighter';
    for (const p of disk) {
      const a = p.a + (reduced ? 0 : t * p.w * 0.9), x = Math.cos(a) * p.r, z = Math.sin(a) * p.r;
      if ((z * ct + p.y * st > 0) !== front) continue;
      const P = proj(x, p.y, z), heat = 1 - (p.r - 26) / 52; // inner edge white-hot
      ctx.fillStyle = 'rgba(' + Math.round(255 * heat + c[0] * (1 - heat)) + ',' + Math.round(225 * heat + c[1] * (1 - heat)) + ',' + Math.round(170 * heat + c[2] * (1 - heat)) + ',' + ((0.25 + 0.5 * heat) * p.s).toFixed(2) + ')';
      ctx.fillRect(P.x - 0.8, P.y - 0.8, 1.6 * P.s, 1.6 * P.s);
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  function drawSay(id, n, t) {
    const s = says[id]; if (!s || !n) return;
    const age = t - s.t, a = age < 8 ? 1 : Math.max(0, 1 - (age - 8) / 4); if (a <= 0) { delete says[id]; return; }
    const msg = trunc(s.text, 30); ctx.font = '600 9.5px ui-monospace, "Cascadia Mono", Consolas, monospace';
    const w = Math.min(190, ctx.measureText(msg).width + 14), left = n.x > CX + 10;
    let x = left ? n.x - n.r - 8 - w : n.x + n.r + 8;
    let y = id === 'orchestrator' ? n.y - 66 : n.y - n.r - 10;
    x = Math.max(3, Math.min(W - w - 3, x));
    for (let k = 0; k < 6 && placed.some(b => x < b.x + b.w + 4 && b.x < x + w + 4 && y - 12 < b.y + 9 && b.y - 12 < y + 9); k++) y -= 20; // ponytail: greedy stacking, fine for <10 bubbles
    placed.push({ x, y, w });
    const c = id === 'orchestrator' ? '#ffd166' : colOf(id);
    ctx.globalAlpha = a; ctx.fillStyle = 'rgba(9,12,24,.82)'; ctx.strokeStyle = rgba(c, 0.7); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(x, y - 12, w, 17, 8); ctx.fill(); ctx.stroke();
    ctx.fillStyle = mix(c, '#ffffff', 0.55); ctx.textAlign = 'left'; ctx.fillText(msg, x + 7, y); ctx.globalAlpha = 1;
  }

  // ---- frame ----
  let frameMs = 0;
  function frame(ms) {
    requestAnimationFrame(frame);
    if (document.hidden || !panel.offsetParent) return; // map closed or tab hidden: no work
    if (!cw && !resize()) return;
    const t0 = performance.now(), t = ms / 1000, dt = Math.min(0.1, t - (lastT || t)), T = reduced ? 0 : t; lastT = t;
    if (!neb) buildNebula();
    mouse.x += (mouse.tx - mouse.x) * 0.05; mouse.y += (mouse.ty - mouse.y) * 0.05;
    tilt = 0.8 + (reduced ? 0 : 0.035 * Math.sin(t * 0.21)) + mouse.y * 0.07;
    spin += reduced ? 0 : dt * 0.05;
    const B = busy(), list = order(), pn = now();

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, cw, chh);
    ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * ox, dpr * oy);
    const bg = ctx.createRadialGradient(CX, CY, 20, CX, CY, 330); bg.addColorStop(0, '#120f22'); bg.addColorStop(1, '#04050b');
    ctx.fillStyle = bg; ctx.fillRect(-ox / k, -oy / k, cw / k, chh / k);
    ctx.save(); ctx.translate(CX, CY); ctx.rotate(reduced ? 0 : t * 0.006); ctx.translate(-CX - mouse.x * 3, -CY - mouse.y * 3); ctx.drawImage(neb, 0, 0, W, H); ctx.restore();
    ctx.globalCompositeOperation = 'lighter';
    for (const s of stars) { const tw = reduced ? 0.8 : 0.55 + 0.45 * Math.sin(t * s.s + s.p), px = (s.l + 1) * 4; ctx.globalAlpha = tw * (0.45 + s.l * 0.25); dot(s.x - mouse.x * px, s.y - mouse.y * px, s.r, s.c); }
    ctx.globalAlpha = 1;
    if (!reduced) { // shooting star
      if (!shoot && t > nextShoot) shoot = { x: rnd(-20, W), y: rnd(-10, 120), vx: rnd(160, 240), vy: rnd(60, 110), t0: t };
      if (shoot) {
        const age = t - shoot.t0, x = shoot.x + shoot.vx * age, y = shoot.y + shoot.vy * age, g = ctx.createLinearGradient(x, y, x - shoot.vx * 0.18, y - shoot.vy * 0.18);
        g.addColorStop(0, 'rgba(255,255,255,.9)'); g.addColorStop(1, 'rgba(160,190,255,0)'); ctx.strokeStyle = g; ctx.lineWidth = 1.3; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - shoot.vx * 0.18, y - shoot.vy * 0.18); ctx.stroke();
        if (age > 1.2) { shoot = null; nextShoot = t + rnd(5, 12); }
      }
    }
    ctx.globalCompositeOperation = 'source-over';

    ctx.strokeStyle = 'rgba(150,175,255,.13)'; ctx.lineWidth = 1; ctx.setLineDash([2, 5]); ctx.beginPath(); // orbit
    for (let i = 0; i <= 96; i++) { const a = i / 96 * 6.2832, P = proj(Math.cos(a) * ORBIT, 0, Math.sin(a) * ORBIT); ctx[i ? 'lineTo' : 'moveTo'](P.x, P.y); }
    ctx.stroke(); ctx.setLineDash([]);

    list.forEach((id, i) => { // evenly spread: never overlapping
      const n = nodes[id], a = i / list.length * 6.2832 + spin + 0.9, P = proj(Math.cos(a) * ORBIT, 0, Math.sin(a) * ORBIT);
      n.x = P.x; n.y = P.y; n.s = P.s; n.d = P.d; n.r = 15 * P.s; n.ang = a;
    });
    for (const id in moons) {
      const mo = moons[id], p = mo.prov === lead ? nodes.orchestrator : nodes[mo.prov];
      if (!p || (mo.prov !== lead && !list.includes(mo.prov))) { mo.hide = true; continue; }
      mo.hide = false;
      const speed = { running: 2.4, revising: 2.4, review: 1.1, queued: 0.35, done: 0.15, failed: 0 }[mo.status] ?? 0.3;
      if (!reduced) mo.spin += dt * speed;
      const a = mo.spin + mo.phase + mo.i * (6.2832 / mo.n), rr = (p === nodes.orchestrator ? 52 : 27 + (mo.i % 2) * 6) * (p.s || 1);
      mo.x = p.x + Math.cos(a) * rr; mo.y = p.y + Math.sin(a) * rr * 0.48; mo.front = Math.sin(a) > 0;
    }
    ctx.globalCompositeOperation = 'lighter'; // light trails
    for (const id of list) {
      const n = nodes[id], c = colOf(id);
      for (let j = 1; j < 26; j++) { const a = n.ang - j * 0.022, P = proj(Math.cos(a) * ORBIT, 0, Math.sin(a) * ORBIT); ctx.globalAlpha = (1 - j / 26) * 0.5 * (avail(id) ? 1 : 0.3); dot(P.x, P.y, (1 - j / 30) * 2.6 * P.s, c); }
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';

    const prog = model && model.tasks.length ? model.tasks.filter(x => x.status === 'done').length / model.tasks.length : model && model.ended ? 1 : 0;
    const far = list.filter(id => nodes[id].d < 0).sort((a, b) => nodes[a].d - nodes[b].d), near = list.filter(id => nodes[id].d >= 0).sort((a, b) => nodes[a].d - nodes[b].d);
    const moonsOf = (id, front) => { for (const m in moons) { const mo = moons[m]; if (!mo.hide && mo.prov === id && mo.front === front) drawMoon(mo, T); } };
    for (const id of far) { moonsOf(id, false); drawPlanet(id, nodes[id], T, B.has(id)); moonsOf(id, true); }
    drawDisk(t, false); moonsOf(lead, false); drawCore(T, B.has('orchestrator'), prog); drawDisk(t, true); moonsOf(lead, true);
    for (const id of near) { moonsOf(id, false); drawPlanet(id, nodes[id], T, B.has(id)); moonsOf(id, true); }

    const live = model && !model.ended; // you: a beacon broadcasting while a run is live
    ctx.globalCompositeOperation = 'lighter'; glow(YOU.x, YOU.y, 26, '#5ec8ff', live ? 0.5 : 0.25);
    if (live && !reduced) for (let j = 0; j < 3; j++) { const ph = (t * 0.7 + j / 3) % 1; ctx.strokeStyle = 'rgba(94,200,255,' + ((1 - ph) * 0.6).toFixed(2) + ')'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.ellipse(YOU.x, YOU.y, 8 + ph * 30, (8 + ph * 30) * 0.45, 0, 0, 6.2832); ctx.stroke(); }
    ctx.globalCompositeOperation = 'source-over';
    ctx.save(); ctx.translate(YOU.x, YOU.y); ctx.rotate(reduced ? 0 : t * 0.5); ctx.strokeStyle = '#9fdcff'; ctx.lineWidth = 1.6; ctx.beginPath();
    for (let i = 0; i < 6; i++) { const a = i / 6 * 6.2832; ctx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * 8, Math.sin(a) * 8); } ctx.closePath(); ctx.stroke(); ctx.restore();
    dot(YOU.x, YOU.y, 3, '#e6f6ff'); text('YOU', YOU.x, YOU.y + 21, 9, '#9fdcff', 0.9, 800);

    ctx.globalCompositeOperation = 'lighter'; // light streams
    for (let i = streams.length - 1; i >= 0; i--) {
      const L = streams[i], age = pn - L.t0, A = where(L.from), Bp = where(L.to);
      if (!A || !Bp || age > L.dur + 1.4) { streams.splice(i, 1); continue; }
      const u = reduced ? 1 : Math.min(1, age / L.dur), e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2, fade = age < L.dur ? 1 : Math.max(0, 1 - (age - L.dur) / 1.4);
      ctx.strokeStyle = rgba(L.c, (0.14 * fade).toFixed(3)); ctx.lineWidth = 1; ctx.beginPath();
      for (let j = 0; j <= 30; j++) { const P = arc(A, Bp, j / 30); ctx[j ? 'lineTo' : 'moveTo'](P.x, P.y); } ctx.stroke();
      for (let j = 0; j < 26; j++) { const uu = e - j * 0.018; if (uu < 0) break; const P = arc(A, Bp, uu), jit = Math.sin(L.seed + j * 1.7 + t * 9) * 1.6; ctx.globalAlpha = (1 - j / 26) * fade; dot(P.x + jit, P.y - jit * 0.6, (1 - j / 30) * (L.kind === 'final' ? 3.2 : 2.2), L.c); }
      const Hd = arc(A, Bp, e); ctx.globalAlpha = fade; glow(Hd.x, Hd.y, L.kind === 'final' ? 16 : 10, L.c, 0.9); dot(Hd.x, Hd.y, 1.8, '#ffffff');
      const M = arc(A, Bp, 0.5); ctx.globalCompositeOperation = 'source-over'; text(L.label, M.x, M.y - 7, 8.5, L.c, Math.min(1, fade * 1.2) * 0.9, 700); ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 1;
      if (u >= 1 && !L.hit) { L.hit = true; waves.push({ x: Bp.x, y: Bp.y, t0: pn, c: L.c }); if (L.kind === 'final' || L.kind === 'challenge' || L.kind === 'agree') burst(Bp, L.c, L.kind === 'final' ? 40 : 18); }
    }
    for (let i = waves.length - 1; i >= 0; i--) { // shockwaves
      const w = waves[i], age = pn - w.t0; if (age > 1.1) { waves.splice(i, 1); continue; }
      for (let j = 0; j < 2; j++) { const q = Math.max(0, age - j * 0.15) / 1.1, R = 6 + q * 40; ctx.strokeStyle = rgba(w.c, ((1 - q) * 0.7).toFixed(3)); ctx.lineWidth = 2 - q * 1.4; ctx.beginPath(); ctx.ellipse(w.x, w.y, R, R * 0.45, 0, 0, 6.2832); ctx.stroke(); }
    }
    for (let i = sparks.length - 1; i >= 0; i--) {
      const p = sparks[i], age = pn - p.t; if (age > p.life) { sparks.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.97; p.vy *= 0.97; ctx.globalAlpha = 1 - age / p.life; dot(p.x, p.y, 1.4, p.c);
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';

    const lab = pname(lead).toUpperCase() + ' · ORCHESTRATOR'; // on top, readable when a planet passes in front
    ctx.font = '800 9.5px ui-monospace, "Cascadia Mono", Consolas, monospace';
    const lw = ctx.measureText(lab).width + 14;
    ctx.fillStyle = 'rgba(9,12,24,.72)'; ctx.strokeStyle = 'rgba(255,209,102,.45)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(CX - lw / 2, CY + 52, lw, 15, 7.5); ctx.fill(); ctx.stroke();
    text(lab, CX, CY + 63, 9.5, '#ffe2a6', 0.95, 800);
    placed.length = 0; placed.push({ x: CX - lw / 2, y: CY + 63, w: lw });
    drawSay('orchestrator', nodes.orchestrator, pn);
    for (const id of list) drawSay(id, nodes[id], pn);

    place(nodes.user.b, YOU.x, YOU.y, 14); place(nodes.orchestrator.b, CX, CY, 28);
    for (const id of IDS) { const n = nodes[id]; if (!n) continue; n.b.hidden = id === lead || !list.includes(id); if (!n.b.hidden) place(n.b, n.x, n.y, n.r + 4); }
    for (const id in moons) { const mo = moons[id]; mo.b.hidden = !!mo.hide; if (!mo.hide) place(mo.b, mo.x, mo.y, 9); }
    placeTip();
    frameMs = frameMs * 0.95 + (performance.now() - t0) * 0.05;
  }
  requestAnimationFrame(frame);
  return { sync, reset, link, setAvail, activity, addPlanet, stats: () => ({ frameMs: Math.round(frameMs * 100) / 100, planets: order().length }) };
})();
$('#legend').innerHTML =
  '<span><i class="lg moon-q"></i>queued moon</span><span><i class="lg moon-r"></i>working (spinning)</span>' +
  '<span><i class="lg moon-v"></i>in review (drone)</span><span><i class="lg moon-d">\u2605</i>done star</span>' +
  '<span><i class="lg cm" style="--k:#5ec8ff"></i>task sent</span><span><i class="lg cm" style="--k:#b794ff"></i>review</span>' +
  '<span><i class="lg cm" style="--k:#ff6b57"></i>challenge</span><span><i class="lg cm" style="--k:#ffd166"></i>final answer</span>';

/* ---------- demo simulator ---------- */
const DEMO = { chats: [], n: 0, timers: [], prov: null };
function demoProviders(bump) {
  const h = 3600e3, now = Date.now(), iso = ms => new Date(now + ms).toISOString();
  return [
    { id: 'claude', name: 'Claude', installed: true, version: '2.1 (demo)', ready: true, usage: { fiveHour: { usedPct: bump ? 68 : 62, resetsAt: iso(2.23 * h) }, week: { usedPct: 31, resetsAt: iso(94 * h) }, note: 'Demo data \u2014 Max plan' } },
    { id: 'codex', name: 'Codex', installed: true, version: '0.4 (demo)', ready: true, usage: { fiveHour: { usedPct: bump ? 44 : 38, resetsAt: iso(3.5 * h) }, week: { usedPct: 54, resetsAt: iso(60 * h) }, note: 'Demo data \u2014 Plus plan' } },
    { id: 'gemini', name: 'Gemini', installed: true, version: '0.9 (demo)', ready: true, usage: { fiveHour: null, week: { usedPct: null, resetsAt: null }, note: 'CLI does not report usage' } }
  ];
}
function demoScript(text) {
  const out = []; let t = 0;
  const at = (d, e) => { t += d; out.push([t, e]); };
  const link = (d, from, to, kind, label) => at(d, { type: 'link', from, to, kind, label });
  const st = (d, taskId, status) => at(d, { type: 'task_status', taskId, status });
  const logs = (taskId, provider, lines) => lines.forEach(l => at(450, { type: 'task_log', taskId, provider, text: l + '\n' }));
  const rev = (d, taskId, reviewer, verdict, notes) => at(d, { type: 'review', taskId, reviewer, verdict, notes });
  at(0, { type: 'run_start', text });
  link(500, 'user', 'orchestrator', 'assign', 'request');
  at(1200, {
    type: 'plan', summary: 'Design the structure, research prior art in parallel, implement, then test. Every output is reviewed by a different AI.',
    tasks: [
      { id: 't1', title: 'Architecture and data model', provider: 'claude', model: 'opus', effort: 'high', dependsOn: [] },
      { id: 't2', title: 'Scan repo and research prior art', provider: 'gemini', model: 'pro', effort: 'medium', dependsOn: [] },
      { id: 't3', title: 'Implement summarizer module', provider: 'codex', model: 'codex', effort: 'high', dependsOn: ['t1'] },
      { id: 't4', title: 'Write and run test suite', provider: 'codex', model: 'codex', effort: 'medium', dependsOn: ['t3'] }
    ]
  });
  link(500, 'orchestrator', 't1', 'assign', 'design'); st(100, 't1', 'running');
  link(300, 'orchestrator', 't2', 'assign', 'research'); st(100, 't2', 'running');
  logs('t1', 'claude', ['Reading project layout...', 'Proposing 3 modules: scanner, summarizer, renderer', 'Defining Summary { files, languages, hotspots }']);
  logs('t2', 'gemini', ['Loading 412 files into long context...', 'Found 2 comparable tools; noting licence and CLI shape', 'Web check: git log --numstat is the cheapest hotspot signal']);
  st(500, 't2', 'review'); link(200, 'claude', 't2', 'review', 'cross-check');
  rev(1200, 't2', 'claude', 'agree', 'Sources check out and the hotspot signal is sound.');
  link(200, 'claude', 'gemini', 'agree', 'verified'); st(200, 't2', 'done'); link(200, 'gemini', 'orchestrator', 'deliver', 'research');
  st(300, 't1', 'review'); link(200, 'codex', 't1', 'review', 'cross-check');
  rev(1200, 't1', 'codex', 'agree', 'Module boundaries are implementable as written.');
  link(200, 'codex', 'claude', 'agree', 'ok'); st(200, 't1', 'done'); link(200, 'claude', 'orchestrator', 'deliver', 'design');
  link(500, 'orchestrator', 't3', 'assign', 'implement'); st(100, 't3', 'running');
  logs('t3', 'codex', ['Creating src/scanner.js', 'Creating src/summarize.js', 'Wiring CLI entry point']);
  st(500, 't3', 'review'); link(200, 'claude', 't3', 'review', 'review code');
  rev(1400, 't3', 'claude', 'challenge', 'Empty repositories crash the scanner; handle zero commits and binary files.');
  link(200, 'claude', 'codex', 'challenge', 'empty repo?'); st(300, 't3', 'revising');
  logs('t3', 'codex', ['Adding guard for zero commits', 'Skipping binary files via extension list']);
  link(300, 'codex', 't3', 'deliver', 'revised'); st(400, 't3', 'review'); link(200, 'claude', 't3', 'review', 're-review');
  rev(1200, 't3', 'claude', 'agree', 'Edge cases handled.'); link(200, 'claude', 'codex', 'agree', 'resolved'); st(200, 't3', 'done');
  link(300, 'codex', 'orchestrator', 'deliver', 'module');
  link(400, 'orchestrator', 't4', 'assign', 'test'); st(100, 't4', 'running');
  logs('t4', 'codex', ['npm test', '12 passed, 0 failed']);
  st(400, 't4', 'review'); link(200, 'gemini', 't4', 'review', 'review tests');
  rev(1200, 't4', 'gemini', 'agree', 'Coverage includes the empty-repo case.'); link(200, 'gemini', 'codex', 'agree', 'ok'); st(200, 't4', 'done');
  link(500, 'orchestrator', 'user', 'final', 'final answer');
  at(600, { type: 'final', text: '## Repo summarizer ready\n\nThe team built a **CLI** that summarizes a git repository.\n\n- Architecture by Claude, research by Gemini, code and tests by ChatGPT\n- Reviewer challenge on empty repos was fixed and re-verified\n- All `12` tests pass\n\n```bash\nnode src/cli.js summarize .\n```\n\nSee [the git docs](https://git-scm.com/docs) for `log --numstat`.' });
  at(300, { type: 'run_end', status: 'done' });
  return out;
}
function demoRun(chat, runId, text) {
  const evs = chat.runs[runId] = [];
  const emit = e => {
    const ev = { ...e, chatId: chat.id, runId, ts: Date.now() }; evs.push(ev);
    if (ev.type === 'final') chat.messages.push({ role: 'assistant', text: ev.text, runId, ts: ev.ts });
    if (ev.type === 'run_end') { chat.updatedAt = new Date().toISOString(); DEMO.prov = demoProviders(true); }
    handleEvent(ev);
    if (ev.type === 'run_end') handleEvent({ type: 'usage', providers: DEMO.prov });
  };
  DEMO.cancel = () => { DEMO.timers.forEach(clearTimeout); DEMO.timers = []; emit({ type: 'run_end', status: 'cancelled' }); };
  demoScript(text).forEach(([d, e]) => DEMO.timers.push(setTimeout(() => emit(e), d)));
}
async function demoApi(method, path, body) {
  const u = path.split('?')[0];
  let m;
  if (u === '/api/providers') return DEMO.prov || (DEMO.prov = demoProviders());
  if (u === '/api/chats' && method === 'GET') return DEMO.chats.slice().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(c => ({ id: c.id, title: c.title, updatedAt: c.updatedAt }));
  if (u === '/api/chats' && method === 'POST') {
    const c = { id: 'demo-' + (++DEMO.n), title: 'New chat', updatedAt: new Date().toISOString(), messages: [], runs: {} }; DEMO.chats.push(c); return { id: c.id };
  }
  if ((m = u.match(/^\/api\/chats\/([^/]+)\/messages$/))) {
    const c = DEMO.chats.find(x => x.id === decodeURIComponent(m[1])); if (!c) throw new Error('no chat');
    if (c.title === 'New chat') c.title = body.text.slice(0, 40);
    c.messages.push({ role: 'user', text: body.text, ts: Date.now() }); c.updatedAt = new Date().toISOString();
    const runId = 'run-' + (++DEMO.n); setTimeout(() => demoRun(c, runId, body.text), 50); return { runId };
  }
  if ((m = u.match(/^\/api\/chats\/([^/]+)$/))) {
    const id = decodeURIComponent(m[1]);
    if (method === 'DELETE') { DEMO.chats = DEMO.chats.filter(x => x.id !== id); return { ok: true }; }
    const c = DEMO.chats.find(x => x.id === id); if (!c) throw new Error('no chat'); return JSON.parse(JSON.stringify(c));
  }
  if (/^\/api\/runs\/[^/]+\/cancel$/.test(u)) { if (DEMO.cancel) DEMO.cancel(); return { ok: true }; }
  if (u === '/api/pick-folder') return { path: 'C:\\Users\\you\\Projects\\demo-app' };
  throw new Error('demo: unhandled ' + method + ' ' + path);
}

/* ---------- init ---------- */
/* ---------- Setup: choose and connect AIs and connectors ----------
   Two tabs. Every click updates the screen at once and saves in the background; status (installed / signed in)
   refreshes in the background every few seconds and never blocks a click. */
const SETUP = (() => {
  const dlg = $('#setup'), bodyEl = $('#setupBody'), next = $('#setupNext'), back = $('#setupBack');
  let st = null, tab = 'ai', form = null, timer = null, polling = false, saveT = null;
  // a reply to another action must not undo ticks that are still waiting to be saved
  const adopt = v => { st = saveT ? { ...v, chosen: st.chosen, chosenConnectors: st.chosenConnectors } : v; };
  const status = c => !c.installed ? ['Not installed', ''] : c.ready ? ['Connected', 'ok'] : ['Needs sign-in', 'warn'];
  const btn = (act, id, label, cls, dis) => '<button type="button" class="btn' + (cls ? ' ' + cls : '') + '" data-act="' + act + '" data-id="' + esc(id) + '"' + (dis ? ' disabled title="' + esc(dis) + '"' : '') + '>' + label + '</button>';
  function aiCard(c) {
    const on = st.chosen.includes(c.id), [t, k] = status(c);
    return '<div class="pick p-' + esc(c.id) + (on ? ' on' : '') + '"><label class="ph"><input type="checkbox" data-kind="ai" value="' + esc(c.id) + '"' + (on ? ' checked' : '') + '><b>' + esc(c.name) + '</b></label>' +
      '<small>' + esc(c.by || (c.custom ? 'Added by you' : '')) + '</small>' + (c.plan ? '<span class="plan">' + esc(c.plan) + '</span>' : '') +
      '<span class="chips"><span class="chip ' + k + '">' + t + '</span>' + (c.untested ? '<span class="chip">Untested</span>' : '') + (c.custom ? '<span class="chip">Yours</span>' : '') + '</span>' +
      (c.note ? '<span class="why">' + esc(c.note) + '</span>' : '') +
      (on ? '<span class="acts">' + (!c.installed && c.install ? btn('install', c.id, 'Install') : '') + (!c.ready && c.login ? btn('login', c.id, 'Sign in', c.installed ? 'primary' : '', c.installed ? '' : 'Install first') : '') + '</span>' +
        (c.loginHint && !c.ready && c.installed ? '<small class="hint">In that window: ' + esc(c.loginHint) + '</small>' : '') : '') +
      (c.extra ? '<label class="ctl"><input type="checkbox" data-kind="ctl" value="' + esc(c.id) + '"' + (c.fullControl ? ' checked' : '') + '><span>Full control</span><small>' + (c.fullControl ? 'Works in your project folder' : 'Off: answers only, no file access') + '</small></label>' : '') +
      (c.custom ? '<span class="acts">' + btn('edit', c.id, 'Edit', 'ghost') + btn('remove', c.id, 'Remove', 'ghost') + '</span>' : '') + '</div>';
  }
  function conCard(c) {
    const on = st.chosenConnectors.includes(c.id), host = st.catalog.find(x => x.id === st.connectorHost), signed = st.signedConnectors.includes(c.id);
    return '<div class="pick' + (on ? ' on' : '') + '"><label class="ph"><input type="checkbox" data-kind="con" value="' + esc(c.id) + '"' + (on ? ' checked' : '') + '><b>' + esc(c.name) + '</b></label>' +
      '<small>' + esc(c.by || (c.custom ? 'Added by you' : '')) + '</small>' + (c.does ? '<span class="plan">' + esc(c.does) + '</span>' : '') + (c.note ? '<span class="why">' + esc(c.note) + '</span>' : '') +
      (on ? '<span class="chips"><span class="chip ' + (signed ? 'ok">Sign-in opened' : 'warn">Needs sign-in') + '</span>' + (c.custom ? '<span class="chip">Yours</span>' : '') + '</span><span class="acts">' +
        btn('clogin', c.id, signed ? 'Sign in again' : 'Sign in', signed ? '' : 'primary', !host ? 'Pick Claude, ChatGPT or Copilot first' : host.ready ? '' : 'Connect ' + host.name + ' first') + '</span>' : '') +
      (c.custom ? '<span class="acts">' + btn('cedit', c.id, 'Edit', 'ghost') + btn('cremove', c.id, 'Remove', 'ghost') + '</span>' : '') + '</div>';
  }
  const FIELDS = {
    ai: [['name', 'Name', 'My AI'], ['id', 'Short id (letters/digits)', 'myai'], ['run', 'Run command ({prompt} = the task)', 'mycli -p {prompt}'], ['install', 'Install command (optional)', 'npm i -g mycli'],
      ['login', 'Sign-in command (optional)', 'mycli login'], ['fullArgs', 'Extra options with full control (optional)', ''], ['strengths', 'Good at (optional)', 'writing, research'], ['by', 'Made by (optional)', '']],
    connector: [['name', 'Name', 'Notion'], ['id', 'Short id (letters/digits)', 'notion'], ['url', 'Official MCP address (https://)', 'https://...'], ['does', 'What it does (optional)', ''], ['by', 'Made by (optional)', '']]
  };
  function formHTML() {
    if (!form) return '<button type="button" class="btn add" data-act="new">+ Add your own ' + (tab === 'ai' ? 'AI' : 'connector') + '</button>';
    return '<form class="own" autocomplete="off"><h4 class="setup-sub">' + (form.edit ? 'Edit ' : 'Add your own ') + (form.kind === 'ai' ? 'AI' : 'connector') + '</h4>' +
      (form.kind === 'ai' ? '<p class="why">Any command-line AI works. It starts with no file access; you can give it full control later.</p>' : '<p class="why">Use the service\'s own MCP address from its documentation. It is used through ' + esc((st.catalog.find(x => x.id === st.connectorHost) || { name: 'Claude, ChatGPT or Copilot' }).name) + '.</p>') +
      FIELDS[form.kind].map(([k, l, ph]) => '<label><span>' + l + '</span><input name="' + k + '" value="' + esc(form.v[k] || '') + '" placeholder="' + esc(ph) + '"' + (k === 'id' && form.edit ? ' readonly' : '') + '></label>').join('') +
      '<div class="row"><button type="submit" class="btn primary">Save</button><button type="button" class="btn" data-act="cancel">Cancel</button></div></form>';
  }
  function render() {
    if (!st) return;
    const keep = bodyEl.querySelector('form.own'); // the form is not rebuilt by a background refresh
    if (keep && form) { for (const i of keep.querySelectorAll('input')) form.v[i.name] = i.value; }
    $('#setupLead').textContent = tab === 'ai'
      ? 'Tick the AIs you have an account for, then Install and Sign in (a window opens with the AI\'s own page; accept its terms there). The best one connected leads the team.'
      : 'Connectors are services your AIs can use during a run, through your own account. Tick one and sign in once in the browser.';
    const list = tab === 'ai' ? st.catalog.map(aiCard) : st.connectors.map(conCard);
    bodyEl.innerHTML = '<div class="stabs" role="tablist">' + [['ai', 'AIs', st.chosen.length], ['connector', 'Connectors', st.chosenConnectors.length]].map(([k, l, n]) =>
      '<button type="button" role="tab" class="stab' + (tab === k ? ' on' : '') + '" aria-selected="' + (tab === k) + '" data-tab="' + k + '">' + l + (n ? ' <span class="n">' + n + '</span>' : '') + '</button>').join('') + '</div>' +
      '<div class="pick-grid">' + list.join('') + '</div>' + formHTML();
    const ok = st.catalog.filter(c => st.chosen.includes(c.id) && c.ready).length;
    next.textContent = st.done ? 'Done' : 'Start using AI Hub'; next.disabled = !ok; back.hidden = true;
    $('#setupNote').textContent = ok + ' of ' + st.chosen.length + ' chosen AI' + (st.chosen.length === 1 ? '' : 's') + ' connected' + (ok ? '' : ' (connect at least one)');
  }
  async function refresh(fresh) {
    if (fresh && polling) return; polling = !!fresh || polling;
    try { const v = await api('GET', '/api/setup' + (fresh ? '?fresh=1' : '')); if (!saveT) { st = v; if (!form) render(); } } catch (_) { /* keep */ } finally { if (fresh) polling = false; }
  }
  // optimistic: the screen already shows the change; this only stores it
  function save(done) {
    clearTimeout(saveT);
    saveT = setTimeout(async () => { try { const v = await api('POST', '/api/setup', { chosen: st.chosen, connectors: st.chosenConnectors, done: !!done || st.done }); saveT = null; st = v; render(); } catch (e) { saveT = null; toast(e.message || 'Could not save'); } }, done ? 0 : 250);
  }
  async function open() {
    if (S.demo) return toast('Setup is not available in demo mode');
    await refresh(false); if (!st) return;
    tab = 'ai'; form = null; render(); if (!dlg.open) dlg.showModal();
    clearInterval(timer); timer = setInterval(() => refresh(true), 5000); refresh(true);
  }
  function close() { clearInterval(timer); if (dlg.open) dlg.close(); }
  bodyEl.addEventListener('change', async e => {
    const t = e.target; if (t.type !== 'checkbox') return;
    const id = t.value;
    if (t.dataset.kind === 'ctl') {
      const c = st.catalog.find(x => x.id === id);
      if (t.checked && !confirm('Give ' + c.name + ' full control?\n\n' + (c.risk || 'It will work directly in your project folder.') + '\n\nAI Hub cannot undo what it changes. You can turn this off at any time.')) { t.checked = false; return; }
      c.fullControl = t.checked; render();
      try { adopt(await api('POST', '/api/setup/control', { id, on: t.checked })); render(); toast(c.name + (t.checked ? ': full control on' : ': advisor only (no file access)')); S.sig = ''; loadProviders(); } catch (err) { toast(err.message); refresh(false); }
      return;
    }
    const arr = t.dataset.kind === 'con' ? st.chosenConnectors : st.chosen;
    const i = arr.indexOf(id); if (t.checked && i < 0) arr.push(id); if (!t.checked && i >= 0) arr.splice(i, 1);
    render(); save(false);
  });
  bodyEl.addEventListener('submit', async e => {
    e.preventDefault();
    const entry = Object.fromEntries([...e.target.querySelectorAll('input')].map(i => [i.name, i.value.trim()]));
    try { adopt(await api('POST', '/api/setup/custom', { kind: form.kind, entry })); const k = form.kind; form = null; render(); toast('Saved'); if (k === 'ai') { S.sig = ''; loadProviders(); } } catch (err) { toast(err.message || 'Could not save'); }
  });
  bodyEl.addEventListener('click', async e => {
    const tb = e.target.closest('[data-tab]'); if (tb) { tab = tb.dataset.tab; form = null; render(); return; }
    const b = e.target.closest('[data-act]'); if (!b) return;
    const act = b.dataset.act, id = b.dataset.id;
    if (act === 'new') { form = { kind: tab, v: {} }; render(); const f = bodyEl.querySelector('form.own input'); if (f) f.focus(); return; }
    if (act === 'cancel') { form = null; render(); return; }
    if (act === 'edit' || act === 'cedit') { const kind = act === 'edit' ? 'ai' : 'connector'; form = { kind, edit: true, v: { ...(kind === 'ai' ? st.catalog : st.connectors).find(x => x.id === id) } }; render(); return; }
    if (act === 'remove' || act === 'cremove') {
      const kind = act === 'remove' ? 'ai' : 'connector'; if (!confirm('Remove ' + id + ' from AI Hub?')) return;
      try { adopt(await api('DELETE', '/api/setup/custom/' + kind + '/' + encodeURIComponent(id))); render(); if (kind === 'ai') { S.sig = ''; loadProviders(); } } catch (err) { toast(err.message); }
      return;
    }
    b.disabled = true;
    const url = act === 'clogin' ? '/api/setup/connector/' + encodeURIComponent(id) + '/login' : '/api/setup/' + encodeURIComponent(id) + '/' + act;
    try { clearTimeout(saveT); if (saveT) { saveT = null; await api('POST', '/api/setup', { chosen: st.chosen, connectors: st.chosenConnectors, done: st.done }); }
      await api('POST', url); toast(act === 'install' ? 'Installer opened in a new window' : 'Sign-in opened in a new window'); }
    catch (err) { toast(err.message || 'Could not open it'); }
    b.disabled = false; refresh(false);
  });
  next.onclick = () => { st.done = true; save(true); close(); S.sig = ''; setTimeout(loadProviders, 400); };
  $('#setupX').onclick = close;
  dlg.addEventListener('close', () => clearInterval(timer));
  $('#setupBtn').onclick = open;
  return { open, first: async () => { await refresh(false); if (st && !st.done) open(); } };
})();

async function init() {
  S.demo = /[?&]demo=1(&|$)/.test(location.search);
  if (!S.demo) {
    try {
      // Probe a cheap endpoint; demo only when the server is unreachable (provider checks can be slow).
      await fetch('/api/chats');
    } catch (_) { S.demo = true; }
  }
  if (S.demo) {
    $('#demoBadge').hidden = false; setConn('demo', 'demo');
    input.value = 'Build a CLI tool that summarizes a git repository';
  } else connectSSE();
  hero(); renderChips(); updateComposer(); autosize();
  await loadProviders(); renderTabs(); renderUsage(); renderProvStatus(); MAP.setAvail();
  loadChats();
  if (!S.demo) SETUP.first(); // first launch: pick and connect AIs
  setInterval(loadProviders, 60000);
  setInterval(renderUsage, 30000);
}
init();
