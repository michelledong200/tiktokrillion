const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const E = require('../public/engine.js'), R = require('../public/rules.js'), db = require('../public/db.json'), g = E.create(db), Game = require('../public/game.js'), Hot = require('../public/hot.js');
const q = (t) => { const x = g.questions.find((y) => y.q === t); assert.ok(x, t); return x.id; }, ok = (t, a, name) => { const r = g.resolve(q(t), a); assert.equal(r.status, 'ok', `${t} <- ${a}: ${r.status} ${r.entry ? r.entry.n : ''}`); if (name) assert.equal(r.entry.n, name); return r.entry; };
const store = () => ({ stats: () => ({ total: 0, count: 0 }), record() {}, miss() {}, finish: () => ({}), draft: () => null, saveDraft() {} });

test('every prompt: 50+ sourced answers in each ordinary tier, exactly one top answer, no answer counted twice', () => {
  assert.ok(g.questions.length >= 45); for (const x of g.questions) assert.ok(!/\d{4}|starting with|letter|-word/.test(x.q), x.q); assert.equal(new Set(g.questions.map((x) => x.id)).size, g.questions.length);
  for (const x of g.questions) {
    const P = g.pool(x), T = g.tierList(x.id); for (let t = 0; t < 5; t++) assert.ok(T[t].length >= 50, `${x.q} tier ${t}: ${T[t].length}`); assert.equal(T[5].length, 1, x.q); assert.ok(P.list.length >= 400, `${x.q}: ${P.list.length}`);
    for (const e of P.list) { assert.ok(e.s.length || g.source(e), e.n); for (const s of e.s) assert.ok(db.sources[s] && /^https:/.test(db.sources[s].u), s); }
    const names = P.list.map((e) => E.norm(e.n).replace(/ /g, '')); assert.equal(new Set(names).size, names.length, x.q);
    assert.ok(P.gems.length >= 8); for (const id of P.gems) { const top = g.byId.get(id); assert.ok(!top.h && g.source(top), top.n); } const picks = new Set(Array.from({ length: 40 }, (_, i) => g.tikOf(x.id, 'game' + i))); assert.ok(picks.size > 3, 'the hidden answer changes between games');
  }
});
test('every answer in every tier of every prompt: exact, shouted, unpunctuated and misspelled', () => {
  let n = 0, typo = 0, near = 0; const r = E.rng('typos');
  for (const x of g.questions) { const T = g.tierList(x.id); T.forEach((l, t) => { const pick = t === 5 ? l : Array.from({ length: 20 }, () => l[Math.floor(r() * l.length)]); for (const e of pick) {
    for (const s of [e.n, e.n.toUpperCase(), '  ' + e.n.toLowerCase() + '!! ', e.n.replace(/[^\p{L}\p{N}\s$&+@#]/gu, '')]) { if (!E.norm(s)) continue; const a = g.resolve(x.id, s); n++; assert.equal(a.status, 'ok', `${x.q} <- ${s}`); assert.equal(g.rarity(x.id, a.entry).tier, t, `${x.q} <- ${s} gave ${a.entry.n}`); }
    const w = E.norm(e.n); if (w.length >= 7 && /^[a-z ]+$/.test(w)) { const i = 1 + Math.floor(r() * (w.length - 3)), bad = w.slice(0, i) + w[i + 1] + w[i] + w.slice(i + 2); if (bad !== w) { typo++; const a = g.resolve(x.id, bad); if (a.status === 'ok' || a.status === 'maybe') near++; } } } }); }
  assert.ok(n > 9000); assert.ok(near / typo > 0.97, `typos caught: ${near}/${typo}`); console.log(`   ${n} spellings accepted, ${near} of ${typo} typos caught`);
});
test('no year or release date can reject a real TikTok song', () => {
  for (const t of ['Name a viral TikTok song.', 'Name a viral TikTok sound.', 'Name an old song TikTok brought back.', 'Name anything that went viral on TikTok.']) for (const a of ["Beggin'", 'beggin', 'begging', 'beggin by maneskin', 'BEGGIN!!']) ok(t, a, "Beggin'");
  for (const a of ['dreams', 'running up that hill', 'murder on the dancefloor', 'unwritten']) ok('Name an old song TikTok brought back.', a); assert.equal(g.resolve(q('Name an old song TikTok brought back.'), 'Espresso').status, 'offtopic');
});
test('other names, abbreviations, numbers and text-speak count straight away', () => {
  const S = 'Name a viral TikTok song.', L = 'Name a slang term or catchphrase from TikTok.', M = 'Name a meme.';
  ok(S, 'call me by your name'); ok(S, 'good for you'); ok(S, 'luv nwantiti'); ok(S, 'talkin to the moon'); ok(S, 'WAP'); ok(S, 'kiss me more doja cat'); ok(L, 'six seven', '6-7'); ok(L, 'gyat'); ok(L, 'fr'); ok(M, 'uno reverse'); ok(M, 'ok boomer'); ok('Name an artist who went viral on TikTok.', 'mcr'); ok('Name a TikTok trend.', 'made whipped coffee', 'Dalgona Coffee');
});
test('near matches ask, clear nonsense and real answers to other prompts do not pass', () => {
  const S = 'Name a viral TikTok song.'; for (const [a, n] of [['drivers liscence', 'drivers license'], ['blinding lites', 'Blinding Lights'], ['old town rode', 'Old Town Road'], ['astronaut in ocean', 'Astronaut In the Ocean']]) { const r = g.resolve(q(S), a); assert.equal(r.status, 'maybe', a); assert.equal(r.entry.n, n); }
  assert.equal(g.resolve(q('Name anything brainrot.'), 'tralalero tralalaa').entry.n, 'Tralalero Tralala');
  for (const x of g.questions) for (const a of ['flibber glorp', 'zzz qqq xxx', 'asdfghjkl', 'the', 'song', '!!!', '']) assert.equal(g.resolve(x.id, a).status, 'unknown', `${x.q} <- ${a}`);
  assert.equal(g.resolve(q('Name an aesthetic.'), 'Blinding Lights').status, 'offtopic');
});
test('No moves on, Yes accepts, and a second No ends in "Try again"', () => {
  const id = q('Name a viral TikTok song.'), h = {}, s = store(); let r = Game.tryAnswer(g, s, id, h, 'drivers liscence'); assert.equal(r.status, 'maybe'); assert.equal(Game.tryAnswer(g, s, id, h, '', 'yes').name, 'drivers license');
  assert.equal(Game.tryAnswer(g, s, id, h, '', 'yes').ok, false, 'a yes needs an open suggestion'); Game.tryAnswer(g, s, id, h, 'blinding lites'); r = Game.tryAnswer(g, s, id, h, '', 'no'); if (r.status === 'maybe') { assert.notEqual(r.real, 'Blinding Lights'); r = Game.tryAnswer(g, s, id, h, '', 'no'); } assert.ok(r.status === 'unknown' || r.status === 'offtopic');
});
test('unsourced answers never beat Creator; answers never shown are never the top answer', () => {
  for (const x of g.questions) { const P = g.pool(x), twin = new Set(P.list.flatMap((e) => [...e._k])); for (const id of P.ids) { const e = g.byId.get(id); if (!e.s.length && ![...e._k, e._bare.replace(/ /g, '')].some((k) => twin.has(k))) assert.ok(g.rarity(x.id, e).tier <= 3, e.n); } }
});
test('points, scale and height', () => {
  assert.deepEqual(R.TIERS.map((t) => t.points), [10, 15, 30, 60, 85, 100]); assert.deepEqual(R.TIERS.map((t) => t.name), ['NPC', 'Casual Scroller', 'Certified Scroller', 'Creator', 'OG', '1 in a Tiktokrillion']);
  const at = (s) => R.online(s, 10).name; assert.deepEqual([0, 100, 120, 130, 250, 260, 420, 430, 600, 640, 650, 1000].map(at), ['Offline', 'Offline', 'Offline', 'Casual Scroller', 'Casual Scroller', 'Algorithm Victim', 'Algorithm Victim', 'Chronically Online', 'Chronically Online', 'Chronically Online', 'Touch Some Grass', 'Touch Some Grass']);
  assert.equal(R.online(750, 10).max, 1000); let p = -1; for (let s = 0; s <= 1000; s += 5) { const f = R.followers(s, 10); assert.ok(f > p); p = f; } assert.equal(R.followers(300, 3), 10e6);
});
test('player data moves an answer: common ones sink, rare ones rise', () => {
  const id = q('Name a meme.'), T = g.tierList(id), a = T[4][0]; assert.ok(g.rarity(id, a, { total: 400, count: 160 }).tier < 4); assert.equal(g.rarity(id, a, { total: 400, count: 160 }).basis, 'players'); assert.equal(g.rarity(id, T[5][0], { total: 200, count: 1 }).tier, 5);
});
test('a full game: every tier, a suggestion left open when time runs out counts', () => {
  let t = 1e6; const s = Game.create({ engine: g, store: store(), now: () => t, id: () => 'abcdef' }), o = s.start({ player: 'p', mode: 'solo' }); assert.equal(o.n, 7); let sum = 0, last; const seen = new Set();
  for (let i = 0; i < 7; i++) { const x = s.next({ gid: o.gid, player: 'p' }), id = g.questions.find((y) => y.q === x.q).id, tier = i % 6, e = g.tierList(id, null, o.seed)[tier].find((y) => !seen.has(y.id) && g.resolve(id, y.n).entry.id === y.id); seen.add(e.id);
    if (i === 6) { const L = g.tierList(id)[0].map((y) => y.n).find((n) => /^[a-z ]{12,}$/i.test(n) && g.resolve(id, n.slice(0, 4) + n.slice(6)).status === 'maybe'); const r = s.answer({ gid: o.gid, player: 'p', text: L.slice(0, 4) + L.slice(6) }); assert.equal(r.status, 'maybe'); t += 60e3; last = s.skip({ gid: o.gid, player: 'p' }); assert.equal(last.row.name, r.real); sum += last.row.points; continue; }
    last = s.answer({ gid: o.gid, player: 'p', text: e.n }); assert.equal(last.row.tier, tier); sum += R.TIERS[tier].points; } assert.equal(last.done, true); assert.equal(last.total, sum);
});
test('Low Battery: a suggestion has to be confirmed by the holder', () => {
  const sent = []; const h = Hot({ engine: g, attempt: (...a) => Game.tryAnswer(g, store(), ...a), players: [{ id: 1, name: 'A', avatar: 0 }, { id: 2, name: 'B', avatar: 1 }], send: (m) => sent.push(m), record() {}, over() {}, seed: 'x', scale: 0.001, fuse: 60e3 }); h.begin();
  return new Promise((r) => setTimeout(r, 60)).then(() => { const m = sent.at(-1), id = g.questions.find((x) => x.q === m.q).id, n = g.pool(g.qById.get(id)).list.map((e) => e.n).find((x) => /^[a-z ]{12,}$/i.test(x) && g.resolve(id, x.slice(0, 4) + x.slice(6)).status === 'maybe'); const v = h.answer(m.holder, n.slice(0, 4) + n.slice(6)); assert.equal(v.status, 'maybe'); assert.equal(h.answer(m.holder === 1 ? 2 : 1, '', 'yes').status, 'late'); assert.equal(h.answer(m.holder, '', 'yes'), null); assert.notEqual(sent.at(-1).holder, m.holder); h.stop(); });
});
test('seeds and packs', () => { for (const p in g.packs) { const a = g.pick('s', 10, p), b = g.pick('s', 10, p); assert.deepEqual(a, b); assert.equal(a.length, 10); assert.equal(new Set(a).size, Math.min(10, g.packs[p].length), p); for (let i = 1; i < 10; i++) assert.notEqual(a[i], a[i - 1]); } });
test('looking answers up after a game', () => {
  for (const x of g.questions) { const b = g.browse(x.id, 's1', '', null); assert.equal(b.tik.tier, 5); assert.equal(b.tik.score, 100); assert.ok(b.items.length >= 20 && b.items.every((i) => i.tier < 5 && i.score >= 0 && i.score < 100)); for (let t = 0; t < 5; t++) assert.ok(g.browse(x.id, 's1', '', t).items.every((i) => i.tier === t)); const f = g.browse(x.id, 's1', b.tik.name); assert.ok(f.items.some((i) => i.tier === 5), x.q); }
  const id = q('Name a viral TikTok song.'); assert.equal(g.browse(id, 's', 'beggin').items[0].name, "Beggin'"); assert.equal(g.browse(id, 's', 'maneskin').items.some((i) => i.name === "Beggin'"), true); assert.equal(g.browse(id, 's', 'flibber glorp').items.length, 0);
  const G = Game.create({ engine: g, store: store(), id: () => 'zz' }); assert.throws(() => G.browse({ player: 'p', i: 0 }), /Finish a game/);
});
test('No sends what was typed to be looked up instead of guessing again', () => { const id = q('Name a viral TikTok song.'), h = {}, s = store(); assert.equal(Game.tryAnswer(g, s, id, h, 'old town rode').status, 'maybe'); assert.deepEqual(Game.tryAnswer(g, s, id, h, '', 'no'), { ok: false, status: 'unknown', text: 'old town rode' }); assert.equal(h.hint, null); });
test('no far-fetched guesses, no questions about a slip of the finger', () => {
  for (const [p, s] of [['Name a TikTok dance or challenge.', 'worm'], ['Name something chronically online people say.', 'adulting stuff'], ['Name an aesthetic.', 'soft lighting'], ['Name a viral TikTok sound.', 'its me hi im the problem'], ['Name a viral slang term.', 'burbur']]) { const i = [...g.qById.values()].find((x) => x.q === p).id; assert.notEqual(g.resolve(i, s).status, 'maybe', s); }
  for (const [p, s, n] of [['Name a viral TikTok song.', 'driver license', 'drivers license'], ['Name a viral TikTok song.', 'watermelon suger', null], ['Name a meme.', 'distracted boyfreind', 'Distracted Boyfriend'], ['Name a viral TikTok sound.', 'gangsta paradise', "Gangsta's Paradise"]]) { const r = g.resolve(q(p), s); if (n) { assert.equal(r.status, 'ok', s); assert.equal(r.entry.n, n); } else assert.equal(r.status, 'maybe', s); }
});
test('real answers players were refused on 29 December', () => {
  const D = [...g.qById.values()].find((x) => x.q === 'Name a TikTok song by Drake, Kanye West, Future or Travis Scott.').id; for (const s of ['otis', 'niggas in paris', 'out west']) assert.equal(g.resolve(D, s).status, 'ok', s); ok('Name a song by Drake, 21 Savage, Travis Scott or SZA.', 'normal girl'); ok('Name a song by a rock or indie band.', 'high school never ends');
  for (const s of ['miley cyrus', 'polka dots', 'diddy', 'd4vd', 'dwts', 'kylie and timothee', 'will smith slapping chris rock', 'bop house']) ok('Name anything that went viral on TikTok.', s); for (const s of ['cozy', 'trashy', 'girly girl', 'niche']) ok('Name an aesthetic.', s);
});
test('the daily set turns over at 9 PM Pacific, the same for everyone', () => {
  const d = (x) => R.dailyDay(Date.parse(x)); assert.equal(d('2026-12-28T20:59:00-08:00'), '2026-12-28'); assert.equal(d('2026-12-28T21:01:00-08:00'), '2026-12-28'); assert.equal(d('2026-12-29T20:59:59-08:00'), '2026-12-28'); assert.equal(d('2026-12-29T21:00:00-08:00'), '2026-12-29'); assert.equal(d('2026-12-30T12:00:00-08:00'), '2026-12-29'); assert.equal(d('2027-07-01T20:59:00-07:00'), '2027-06-30'); assert.equal(d('2027-07-01T21:00:00-07:00'), '2027-07-01');
  assert.equal(R.nextReset(Date.parse('2026-12-28T20:50:00-08:00')), Date.parse('2026-12-29T21:00:00-08:00')); assert.equal(R.nextReset(Date.parse('2026-12-29T21:00:05-08:00')), Date.parse('2026-12-30T21:00:00-08:00')); assert.equal(R.nextReset(Date.parse('2027-03-13T22:00:00-08:00')), Date.parse('2027-03-14T21:00:00-07:00'));
  const a = g.pick('daily-2026-12-28', 10, 'mix'), b = g.pick('daily-2026-12-29', 10, 'mix'); assert.deepEqual(a, g.pick('daily-2026-12-28', 10, 'mix')); assert.notDeepEqual(a.map((x) => x.id), b.map((x) => x.id));
});
test('four artists per prompt', () => { const l = g.questions.filter((x) => x.f === 'by'); assert.ok(l.length >= 5); for (const x of l) assert.equal(x.w.by.length, 4); const A = l.find((x) => /Rihanna/.test(x.q)), B = l.find((x) => /Taylor/.test(x.q)); ok(A.q, 'umbrella'); ok(A.q, 'crazy in love'); ok(A.q, 'super bass'); ok(B.q, 'espresso'); ok(B.q, 'seven rings', '7 rings'); assert.equal(g.resolve(A.id, 'espresso').status, 'offtopic'); });
test('one answer counts once per game', () => { const h = { used: [] }, id = q('Name a meme.'), v = Game.tryAnswer(g, store(), id, h, 'doge'); h.used.push(v.id); assert.equal(Game.tryAnswer(g, store(), id, h, 'Doge').status, 'used'); });
test('the referee is gone', () => { assert.ok(!fs.existsSync(path.join(__dirname, '../referee.js'))); for (const f of ['server.js', 'public/app.js', 'public/game.js', 'public/engine.js', 'public/hot.js']) assert.ok(!/referee/i.test(fs.readFileSync(path.join(__dirname, '..', f), 'utf8')), f); });
test('answers players reported as wrongly refused', () => {
  for (const s of ['fly shit', 'Fly Shit Gucci Mane', '1 2 buckle my shoe', 'one two buckle my shoe', '12 buckle my shoe']) ok('Name a viral TikTok sound.', s); ok('Name a viral TikTok song.', 'fly shit', 'Fly Shit');
  for (const s of ['ishowspeed my moms kinda homeless', 'my moms kinda homeless', 'guy looking back at girl', 'guy pointing at butterfly', 'dog in fire']) ok('Name a reaction image or meme template.', s);
  ok('Name a TikTok dance or challenge.', 'positions'); assert.equal(g.rarity(q('Name a TikTok dance or challenge.'), g.resolve(q('Name a TikTok dance or challenge.'), 'positions').entry).tier, 1);
});
test('the day the archive changed keeps its questions, now the first seven, and hidden answers', () => { const a = g.pick('daily-2026-12-28', 7, 'mix'); assert.equal(a.length, 7); assert.deepEqual(a.map((x) => x.id), db.pin.ids.slice(0, 7)); for (const x of a) { const e = g.byId.get(g.tikOf(x.id, 'daily-2026-12-28')); assert.equal(e.id, db.pin.tik[x.id]); assert.equal(g.rarity(x.id, g.resolve(x.id, e.n).entry, null, 'daily-2026-12-28').tier, 5, e.n); } });

test('daily prompts rest at least three days, and no day has a repeat', () => { let d = R.EPOCH; const last = {}; for (let i = 0; i < 120; i++, d = R.shift(d, 1)) { const l = g.pick('daily-' + d, 7, 'mix').map((x) => x.id); assert.equal(new Set(l).size, 7); for (const x of l) { if (i > 3 && last[x] !== undefined) assert.ok(i - last[x] >= 3, `${x} came back after ${i - last[x]} days`); last[x] = i; } } });
test('back-to-back unlimited games do not share prompts', () => { let n = 0; const G = Game.create({ engine: g, store: store(), id: () => 'g' + n++ }); let same = 0; const seen = []; for (let i = 0; i < 6; i++) { const o = G.start({ player: 'p', mode: 'solo' }), l = g.pick(o.seed, 7, 'mix').map((x) => x.id); if (i) same += l.filter((x) => seen.at(-1).includes(x)).length; seen.push(l); } assert.ok(same <= 5, 'shared ' + same); });
test('genre and title prompts', () => {
  ok('Name a rap song.', 'gods plan', "God's Plan"); ok('Name a country song.', 'last night'); ok('Name an R&B or soul song.', 'kill bill'); ok('Name a song by a rock or indie band.', 'believer'); ok('Name a song by a female singer or rapper.', 'espresso');
  assert.notEqual(g.resolve(q('Name a country song.'), 'gods plan').status, 'ok'); assert.notEqual(g.resolve(q('Name a rap song.'), 'espresso').status, 'ok');
  ok('Name a song with the word "love" in the title.', 'love story'); ok('Name a song with a number in the title.', '7 rings'); ok('Name a song with a body part in the title.', 'my heart will go on'); assert.notEqual(g.resolve(q('Name a song with the word "love" in the title.'), 'espresso').status, 'ok');
});
