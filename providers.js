'use strict';
// Provider adapters: claude, codex (ChatGPT), gemini (Antigravity `agy`).
// Common interface: {id, name, detect(), run({prompt,cwd,model,effort,signal,onText,readOnly,schema,role}), usage()}
// Anything marked UNVERIFIED could not be tested (codex / agy are not installed on the dev machine).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFile } = require('child_process');

const DATA = process.env.AIHUB_DATA || path.join(__dirname, 'data');
const FAKE = process.env.AIHUB_FAKE === '1';
const IS_WIN = process.platform === 'win32';
// No total time limit on agent runs: long tasks may take hours. A run is only killed when it goes silent (no output
// at all) for IDLE_MS, which catches a hung CLI. Override in minutes with AIHUB_IDLE_MINUTES.
const IDLE_MS = (Number(process.env.AIHUB_IDLE_MINUTES) || 60) * 60 * 1000;
// specialist-council plugin (MOAA). Override with AIHUB_COUNCIL_DIR; missing dir = Claude runs without it.
const COUNCIL_DIR = process.env.AIHUB_COUNCIL_DIR || path.join(os.homedir(), 'OneDrive', 'Desktop', 'Claude', 'MOAA', 'plugins', 'specialist-council');

// Editable strengths text used by the planner.
const STRENGTHS = {
  claude: 'planning, architecture, careful multi-file edits, long reasoning, QA and review',
  codex: 'implementation and refactoring, running tests and terminal work, image generation (put $imagegen in the prompt)',
  gemini: 'huge-context reading of docs/repos, web-grounded research, multimodal and image (Nano Banana) work',
  copilot: 'quick code edits and explanations inside a repository, GitHub-aware work (free plan: about 50 requests a month, so small tasks only)',
};

// Cost tiers. ChatGPT and Gemini quotas are the scarce ones (user, 2026-12-16), so their tiers stop at mid-size
// models: gpt-reserve is OpenAI's "fast and affordable agentic coding model" and Gemini 4 Hydrogen its fast
// executor (Neon is the mid model, Carbon the strongest). Claude keeps its full range; top = one task per run.
const TIERS = {
  claude: { top: 'fable', assess: 'opus', execute: 'sonnet', scout: 'haiku' },
  codex: { top: 'gpt-6.2-sol', assess: 'gpt-6.2-sol', execute: 'gpt-reserve', scout: 'gpt-6-luna' },
  gemini: { top: 'gemini-4-neon-medium', assess: 'gemini-4-neon-low', execute: 'gemini-4-hydrogen-medium', scout: 'gemini-4-hydrogen-low' },
};
// Highest effort the planner may give each provider.
const MAX_EFFORT = { claude: 'high', codex: 'medium', gemini: 'medium', copilot: 'medium' };
const MODELS = {
  claude: { models: ['opus', 'sonnet', 'haiku', 'fable'], efforts: ['low', 'medium', 'high', 'xhigh', 'max'], def: ['sonnet', 'medium'] },
  // gpt-6.2-astra stays callable but no tier uses it (it drains the ChatGPT quota fastest)
  codex: { models: ['gpt-6.2-astra', 'gpt-6.2-sol', 'gpt-reserve', 'gpt-6.1-terra', 'gpt-6-luna'], efforts: ['low', 'medium', 'high', 'xhigh'], def: ['gpt-reserve', 'low'] },
  // agy model slugs (from `agy models`) carry their own effort level, so no separate effort flag is sent.
  gemini: { models: ['gemini-4-hydrogen-low', 'gemini-4-hydrogen-medium', 'gemini-4-hydrogen-high', 'gemini-4-neon-low', 'gemini-4-neon-medium', 'gemini-4-neon-high', 'gemini-4-carbon-low', 'gemini-4-carbon-medium'], efforts: ['low', 'medium', 'high'], def: ['gemini-4-hydrogen-medium', 'low'] },
};

// Who leads (plans, reviews every task, final check) when several are connected: first match wins.
const LEAD_ORDER = ['claude', 'codex', 'gemini', 'copilot'];
const pickLead = (avail) => LEAD_ORDER.find((id) => avail.includes(id)) || avail[0];
// Providers whose subscription quota runs out fast: the planner only gives them work their strength needs.
const SCARCE = new Set(['codex', 'gemini', 'copilot']);
const tier = (id, name) => (TIERS[id] && TIERS[id][name]) || '';

// Valid model/effort for a provider; anything else falls back to defaults (never passes odd strings to a CLI).
function normalize(id, model, effort) {
  const m = MODELS[id];
  if (!m) return { model: '', effort: '' };
  const okModel = m.models.includes(model);
  return {
    model: okModel ? model : m.def[0],
    effort: m.efforts.includes(effort) ? effort : m.def[1],
  };
}

// ---------- process helpers ----------
const binCache = new Map();
// Installers (winget, the vendors' PowerShell scripts) add folders to PATH that this running process cannot see
// yet, so a CLI installed from the Setup screen would stay "not installed" until a restart. Look there too.
if (IS_WIN) {
  const extra = [
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links'),
    process.env.APPDATA && path.join(process.env.APPDATA, 'npm'),
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'agy', 'bin'),
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'GitHubCopilotCLI'),
    path.join(os.homedir(), '.local', 'bin'),
  ].filter(Boolean);
  process.env.PATH = [process.env.PATH || '', ...extra].join(path.delimiter);
}
async function resolveBin(name) {
  if (binCache.has(name)) return binCache.get(name);
  const found = await new Promise((resolve) => {
    execFile(IS_WIN ? 'where.exe' : 'which', [name], { windowsHide: true }, (err, out) => {
      if (err) return resolve(null);
      // VS Code's copilot-shim sits earlier in PATH than the real Copilot CLI and is not the CLI: skip it
      const lines = String(out).split(/\r?\n/).map((s) => s.trim()).filter((l) => l && !/copilot-shim/i.test(l));
      if (!IS_WIN) return resolve(lines[0] || null);
      // extensionless npm shims are not spawnable on Windows
      resolve(lines.find((l) => /\.exe$/i.test(l)) || lines.find((l) => /\.(cmd|bat)$/i.test(l)) || null);
    });
  });
  const hit = found || bundledBin(name);
  if (hit) binCache.set(name, hit); // only cache hits so a later install is picked up
  return hit;
}

