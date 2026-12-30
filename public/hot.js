/* Low Battery: everyone answers the same question in turn, passing one dying phone.
   Whoever holds it when it dies loses a life. No repeats. Rare answers charge a meter that buys a life back.
   Used by the server for online rooms and by the page for one shared device.
   players: [{id, name, avatar}]; send(message) goes to everybody; over(list) is called with the finishing order. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TikHot = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const LIVES = 2, MAX_LIVES = 3, FULL = 5, CHARGE = [0, 1, 2, 3, 5, 5] /* by tier */;
  return function create({ engine, attempt, verify = null /* (qid, text, player) -> null or a promise of an accepted answer */, deny = () => {}, players, send, record, over, seed, pack = 'mix', scale = 1, fuse, rand = Math.random }) {
    const P = players.map((p) => ({ id: p.id, name: p.name, avatar: p.avatar, lives: LIVES, charge: 0, rares: 0, out: 0, on: true }));
    const broad = engine.packs[pack].filter((q) => engine.pool(q).list.length >= 45), src = broad.length >= 6 ? broad : engine.questions.filter((q) => engine.pool(q).list.length >= 60);
    const r = engine.pick(seed, 400, pack).filter((q) => src.includes(q)); const qs = r.length ? r : src;
    let qi = -1, turn = -1, used = [], end = 0, total = 0, timer = null, dead = false, outs = 0, open = false, turnNo = 0, h = {}; // h: the holder's open "Did you mean ...?"
    const alive = () => P.filter((p) => p.lives > 0 && p.on);
    const view = (extra) => send({ t: 'hot', q: qs[qi % qs.length].q, i: qi, turn: turnNo, holder: P[turn] ? P[turn].id : null, open, heat: open ? Math.min(1, 1 - (end - Date.now()) / total) : 0, used: used.slice(-6), count: used.length, players: P.map(({ id, name, avatar, lives, charge, on }) => ({ id, name, avatar, lives, charge, on })), full: FULL, ...extra });
    const later = (ms, fn) => { clearTimeout(timer); timer = setTimeout(() => { if (!dead) fn(); }, ms); };
    const step = () => { do turn = (turn + 1) % P.length; while (P[turn].lives <= 0 || !P[turn].on); turnNo++; h = { salt: seed + qi }; };
    function question() { qi++; used = []; step(); open = false; view({ ev: 'question' }); later(2600 * scale, () => { open = true; total = fuse || (16 + rand() * 18) * 1000; end = Date.now() + total; view({ ev: 'go' }); later(total, die); }); }
    function die() { const p = P[turn]; if (h.hint && take(p, attempt(qs[qi % qs.length].id, h, '', 'yes')) === null) return; open = false; h = { salt: seed + qi }; p.lives--; p.charge = 0; if (p.lives <= 0) p.out = ++outs; view({ ev: 'dead', who: p.id }); later(4600 * scale, () => (alive().length < 2 ? finish() : question())); }
    function finish() { dead = true; clearTimeout(timer); over([...P].sort((a, b) => (b.lives > 0 && b.on) - (a.lives > 0 && a.on) || b.out - a.out || b.rares - a.rares).map((p) => ({ id: p.id, name: p.name, avatar: p.avatar, lives: p.lives, score: p.rares, on: p.on })), Array.from({ length: Math.min(qi + 1, qs.length) }, (_, i) => [qs[i].id, seed + i])); }
    function take(p, a) { if (!a.ok) return a;
        if (used.some((u) => u.id === a.id)) return { status: 'used', real: a.name };
        used.push({ id: a.id, name: a.name, tier: a.tier, by: p.name }); record(p.id, qs[qi % qs.length].id, a); if (a.tier >= 2) p.rares++;
        let life = false; p.charge += CHARGE[a.tier]; if (p.charge >= FULL) { if (p.lives < MAX_LIVES) { p.lives++; life = true; } p.charge = 0; }
        step(); const left = end - Date.now(); if (left < 5500 * scale) { total += 5500 * scale - left; end = Date.now() + 5500 * scale; later(5500 * scale, die); } // the next player always gets a fair chance
        view({ ev: 'pass', from: p.id, tier: a.tier, name: a.name, life }); return null;
    }
    return {
      begin: question,
      // returns null when accepted, or {status, real} for the holder to try again
      answer(pid, text, act) {
        const p = P[turn], qid = qs[qi % qs.length].id; if (!open || !p || p.id !== pid) return { status: 'late' }; const a = attempt(qid, h, String(text || '').slice(0, 80), act), bad = take(p, a);
        const job = bad && verify && (bad.status === 'unknown' || bad.status === 'offtopic') && (h.checks || 0) < 3 ? verify(qid, a.text || '', pid) : null; if (!job) return bad;
        // the battery stops draining while the answer is looked up
        const H = h, no = turnNo, left = Math.max(1500 * scale, end - Date.now()), i = qi; H.checks = (H.checks || 0) + 1; clearTimeout(timer); open = false; view({ ev: 'check', text: a.text });
        job.then((r) => { if (dead || i !== qi) return; open = true; end = Date.now() + left; later(left, die); if (no !== turnNo || h !== H) return view({ ev: 'sync' }); const v = r ? take(p, r) : r === undefined ? { ...bad, status: 'unsure' } : bad; if (v) { view({ ev: 'sync' }); deny(pid, { ...v, text: a.text }); } });
        return { status: 'late' };
      },
      salt: () => seed + qi,
      gone(pid) { const i = P.findIndex((x) => x.id === pid); if (i < 0 || !P[i].on || dead) return; P[i].on = false; if (!P[i].out) P[i].out = ++outs; if (alive().length < 2) return finish(); if (i === turn && (open || h.checks)) { step(); view({ ev: 'pass' }); } else view(); },
      resend() { if (qi >= 0) view({ ev: 'sync' }); }, stop() { dead = true; clearTimeout(timer); },
    };
  };
});
