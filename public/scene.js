/* The city. A low-resolution canvas drawn in code, scaled up with hard pixels.
   Height is followers: every district is one level up. Nothing here knows the rules of the game. */
(function () {
  'use strict';
  const DISTRICTS = [
    { at: 0, name: 'The Streets', tag: '0' }, { at: 50e3, name: 'Rooftop Circuit', tag: '50K' }, { at: 100e3, name: 'Creator Towers', tag: '100K' }, { at: 250e3, name: 'High-Rise City', tag: '250K' },
    { at: 500e3, name: 'Cloud District', tag: '500K' }, { at: 1e6, name: 'Verified Orbit', tag: '1M' }, { at: 3e6, name: 'Moon Club', tag: '3M' }, { at: 7e6, name: 'Internet Legend', tag: '7M' }];
  const level = (f) => { for (let i = DISTRICTS.length - 1; i >= 0; i--) if (f >= DISTRICTS[i].at) { const n = DISTRICTS[i + 1]; return n ? i + (f - DISTRICTS[i].at) / (n.at - DISTRICTS[i].at) : i; } return 0; };
  const district = (f) => DISTRICTS[Math.floor(level(f))];

  // ---------- riders ----------
  // h helmet, H helmet shade, v visor, g glint, s suit, S suit shade, k outline, n legs, t topper
  const BODY = ['...kkkkkk...', '..khhhhhhk..', '.khhhhhhhhk.', '.khkkkkkkhk.', '.khkvvvgkhk.', '.kHkkkkkkHk.', '..kHHHHHHk..', '...kkkkkk...', '....ssss....', '...ssssss...', '...kssssk...', '....SSSS....', '....n..n....', '....n..n....'];
  const TOPS = [[], ['.....t......', '.....t......'], ['..tt....tt..', '...tttttt...'], ['..t..tt..t..', '..tttttttt..'], ['.tt......tt.'], ['...tttttt...', '..tttttttttt'], ['.....tt.....', '....tttt....'], ['..t......t..', '..tt....tt..'], ['....t.t.t...', '...ttttttt..'], ['......tt....', '.....t......'], ['..tttttttt..'], ['.....tt.....', '...tttttt...']];
  const KIT = [['#eee6f7', '#8ff5dc', '#e57aa8', '#ff9ac6'], ['#ffd98f', '#7fd2ff', '#5b7bd6', '#ff7a9e'], ['#ffb3cf', '#fff3b0', '#8a5bd6', '#8ff5dc'], ['#b9f2d8', '#ff9ac6', '#2f9c86', '#ffd98f'], ['#a9c8ff', '#ffe36e', '#e0605e', '#eee6f7'], ['#ffc39a', '#8ff5dc', '#3e62b8', '#e57aa8'], ['#d5c2ff', '#9bff9b', '#d68a3c', '#7fd2ff'], ['#ff9b94', '#c9f3ff', '#4a4f8f', '#ffe36e'], ['#fff0b8', '#c79bff', '#3a9c5e', '#ff7a9e'], ['#c4ccd8', '#ff7a6e', '#e0a93a', '#9bff9b'], ['#9fe8f5', '#ffb3f0', '#b0508f', '#fff0b8'], ['#f0d9c4', '#8fb4ff', '#6b8f3a', '#ff9b94']];
  const fix = (i) => (((i | 0) % 12) + 12) % 12;
  function cells(i, board) { i = fix(i); const [h, v, s, t] = KIT[i], C = { h, H: '#a89fc0', v, g: '#ff7fb0', s, S: '#7a4f7f', k: '#14142b', n: '#7d9fe0', t }, out = []; const top = TOPS[i]; [...top, ...BODY].forEach((r, y) => [...r].forEach((c, x) => { if (C[c]) out.push([x, y - top.length, C[c]]); })); if (board) { for (let x = -3; x < 15; x++) out.push([x, 14, '#8ff5dc']); for (let x = -2; x < 14; x++) out.push([x, 15, '#3f8f8a']); out.push([1, 16, '#ff7fb0'], [2, 16, '#ff7fb0'], [9, 16, '#ff7fb0'], [10, 16, '#ff7fb0']); } return out; }
  function riderSvg(i, cls = 'av') { return `<svg class="${cls}" viewBox="-3 -2 18 19" shape-rendering="crispEdges" aria-hidden="true">${cells(i, true).map(([x, y, c]) => `<rect x="${x}" y="${y}" width="1.03" height="1.03" fill="${c}"/>`).join('')}</svg>`; }

  // ---------- drawing ----------
  const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)), mix = (a, b, t) => { a = hex(a); b = hex(b); return '#' + a.map((v, i) => Math.round(v + (b[i] - v) * t).toString(16).padStart(2, '0')).join(''); };
  const h = (n) => { let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b); x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); return ((x ^ (x >>> 16)) >>> 0) / 4294967296; };
  const SKY = [['#191a40', '#3f2f68', '#93566f'], ['#151a43', '#2f3563', '#6a4f78'], ['#11173f', '#27386a', '#4f5689'], ['#101a45', '#24457a', '#5a7ba6'], ['#132250', '#2f5d8c', '#8fb0c4'], ['#070a24', '#171545', '#45306e'], ['#04051a', '#0e0d30', '#2b1f52'], ['#0a0420', '#2a0f4a', '#7a2f6f']];
  const GAP = 122; // low-res pixels between districts

  function create(cv, labels) {
    const c = cv.getContext('2d'); let W = 0, H = 0, px = 3, narrow = false; const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
    const st = { lv: 0, to: 0, cam: 0, riders: [{ avatar: 0, f: 0 }], party: 0, spark: [], bob: 0, intro: calm ? 0 : 1, glow: null, hidden: false, lamp: null, black: 0, climb: null }; let tall = {}, last = 0, lab = [];
    const R = (x, y, w, q, f) => { c.fillStyle = f; c.fillRect(Math.round(x), Math.round(y), w, q); };
    function size() { const w = innerWidth, q = innerHeight; px = Math.max(2, Math.min(5, Math.round(Math.min(w * 0.72, q) / 270))); W = Math.ceil(w / px); H = Math.ceil(q / px); narrow = w < 760; cv.width = W; cv.height = H; tall = {}; }
    const ground = () => H * (narrow ? 0.27 : 0.74); // where the rider sits on screen
    const Y = (lv, par = 1) => ground() - (lv - st.cam) * GAP * par;

    function building(seed, w, q, lit, dim) { const key = [seed, w, q, dim].join(); if (tall[key]) return tall[key]; const o = document.createElement('canvas'); o.width = w; o.height = q; const g = o.getContext('2d'), F = (x, y, a, b, k) => { g.fillStyle = k; g.fillRect(x, y, a, b); }; const wall = dim ? '#3a3158' : '#181a31'; F(0, 0, w, q, wall); if (!dim) { F(0, 0, w, 2, '#262744'); F(0, 4, w, 2, '#5d5388'); F(w - 3, 6, 3, q, '#12132a'); }
      for (let y = 12, n = 0; y < q - 6; y += 13, n++) for (let x = 5, k = 0; x < w - 7; x += 8, k++) { const r = h(seed * 977 + n * 31 + k); if (r > lit) continue; F(x, y, 4, 5, dim ? '#6d5a86' : r < lit * 0.42 ? '#e88fb0' : r < lit * 0.8 ? '#4f7aa8' : '#33507c'); } return (tall[key] = o); }
    function rowOf(par, base, dim, seed) { let x = -30 - ((st.cam * 3 * par) % 1), i = 0; while (x < W + 20) { const w = 34 + Math.floor(h(seed + i) * 16), q = base + Math.floor(h(seed + i * 7 + 3) * 74), y = Y(-0.42, par) - q + 24; if (y < H) { c.drawImage(building(seed + i, w, H + 90, dim ? 0.3 : 0.62, dim), Math.round(x), Math.round(y)); if (!dim) R(x + 7, y - 6, w - 15, 6, '#151730'); if (!dim && st.lamp) { const L = st.lamp; for (let q1 = 12, n = 0; y + q1 < H; q1 += 13, n++) for (let x1 = 5, k = 0; x1 < w - 7; x1 += 8, k++) if (h((seed + i) * 977 + n * 31 + k + 5) < L.n * L.a) R(x + x1, y + q1, 4, 5, L.c[(n + k) % L.c.length]); } } x += w + (dim ? 4 : 8); i++; } }
    // towers rise beside the shaft that the rider climbs, with a terrace at every district
    function tower(x, w, from, to, seed, sign, a) { const y0 = Y(to), y1 = Y(from); if (y1 < 0 || y0 > H) return; c.globalAlpha = a; const top = Math.max(y0, -10), first = Math.floor((top - y0) / 13); R(x, top, w, Math.min(y1, H) - top, '#1b2542'); R(x + 3, top, 2, Math.min(y1, H) - top, '#4c6796'); R(x + w - 4, top, 4, Math.min(y1, H) - top, '#141a33');
      for (let n = Math.max(0, first); y0 + 8 + n * 13 < Math.min(H, y1 - 4); n++) { const y = y0 + 8 + n * 13; R(x, y - 5, w, 1, '#121831'); for (let k = 0, q = x + 9; q < x + w - 9; q += 9, k++) { const r = h(seed + n * 41 + k), tw = !calm && r > 0.93 && Math.floor(st.bob * 0.7 + r * 90) % 5 === 0; R(q, y, 4, 6, '#0e132b'); const L = st.lamp; if (L && h(seed + n * 41 + k + 9) < L.n * L.a) R(q, y, 4, 6, L.c[(n + k) % L.c.length]); else if (r < 0.75 && !tw) R(q + 1, y + 1, 2, 4, r < 0.28 ? '#f09cc0' : r < 0.52 ? '#5c97b5' : '#6a5a7e'); } }
      if (y0 > -30) { R(x - 2, y0 - 3, w + 4, 3, '#5a70a6'); R(x + w / 2, y0 - 22, 2, 19, '#5a70a6'); R(x + w / 2 - 2, y0 - 24, 5, 2, '#f07aa8'); if (sign) { const pk = st.lamp && st.lamp.t > 1 ? st.lamp.c[0] : '#f07aa8'; R(x + 6, y0 + 4, w - 12, 15, '#121429'); R(x + 6, y0 + 4, w - 12, 1, pk); R(x + 6, y0 + 18, w - 12, 1, pk); glyphs(sign, x + 12, y0 + 7, pk); } } c.globalAlpha = 1; }
    const FONT = { F: '1111100011101000100010001000', Y: '1010101010100100100010001000', P: '1110100110011110100010001000', L: '1000100010001000100010001111', I: '1110010001000100010001001110', V: '1001100110011001100101100110', E: '1111100010001110100010001111' };
    function glyphs(s, x, y, k) { for (const ch of s) { const g = FONT[ch]; if (g) for (let i = 0; i < 28; i++) if (g[i] === '1') R(x + (i % 4), y + Math.floor(i / 4), 1, 1, k); x += 6; } }
    function terrace(lv, left, k) { const y = Y(lv); if (y < -20 || y > H + 20) return; const w = Math.round(W * (narrow ? 0.3 : 0.22)), x = left ? 0 : W - w; R(x, y, w, 1, k); R(x, y + 1, w, 4, '#14182f'); R(x + 5, y + 6, w - 10, 2, '#2a2342'); const q = left ? x + 14 : x + w - 26; R(q, y - 10, 12, 10, '#3a3356'); R(q, y - 11, 13, 2, '#9a86ac'); }
    function cloud(x, y, w, a) { c.globalAlpha = a; R(x, y, w, 5, '#cfe0ee'); R(x + w * 0.15, y - 4, w * 0.6, 4, '#e4eef7'); R(x + w * 0.3, y - 8, w * 0.28, 4, '#f3f8fd'); R(x + 4, y + 5, w - 12, 2, '#8ea9c6'); c.globalAlpha = 1; }
    function disc(cx, cy, r, k) { for (let y = -r; y <= r; y++) { const w = Math.floor(Math.sqrt(r * r - y * y)); R(cx - w, cy + y, w * 2, 1, k); } }

    // a rider in the middle of a climb: closer to us, in the middle of the screen, on a jet
    function flyer(r, k, n, x0, y0, C, t) {
      const z = n > 1 ? (narrow ? 1 : 2) : C.k > 0.66 ? 4 : C.k > 0.33 ? 3 : C.k > 0.1 ? 2 : 1, tx = W * (n > 1 ? (narrow ? 0.08 : 0.2) + ((narrow ? 0.84 : 0.6) / n) * (k + 0.5) : 0.5) - 6 * z, up = Math.max(0, r.gain || 0), jit = C.miss || !up ? Math.round(Math.sin(t / 28) * 1.5 * C.k) : 0;
      const x = Math.round(x0 + (tx - x0) * C.k) + jit, y = Math.round(y0 + (H * (narrow ? 0.52 : 0.56) - y0) * C.k - (n > 1 ? (r.lv - st.cam) * GAP * C.k : 0) - (C.k * 14 * (z - 1)) / 2 + (up ? 0 : Math.sin(Math.min(1, C.p) * Math.PI) * 9));
      if (up && C.pow > 0.02) for (let q = 0; q < 16 + C.t * 5; q++) R(x + (((q * 5) % 10) + 1) * z, y + (17 + q * 2 + (Math.floor(t / 40 + q) % 3)) * z, z * (q < 8 ? 2 : 1), z * 2, C.c[(q + Math.floor(t / 60)) % C.c.length]); else if (!up) for (let q = 0; q < 6; q++) { c.globalAlpha = 0.5 * C.k; R(x + (q * 3 - 2) * z, y + (17 + ((q * 7 + Math.floor(t / 50)) % 9)) * z, z * 2, z * 2, '#6b7196'); } c.globalAlpha = 1;
      for (const [a, b, q] of cells(r.avatar, true)) R(x + a * z, y + b * z, z, z, q);
    }
    function draw(t) {
      const cam = st.cam, i = Math.min(6, Math.max(0, Math.floor(cam))), f = Math.max(0, Math.min(1, cam - i)), S = [0, 1, 2].map((k) => mix(SKY[i][k], SKY[i + 1][k], f));
      for (let y = 0; y < H; y += 4) { const q = y / H; R(0, y, W, 4, q < 0.55 ? mix(S[0], S[1], q / 0.55) : mix(S[1], S[2], (q - 0.55) / 0.45)); }
      for (let n = 0; n < 150; n++) { const y = (h(n * 3 + 1) * H * 1.3 + cam * 26 * (0.5 + h(n))) % (H * 1.05), lim = cam > 4.6 ? 1 : 0.7; if (y > H * lim) continue; const tw = calm ? 1 : 0.55 + 0.45 * Math.sin(st.bob * (0.6 + h(n + 9)) + n); c.globalAlpha = tw; R(h(n * 3 + 2) * W, y, h(n + 77) > 0.85 ? 2 : 1, 1, '#e6e2f5'); } c.globalAlpha = 1;
      const my = H * 0.24 + cam * 9 , near = Math.max(0, cam - 4.6), mr = Math.round((narrow ? 13 : 19) + near * near * 13); { const mx = W * (narrow ? 0.76 : 0.7); disc(mx, my, mr, '#f3cfb4'); R(mx - mr * 0.7, my - mr * 0.55, mr * 0.35, Math.max(2, mr * 0.14), '#d3a8a0'); R(mx + mr * 0.3, my + mr * 0.2, mr * 0.5, Math.max(3, mr * 0.18), '#d3a8a0'); R(mx - mr * 0.3, my + mr * 0.6, mr * 0.45, Math.max(2, mr * 0.12), '#d3a8a0'); if (near > 0.9) for (let n = 0; n < 5; n++) R(mx - mr * 0.5 + n * mr * 0.22, my - mr * 0.12, 3, 3, '#8ff5dc'); }
      if (cam > 4.2) { const y = Y(5.3, 0.6); R(W * 0.1, y, 18, 6, '#8d9cc8'); R(W * 0.1 - 16, y + 1, 14, 4, '#4a6fc0'); R(W * 0.1 + 20, y + 1, 14, 4, '#4a6fc0'); R(W * 0.1 + 8, y - 5, 1, 5, '#cfd8f5'); disc(W * 0.12, Y(6.7, 0.5), 15, '#9a6fd0'); R(W * 0.12 - 25, Y(6.7, 0.5) - 1, 50, 2, '#e0b6ff'); }
      if (cam > 5.6) { const y = Y(7, 1) + 20, n = Math.min(W * 0.34, 150); for (let k = 0; k < 6; k++) R(W / 2 - n / 2, y - 2 + k * 2, n, 2, ['#ff6f6f', '#ffb35c', '#ffe36e', '#6be39a', '#6fb7ff', '#bd8bff'][k]); }
      if (cam < 2.4) { rowOf(0.55, 62, true, 40); }
      const tx = narrow ? -14 : Math.round(W * 0.035), tw = narrow ? 34 : 62; tower(W - tw - (narrow ? -16 : 34), tw, -0.6, 4.55, 900, 'LIVE', 0.62); tower(tx, tw, -0.6, 2.62, 300, narrow ? '' : 'FYP', 1);
      if (cam < 1.6) rowOf(1, 40, false, 7);
      for (let l = 1; l < 8; l++) terrace(l, l % 2 === 0, ['#8ff5dc', '#f07aa8', '#e0a08a', '#8fb4ff'][l % 4]);
      for (let l = 0; l < 8; l++) { const y = Math.round(Y(l)); if (y < 0 || y > H) continue; for (let x = Math.round(W * (narrow ? 0.6 : 0.77)); x < W - 6; x += 5) R(x, y + 5, 3, 1, l * 1 <= st.lv + 0.01 ? '#8ff5dc' : '#7d86a8'); }
      if (cam > 2.5 && cam < 6) for (let n = 0; n < 13; n++) { const w = 40 + h(n + 5) * 70, y = Y(3.55 + h(n + 50) * 1.35, 1.05), x = ((h(n + 90) * (W + 140) + st.bob * (2 + h(n) * 3)) % (W + 140)) - 90; cloud(x, y, w, 0.5 + h(n + 8) * 0.4); }
      if (st.lamp && st.lamp.t > 1) { const L = st.lamp, n = [0, 0, 1, 3, 5, 6][L.t]; c.globalAlpha = 0.13 * L.a; for (let k = 0; k < n; k++) { const bx = W * ((k + 0.5) / n), sw = Math.sin((calm ? 1 : st.bob * 0.8) + k * 1.7) * 0.5; for (let y = H; y > 0; y -= 4) { const d = H - y, q = 5 + d * 0.13; R(bx + d * sw - q / 2, y - 4, Math.round(q), 4, L.c[k % L.c.length]); } } c.globalAlpha = 1; } // searchlights
      const L0 = st.climb, zoom = L0 ? L0.k : 0;
      if (L0 && !L0.miss) for (let n = 0; n < 34; n++) { const sp = 0.6 + h(n + 11) * 1.2, len = 5 + Math.round(L0.pow * 26 * sp), y = ((h(n + 31) * H + L0.run * sp) % (H + 60)) - 40; c.globalAlpha = 0.5 * zoom * Math.min(1, L0.pow * 1.6); R(h(n + 71) * W, y, n % 4 ? 1 : 2, len, L0.c[n % L0.c.length]); } c.globalAlpha = 1; // speed lines
      const list = st.riders; list.forEach((r, k) => { const many = list.length > 1, span = narrow ? W * 0.8 : W * 0.24, x = many ? (narrow ? W * 0.1 : W * 0.03) + (span / list.length) * (k + 0.5) - 6 : (narrow ? W * 0.5 : W * 0.19) - 6, lv = r.lv == null ? st.lv : r.lv, y = Y(lv) - 14 + (calm ? 0 : Math.round(Math.sin(st.bob * 2.2 + k) * 1.6)), v = r.v || 0; if (L0) return flyer(r, k, list.length, x, y, L0, t); if (y < -30 || y > H + 30) return; if (v > 0.004) for (let q = 0; q < 9; q++) R(x + 1 + ((q * 5) % 10), y + 18 + q * 3 + (Math.floor(t / 40) % 3), 2, 3, ['#ff7fb0', '#8ff5dc', '#ffe36e'][q % 3]); for (const [a, b, k2] of cells(r.avatar, true)) R(x + a, y + b, 1, 1, k2); });
      for (const s of st.spark) { c.globalAlpha = Math.max(0, Math.min(1, s.a)); R(s.x, s.y, s.s, s.s, s.c); } c.globalAlpha = 1;
      if (st.glow) { c.globalAlpha = st.glow.a; R(0, 0, W, H, st.glow.c); c.globalAlpha = 1; }
      if (st.black) { c.globalAlpha = 0.97; R(0, 0, W, H, '#04050f'); c.globalAlpha = 1; }
      lab.forEach((e, l) => { const y = Y(l) * px, on = y > 74 && y < innerHeight - 40 && !st.black; e.style.transform = `translateY(${Math.round(y)}px)`; e.style.opacity = on ? '' : 0; e.classList.toggle('done', l <= st.lv + 0.01); });
    }
    function tick(t) {
      requestAnimationFrame(tick); if (document.hidden || t - last < 31) return; const dt = Math.min(0.1, (t - last) / 1000); last = t; if (!st.black) st.bob += dt;
      if (st.climb) { const C = st.climb, was = C.e || 0; C.p = Math.min(1, (t - (C.t0 || (C.t0 = t))) / C.ms); const p = Math.max(0, Math.min(1, (C.p - 0.14) / 0.72)); C.e = p * p * (3 - 2 * p); C.k = Math.min(1, C.p / 0.14, (1 - C.p) / 0.14); C.pow = Math.min(1, Math.sin(p * Math.PI) * (0.35 + C.t * 0.16)); C.run += C.pow * 46 * (0.6 + C.t * 0.22); for (const r of st.riders) { r.lv = r.a0 + (level(r.f || 0) - r.a0) * C.e; r.v = 0; } if (C.tick) C.tick(C.e); if (C.p >= 1) { const d = C.done; st.climb = null; d(); } }
      else for (const r of st.riders) { const to = level(r.f || 0); if (r.lv == null) r.lv = to; const d = to - r.lv, m = calm ? d : Math.sign(d) * Math.min(Math.abs(d), Math.max(0.012, Math.abs(d) * 0.085)); r.lv += m; r.v = m; }
      const lead = st.riders.find((r) => r.lead) || st.riders[0]; st.lv = lead.lv; if (st.climb && st.riders.length > 1) st.lv = st.riders.reduce((a, r) => a + r.lv, 0) / st.riders.length; const goal = st.intro > 0 ? Math.max(0, st.intro * 6.2) : st.lv; if (st.intro > 0) { st.intro = Math.max(0, st.intro - dt / 3.4); st.cam = 6.2 * (st.intro * st.intro * (3 - 2 * st.intro)); } else st.cam += (goal - st.cam) * (calm || st.climb ? 1 : 0.16);
      for (const s of st.spark) { s.x += s.vx; s.y += s.vy; s.vy += 0.09; s.a -= dt * 0.75; } st.spark = st.spark.filter((s) => s.a > 0); if (st.lamp) { st.lamp.a -= dt * 0.07; if (st.lamp.a <= 0) st.lamp = null; } if (st.glow) { st.glow.a -= dt * 0.55; if (st.glow.a <= 0) st.glow = null; }
      draw(t);
    }
    lab = DISTRICTS.map((d) => { const e = document.createElement('span'); e.textContent = narrowLabel(d); labels.append(e); return e; }); function narrowLabel(d) { return d.tag === '0' ? '0 · ' + d.name : d.tag + ' · ' + d.name; }
    size(); addEventListener('resize', size); requestAnimationFrame(tick);
    return {
      // riders: [{avatar, f, lead}]; those already on screen keep flying from where they are
      riders(list) { st.riders = list.map((n, i) => { const o = st.riders[i]; return { ...n, lv: o && o.avatar === n.avatar && st.riders.length === list.length ? o.lv : level(n.f || 0) }; }); },
      fly(f, i = 0) { if (st.riders[i]) st.riders[i].f = f; },
      // the flight between rounds. fs: new followers for each rider; t: tier, for how hard it launches; tick(0..1) runs along
      climb(fs, { ms, t = 0, col, tick }) { if (st.climb) st.climb.done(); return new Promise((done) => { st.intro = 0; st.riders.forEach((r, i) => { r.a0 = r.lv == null ? level(r.f || 0) : r.lv; r.gain = fs[i] - (r.f || 0); r.f = fs[i]; }); st.climb = { ms, t: Math.max(0, t), miss: t < 0, c: col, tick, done, run: 0, k: 0, p: 0, pow: 0, t0: 0 }; }); }, hurry() { if (st.climb) st.climb.ms = Math.min(st.climb.ms, 1); }, reset(avatar) { st.riders = [{ avatar, f: 0, lv: 0 }]; }, land() { st.intro = 0; }, busy: () => st.intro > 0,
      // the rarer the answer, the more of the city lights up
      light(t, col) { st.lamp = t > 0 ? { t, c: col, n: [0, 0.14, 0.32, 0.55, 0.85, 1][t], a: 1 } : null; }, black(on) { st.black = on ? 1 : 0; }, cells,
      burst(col, n, glow) { if (calm) return; for (let k = 0; k < n; k++) { const a = Math.random() * 6.28, s = 0.6 + Math.random() * 3.4; st.spark.push({ x: W / 2, y: H * 0.42, vx: Math.cos(a) * s * 1.5, vy: Math.sin(a) * s - 1, s: 1 + Math.floor(Math.random() * 3), a: 1 + Math.random() * 0.6, c: col[k % col.length] }); } if (glow) st.glow = { c: col[0], a: glow }; },
      shot(w, q, f, avatar, shotLamp = null) { const o = document.createElement('canvas'); const keep = [W, H, px, narrow, { ...st }]; W = Math.round(w / 5); H = Math.round(q / 5); narrow = true; cv.width = W; cv.height = H; tall = {}; st.riders = [{ avatar, f, lv: level(f) }]; st.lv = st.cam = level(f); st.spark = []; st.glow = null; st.lamp = shotLamp; st.black = 0; st.climb = null; draw(0); o.width = w; o.height = q; const g = o.getContext('2d'); g.imageSmoothingEnabled = false; g.drawImage(cv, 0, 0, w, q); [W, H, px, narrow] = keep; Object.assign(st, keep[4]); cv.width = W; cv.height = H; tall = {}; draw(0); return o; },
    };
  }
  window.TikScene = { create, riderSvg, level, district, DISTRICTS };
})();
