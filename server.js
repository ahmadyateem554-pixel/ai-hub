'use strict';
// AI Hub server: static files + REST + SSE. Node built-ins only.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { URL } = require('url');
const P = require('./providers');
const { startRun } = require('./orchestrator');

const PORT = Number(process.env.PORT) || 4317;
const DATA = process.env.AIHUB_DATA || path.join(__dirname, 'data');
const PUBLIC = path.join(__dirname, 'public');
const CHATS = path.join(DATA, 'chats');
const UPLOADS = path.join(DATA, 'uploads');
const JSON_LIMIT = 1024 * 1024;
const UPLOAD_LIMIT = 50 * 1024 * 1024;
for (const d of [CHATS, UPLOADS, path.join(DATA, 'scratch')]) fs.mkdirSync(d, { recursive: true });

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

// ---------- chat storage (memory cache + debounced atomic writes) ----------
const chats = new Map();
const timers = new Map();
const validId = (id) => typeof id === 'string' && /^[\w-]{1,64}$/.test(id);
const chatFile = (id) => path.join(CHATS, id + '.json');

function getChat(id) {
  if (!validId(id)) return null;
  if (chats.has(id)) return chats.get(id);
  try {
    const c = JSON.parse(fs.readFileSync(chatFile(id), 'utf8'));
    chats.set(id, c);
    return c;
  } catch { return null; }
}
function flush(chat) {
  clearTimeout(timers.get(chat.id));
  timers.delete(chat.id);
  if (chats.get(chat.id) !== chat) return; // deleted meanwhile
  const tmp = chatFile(chat.id) + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(chat));
  // OneDrive / antivirus briefly lock files on Windows (EPERM/EBUSY): retry, then overwrite in place.
  for (let i = 0; ; i++) {
    try { fs.renameSync(tmp, chatFile(chat.id)); return; } catch (e) {
      if (!['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e;
      if (i >= 5) { fs.writeFileSync(chatFile(chat.id), JSON.stringify(chat)); try { fs.unlinkSync(tmp); } catch {} return; }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50 * (i + 1));
    }
  }
}
const LOG_CAP = 20000; // per task, in the saved chat (live SSE still streams everything)
function schedule(chat) {
  if (!timers.has(chat.id)) timers.set(chat.id, setTimeout(() => { try { flush(chat); } catch (e) { console.error('save failed:', e.message); } }, 300));
}

// ---------- SSE ----------
const clients = new Set();
const active = new Map(); // runId -> {cancel, chatId}
function broadcast(ev) {
  const line = `data: ${JSON.stringify(ev)}\n\n`;
  for (const res of clients) res.write(line);
}
setInterval(() => { for (const res of clients) res.write(': heartbeat\n\n'); }, 15000).unref();

