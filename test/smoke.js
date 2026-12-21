'use strict';
// One runnable check: node test/smoke.js  (starts the server with fake providers on a random port).
const assert = require('assert');
const http = require('http');
const net = require('net');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const freePort = () => new Promise((res) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function req(port, method, p, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? null : JSON.stringify(body);
    const r = http.request({ host: '127.0.0.1', port, method, path: p, headers: { ...(data ? { 'Content-Type': 'application/json' } : {}), ...headers } }, (res) => {
      let s = '';
      res.on('data', (c) => { s += c; });
      res.on('end', () => { let j = null; try { j = JSON.parse(s); } catch { /* not json */ } resolve({ status: res.statusCode, json: j, text: s }); });
    });
    r.on('error', reject);
    if (data) r.write(data);
    r.end();
  });
}

(async () => {
  const port = await freePort();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aihub-smoke-'));
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(port), AIHUB_FAKE: '1', AIHUB_DATA: dataDir }, stdio: ['ignore', 'pipe', 'inherit'] });
  const cleanup = () => { srv.kill(); fs.rmSync(dataDir, { recursive: true, force: true }); };
  try {
    for (let i = 0; i < 50; i++) { try { await req(port, 'GET', '/api/providers'); break; } catch { await sleep(100); } }

    // providers shape
    const pr = await req(port, 'GET', '/api/providers');
    assert.strictEqual(pr.status, 200);
    assert.deepStrictEqual(pr.json.map((p) => p.id), ['claude', 'codex', 'gemini', 'copilot', 'grok', 'kimi', 'vibe', 'kiro']);

    // setup: first run is not done; picking AIs and connectors is saved and unknown ids are refused
    const su = await req(port, 'GET', '/api/setup');
    assert.strictEqual(su.json.done, false);
    assert.deepStrictEqual(su.json.catalog.map((c) => c.id).slice(0, 4), ['claude', 'codex', 'gemini', 'copilot'], 'built-in four first');
    assert.ok(su.json.catalog.some((c) => c.id === 'grok' && c.extra && c.fullControl === false && c.risk), 'extra AIs start without full control');
    // full control: extra AIs only; own AIs and connectors: add, refuse built-in ids, remove
    assert.strictEqual((await req(port, 'POST', '/api/setup/control', { id: 'claude', on: true })).status, 400);
    assert.strictEqual((await req(port, 'POST', '/api/setup/control', { id: 'grok', on: true })).json.catalog.find((c) => c.id === 'grok').fullControl, true);
    await req(port, 'POST', '/api/setup/control', { id: 'grok', on: false });
    assert.strictEqual((await req(port, 'POST', '/api/setup/custom', { kind: 'ai', entry: { id: 'claude', name: 'x', run: 'x -p {prompt}' } })).status, 400, 'built-in id refused');
    const own = await req(port, 'POST', '/api/setup/custom', { kind: 'ai', entry: { id: 'myai', name: 'My AI', run: 'myai -p {prompt}' } });
    assert.ok(own.json.catalog.some((c) => c.id === 'myai' && c.custom && c.extra), 'own AI added');
    assert.ok((await req(port, 'GET', '/api/providers')).json.some((p) => p.id === 'myai'), 'own AI is a provider');
    const ownC = await req(port, 'POST', '/api/setup/custom', { kind: 'connector', entry: { id: 'notion', name: 'Notion', url: 'https://example.com/mcp' } });
    assert.ok(ownC.json.connectors.some((c) => c.id === 'notion' && c.custom), 'own connector added');
    assert.strictEqual((await req(port, 'POST', '/api/setup/custom', { kind: 'connector', entry: { id: 'bad', name: 'Bad', url: 'http://x' } })).status, 400, 'https only');
    await req(port, 'DELETE', '/api/setup/custom/ai/myai'); await req(port, 'DELETE', '/api/setup/custom/connector/notion');
    assert.ok(!(await req(port, 'GET', '/api/setup')).json.catalog.some((c) => c.id === 'myai'), 'own AI removed');
    assert.ok(su.json.connectors.some((c) => c.id === 'canva' && c.url.startsWith('https://')), 'connectors come from catalog.json');
    const picked = await req(port, 'POST', '/api/setup', { chosen: ['claude', 'codex', 'gemini', 'nope'], connectors: ['canva', 'nope'], done: true });
    assert.deepStrictEqual(picked.json.chosen, ['claude', 'codex', 'gemini']);
    assert.deepStrictEqual(picked.json.chosenConnectors, ['canva']);
    assert.strictEqual(picked.json.connectorHost, 'claude', 'connectors go through the first chosen MCP-capable AI');
    assert.strictEqual((await req(port, 'GET', '/api/providers')).json.find((p) => p.id === 'copilot').enabled, false);
    for (const p of pr.json) {
      assert.ok(typeof p.name === 'string' && typeof p.installed === 'boolean' && typeof p.ready === 'boolean' && 'version' in p, 'provider fields');
      assert.ok(p.usage && 'fiveHour' in p.usage && 'week' in p.usage && 'note' in p.usage, 'usage fields');
    }

    // SSE
    const events = [];
    let buf = '';
    http.get({ host: '127.0.0.1', port, path: '/api/events' }, (res) => {
      res.setEncoding('utf8');
      res.on('data', (c) => {
        buf += c;
        const parts = buf.split('\n\n');
        buf = parts.pop();
        for (const p of parts) { const l = p.split('\n').find((x) => x.startsWith('data: ')); if (l) events.push(JSON.parse(l.slice(6))); }
      });
    });
    await sleep(200);

    // create chat + post message
    const created = await req(port, 'POST', '/api/chats', {});
    assert.strictEqual(created.status, 200);
    const chatId = created.json.id;
    assert.ok(chatId);
    const posted = await req(port, 'POST', `/api/chats/${chatId}/messages`, { text: 'hello challenge me' });
    assert.strictEqual(posted.status, 200);
    const runId = posted.json.runId;
    assert.ok(runId);

    for (let i = 0; i < 200 && !events.some((e) => e.runId === runId && e.type === 'usage'); i++) await sleep(50);
    const mine = events.filter((e) => e.runId === runId);
    assert.ok(mine.every((e) => e.chatId === chatId && typeof e.ts === 'number'), 'events carry chatId/runId/ts');

    // order: plan -> task running -> review status -> review -> done -> final -> run_end
    const at = (pred, from = 0) => { const i = mine.findIndex((e, k) => k >= from && pred(e)); assert.ok(i >= 0, 'missing event ' + pred); return i; };
    let i = at((e) => e.type === 'run_start');
    i = at((e) => e.type === 'plan' && e.tasks.length === 2 && e.tasks[1].dependsOn[0] === 't1', i);
    i = at((e) => e.type === 'task_status' && e.status === 'running', i);
    i = at((e) => e.type === 'task_status' && e.status === 'review', i);
    i = at((e) => e.type === 'review', i);
    i = at((e) => e.type === 'task_status' && e.status === 'done', i);
    i = at((e) => e.type === 'final' && e.text === 'FAKE FINAL ANSWER', i);
    i = at((e) => e.type === 'run_end' && e.status === 'done', i);
    at((e) => e.type === 'usage' && Array.isArray(e.providers), i);
    at((e) => e.type === 'review' && e.verdict === 'challenge');
    at((e) => e.type === 'task_status' && e.status === 'revising');
    at((e) => e.type === 'link' && e.kind === 'final' && e.to === 'user');
    // t2 depends on t1: t2 must not start before t1 is done
    const t1Done = at((e) => e.type === 'task_status' && e.taskId === 't1' && e.status === 'done');
    const t2Run = at((e) => e.type === 'task_status' && e.taskId === 't2' && e.status === 'running');
    assert.ok(t1Done < t2Run, 'dependency order');

    // persisted chat
    const file = path.join(dataDir, 'chats', chatId + '.json');
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.strictEqual(saved.id, chatId);
    assert.strictEqual(saved.title, 'hello challenge me');
    assert.deepStrictEqual(saved.messages.map((m) => m.role), ['user', 'assistant']);
    assert.strictEqual(saved.messages[1].runId, runId);
    assert.ok(saved.runs[runId].some((e) => e.type === 'run_end'));
    const api = await req(port, 'GET', `/api/chats/${chatId}`);
    assert.strictEqual(api.json.messages.length, 2);
    const list = await req(port, 'GET', '/api/chats');
    assert.strictEqual(list.json[0].id, chatId);

    // a message sent mid-run joins the run (no 409) and reaches the final check
    const slow = await req(port, 'POST', `/api/chats/${chatId}/messages`, { text: 'second run' });
    const run2 = slow.json.runId;
    for (let k = 0; k < 100 && !events.some((e) => e.runId === run2 && e.type === 'task_status' && e.status === 'running'); k++) await sleep(20);
    const joined = await req(port, 'POST', `/api/chats/${chatId}/messages`, { text: 'also do X' });
    assert.strictEqual(joined.status, 200);
    assert.ok(joined.json.joined && joined.json.runId === run2, 'mid-run message joins the active run');
    for (let k = 0; k < 200 && !events.some((e) => e.runId === run2 && e.type === 'run_end'); k++) await sleep(50);
    assert.ok(events.some((e) => e.runId === run2 && e.type === 'user_note' && e.text === 'also do X'), 'user_note event');
    assert.ok(events.some((e) => e.runId === run2 && e.type === 'final' && /\[notes: 1\]/.test(e.text)), 'final check saw the note');
    assert.ok(events.some((e) => e.runId === run2 && e.type === 'task_activity'), 'activity lines');

    // security
    assert.strictEqual((await req(port, 'GET', '/api/providers', undefined, { Host: 'evil.example' })).status, 403);
    assert.strictEqual((await req(port, 'POST', '/api/chats', {}, { Origin: 'http://evil.example' })).status, 403);
    assert.strictEqual((await req(port, 'POST', '/api/chats', {}, { Origin: `http://127.0.0.1:${port}` })).status, 200);
    assert.notStrictEqual((await req(port, 'GET', '/..%5c..%5cserver.js')).status, 200);

    console.log('smoke OK: ' + mine.map((e) => e.type + (e.status ? ':' + e.status : '')).join(' '));
    cleanup();
    process.exit(0);
  } catch (e) {
    console.error('smoke FAILED:', e);
    cleanup();
    process.exit(1);
  }
})();
