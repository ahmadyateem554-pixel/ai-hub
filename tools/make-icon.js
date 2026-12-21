'use strict';
// Draws build/icon.png (512x512): the AI Hub logo (orchestrator sun with three linked planets). No dependencies.
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const N = 512, px = Buffer.alloc(N * N * 4);
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const s = N / 32; // the sidebar logo is drawn on a 32x32 grid
const shapes = [
  ...[[6, 8], [26, 8], [16, 27]].map(([x, y]) => ({ seg: [16, 16, x, y], w: 1.4, c: hex('#aab4d6') })),
  { cx: 16, cy: 16, r: 5.2, c: hex('#d97757') }, { cx: 6, cy: 8, r: 3.3, c: hex('#7c8cff') },
  { cx: 26, cy: 8, r: 3.3, c: hex('#10a37f') }, { cx: 16, cy: 27, r: 3, c: hex('#ffd166') },
];
const segDist = (x, y, [ax, ay, bx, by]) => {
  const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
};
for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
  const u = (x + 0.5) / s, v = (y + 0.5) / s, i = (y * N + x) * 4;
  // rounded dark tile
  const q = Math.max(Math.abs(u - 16) - 9.5, 0) ** 2 + Math.max(Math.abs(v - 16) - 9.5, 0) ** 2;
  const tile = Math.min(1, Math.max(0, (6.5 - Math.sqrt(q)) * s));
  let c = [14, 17, 30], a = tile;
  for (const sh of shapes) {
    const d = sh.seg ? segDist(u, v, sh.seg) - sh.w / 2 : Math.hypot(u - sh.cx, v - sh.cy) - sh.r;
    const k = Math.min(1, Math.max(0, 0.5 - d * s)) * (sh.seg ? 0.7 : 1);
    c = c.map((ch, j) => ch * (1 - k) + sh.c[j] * k);
  }
  px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; px[i + 3] = Math.round(a * 255);
}
const crc = (b) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return ~c >>> 0; };
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
const raw = Buffer.alloc(N * (N * 4 + 1));
for (let y = 0; y < N; y++) px.copy(raw, y * (N * 4 + 1) + 1, y * N * 4, (y + 1) * N * 4);
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(N, 0); ihdr.writeUInt32BE(N, 4); ihdr[8] = 8; ihdr[9] = 6;
const out = path.join(__dirname, '..', 'build', 'icon.png');
fs.writeFileSync(out, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
console.log('wrote', out);