// Orchestrator emit target: persist to chat.runs, append final answer, then push over SSE.
const dropped = new Set(); // runs removed by an edit: their late events are not saved again
function onEvent(ev) {
  try {
    const chat = !dropped.has(ev.runId) && getChat(ev.chatId);
    if (chat) {
      const evs = (chat.runs[ev.runId] = chat.runs[ev.runId] || []);
      // Merge log chunks into one capped entry per task so saved chats don't grow without bound.
      const prev = ev.type === 'task_log' && evs.find((e) => e.type === 'task_log' && e.taskId === ev.taskId);
      if (prev) { if (prev.text.length < LOG_CAP) prev.text = (prev.text + ev.text).slice(0, LOG_CAP); }
      else evs.push(ev.type === 'task_log' ? { ...ev, text: String(ev.text).slice(0, LOG_CAP) } : ev);
      // keep only the last 40 activity lines per task in the saved chat
      if (ev.type === 'task_activity') {
        const mine = evs.filter((e) => e.type === 'task_activity' && e.taskId === ev.taskId);
        if (mine.length > 40) evs.splice(evs.indexOf(mine[0]), 1);
      }
      if (ev.type === 'final') chat.messages.push({ role: 'assistant', text: ev.text, runId: ev.runId, ts: ev.ts });
      chat.updatedAt = ev.ts;
      if (ev.type === 'run_end') flush(chat); else schedule(chat);
    }
  } catch (e) { console.error('save failed:', e.message); }
  if (ev.type === 'run_end') {
    const a = active.get(ev.runId); active.delete(ev.runId); if (a) a.resolve();
    // Messages that arrived too late for the run (or after Stop) start one follow-up run. Not for an edited-away run.
    // After Stop the orchestrator returns no pendingNotes, so only messages sent after Stop run.
    const late = [...((a && a.queued) || []).map((m) => m.text), ...(ev.pendingNotes || []).map((n) => n.text)];
    const chat = late.length && !dropped.has(ev.runId) && getChat(ev.chatId);
    // late notes belong to the follow-up run: show them as its request, not inside the finished run's card
    if (chat) for (const n of ev.pendingNotes || []) {
      const msg = chat.messages.find((x) => x.runId === ev.runId && x.note === 'joined' && x.text === n.text);
      if (msg) { msg.note = 'queued'; delete msg.runId; }
    }
    if (chat) setImmediate(() => {
      const files = [...((a && a.queued) || []).flatMap((m) => m.files), ...(ev.pendingNotes || []).flatMap((n) => n.files || [])];
      const text = late.length === 1 ? late[0] : late.map((t, i) => `${i + 1}. ${t}`).join('\n');
      // a new message may have started a run in the meantime: join it instead of running two at once
      for (const [, r] of active) if (r.chatId === chat.id && r.steer(text, files)) return;
      try { beginRun(chat, { text, folder: chat.folder, files }, true); }
      catch (e) { console.error('follow-up run failed:', e.message); }
    });
  }
  broadcast(ev);
}

// ---------- helpers ----------
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    if (Number(req.headers['content-length']) > limit) { req.resume(); return reject(new HttpError(413, 'Body too large')); }
    const parts = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new HttpError(413, 'Body too large')); req.destroy(); return; }
      parts.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(parts)));
    req.on('error', reject);
  });
}
async function readJson(req) {
  const b = await readBody(req, JSON_LIMIT);
  if (!b.length) return {};
  try { return JSON.parse(b.toString('utf8')); } catch { throw new HttpError(400, 'Invalid JSON'); }
}
function send(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}
const sanitizeName = (n) => (path.basename(String(n || 'file').replace(/\\/g, '/')).replace(/[^\w.\- ]/g, '_').replace(/^\.+/, '_').slice(0, 100) || 'file');

let picking = false;
function pickFolder() {
  if (process.platform !== 'win32') return Promise.resolve(null);
  if (picking) return Promise.reject(new HttpError(409, 'A folder dialog is already open'));
  picking = true;
  const script = [
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    'Add-Type -AssemblyName System.Windows.Forms',
    '$owner = New-Object System.Windows.Forms.Form; $owner.TopMost = $true',
    '$d = New-Object System.Windows.Forms.FolderBrowserDialog',
    "$d.Description = 'Select a folder for AI Hub'",
    "if ($d.ShowDialog($owner) -eq 'OK') { [Console]::Out.Write($d.SelectedPath) }",
  ].join('; ');
  const enc = Buffer.from(script, 'utf16le').toString('base64');
  return new Promise((resolve) => {
    let out = '';
    const child = spawn('powershell.exe', ['-NoProfile', '-STA', '-EncodedCommand', enc], { shell: false, windowsHide: false, stdio: ['ignore', 'pipe', 'ignore'] });
    const timer = setTimeout(() => child.kill(), 5 * 60 * 1000);
    const end = () => { clearTimeout(timer); picking = false; resolve(out.trim() || null); };
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (s) => { out += s; });
    child.on('error', () => { out = ''; end(); });
    child.on('close', end);
  });
}