// Desktop apps ship their own CLI: the Codex app keeps codex.exe in %LOCALAPPDATA%\OpenAI\Codex\bin\<hash>\.
// Use the newest one when the CLI is not on PATH (it shares the app's ChatGPT sign-in in ~/.codex).
function bundledBin(name) {
  if (!IS_WIN || !process.env.LOCALAPPDATA) return null;
  // agy's installer puts it in %LOCALAPPDATA%\agy\bin; the server's PATH may predate the install.
  if (name === 'agy') { const f = path.join(process.env.LOCALAPPDATA, 'agy', 'bin', 'agy.exe'); return fs.existsSync(f) ? f : null; }
  if (name !== 'codex') return null;
  const root = path.join(process.env.LOCALAPPDATA, 'OpenAI', 'Codex', 'bin');
  try {
    return fs.readdirSync(root)
      .map((d) => path.join(root, d, 'codex.exe'))
      .filter((f) => fs.existsSync(f))
      .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0] || null;
  } catch { return null; }
}

// Build {file,args} without a shell. .exe/posix: direct. npm .cmd shim: run its target .js with node.
// Unparseable .cmd: cmd.exe with strictly quoted args (throws on metacharacters).
function buildCommand(bin, args) {
  if (!IS_WIN || /\.exe$/i.test(bin)) return { file: bin, args };
  try {
    const m = /"%dp0%\\([^"]+?\.[cm]?js)"/i.exec(fs.readFileSync(bin, 'utf8'));
    if (m) return { file: process.execPath, args: [path.join(path.dirname(bin), m[1]), ...args] };
  } catch { /* fall through */ }
  const q = (a) => {
    if (/[%^!\r\n]/.test(a)) throw new Error('argument not safe for cmd.exe shim');
    return '"' + a.replace(/"/g, '""') + '"';
  };
  return { file: process.env.ComSpec || 'cmd.exe', args: ['/d', '/s', '/c', '"' + [bin, ...args].map(q).join(' ') + '"'], verbatim: true };
}

function killTree(child) {
  if (!child.pid) return;
  if (IS_WIN) execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {});
  else { try { child.kill('SIGKILL'); } catch { /* gone */ } }
}

// Run a CLI to completion. Streams stdout lines to onLine. Kills the process tree on abort, on silence longer than
// idleMs, or (short helper calls only) after timeoutMs in total.
function runCli({ bin, args, cwd, input, signal, onLine, timeoutMs = 0, idleMs = IDLE_MS }) {
  return new Promise((resolve) => {
    let cmd;
    try { cmd = buildCommand(bin, args); } catch (e) { return resolve({ code: -1, out: '', err: e.message }); }
    if (signal && signal.aborted) return resolve({ code: -1, out: '', err: 'cancelled', aborted: true });
    let child;
    try {
      child = spawn(cmd.file, cmd.args, {
        cwd, shell: false, windowsHide: true, windowsVerbatimArguments: !!cmd.verbatim, stdio: ['pipe', 'pipe', 'pipe'],
        // in the desktop app process.execPath is AI Hub.exe: this makes it run an npm shim's script as plain Node
        env: process.versions.electron && cmd.file === process.execPath ? { ...process.env, ELECTRON_RUN_AS_NODE: '1' } : process.env,
      });
    } catch (e) { return resolve({ code: -1, out: '', err: e.message }); }
    let out = '', err = '', buf = '', aborted = false, timedOut = false, finished = false;
    const onAbort = () => { aborted = true; killTree(child); };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    const kill = () => { timedOut = true; killTree(child); };
    const timer = timeoutMs ? setTimeout(kill, timeoutMs) : null;
    let idle = setTimeout(kill, idleMs);
    const alive = () => { clearTimeout(idle); idle = setTimeout(kill, idleMs); };
    const finish = (code) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      clearTimeout(idle);
      if (signal) signal.removeEventListener('abort', onAbort);
      if (buf && onLine) onLine(buf.replace(/\r$/, ''));
      resolve({ code, out, err, aborted, timedOut });
    };
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (s) => {
      alive();
      if (out.length < 16e6) out += s;
      if (!onLine) return;
      buf += s;
      const lines = buf.split('\n');
      buf = lines.pop();
      for (const l of lines) onLine(l.replace(/\r$/, ''));
    });
    child.stderr.on('data', (s) => { alive(); err = (err + s).slice(-20000); });
    child.stdin.on('error', () => {});
    child.on('error', (e) => { err += e.message; finish(-1); });
    child.on('close', (code) => finish(code));
    if (input != null) child.stdin.write(input);
    child.stdin.end();
  });
}

const parseJson = (s) => { try { return JSON.parse(s); } catch { return null; } };

