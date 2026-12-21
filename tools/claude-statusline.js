'use strict';
// Optional Claude Code statusline helper. Claude pipes a JSON status object on stdin; we save its
// `rate_limits` to <hub>/data/claude-usage.json (read by AI Hub's usage tab) and print a short status line.
// Opt in from your own Claude settings: "statusLine": {"type":"command","command":"node <hub>\\tools\\claude-statusline.js"}
const fs = require('fs');
const path = require('path');

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => { raw += c; });
process.stdin.on('end', () => {
  let j = {};
  try { j = JSON.parse(raw); } catch { /* print what we can */ }
  const rl = j.rate_limits;
  if (rl && typeof rl === 'object') {
    try {
      const dir = path.join(__dirname, '..', 'data');
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, 'claude-usage.json');
      fs.writeFileSync(file + '.tmp', JSON.stringify({ ts: Date.now(), rate_limits: rl }));
      fs.renameSync(file + '.tmp', file);
    } catch { /* never break the statusline */ }
  }
  const model = (j.model && (j.model.display_name || j.model.id)) || 'Claude';
  const five = rl && rl.five_hour && rl.five_hour.used_percentage;
  process.stdout.write(typeof five === 'number' ? `${model} | 5h ${Math.round(five)}%` : String(model));
});