// ---------- routes ----------
const routes = [];
const route = (method, re, fn) => routes.push({ method, re, fn });

route('GET', /^\/api\/providers$/, async (req, res) => send(res, 200, await P.providersInfo()));

// ---------- setup (first run: pick AIs, install, sign in) ----------
// Setup answers from the cached status (no CLI spawns), so every click is instant; the connect step polls with
// ?fresh=1 to see sign-ins finish.
const setupState = async (fresh) => {
  const info = await P.providersInfo(!!fresh);
  const st = P.readSetup();
  return { done: !!(st && st.done), chosen: st && Array.isArray(st.chosen) ? st.chosen : info.filter((i) => i.installed).map((i) => i.id),
    catalog: P.catalogAis().map((c) => { const i = info.find((x) => x.id === c.id) || {}; return { ...c, extra: !P.BUILTIN.has(c.id), fullControl: !!(st && st.fullControl && st.fullControl[c.id]), installed: !!i.installed, ready: !!i.ready, message: i.message || null }; }),
    connectors: P.catalogConnectors(), chosenConnectors: (st && st.connectors) || [], connectorHost: (st && st.connectorHost) || null,
    signedConnectors: (st && st.signedConnectors) || [] };
};
route('GET', /^\/api\/setup$/, async (req, res, m, url) => send(res, 200, await setupState(url && url.searchParams.get('fresh') === '1')));
route('POST', /^\/api\/setup$/, async (req, res) => {
  const b = await readJson(req);
  const ok = new Set(P.catalogAis().map((c) => c.id));
  const chosen = Array.isArray(b.chosen) ? [...new Set(b.chosen.map(String))].filter((id) => ok.has(id)) : [];
  const okC = new Set(P.catalogConnectors().map((c) => c.id));
  const connectors = Array.isArray(b.connectors) ? [...new Set(b.connectors.map(String))].filter((id) => okC.has(id)) : [];
  const prev = P.readSetup() || {};
  // Connectors run through one AI: the first chosen, installed one that can load them for a single run.
  const info = await P.providersInfo();
  const connectorHost = P.MCP_HOSTS.find((h) => chosen.includes(h) && (info.find((i) => i.id === h) || {}).installed) || null;
  // a sign-in belongs to the AI it was made through: a new host starts with none
  const signedConnectors = connectorHost && connectorHost === prev.connectorHost ? (prev.signedConnectors || []).filter((id) => connectors.includes(id)) : [];
  P.writeSetup({ ...prev, chosen, done: !!b.done, connectors, connectorHost, signedConnectors });
  send(res, 200, await setupState());
});
// Full control for an extra AI (the Setup screen shows the risk and asks first). Built-in AIs have their own rules.
route('POST', /^\/api\/setup\/control$/, async (req, res) => {
  const b = await readJson(req);
  const id = String(b.id || '');
  if (P.BUILTIN.has(id) || !P.catalogAis().some((c) => c.id === id)) throw new HttpError(400, 'Full control applies to extra AIs only');
  const st = P.readSetup() || {};
  P.writeSetup({ ...st, fullControl: { ...(st.fullControl || {}), [id]: b.on === true } });
  send(res, 200, await setupState());
});
// The user's own AIs and connectors: add or replace (same id), and remove. Built-in ids cannot be taken.
const clean = (v, n = 300) => String(v == null ? '' : v).replace(/[\r\n]+/g, ' ').trim().slice(0, n);
route('POST', /^\/api\/setup\/custom$/, async (req, res) => {
  const b = await readJson(req);
  const kind = b.kind === 'connector' ? 'connectors' : 'ais';
  const e = b.entry || {};
  const entry = kind === 'ais'
    ? { id: clean(e.id, 20).toLowerCase(), name: clean(e.name, 40), by: clean(e.by, 60), plan: clean(e.plan, 80), install: clean(e.install, 500), login: clean(e.login, 300), run: clean(e.run, 300), fullArgs: clean(e.fullArgs, 200), strengths: clean(e.strengths, 200), risk: 'You added this AI yourself, so AI Hub cannot know what it does with full control.' }
    : { id: clean(e.id, 20).toLowerCase(), name: clean(e.name, 40), by: clean(e.by, 60), url: clean(e.url, 300), does: clean(e.does, 200) };
  for (const k of Object.keys(entry)) if (entry[k] === '') delete entry[k];
  const builtIn = (kind === 'ais' ? require('./catalog.json').ais : require('./catalog.json').connectors).some((x) => x.id === entry.id);
  if (builtIn) throw new HttpError(400, 'That id belongs to a built-in entry; pick another');
  if (!(kind === 'ais' ? P.validAi(entry) : P.validCon(entry))) throw new HttpError(400, kind === 'ais' ? 'Needs an id (2-20 lowercase letters/digits), a name and a run command' : 'Needs an id (2-20 lowercase letters/digits), a name and an https:// address');
  const cu = P.readCustom();
  cu[kind] = [...cu[kind].filter((x) => x.id !== entry.id), entry];
  P.writeCustom(cu);
  send(res, 200, await setupState());
});
route('DELETE', /^\/api\/setup\/custom\/(ai|connector)\/(\w+)$/, async (req, res, [kind, id]) => {
  const cu = P.readCustom();
  const k = kind === 'ai' ? 'ais' : 'connectors';
  cu[k] = cu[k].filter((x) => x.id !== id);
  P.writeCustom(cu);
  send(res, 200, await setupState());
});
// install / sign in: opens the vendor's own installer or login in a visible window (fixed commands only)
route('POST', /^\/api\/setup\/(\w+)\/(install|login)$/, async (req, res, [id, what]) => {
  const c = P.catalogAis().find((x) => x.id === id);
  if (c && !c[what]) throw new HttpError(400, 'No ' + what + ' command for ' + c.name);
  if (!c) throw new HttpError(404, 'Unknown AI');
  let cmd = c[what];
  if (what === 'login') { // run the CLI by full path: a same-named program earlier in PATH (VS Code's copilot shim) must not answer
    const [name, ...rest] = cmd.split(' ');
    const bin = await P.resolveBin(name);
    if (bin) cmd = `& '${bin.replace(/'/g, "''")}' ${rest.join(' ')}`;
  }
  if (!P.openTerminal(`${what === 'install' ? 'installing' : 'signing in to'} ${c.name}`, cmd, what === 'login' ? c.loginHint : '')) throw new HttpError(400, 'Automatic setup works on Windows only; run: ' + c[what]);
  send(res, 200, { opened: true, command: c[what] });
});

