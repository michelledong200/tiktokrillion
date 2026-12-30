/* One-player climbs: daily, archive, unlimited, themed packs, friend challenges, pass-the-phone turns.
   The same code runs on the server and, in the browser-only build, in the page.
   store: {stats(qid, eid), record({player, qid, entry, tier, mode}), miss({player, qid, text, status}), finish(session),
           draft(player, key), saveDraft(player, key, value|null)} */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./rules.js'));
  else root.TikGame = factory(root.TikRules);
})(typeof self !== 'undefined' ? self : this, function (Rules) {
  'use strict';
  const { EPOCH, ROUNDS } = Rules;
  const PACK_ROUNDS = ROUNDS, SECS = 25, GRACE = 1500, CHECKS = 6; // CHECKS: web look-ups one player can start in one round
  const dayNo = (d) => Math.round((Date.parse(d) - Date.parse(EPOCH)) / 864e5) + 1;

  // text is what the player typed; not = suggestions they already turned down
  function judge(engine, store, qid, text, not, salt) {
    const r = engine.resolve(qid, text, not);
    if (r.status === 'ok') return award(engine, store, qid, r.entry, salt);
    return { ok: false, status: r.status, id: r.entry ? r.entry.id : null, real: r.entry ? r.entry.n : null };
  }
  // One player's open question, shared by every mode. h = {hint: {id, text, real}, used: ids this player already gave in this game, salt: the game's seed}
  // act: undefined = a new answer, 'yes' / 'no' = the reply to "Did you mean ...?"
  function tryAnswer(engine, store, qid, h, text, act) {
    const v = attempt(engine, store, qid, h, text, act); return v.ok && h.used && h.used.includes(v.id) ? { ok: false, status: 'used', real: v.name, text } : v;
  }
  function attempt(engine, store, qid, h, text, act) {
    if (act === 'yes' && h.hint) { const e = engine.byId.get(h.hint.id); h.hint = null; return award(engine, store, qid, e, h.salt); }
    if (act === 'no') { if (!h.hint) return { ok: false, status: 'unknown' }; text = h.hint.text; h.hint = null; return { ok: false, status: 'unknown', text }; } // they know what they meant, so look that up instead of guessing again
    h.hint = null; const v = judge(engine, store, qid, text, null, h.salt); if (v.status === 'maybe') h.hint = { id: v.id, text, real: v.real };
    return { ...v, text };
  }
  function award(engine, store, qid, e, salt) {
    const k = engine.rarity(qid, e, store.stats(qid, e.id), salt);
    return { ok: true, id: e.id, name: e.n, by: e.v && e.v.length ? e.v[0][0] : null, tier: k.tier, points: k.points, basis: k.basis, loose: e.src ? 3 : e.u && !(engine.qById.get(qid).w.by) ? 1 : e.s.length || e.u ? 0 : 2, src: engine.source(e), entry: e };
  }
  const publicResult = (r) => { const { entry, ...o } = r; return o; };

  function create({ engine, store, verify = null, now = Date.now, id }) { // verify: looks up answers the archive does not know (verify.js)
    const live = new Map(), over = new Map(), recent = new Map() /* prompts each player had lately */; // over: the prompts of each player's last finished game, which they may now look up
    const S = (gid, player) => { const s = live.get(gid); if (!s || s.player !== player) throw new Error('That climb has ended. Start a new one.'); return s; };
    const save = (s) => { if (s.key) store.saveDraft(s.player, s.key, { i: s.i, seed: s.seed, total: s.total, rows: s.rows, end: s.cur ? s.cur.end : 0 }); };

    function close(s, res) {
      s.cur = null; s.total += res.points || 0;
      const q = s.qs[s.i];
      const row = { q: q.q, qid: q.id, ...publicResult(res) };
      s.rows.push(row); s.i++;
      if (res.ok) store.record({ player: s.player, qid: q.id, entry: res.entry, tier: res.tier, mode: s.mode });
      const done = s.i >= s.qs.length; let end = null;
      if (done) { over.set(s.player, s.qs.map((x) => [x.id, s.seed])); if (s.key) store.saveDraft(s.player, s.key, null); end = store.finish({ player: s.player, mode: s.mode, day: s.day, seed: s.seed, pack: s.pack, total: s.total, rows: s.rows }) || {}; live.delete(s.id); } else save(s);
      return { final: true, row, total: s.total, i: s.i, n: s.qs.length, done, end };
    }

    const used = (s) => s.rows.map((x) => x.id).filter(Boolean); // one answer counts once per climb
    // time is up: an unanswered "Did you mean ...?" counts as yes
    const lapse = (s) => { const r = s.cur.hint ? tryAnswer(engine, store, s.qs[s.i].id, s.cur, '', 'yes') : null; return r && r.ok ? r : { ok: false, status: 'timeout', points: 0 }; };

    return {
      start({ player, mode = 'solo', pack = 'mix', seed, day }) {
        let n = ROUNDS, key = null;
        if (!engine.packs[pack]) pack = 'mix';
        if (mode === 'daily' || mode === 'archive') { seed = 'daily-' + day; pack = 'mix'; key = seed; }
        else if (mode === 'pack') { key = 'pack-' + pack; n = PACK_ROUNDS; seed = (store.draft(player, key) || {}).seed || id(6); }
        if (!seed) { const was = recent.get(player) || []; seed = engine.fresh(() => id(6), n, pack, was); recent.set(player, [...was, ...engine.pick(seed, n, pack).map((q) => q.id)].slice(-20)); if (recent.size > 5000) recent.delete(recent.keys().next().value); }
        for (const [k, s] of live) if (now() - s.at > 3600e3 || (key && s.key === key && s.player === player)) live.delete(k);
        const s = { id: id(12), player, mode, pack, seed, day, key, qs: engine.pick(seed, n, pack), i: 0, total: 0, rows: [], cur: null, at: now() };
        // leaving halfway and coming back resumes the same climb, with the clock still running
        const d = key && store.draft(player, key);
        if (d && d.i < s.qs.length) { s.i = d.i; s.total = d.total; s.rows = d.rows; if (d.end) s.cur = { end: d.end, used: used(s), salt: s.seed }; }
        live.set(s.id, s);
        return { gid: s.id, n: s.qs.length, i: s.i, total: s.total, rows: [...s.rows], seed, pack, mode, day: day || null };
      },
      finished(player, list) { over.set(player, list); if (over.size > 5000) over.delete(over.keys().next().value); },
      browse({ player, i, text, tier, day }) {
        const l = day ? engine.pick('daily-' + day, ROUNDS, 'mix').map((x) => [x.id, 'daily-' + day]) : over.get(player), x = l && l[i | 0]; if (!x) throw new Error('Finish a game first, then you can look up its answers.');
        return engine.browse(x[0], x[1], String(text || '').slice(0, 60), Number.isInteger(tier) && tier >= 0 && tier < 6 ? tier : null, (e) => store.stats(x[0], e));
      },
      next({ gid, player }) {
        const s = S(gid, player); if (!s.cur) { s.cur = { end: now() + SECS * 1000, used: used(s), salt: s.seed }; save(s); }
        return { i: s.i, n: s.qs.length, q: s.qs[s.i].q, secs: SECS, left: Math.max(0, s.cur.end - now()) };
      },
      answer({ gid, player, text, act }) {
        const s = S(gid, player), c = s.cur; if (!c) throw new Error('No question is open.');
        text = String(text || '').trim().slice(0, 80);
        if (now() > c.end + GRACE || (!text && !act)) return close(s, lapse(s));
        c.wait = null; const q = s.qs[s.i], r = tryAnswer(engine, store, q.id, c, text, act);
        if (r.ok) return close(s, r);
        if (verify && (r.status === 'unknown' || r.status === 'offtopic') && (c.checks || 0) < CHECKS && r.text && verify.worth(q.id, r.text)) { c.checks = (c.checks || 0) + 1; c.wait = { text: r.text, at: now(), r }; return { final: false, status: 'checking', left: Math.max(0, c.end - now()) }; }
        if (r.status !== 'maybe') store.miss({ player, qid: q.id, text: r.text || text, status: r.status });
        return { final: false, status: r.status, real: r.real, left: Math.max(0, c.end - now()) };
      },
      // the second half of an answer that came back as 'checking'. The clock stands still while the web is searched
      async check({ gid, player }) {
        const s = S(gid, player), c = s.cur, W = c && c.wait; if (!W) throw new Error('Nothing is being checked.'); const q = s.qs[s.i];
        const e = await (W.job = W.job || verify.check(q.id, W.text, player)); if (W.done) return W.done; if (s.cur !== c || c.wait !== W) return { final: false, status: 'late', left: s.cur ? Math.max(0, s.cur.end - now()) : 0 };
        c.wait = null; c.end += now() - W.at; const r = e ? award(engine, store, q.id, e, c.salt) : null;
        if (r && !c.used.includes(r.id)) return (W.done = close(s, r)); if (!r) store.miss({ player, qid: q.id, text: W.text, status: 'unknown' }); save(s);
        return (W.done = { final: false, status: r ? 'used' : e === undefined ? 'unsure' : W.r.status, real: r ? r.name : W.r.real, left: Math.max(0, c.end - now()) });
      },
      skip({ gid, player }) { const s = S(gid, player); if (!s.cur) throw new Error('No question is open.'); return close(s, lapse(s)); },
    };
  }
  return { create, judge, tryAnswer, award, publicResult, dayNo, EPOCH, ROUNDS, PACK_ROUNDS, SECS, GRACE, CHECKS };
});