// ---------- activity: short, plain-English lines of what an agent is doing ("Editing cart.js") ----------
// Built from the tool events each CLI already streams, so the live view costs no extra AI calls.
const shortPath = (p) => String(p || '').split(/[\\/]/).filter(Boolean).slice(-2).join('/') || '';
function shortCmd(c) {
  let s = Array.isArray(c) ? c.join(' ') : String(c || '');
  // Codex wraps commands as `"...powershell.exe" -Command '...'`: show only the inner command
  s = s.replace(/^"?[^"]*?\b(powershell|pwsh|bash|sh|cmd)(\.exe)?"?\s+(-NoProfile\s+)?(-Command|-lc|-c|\/c)\s+/i, '').replace(/^['"]|['"]$/g, '');
  s = s.replace(/\s+/g, ' ').trim();
  return s.length > 70 ? s.slice(0, 67) + '…' : s;
}
const host = (u) => { try { return new URL(u).hostname; } catch { return String(u || '').slice(0, 40); } };
function describeTool(name, inp) {
  inp = inp && typeof inp === 'object' ? inp : {};
  const n = String(name || '').toLowerCase();
  const file = shortPath(inp.file_path || inp.path || inp.Path || inp.notebook_path || inp.AbsolutePath || inp.TargetFile || inp.filePath);
  const cmd = inp.command || inp.CommandLine || inp.cmd;
  if (/^(task|agent)$|invoke_subagent|spawn_agent/.test(n)) return 'Started a helper: ' + String(inp.description || inp.subagent_type || inp.prompt || '').slice(0, 60);
  if (/todo/.test(n)) return 'Updating its checklist';
  if (/websearch|search_web|web_search/.test(n)) return 'Searching the web: ' + String(inp.query || inp.Query || '').slice(0, 60);
  if (/webfetch|read_url|fetch_url/.test(n)) return 'Reading web page ' + host(inp.url || inp.Url);
  if (/generate_image|imagegen/.test(n)) return 'Generating an image';
  if (/^(bash|powershell|shell|run_command|exec)/.test(n) || cmd) return (/test|pytest|jest|vitest|mocha|assert/i.test(String(cmd)) ? 'Running tests: ' : 'Running ') + shortCmd(cmd);
  if (/grep|glob|search|find|list_dir|^ls$/.test(n)) return 'Searching ' + String(inp.pattern || inp.Query || inp.query || file || '').slice(0, 50);
  if (/write|create/.test(n)) return 'Writing ' + file;
  if (/edit|replace|patch/.test(n)) return 'Editing ' + file;
  if (/read|view|open/.test(n)) return 'Reading ' + file;
  return 'Using ' + name;
}
// First sentence of an agent's message, as a running commentary ("I found the bug in total()").
const firstSentence = (t) => { const s = String(t || '').replace(/[#*`>_]/g, '').replace(/\s+/g, ' ').trim(); const m = /^.{12,140}?[.!?](\s|$)/.exec(s); return (m ? m[0] : s.slice(0, 120)).trim(); };
function claudeActivity(o) {
  if (!o || o.type !== 'assistant' || !o.message || !Array.isArray(o.message.content)) return [];
  const helper = o.parent_tool_use_id ? 'Helper: ' : '';
  return o.message.content.map((c) => c && c.type === 'tool_use' ? helper + describeTool(c.name, c.input)
    : c && c.type === 'text' && c.text && !helper ? '💬 ' + firstSentence(c.text) : null).filter(Boolean);
}
function codexActivity(o) {
  const it = o && o.item;
  if (!it || typeof it !== 'object') return [];
  if (o.type === 'item.started') {
    if (it.type === 'command_execution') return [describeTool('shell', { command: it.command })];
    if (it.type === 'file_change') return [(Array.isArray(it.changes) ? it.changes : []).map((c) => (c.kind === 'add' ? 'Writing ' : c.kind === 'delete' ? 'Deleting ' : 'Editing ') + shortPath(c.path)).join(', ') || 'Editing files'];
    if (it.type === 'web_search') return ['Searching the web: ' + String(it.query || '').slice(0, 60)];
    if (it.type === 'mcp_tool_call') return ['Using ' + (it.tool || it.server || 'a tool')];
    if (it.type === 'todo_list') return ['Updating its checklist'];
    if (/agent|collab/.test(it.type)) return ['Started a helper'];
  }
  if (o.type === 'item.completed') {
    if (it.type === 'command_execution' && it.exit_code) return [`Command failed (exit ${it.exit_code})`];
    if (it.type === 'agent_message' && it.text) return ['💬 ' + firstSentence(it.text)];
  }
  return [];
}
function agyActivity(o) {
  const s = o && o.event === 'step_update' ? o.step_update : null;
  if (!s || s.step_type !== 'tool') return [];
  if (s.state === 'ACTIVE') return [describeTool(s.tool_name, s.tool_info && s.tool_info.parameters)];
  if (s.state === 'ERROR') return [`Step failed: ${s.tool_name}`];
  return [];
}

const tail = (s, n = 400) => String(s || '').trim().slice(-n);

async function cliVersion(bin) {
  const r = await runCli({ bin, args: ['--version'], timeoutMs: 15000 });
  const m = /\d+\.\d+\.\d+\S*/.exec(r.out + ' ' + r.err);
  return r.code === 0 || m ? (m ? m[0] : tail(r.out, 60)) : null;
}

function mkWin(pct, resetsEpochSec) {
  if (typeof pct !== 'number' || !isFinite(pct)) return null;
  const resetsAt = typeof resetsEpochSec === 'number' && isFinite(resetsEpochSec) ? new Date(resetsEpochSec * 1000).toISOString() : null;
  // window already rolled over -> the stored percentage is stale
  if (resetsAt && Date.parse(resetsAt) < Date.now()) return null;
  return { usedPct: Math.round(pct * 10) / 10, resetsAt };
}

// ---------- Claude ----------
const claude = {
  id: 'claude',
  name: 'Claude',
  async detect() {
    const bin = await resolveBin('claude');
    if (!bin) return { installed: false, version: null, ready: false };
    // An expired login makes `claude -p` hang (with plugins loaded) instead of failing, so check it up front.
    const [version, auth] = await Promise.all([cliVersion(bin), runCli({ bin, args: ['auth', 'status'], timeoutMs: 20000 })]);
    const ready = /"loggedIn"\s*:\s*true/.test(auth.out || '');
    return { installed: true, version, ready, message: ready ? undefined : 'Run `claude auth login`' };
  },
  async run({ prompt, cwd, model, effort, signal, onText, onActivity, readOnly, schema }) {
    const bin = await resolveBin('claude');
    if (!bin) return { ok: false, text: '', error: 'claude is not installed' };
    const n = normalize('claude', model, effort);
    const args = ['-p', '--output-format', schema ? 'json' : 'stream-json'];
    if (!schema) args.push('--verbose');
    args.push('--model', n.model, '--effort', n.effort);
    // never a bypass flag. Workers: auto mode, the same as the Claude app, so they can run syntax checks and
    // tests; Claude Code's safety classifier still blocks risky actions. Read-only roles: default mode (headless
    // denies anything needing approval) with write tools removed. Not plan mode: that saves plan files into the
    // user's own ~/.claude/plans.
    args.push('--permission-mode', readOnly ? 'default' : 'auto', '--no-session-persistence');
    if (readOnly) args.push('--disallowedTools', 'Edit', 'Write', 'NotebookEdit', 'ExitPlanMode');
    // Workers, checkers and reviewers may open web pages to verify facts and links (read-only tools).
    // Connectors the user signed in to (Canva, Lovable...): workers may use their tools; reviewers only read.
    const cons = connectorsFor('claude');
    args.push('--allowedTools', 'WebFetch', 'WebSearch', ...(readOnly ? [] : cons.map((c) => 'mcp__' + c.id)));
    // User decisions 2026-12-04: run Claude lean (all installed plugins/hooks added ~280s per call), then add
    // specialist-council back. So: skip user settings (where plugins/hooks are enabled) and MCP servers, and
    // load only the council plugin and AI Hub's connectors. --safe-mode would also block --plugin-dir and
    // --mcp-config, so it is the fallback only.
    if (fs.existsSync(COUNCIL_DIR) || cons.length) {
      args.push('--setting-sources', 'project,local', '--strict-mcp-config');
      if (fs.existsSync(COUNCIL_DIR)) args.push('--plugin-dir', COUNCIL_DIR);
      if (cons.length) args.push('--mcp-config', mcpFile('claude', cons));
    } else args.push('--safe-mode');
    if (schema) args.push('--json-schema', JSON.stringify(schema));

    let streamed = '', result = null;
    const onLine = schema ? null : (line) => {
      const o = parseJson(line);
      if (!o) return;
      if (onActivity) for (const a of claudeActivity(o)) onActivity(a);
      if (o.type === 'assistant' && !o.parent_tool_use_id && o.message && Array.isArray(o.message.content)) {
        for (const c of o.message.content) {
          if (c && c.type === 'text' && c.text) { streamed += (streamed ? '\n' : '') + c.text; if (onText) onText(c.text); }
        }
      } else if (o.type === 'result') result = o;
      else if (o.type === 'rate_limit_event') saveClaudeUsage(o.rate_limit_info);
    };
    const r = await runCli({ bin, args, cwd, input: prompt, signal, onLine });
    if (r.aborted) return { ok: false, text: streamed, error: 'cancelled' };
    if (r.timedOut) return { ok: false, text: streamed, error: `stopped: no output for ${IDLE_MS / 60000} minutes (looked hung)` };
    if (schema) { // --output-format json: one object (or an array of events with --verbose)
      const j = parseJson(r.out.trim());
      result = Array.isArray(j) ? j.find((x) => x && x.type === 'result') : j;
    }
    if (!result) return { ok: false, text: streamed, error: tail(r.err) || tail(r.out) || `claude exited with code ${r.code}` };
    // structured output: `structured_output` field if present, otherwise the `result` text is parsed by the caller
    const structured = result.structured_output != null ? result.structured_output : undefined;
    const text = structured !== undefined ? JSON.stringify(structured) : typeof result.result === 'string' && result.result.trim() ? result.result : streamed; // result is '' when the last turn was a tool call
    if (result.is_error) return { ok: false, text, error: text || 'claude reported an error' };
    return { ok: true, text, structured };
  },
  async usage() {
    const none = { fiveHour: null, week: null, note: 'Reading Claude usage…' };
    let j = null;
    try { j = JSON.parse(await fs.promises.readFile(CLAUDE_USAGE, 'utf8')); } catch { /* none yet */ }
    // Stale or missing: one tiny Haiku call in the background reports the limits (costs almost nothing).
    if (!j || Date.now() - (j.ts || 0) > USAGE_PROBE_MS) probeClaudeUsage();
    if (!j) return none;
    const rl = j.rate_limits || {};
    const w = (o) => (o ? mkWin(Number(o.used_percentage ?? o.used_percent), Number(o.resets_at)) : null);
    return { fiveHour: w(rl.five_hour), week: w(rl.seven_day), note: 'from Claude Code' };
  },
};

// Claude Code's stream-json reports the subscription limits in a `rate_limit_event` on every call.
const CLAUDE_USAGE = path.join(DATA, 'claude-usage.json');
const USAGE_PROBE_MS = 30 * 60 * 1000;
function saveClaudeUsage(info) {
  const u = info && info.unifiedWindows;
  if (!u) return;
  const win = (x) => (x ? { used_percentage: Number(x.utilization) * 100, resets_at: Number(x.resetsAt) } : undefined);
  try {
    fs.mkdirSync(DATA, { recursive: true });
    fs.writeFileSync(CLAUDE_USAGE + '.tmp', JSON.stringify({ ts: Date.now(), rate_limits: { five_hour: win(u.five_hour), seven_day: win(u.seven_day) } }));
    fs.renameSync(CLAUDE_USAGE + '.tmp', CLAUDE_USAGE);
  } catch { /* usage is best effort */ }
}
let probing = false, lastProbe = 0;
function probeClaudeUsage() {
  if (FAKE || probing || Date.now() - lastProbe < 5 * 60 * 1000) return;
  probing = true; lastProbe = Date.now();
  const cwd = path.join(DATA, 'scratch');
  try { fs.mkdirSync(cwd, { recursive: true }); } catch { /* run anyway */ }
  BASE_ADAPTERS.find((p) => p.id === 'claude').run({ prompt: 'Reply with: ok', cwd, model: 'haiku', effort: 'low', readOnly: true, role: 'probe' })
    .catch(() => {}).finally(() => { probing = false; });
}

// ---------- Codex ----------
function codexText(o) {
  if (o && o.item && o.item.type === 'agent_message' && typeof o.item.text === 'string') return o.item.text;
  if (o && o.msg && typeof o.msg.message === 'string' && (!o.msg.type || o.msg.type === 'agent_message')) return o.msg.message;
  return null;
}
function codexError(o) {
  if (!o) return null;
  if (o.type === 'error' && typeof o.message === 'string') return o.message;
  if (o.type === 'turn.failed' && o.error && o.error.message) return o.error.message;
  if (o.msg && o.msg.type === 'error' && o.msg.message) return o.msg.message;
  return null;
}
function findKey(o, key, depth = 0) {
  if (!o || typeof o !== 'object' || depth > 8) return undefined;
  if (key in o) return o[key];
  for (const v of Object.values(o)) { const r = findKey(v, key, depth + 1); if (r !== undefined) return r; }
  return undefined;
}
// UNVERIFIED key names: used_percent, resets_at (epoch s) | resets_in_seconds
function codexWin(w, baseMs) {
  if (!w || typeof w !== 'object') return null;
  const pct = Number(w.used_percent ?? w.used_percentage);
  let at = Number(w.resets_at);
  if (!isFinite(at) && isFinite(Number(w.resets_in_seconds))) at = baseMs / 1000 + Number(w.resets_in_seconds);
  return mkWin(pct, at);
}
async function readTail(file, bytes) {
  const fh = await fs.promises.open(file, 'r');
  try {
    const { size } = await fh.stat();
    const len = Math.min(size, bytes);
    const b = Buffer.alloc(len);
    await fh.read(b, 0, len, size - len);
    return b.toString('utf8');
  } finally { await fh.close(); }
}

const codex = {
  id: 'codex',
  name: 'ChatGPT',
  async detect() {
    const bin = await resolveBin('codex');
    if (!bin) return { installed: false, version: null, ready: false };
    const [version, login] = await Promise.all([cliVersion(bin), runCli({ bin, args: ['login', 'status'], timeoutMs: 20000 })]);
    return { installed: true, version, ready: login.code === 0, message: login.code === 0 ? undefined : 'Run `codex login`' };
  },
  async run({ prompt, cwd, model, effort, signal, onText, onActivity, readOnly, images = [] }) {
    const bin = await resolveBin('codex');
    if (!bin) return { ok: false, text: '', error: 'codex is not installed' };
    const n = normalize('codex', model, effort);
    // UNVERIFIED: trailing `-` reads the prompt from stdin.
    const args = ['exec', '--json', '-C', cwd, '-m', n.model, '-s', readOnly ? 'read-only' : 'workspace-write',
      '--skip-git-repo-check', '-c', `model_reasoning_effort=${n.effort}`];
    for (const c of connectorsFor('codex')) args.push('-c', `mcp_servers.${c.id}.url=${JSON.stringify(c.url)}`); // this run only
    // pasted/attached images go to Codex as real image inputs, not just paths
    for (const img of images) if (typeof img === 'string' && fs.existsSync(img)) args.push('-i', img);
    args.push('-');
    let last = '', errMsg = '';
    const onLine = (line) => {
      const o = parseJson(line);
      if (!o) return;
      if (onActivity) for (const a of codexActivity(o)) onActivity(a);
      const t = codexText(o);
      if (t) { last = t; if (onText) onText(t); }
      errMsg = codexError(o) || errMsg;
    };
    const r = await runCli({ bin, args, cwd, input: prompt, signal, onLine });
    if (r.aborted) return { ok: false, text: last, error: 'cancelled' };
    if (r.timedOut) return { ok: false, text: last, error: `stopped: no output for ${IDLE_MS / 60000} minutes (looked hung)` };
    if (r.code === 0 && last) return { ok: true, text: last };
    return { ok: false, text: last, error: errMsg || tail(r.err) || `codex exited with code ${r.code}` };
  },
  async usage() {
    const note = 'from last Codex session';
    try {
      const root = path.join(os.homedir(), '.codex', 'sessions');
      const files = (await fs.promises.readdir(root, { recursive: true }))
        .filter((f) => /rollout-.*\.jsonl$/.test(f))
        .sort((a, b) => path.basename(b).localeCompare(path.basename(a)));
      for (const f of files.slice(0, 3)) {
        const file = path.join(root, f);
        const lines = (await readTail(file, 1 << 20)).split('\n');
        for (let i = lines.length - 1; i >= 0; i--) {
          if (!lines[i].includes('rate_limits')) continue;
          const o = parseJson(lines[i]);
          const rl = o && findKey(o, 'rate_limits');
          if (!rl) continue;
          const base = Date.parse(o.timestamp) || (await fs.promises.stat(file)).mtimeMs;
          return { fiveHour: codexWin(rl.primary, base), week: codexWin(rl.secondary, base), note };
        }
      }
      return { fiveHour: null, week: null, note: 'No rate-limit data in recent Codex sessions' };
    } catch { return { fiveHour: null, week: null, note: 'No Codex session data found' }; }
  },
};

// ---------- Gemini via Antigravity CLI `agy` (UNVERIFIED event shape) ----------
let agyAuthFailed = false;
const AUTH_RE = /authentication required|not authenticated|not logged in|please (sign|log) ?in|login required/i;
function agyText(o) {
  // agy 1.5.x (verified): {"event":"step_update","step_update":{step_type,text_delta}} / {"event":"result","result":{status,response}}
  if (o && typeof o.event === 'string' && o[o.event] && typeof o[o.event] === 'object') o = { type: o.event, ...o[o.event] };
  if (o && o.type === 'result' && o.status && o.status !== 'SUCCESS' && typeof o.response !== 'string') return null;
  if (!o || typeof o !== 'object' || o.type === 'user' || o.role === 'user' || o.type === 'system') return null;
  // Documented agy stream-json: step_update {step_type:'agent_response', text_delta}, then result {status, response}.
  if (o.type === 'result' && typeof o.response === 'string') return { final: o.response };
  if (o.type === 'step_update') return o.step_type === 'agent_response' && typeof o.text_delta === 'string' && o.text_delta ? { chunk: o.text_delta, delta: true } : null;
  if (o.type === 'init') return null;
  if (o.type === 'result' && typeof o.result === 'string') return { final: o.result };
  const delta = typeof o.type === 'string' && /delta/i.test(o.type);
  let c = o.message && o.message.content !== undefined ? o.message.content : o.content;
  if (typeof c === 'string') return { chunk: c, delta };
  if (Array.isArray(c)) {
    c = c.filter((x) => x && x.type === 'text' && x.text).map((x) => x.text).join('\n');
    return c ? { chunk: c, delta } : null;
  }
  if (typeof o.text === 'string') return { chunk: o.text, delta };
  if (o.delta && typeof o.delta.text === 'string') return { chunk: o.delta.text, delta: true };
  return null;
}

const gemini = {
  id: 'gemini',
  name: 'Gemini',
  async detect() {
    const bin = await resolveBin('agy');
    if (!bin) return { installed: false, version: null, ready: false };
    const ready = !agyAuthFailed; // auth is unknown until a run
    return { installed: true, version: await cliVersion(bin), ready, message: ready ? undefined : 'Run `agy` once to sign in' };
  },
  async run({ prompt, cwd, model, effort, signal, onText, onActivity, readOnly }) {
    const bin = await resolveBin('agy');
    if (!bin) return { ok: false, text: '', error: 'agy (Antigravity CLI) is not installed' };
    // Prompt is passed as an argument (agy stdin support unknown). buildCommand never uses a shell for this
    // unless the shim cannot be parsed, in which case unsafe prompts throw instead of being executed.
    // ponytail: Windows command lines cap at ~32k chars, so long prompts are truncated (upgrade: stdin/file if agy supports it).
    // Headless agy soft-denies shell (run_command needs approval). Steer it to its built-in tools (verified to work).
    const guide = 'Tool rules: for web research use search_web and read_url_content; for files use view_file, write_to_file and replace_file_content; for images use generate_image. Do not run shell commands: they are denied in this mode.\n\n';
    let p = guide + (prompt.length > 28000 ? prompt.slice(0, 28000) + '\n[prompt truncated]' : prompt);
    if (p.startsWith('-')) p = 'Task: ' + p; // never let the prompt parse as a flag
    // accept-edits: may edit files in cwd, other tools need approval (soft-denied headless). Never skip permissions.
    const args = ['-p', p, '--output-format', 'stream-json', `--mode=${readOnly ? 'plan' : 'accept-edits'}`];
    args.push(`--model=${normalize('gemini', model, effort).model}`); // the slug carries the effort level
    let acc = '', final = null;
    const onLine = (line) => {
      const o = parseJson(line);
      if (!o) return;
      if (onActivity) for (const a of agyActivity(o)) onActivity(a);
      const t = agyText(o);
      if (!t) return;
      if (t.final !== undefined) final = t.final;
      else { acc += (t.delta || !acc ? '' : '\n') + t.chunk; if (onText) onText(t.chunk); }
    };
    const r = await runCli({ bin, args, cwd, signal, onLine });
    if (r.aborted) return { ok: false, text: acc, error: 'cancelled' };
    if (r.timedOut) return { ok: false, text: acc, error: `stopped: no output for ${IDLE_MS / 60000} minutes (looked hung)` };
    const text = final != null ? final : acc || (r.code === 0 && !/^\s*\{/.test(r.out) ? r.out.trim() : '');
    if (!text || r.code !== 0) {
      if (AUTH_RE.test(r.out + r.err)) { agyAuthFailed = true; return { ok: false, text: '', error: 'Run `agy` once to sign in' }; }
      if (!text) return { ok: false, text: '', error: tail(r.err) || `agy exited with code ${r.code}` };
    }
    agyAuthFailed = false;
    return { ok: true, text };
  },
  // `agy usage` prints TSV rows: "Gemini Models\tFive Hour Limit Remaining\t100%\t<ISO reset>" (verified on 1.5.24).
  async usage() {
    const none = { fiveHour: null, week: null, note: 'Usage unavailable (agy usage failed)' };
    const bin = await resolveBin('agy');
    if (!bin) return { ...none, note: 'agy not installed' };
    const r = await runCli({ bin, args: ['usage'], timeoutMs: 30000 });
    const row = (label) => {
      const m = String(r.out || '').match(new RegExp(`^Gemini Models\\t${label} Limit Remaining\\t(\\d+(?:\\.\\d+)?)%\\t(\\S+)`, 'm'));
      return m ? { usedPct: Math.max(0, 100 - Number(m[1])), resetsAt: m[2] } : null;
    };
    const fiveHour = row('Five Hour'), week = row('Weekly');
    return fiveHour || week ? { fiveHour, week, note: 'Gemini models quota (agy usage)' } : none;
  },
};

// ---------- GitHub Copilot CLI ----------
// Flags from docs.github.com (copilot-cli programmatic reference), not yet run on this machine: UNVERIFIED.
// -s prints only the answer; --no-ask-user never waits for input. Writes are allowed for workers only, the shell
// is always denied (headless cannot ask), so no "allow everything" flag is ever passed.

// No status command. Signed in = a token env var (documented), a logged-in user in ~/.copilot/config.json, or
// a Windows credential named ...copilot-cli (`copilot login` stores the token there; seen 2026-12-17).
function copilotSignedIn() {
  if (process.env.COPILOT_GITHUB_TOKEN || process.env.GH_TOKEN || process.env.GITHUB_TOKEN) return Promise.resolve(true);
  try { if (/logged_?in_?users?"\s*:\s*\[\s*\{|last_?logged_?in_?user"\s*:\s*\{/i.test(fs.readFileSync(path.join(os.homedir(), '.copilot', 'config.json'), 'utf8'))) return Promise.resolve(true); } catch {}
  if (!IS_WIN) return Promise.resolve(false);
  return new Promise((r) => execFile('cmdkey', ['/list'], { windowsHide: true }, (err, out) => r(!err && /copilot-cli/i.test(String(out)))));
}
const copilot = {
  id: 'copilot',
  name: 'Copilot',
  async detect() {
    const bin = await resolveBin('copilot');
    if (!bin) return { installed: false, version: null, ready: false };
    const ready = await copilotSignedIn();
    return { installed: true, version: await cliVersion(bin), ready, message: ready ? undefined : 'Not signed in: press Sign in' };
  },
  async run({ prompt, cwd, signal, onText, readOnly }) {
    const bin = await resolveBin('copilot');
    if (!bin) return { ok: false, text: '', error: 'copilot is not installed' };
    let p = prompt.length > 28000 ? prompt.slice(0, 28000) + '\n[prompt truncated]' : prompt; // Windows command-line cap
    if (p.startsWith('-')) p = 'Task: ' + p;
    const args = ['-p', p, '-s', '--no-ask-user', '--deny-tool=shell'];
    if (!readOnly) args.push('--allow-tool=write');
    const cons = connectorsFor('copilot');
    if (cons.length) {
      args.push('--additional-mcp-config', '@' + mcpFile('copilot', cons));
      if (!readOnly) for (const c of cons) args.push(`--allow-tool=${c.id}`);
    }
    let acc = '';
    const r = await runCli({ bin, args, cwd, signal, onLine: (l) => { acc += (acc ? '\n' : '') + l; if (onText) onText(l + '\n'); } });
    if (r.aborted) return { ok: false, text: acc, error: 'cancelled' };
    if (r.timedOut) return { ok: false, text: acc, error: `stopped: no output for ${IDLE_MS / 60000} minutes (looked hung)` };
    if (AUTH_RE.test(r.out + r.err)) return { ok: false, text: '', error: 'Copilot is not signed in: open Setup and press Sign in' };

    const text = acc.trim() || r.out.trim();
    return text && r.code === 0 ? { ok: true, text } : { ok: false, text, error: tail(r.err) || `copilot exited with code ${r.code}` };
  },
  async usage() { return copilotUsage(); },
};
// Copilot quota comes from GitHub's own endpoint (the one VS Code uses; undocumented, so it may change), read with
// the GitHub CLI's login (`gh`). Cached 5 minutes. Monthly premium requests are shown in the "Week" slot as "Month".
let cuCache = { t: 0, v: null };
async function copilotUsage() {
  if (cuCache.v && Date.now() - cuCache.t < 300000) return cuCache.v;
  const none = (note) => ({ fiveHour: null, week: null, note });
  const gh = await resolveBin('gh');
  if (!gh) return none('Install the GitHub CLI (winget install GitHub.cli) and run `gh auth login` to see Copilot usage');
  const r = await runCli({ bin: gh, args: ['api', '/copilot_internal/user'], timeoutMs: 20000 });
  const j = parseJson(r.out.trim());
  let v;
  if (!j) v = none('Copilot usage unavailable: run `gh auth login`');
  else if (j.access_type_sku === 'no_access' || j.cli_enabled === false) v = none('Copilot is not enabled on this GitHub account: turn on Copilot Free at github.com/settings/copilot');
  else {
    const q = (j.quota_snapshots || {}).premium_interactions;
    const resetsAt = j.quota_reset_date_utc || j.quota_reset_date || null;
    v = !q || q.unlimited ? none('Copilot ' + (j.copilot_plan || '') + ': no premium-request limit reported')
      : { fiveHour: null, week: { usedPct: Math.round(Math.max(0, 100 - Number(q.percent_remaining))), resetsAt, label: 'Month' },
          note: `Premium requests: ${q.remaining} of ${q.entitlement} left this month (from GitHub)` };
  }
  cuCache = { t: Date.now(), v };
  return v;
}

// ---------- Setup catalog ----------
// catalog.json lists every AI and connector the Setup screen offers (forks add entries there; see CONTRIBUTING.md).
// Commands run in a visible PowerShell window so the user sees the official installer and sign-in, accepts any
// terms there themselves, and nothing is typed for them. Only AIs that sign in with an account, run unattended
// and edit files without an "approve everything" flag are listed.
const CAT = JSON.parse(fs.readFileSync(path.join(__dirname, 'catalog.json'), 'utf8'));
const BUILTIN = new Set(['claude', 'codex', 'gemini', 'copilot']);
// The user's own AIs and connectors (Setup > Add your own) live in the data folder, never in the repo.
const CUSTOM_FILE = path.join(DATA, 'custom.json');
function readCustom() {
  try { const c = JSON.parse(fs.readFileSync(CUSTOM_FILE, 'utf8')); return { ais: Array.isArray(c.ais) ? c.ais : [], connectors: Array.isArray(c.connectors) ? c.connectors : [] }; }
  catch { return { ais: [], connectors: [] }; }
}
function writeCustom(v) { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(CUSTOM_FILE, JSON.stringify(v, null, 2)); infoCache.t = 0; }
const ID_RE = /^[a-z0-9]{2,20}$/;
const validAi = (a) => a && ID_RE.test(a.id) && a.name && (BUILTIN.has(a.id) || (typeof a.run === 'string' && a.run.trim()));
const validCon = (c) => c && ID_RE.test(c.id) && c.name && /^https:\/\/\S+$/.test(c.url || '');
const merged = (base, own, ok) => { const seen = new Set(); return [...base, ...own.map((x) => ({ ...x, custom: true }))].filter((x) => ok(x) && !seen.has(x.id) && seen.add(x.id)); };
const catalogAis = () => merged(CAT.ais, readCustom().ais, validAi).map((a) => ({ ...a, supported: true }));
// Connectors: the vendors' official remote MCP servers (OAuth in the browser). ids become tool-name prefixes.
const catalogConnectors = () => merged(CAT.connectors || [], readCustom().connectors, validCon);
// Each AI keeps its own connector sign-ins, so connectors go through ONE AI only (one sign-in per connector):
// the first of these the user chose and installed. Gemini (agy) has no per-run MCP option.
const MCP_HOSTS = ['claude', 'codex', 'copilot'];
// Connectors this AI should load on its runs (empty unless it is the connector host).
function connectorsFor(id) {
  const s = readSetup();
  if (!s || s.connectorHost !== id || !Array.isArray(s.connectors)) return [];
  return catalogConnectors().filter((c) => s.connectors.includes(c.id));
}
// Per-run MCP config file (AI Hub's data folder; the user's own Claude/Copilot settings are never touched).
function mcpFile(host, list) {
  const servers = {};
  for (const c of list) servers[c.id] = host === 'copilot' ? { type: 'http', url: c.url, tools: ['*'] } : { type: 'http', url: c.url };
  const f = path.join(DATA, `mcp-${host}.json`);
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(f, JSON.stringify({ mcpServers: servers }, null, 2));
  return f;
}

// Which AIs the user picked in Setup (DATA/setup.json). No file = Setup not done yet.
const SETUP_FILE = path.join(DATA, 'setup.json');
function readSetup() { try { return JSON.parse(fs.readFileSync(SETUP_FILE, 'utf8')); } catch { return null; } }
function writeSetup(v) { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(SETUP_FILE, JSON.stringify(v, null, 2)); infoCache.t = 0; }
// Before Setup is done every installed AI counts as chosen (keeps older installs working).
const isChosen = (id) => { const s = readSetup(); return !s || !Array.isArray(s.chosen) || s.chosen.includes(id); };

// Opens a PowerShell window running one fixed catalog command (never user text).
function openTerminal(title, command, hint) {
  if (!IS_WIN) return false;
  const q = (t) => String(t).replace(/'/g, "''");
  const banner = `Write-Host 'AI Hub: ${q(title)}' -ForegroundColor Cyan;${hint ? ` Write-Host '${q(hint)}' -ForegroundColor Yellow;` : ''} `;
  spawn('cmd.exe', ['/c', 'start', 'AI Hub setup', 'powershell', '-NoExit', '-ExecutionPolicy', 'Bypass', '-Command', banner + command],
    { detached: true, stdio: 'ignore', windowsHide: false }).unref();
  return true;
}

// ---------- Extra AIs (catalog.json entries with "run", and the user's own) ----------
// "Full control" is off by default: the AI answers from an empty temporary folder and never sees the project.
// The user can switch it on per AI in Setup after a risk warning; only then does it work in the project folder
// and get its "fullArgs" (for some CLIs that is an approve-everything flag: the warning says so).
const fullControl = (id) => { const s = readSetup(); return !!(s && s.fullControl && s.fullControl[id] === true); };
const splitArgs = (str) => { const out = []; String(str || '').replace(/"([^"]*)"|(\S+)/g, (m, a, b) => { out.push(a !== undefined ? a : b); return m; }); return out; };
function cliAdapter(e) {
  const [binName, ...tpl] = splitArgs(e.run);
  return {
    id: e.id, name: e.name, extra: true,
    async detect() {
      const bin = await resolveBin(binName);
      if (!bin) return { installed: false, version: null, ready: false };
      // no common sign-in check exists for these CLIs: a failed run reports it
      return { installed: true, version: null, ready: true, message: fullControl(e.id) ? 'Full control' : 'Advisor: no file access' };
    },
    async run({ prompt, cwd, signal, onText, readOnly }) {
      const bin = await resolveBin(binName);
      if (!bin) return { ok: false, text: '', error: `${binName} is not installed` };
      const inProject = fullControl(e.id) && !readOnly; // reviewers never edit, even with full control
      let p = prompt.length > 28000 ? prompt.slice(0, 28000) + '\n[prompt truncated]' : prompt;
      if (!inProject) p = 'You are an advisor. You cannot see or change the project files, so do not try to read, edit or run anything. Answer in text only.\n\n' + p;
      const viaArg = tpl.some((t) => t.includes('{prompt}'));
      // ponytail: a cmd.exe shim cannot take newlines in an argument, so the prompt is flattened there; stdin would keep it whole
      const argP = /\.exe$/i.test(bin) || !IS_WIN ? p : p.replace(/[\r\n]+/g, ' ').replace(/[%^!]/g, '');
      const args = tpl.map((t) => t.split('{prompt}').join(argP));
      if (inProject && e.fullArgs) args.push(...splitArgs(e.fullArgs));
      const dir = inProject ? cwd : fs.mkdtempSync(path.join(os.tmpdir(), `aihub-${e.id}-`));
      let acc = '';
      const r = await runCli({ bin, args, cwd: dir, input: viaArg ? undefined : p, signal, onLine: (l) => { acc += (acc ? '\n' : '') + l; if (onText) onText(l + '\n'); } });
      if (!inProject) fs.rm(dir, { recursive: true, force: true }, () => {});
      if (r.aborted) return { ok: false, text: acc, error: 'cancelled' };
      if (r.timedOut) return { ok: false, text: acc, error: `stopped: no output for ${IDLE_MS / 60000} minutes (looked hung)` };
      if (AUTH_RE.test(r.out + r.err)) return { ok: false, text: '', error: `${e.name} is not signed in: open Setup and press Sign in` };
      const text = acc.trim() || r.out.trim();
      return text && r.code === 0 ? { ok: true, text } : { ok: false, text, error: tail(r.err) || `${binName} exited with code ${r.code}` };
    },
    async usage() { return { fiveHour: null, week: null, note: `${e.name} does not report usage to other apps` }; },
  };
}

// ---------- Fake adapters (AIHUB_FAKE=1) ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function fake(id, name) {
  const reset = () => new Date(Date.now() + 3600e3).toISOString();
  return {
    id, name,
    detect: async () => ({ installed: true, version: 'fake', ready: true }),
    usage: async () => ({ fiveHour: { usedPct: 25, resetsAt: reset() }, week: { usedPct: 10, resetsAt: reset() }, note: 'fake' }),
    async run({ prompt, signal, onText, onActivity, role, cwd }) {
      // AIHUB_FAKE_DELAY (ms) slows fake calls so the UI's progress can be watched; abort ends the wait early.
      const ms = Number(process.env.AIHUB_FAKE_DELAY) || 15;
      const steps = ['Reading cart.js', 'Editing cart.js', 'Running tests: node test.js'];
      for (let i = 0; i < 3 && !(signal && signal.aborted); i++) {
        if (onActivity && role !== 'plan') onActivity(role === 'review' ? 'Reading the work' : steps[i]);
        await Promise.race([sleep(ms / 3), new Promise((r) => signal && signal.addEventListener('abort', r, { once: true }))]);
      }
      if (signal && signal.aborted) return { ok: false, text: '', error: 'cancelled' };
      // fake workers touch a file so file-change tracking can be tested
      if (role === 'task' && cwd) try { fs.writeFileSync(path.join(cwd, 'fake-' + id + '.txt'), String(Date.now())); } catch { /* ignore */ }
      let text;
      if (role === 'plan') {
        const plan = { summary: 'Fake plan', tasks: [
          { id: 't1', title: 'Draft', provider: 'claude', model: 'sonnet', effort: 'low', prompt: 'Do part one', dependsOn: [] },
          { id: 't2', title: 'Build', provider: 'codex', model: 'gpt-6.2-sol', effort: 'low', prompt: 'Do part two', dependsOn: ['t1'] },
        ] };
        return { ok: true, text: JSON.stringify(plan), structured: plan };
      }
      if (role === 'review') text = /challenge/i.test(prompt) && /fake output/.test(prompt) ? 'VERDICT: CHALLENGE\nPlease tighten it.' : 'VERDICT: AGREE\nLooks good.';
      // "please fix" in the request makes the first final check ask t1 for a fix, so the fix round can be tested
      else if (role === 'final') text = /please fix/i.test(prompt) && !/workers made them/.test(prompt) ? 'FAKE FINAL ANSWER\nFIXES:\n- t1: tidy fake-output' : 'FAKE FINAL ANSWER' + (/workers made them/.test(prompt) ? ' (fixes verified)' : '') + '\nFIXES: NONE';
      else text = /^REVISE/.test(prompt) ? 'fake revised output' : 'fake output for ' + id;
      // so tests can see that mid-run messages reach the prompts
      const notes = (/Messages the user sent while the team was working[^\n]*\n((?:\d+\. .*\n?)+)/.exec(prompt) || [])[1];
      if (notes) text = text.replace(/(\n|$)/, ` [notes: ${notes.trim().split('\n').length}]$1`);
      if (onText) onText(text);
      return { ok: true, text };
    },
  };
}

// AIHUB_FAKE_ONLY=codex,gemini limits fake mode to some providers, to test runs without Claude.
const FAKE_ONLY = (process.env.AIHUB_FAKE_ONLY || '').split(',').filter(Boolean);
const BASE_ADAPTERS = FAKE ? [fake('claude', 'Claude'), fake('codex', 'ChatGPT'), fake('gemini', 'Gemini'), fake('copilot', 'Copilot')].filter((a) => !FAKE_ONLY.length || FAKE_ONLY.includes(a.id)) : [claude, codex, gemini, copilot];
const extraCache = new Map();
// Built-in four plus every extra AI in the catalog; the planner sees an extra AI's strengths and whether it is an advisor.
function getProviders() {
  const extras = catalogAis().filter((a) => !BUILTIN.has(a.id)).map((e) => {
    STRENGTHS[e.id] = (e.strengths || 'general questions and a second opinion') + (fullControl(e.id) ? '' : ' (ADVISOR ONLY: answers in text, cannot see or edit project files; give it questions, not edits)');
    SCARCE.add(e.id);
    const key = JSON.stringify(e);
    if (!extraCache.has(key)) extraCache.set(key, FAKE ? fake(e.id, e.name) : cliAdapter(e));
    return extraCache.get(key);
  });
  return FAKE && FAKE_ONLY.length ? BASE_ADAPTERS : [...BASE_ADAPTERS, ...extras];
}

// Shape of GET /api/providers. Detection is cached briefly (CLI spawns are slow).
let infoCache = { t: 0, v: null };
let infoJob = null;
// Old status is returned at once and refreshed in the background, so a click never waits for CLI checks;
// force waits for a fresh check (one at a time).
async function providersInfo(force) {
  // choices (picked, full control) are read fresh: only the slow CLI checks are cached
  const live = (v) => v.map((x) => ({ ...x, enabled: isChosen(x.id), fullControl: fullControl(x.id) }));
  if (!force && infoCache.v) { if (Date.now() - infoCache.t > 15000 && !infoJob) providersInfo(true).catch(() => {}); return live(infoCache.v); }
  if (infoJob) return live(await infoJob);
  infoJob = detectAll().finally(() => { infoJob = null; });
  return live(await infoJob);
}
async function detectAll() {
  const v = await Promise.all(getProviders().map(async (p) => {
    const [d, u] = await Promise.all([
      p.detect().catch(() => ({ installed: false, version: null, ready: false })),
      p.usage().catch(() => ({ fiveHour: null, week: null, note: '' })),
    ]);
    return { id: p.id, name: p.name, extra: !!p.extra, fullControl: fullControl(p.id), installed: !!d.installed, version: d.version || null, ready: !!d.ready, enabled: isChosen(p.id), usage: u, message: d.message };
  }));
  infoCache = { t: Date.now(), v };
  return v;
}

module.exports = { resolveBin, catalogAis, catalogConnectors, readCustom, writeCustom, validAi, validCon, BUILTIN, MCP_HOSTS, connectorsFor, mcpFile, readSetup, writeSetup, openTerminal, STRENGTHS, MODELS, TIERS, MAX_EFFORT, LEAD_ORDER, pickLead, SCARCE, tier, normalize, getProviders, providersInfo, COUNCIL_DIR, describeTool, codexActivity, agyActivity, claudeActivity };