route('GET', /^\/api\/chats$/, async (req, res) => {
  const list = [];
  for (const f of fs.readdirSync(CHATS)) {
    if (!f.endsWith('.json')) continue;
    const c = getChat(f.slice(0, -5));
    if (c) list.push({ id: c.id, title: c.title, folder: c.folder || null, updatedAt: c.updatedAt || 0 });
  }
  send(res, 200, list.sort((a, b) => b.updatedAt - a.updatedAt));
});

route('POST', /^\/api\/chats$/, async (req, res) => {
  await readJson(req);
  const now = Date.now();
  const chat = { id: crypto.randomUUID(), title: 'New chat', messages: [], runs: {}, createdAt: now, updatedAt: now };
  chats.set(chat.id, chat);
  flush(chat);
  send(res, 200, { id: chat.id });
});

route('GET', /^\/api\/chats\/([\w-]+)$/, async (req, res, [id]) => {
  const c = getChat(id);
  if (!c) throw new HttpError(404, 'No such chat');
  send(res, 200, c);
});

route('DELETE', /^\/api\/chats\/([\w-]+)$/, async (req, res, [id]) => {
  const c = getChat(id);
  if (!c) throw new HttpError(404, 'No such chat');
  for (const [, r] of active) if (r.chatId === id) r.cancel();
  clearTimeout(timers.get(id));
  timers.delete(id);
  chats.delete(id);
  try { fs.unlinkSync(chatFile(id)); } catch { /* already gone */ }
  send(res, 200, { ok: true });
});

