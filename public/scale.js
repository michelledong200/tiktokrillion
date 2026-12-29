/* The Chronically Online tower: five floors of a neon high-rise, drawn at low resolution.
   Used by the results screen and by the share card. */
(function () {
  'use strict';
  const W = 104, H = 250, BASE = 18, TOP = 34, SPAN = H - BASE - TOP; // the lift runs over SPAN pixels
  const h = (n) => { let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b); x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); return ((x ^ (x >>> 16)) >>> 0) / 4294967296; };
  const yOf = (pct) => H - BASE - (pct / 100) * SPAN;
  // o: {pct, lit: zone index to light up to, cells: rider pixels, t: seconds}
  function draw(g, o) {
    const Z = window.TikRules.SCALE, R = (x, y, w, q, f) => { g.fillStyle = f; g.fillRect(Math.round(x), Math.round(y), w, q); }, t = o.t || 0;
    const sky = ['#0b0c22', '#11143a', '#1b1e4d', '#33306a', '#6b4878']; for (let y = 0; y < H; y += 2) { const k = (y / H) * 4, i = Math.min(3, Math.floor(k)); R(0, y, W, 2, (k - i) * 2 > ((y / 2) % 2) + 0.5 ? sky[i + 1] : sky[i]); }
    for (let n = 0; n < 34; n++) R(h(n + 3) * W, h(n + 60) * H * 0.62, 1, 1, Math.sin(t * 2 + n) > -0.4 ? '#e6e2f5' : '#6a6c9c');
    for (let n = 0; n < 9; n++) { const w = 9 + h(n + 5) * 7, q = 16 + h(n + 15) * 34; R(n * 13 - 4, H - BASE - q, w, q, '#191a38'); for (let y = 5; y < q - 3; y += 6) for (let x = 2; x < w - 3; x += 4) if (h(n * 99 + y * 7 + x) > 0.6) R(n * 13 - 4 + x, H - BASE - q + y, 2, 2, '#4d4a78'); }
    const X = 20, B = 64, S = 24, sx = X + (B - S) / 2, roof = yOf(100) - 10; // tower, lift shaft
    R(X - 2, roof, B + 4, H - BASE - roof, '#0d0f24'); R(X, roof + 2, B, H - BASE - roof - 2, '#1c2342');
    Z.forEach((z, i) => { const a = yOf(i + 1 < Z.length ? Z[i + 1].at : 100) - (i === 4 ? 8 : 0), b = yOf(z.at), on = i <= o.lit, here = i === o.lit;
      for (let y = b - 7, n = 0; y > a + 2; y -= 7, n++) for (const [x0, x1] of [[X + 3, sx - 3], [sx + S + 3, X + B - 3]]) for (let x = x0, k = 0; x < x1 - 2; x += 5, k++) { const r = h(i * 777 + n * 31 + k + x0); R(x, y, 3, 4, on && (here || r < 0.7) ? z.c : r < 0.3 ? '#3a4570' : '#11152e'); }
      if (i) { R(X - 3, b - 1, B + 6, 2, on ? z.c : '#46507c'); } if (here) { g.globalAlpha = 0.16 + 0.06 * Math.sin(t * 6); R(X - 3, a, B + 6, b - a, z.c); g.globalAlpha = 1; } });
    R(sx - 1, roof + 2, S + 2, H - BASE - roof - 2, '#0a0c1e'); for (let y = H - BASE - 4; y > roof + 4; y -= 6) { R(sx, y, 1, 3, '#53608f'); R(sx + S - 1, y, 1, 3, '#53608f'); }
    R(X - 4, roof - 2, B + 8, 3, '#8ff5dc'); R(X + 5, roof - 16, 1, 14, '#5a70a6'); R(X + 4, roof - 18, 3, 2, Math.sin(t * 5) > 0 ? '#ff7fb0' : '#7a3f66'); // roof, aerial, and the only grass for miles
    R(X + B - 24, roof - 5, 20, 3, '#6a4a3a'); for (let n = 0; n < 10; n++) R(X + B - 24 + n * 2, roof - 7 - (n % 3), 1, 2 + (n % 3), n % 2 ? '#7fc26a' : '#a9e58c');
    for (const [x, y, w] of [[-6 + Math.sin(t * 0.3) * 3, yOf(83), 24], [84 + Math.sin(t * 0.25) * 3, yOf(72), 26], [88 - Math.sin(t * 0.3) * 2, yOf(95), 20]]) { R(x, y, w, 4, '#c8d6ea'); R(x + 4, y - 3, w * 0.55, 3, '#e8f0f8'); }
    R(0, H - BASE, W, BASE, '#2f6b3c'); R(0, H - BASE, W, 2, '#7fc26a'); for (let n = 0; n < 26; n++) R(n * 4 + h(n) * 3, H - BASE - 2 - (n % 2), 1, 3, n % 3 ? '#7fc26a' : '#a9e58c'); R(sx - 2, H - BASE - 3, S + 4, 3, '#53608f');
    const y = Math.max(roof - 8, yOf(o.pct) - 19); for (let k = roof + 3; k < y; k += 1) if (k % 2) R(sx + S / 2 - 1, k, 1, 1, '#8ea0d8'); if (o.cells) for (const [x, q, c] of o.cells) R(sx + 6 + x, y + q, 1, 1, c);
  }
  window.TikScale = { W, H, draw, y: (pct) => yOf(pct) / H };
})();