// ---------- runs: history, resume, edit ----------
const CONTINUE_RE = /^\s*(please\s+)?(continue|resume|go on|carry on|keep going|proceed|finish( it| up| the rest)?|pick up where)\b/i;
const runOrder = (chat) => Object.keys(chat.runs || {}).sort((a, b) => ((chat.runs[a][0] || {}).ts || 0) - ((chat.runs[b][0] || {}).ts || 0));

// State of the chat's latest run if it did not finish: plan, per-task status and outputs.
function priorState(chat) {
  // Newest unfinished run, skipping failed "continue" attempts that never got back to the real work.
  let evs = null;
  for (const rid of runOrder(chat).reverse()) {
    const e = chat.runs[rid];
    const fin = e.find((x) => x.type === 'run_end');
    if (fin && fin.status === 'done') return null;
    const st = e.find((x) => x.type === 'run_start');
    const pl = e.find((x) => x.type === 'plan');
    if (st && CONTINUE_RE.test(st.text || '') && String(st.text).length <= 80 && !(pl && /^Resuming/.test(pl.summary || ''))) continue;
    evs = e; break;
  }
  if (!evs) return null;
  const end = evs.find((e) => e.type === 'run_end');
  const plan = [...evs].reverse().find((e) => e.type === 'plan');
  if (!plan || !Array.isArray(plan.tasks) || !plan.tasks.length) return null;
  const status = {}, out = {}, log = {};
  for (const e of evs) {
    if (e.type === 'task_status') status[e.taskId] = e.status;
    if (e.type === 'task_output') out[e.taskId] = e.text;
    if (e.type === 'task_log') log[e.taskId] = (log[e.taskId] || '') + e.text;
  }
  const start = evs.find((e) => e.type === 'run_start');
  return {
    status: end ? end.status : 'interrupted', summary: plan.summary || '', request: plan.request || (start && start.text) || '',
    tasks: plan.tasks.map((t) => ({ ...t, status: status[t.id] === 'done' ? 'done' : status[t.id] || 'queued', output: status[t.id] === 'done' ? out[t.id] || log[t.id] || '' : '' })),
  };
}

function beginRun(chat, { text, folder, files }, followUp = false) {
  const prior = priorState(chat);
  const resume = !!(prior && text.length <= 80 && CONTINUE_RE.test(text));
  // Normally the last message is the request just pushed; a follow-up run's request was saved earlier, so keep the
  // last message (the previous run's answer) in its history.
  const history = (followUp ? chat.messages.slice(-8) : chat.messages.slice(-9, -1)).map((m) => ({ role: m.role, text: m.text }));
  const run = startRun({ chatId: chat.id, text, folder: folder || chat.folder || null, files, history, prior, resume, emit: onEvent });
  let resolve;
  const done = new Promise((r) => { resolve = r; });
  active.set(run.runId, { cancel: run.cancel, steer: run.steer, chatId: chat.id, done, resolve, queued: [] });
  return run.runId;
}

function parseMessage(body) {
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (!text) throw new HttpError(400, 'text is required');
  if (text.length > 100000) throw new HttpError(400, 'text too long');
  let folder = null;
  if (body.folder != null && body.folder !== '') {
    if (typeof body.folder !== 'string' || !path.isAbsolute(body.folder) || !fs.existsSync(body.folder) || !fs.statSync(body.folder).isDirectory()) throw new HttpError(400, 'folder must be an existing absolute directory');
    folder = body.folder;
  }
  const files = Array.isArray(body.files) ? body.files.filter((f) => typeof f === 'string' && f).slice(0, 50) : [];
  return { text, folder, files };
}

route('POST', /^\/api\/chats\/([\w-]+)\/messages$/, async (req, res, [id]) => {
  const chat = getChat(id);
  if (!chat) throw new HttpError(404, 'No such chat');
  const m = parseMessage(await readJson(req));
  const now = Date.now();
  // A message sent while a run is working joins that run: pending tasks get it, reviews and the final check hold the
  // work to it. Too late for the run (its final answer is being written): it starts a follow-up run when the run ends.
  for (const [runId, r] of active) {
    if (r.chatId !== id) continue;
    const joined = r.steer(m.text, m.files);
    if (!joined) r.queued.push(m);
    chat.messages.push({ role: 'user', text: m.text, files: m.files, ts: now, runId, note: joined ? 'joined' : 'queued' });
    chat.updatedAt = now;
    flush(chat);
    return send(res, 200, { runId, joined, queued: !joined, folder: chat.folder || null });
  }
  if (!chat.messages.length) chat.title = m.text.replace(/\s+/g, ' ').slice(0, 60);
  if (m.folder) chat.folder = m.folder; // the chat's project folder sticks for later messages
  chat.messages.push({ role: 'user', text: m.text, files: m.files, ts: now });
  chat.updatedAt = now;
  flush(chat);
  send(res, 200, { runId: beginRun(chat, m), folder: chat.folder || null });
});

// Edit a sent message: stop the chat's active run, drop that message and everything after it, run again.
route('POST', /^\/api\/chats\/([\w-]+)\/edit$/, async (req, res, [id]) => {
  const chat = getChat(id);
  if (!chat) throw new HttpError(404, 'No such chat');
  const body = await readJson(req);
  const m = parseMessage(body);
  const index = Number(body.index);
  if (!Number.isInteger(index) || index < 0 || index >= chat.messages.length || chat.messages[index].role !== 'user') throw new HttpError(400, 'index must point at a user message');
  const waits = [];
  for (const [, r] of active) if (r.chatId === id) { r.cancel(); waits.push(r.done); }
  await Promise.race([Promise.all(waits), new Promise((r) => setTimeout(r, 15000))]);
  for (const [, r] of active) if (r.chatId === id) throw new HttpError(409, 'The running task did not stop in time; try again');
  const cut = chat.messages[index].ts;
  for (const rid of Object.keys(chat.runs)) if (((chat.runs[rid][0] || {}).ts || 0) >= cut) { dropped.add(rid); delete chat.runs[rid]; }
  const old = chat.messages[index];
  chat.messages = chat.messages.slice(0, index);
  if (!chat.messages.length) chat.title = m.text.replace(/\s+/g, ' ').slice(0, 60);
  if (m.folder) chat.folder = m.folder;
  const now = Date.now();
  chat.messages.push({ role: 'user', text: m.text, files: body.files ? m.files : old.files || [], ts: now });
  chat.updatedAt = now;
  flush(chat);
  send(res, 200, { runId: beginRun(chat, { ...m, files: body.files ? m.files : old.files || [] }) });
});

// Set or clear a chat's project folder.
route('PATCH', /^\/api\/chats\/([\w-]+)$/, async (req, res, [id]) => {
  const chat = getChat(id);
  if (!chat) throw new HttpError(404, 'No such chat');
  const body = await readJson(req);
  if (body.folder === null || body.folder === '') delete chat.folder;
  else if (typeof body.folder === 'string' && path.isAbsolute(body.folder) && fs.existsSync(body.folder) && fs.statSync(body.folder).isDirectory()) chat.folder = body.folder;
  else throw new HttpError(400, 'folder must be an existing absolute directory or null');
  flush(chat);
  send(res, 200, { folder: chat.folder || null });
});

route('POST', /^\/api\/runs\/([\w-]+)\/cancel$/, async (req, res, [runId]) => {
  const r = active.get(runId);
  if (!r) throw new HttpError(404, 'No such active run');
  r.cancel();
  send(res, 200, { ok: true });
});

route('POST', /^\/api\/pick-folder$/, async (req, res) => send(res, 200, { path: await pickFolder() }));

route('POST', /^\/api\/upload$/, async (req, res, _m, url) => {
  const name = sanitizeName(url.searchParams.get('name'));
  const body = await readBody(req, UPLOAD_LIMIT);
  const file = path.join(UPLOADS, crypto.randomBytes(6).toString('hex') + '-' + name);
  fs.writeFileSync(file, body);
  send(res, 200, { path: file });
});

route('GET', /^\/api\/uploads\/([\w.\- ]+)$/, async (req, res, [name]) => {
  const file = path.join(UPLOADS, path.basename(decodeURIComponent(name)));
  const type = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.bmp': 'image/bmp' }[path.extname(file).toLowerCase()];
  if (!type || !fs.existsSync(file)) throw new HttpError(404, 'Not found');
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
  fs.createReadStream(file).pipe(res);
});

route('GET', /^\/api\/events$/, async (req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive' });
  res.write('retry: 2000\n: connected\n\n');
  clients.add(res);
  req.on('close', () => clients.delete(res));
});

function serveStatic(req, res, pathname) {
  let rel;
  try { rel = decodeURIComponent(pathname); } catch { throw new HttpError(400, 'Bad path'); }
  if (rel.includes('\0')) throw new HttpError(400, 'Bad path');
  if (rel === '/') rel = '/index.html';
  const file = path.resolve(PUBLIC, '.' + rel);
  if (file !== PUBLIC && !file.startsWith(PUBLIC + path.sep)) throw new HttpError(403, 'Forbidden');
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, { error: 'Not found' });
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache',
      'X-Frame-Options': 'DENY', 'Content-Security-Policy': "frame-ancestors 'none'", 'X-Content-Type-Options': 'nosniff' });
    fs.createReadStream(file).pipe(res);
  });
}

// ---------- server ----------
const server = http.createServer(async (req, res) => {
  try {
    const host = String(req.headers.host || '').toLowerCase();
    const okHosts = [`127.0.0.1:${PORT}`, `localhost:${PORT}`];
    if (!okHosts.includes(host)) throw new HttpError(403, 'Bad Host header');
    if (req.method !== 'GET' && req.headers.origin !== undefined && req.headers.origin !== 'http://' + host) throw new HttpError(403, 'Bad Origin');
    const url = new URL(req.url, 'http://' + host);
    if (url.pathname.startsWith('/api/')) {
      for (const r of routes) {
        const m = r.method === req.method && r.re.exec(url.pathname);
        if (m) return await r.fn(req, res, m.slice(1), url);
      }
      throw new HttpError(404, 'No such route');
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Method not allowed');
    serveStatic(req, res, url.pathname);
  } catch (e) {
    if (!(e instanceof HttpError)) console.error('request failed:', e);
    if (res.headersSent) return res.end();
    send(res, e.status || 500, { error: e.status ? e.message : 'Internal error' });
  }
});

for (const f of fs.readdirSync(CHATS)) {
  if (!f.endsWith('.json')) continue;
  const c = getChat(f.slice(0, -5));
  if (!c) continue;
  let changed = false;
  for (const [rid, evs] of Object.entries(c.runs || {})) {
    if (!evs.some((e) => e.type === 'run_end')) { evs.push({ type: 'run_end', status: 'interrupted', chatId: c.id, runId: rid, ts: Date.now() }); changed = true; }
  }
  if (changed) flush(c);
}

process.on('uncaughtException', (e) => console.error('uncaught:', e));
process.on('unhandledRejection', (e) => console.error('unhandled rejection:', e));
server.listen(PORT, '127.0.0.1', () => (P.providersInfo().catch(() => {}), console.log(`AI Hub listening on http://127.0.0.1:${PORT}${process.env.AIHUB_FAKE === '1' ? ' (fake providers)' : ''}`)));
