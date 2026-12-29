const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), { spawn } = require('child_process'), WebSocket = require('ws');
const E = require('../public/engine.js'), g = E.create(require('../public/db.json')); const PORT = 3177, U = 'http://localhost:' + PORT, F = '/tmp/tikrillion-test.sqlite';
let proc;
const api = async (op, b = {}) => { const r = await fetch(U + '/api', { method: 'POST', body: JSON.stringify({ op, ...b }) }); const j = await r.json(); if (!r.ok) throw new Error(j.error); return j; };
const byText = (t) => [...g.qById.values()].find((q) => q.q === t).id;
const ansOf = (q, tier, salt) => { const l = g.tierList(byText(q), null, salt)[tier === 5 ? 5 : tier].filter((e) => tier === 5 || salt || !g.pool(g.qById.get(byText(q))).gems.includes(e.id)); const e = l.find((e) => !gave.has(e.id) && g.resolve(byText(q), e.n).entry?.id === e.id); gave.add(e.id); return e.n; }; const gave = new Set(); // every test answer is new, because repeats are refused
class P { constructor(name) { this.name = name; this.log = []; this.w = []; }
  async in() { const h = await api('hello', { name: this.name, avatar: 1 }); this.token = h.token; await this.open(); return this; }
  open() { return new Promise((ok) => { this.ws = new WebSocket('ws://localhost:' + PORT + '/ws'); this.ws.on('open', () => this.send({ t: 'auth', token: this.token })); this.ws.on('message', (d) => { const m = JSON.parse(d); this.log.push(m); this.w = this.w.filter((x) => { if (x.f(m)) { x.ok(m); return false; } return true; }); if (m.t === 'hi') { this.id = m.id; ok(); } }); }); }
  send(m) { this.ws.send(JSON.stringify(m)); }
  wait(f, ms = 8000) { return new Promise((ok, no) => { const t = setTimeout(() => no(new Error(this.name + ' waited too long for ' + f)), ms); this.w.push({ f, ok: (m) => { clearTimeout(t); ok(m); } }); }); } }
test.beforeEach(() => gave.clear());
test.before(async () => {
  for (const x of ['', '-wal', '-shm']) fs.rmSync(F + x, { force: true });
  proc = spawn('node', ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT, DB_FILE: F, FAST: '1', ROUND_SECS: '4', NO_PROXY: 'localhost', no_proxy: 'localhost' }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((ok) => proc.stdout.on('data', (d) => /localhost/.test(d) && ok()));
});
test.after(() => { proc.kill(); });

test('the archive is never served to players', async () => { for (const f of ['/db.json', '/engine.js', '/../server.js', '/..%2fserver.js', '/%2e%2e/package.json']) assert.equal((await fetch(U + f)).status, 404, f); assert.equal((await fetch(U + '/')).status, 200); });

test('daily game: scoring, one attempt, board, saved finds', async () => {
  const { token } = await api('hello', { name: 'Dee', avatar: 2 }); let s = await api('start', { token, mode: 'daily' }); await api('next', { token, gid: s.gid }); await new Promise((r) => setTimeout(r, 300)); s = await api('start', { token, mode: 'daily' }); assert.equal((await api('next', { token, gid: s.gid })).left < 24800, true, 'reloading does not reset the clock'); let total = 0, last;
  for (let i = 0; i < 10; i++) { const q = await api('next', { token, gid: s.gid }); const bad = await api('answer', { token, gid: s.gid, text: 'zzz qqq xxx' }); assert.equal(bad.final, false); const tier = i === 0 ? 5 : i % 4; last = await api('answer', { token, gid: s.gid, text: ansOf(q.q, tier, s.seed) }); assert.equal(last.row.tier, tier, q.q); total += E.TIERS[tier].points; assert.ok(!('entry' in last.row)); }
  assert.equal(last.done, true); assert.equal(last.total, total); assert.equal(last.end.rank, 1); assert.equal(last.end.newBest, true);
  assert.equal((await api('start', { token, mode: 'daily' })).played, true);
  const look = await api('browse', { token, i: 0, text: '' }); assert.equal(look.tik.tier, 5); assert.ok(look.items.length > 10); assert.equal((await api('browse', { token, i: 2, day: (await api('hello', { token })).me.today, text: '' })).tik.tier, 5); const spy = await api('hello', { name: 'Spy' }); await assert.rejects(api('browse', { token: spy.token, i: 0 })); await assert.rejects(api('browse', { token: spy.token, i: 0, day: spy.me.today })); const c = await api('collection', { token }); assert.equal(c.me.streak, 1); assert.equal(c.finds[0].tier, 5); const rec = await api('records', { token }); assert.equal(rec.firsts[0].name, 'Dee');
  await assert.rejects(api('next', { token: 'x'.repeat(48), gid: s.gid }));
});
test('a challenge seed gives two people the same questions; nobody can play someone else\'s game', async () => {
  const a = await api('hello', { name: 'A' }), b = await api('hello', { name: 'B' }); const x = await api('start', { token: a.token, mode: 'challenge', seed: 'abcd23' }), y = await api('start', { token: b.token, mode: 'challenge', seed: 'abcd23' });
  assert.equal((await api('next', { token: a.token, gid: x.gid })).q, (await api('next', { token: b.token, gid: y.gid })).q); await assert.rejects(api('answer', { token: b.token, gid: x.gid, text: 'renegade' }));
});
test('did you mean: yes needs an open suggestion, no moves on, the server keeps the answer', async () => {
  const { token } = await api('hello', { name: 'Typo' }), s = await api('start', { token, mode: 'solo' }), q = await api('next', { token, gid: s.gid }); const id = byText(q.q), n = g.pool(g.qById.get(id)).list.map((e) => e.n).find((x) => /^[a-z ]{9,}$/i.test(x) && g.resolve(id, x.slice(0, 4) + x.slice(5)).status === 'maybe'), bad = n.slice(0, 4) + n.slice(5), go = (b) => api('answer', { token, gid: s.gid, ...b });
  assert.equal((await go({ act: 'yes' })).final, false, 'nothing to say yes to'); let r = await go({ text: bad }); assert.equal(r.status, 'maybe'); const first = r.real; r = await go({ act: 'no' }); assert.notEqual(r.real, first); r = await go({ text: 'zzz qqq' }); assert.equal(r.status, 'unknown'); r = await go({ text: bad }); r = await go({ act: 'yes' }); assert.equal(r.final, true); assert.equal(r.row.name, first); assert.ok(r.row.points >= 10);
});
test('private room: five players, hidden answers, simultaneous reveal, final, rematch', async () => {
  const ps = await Promise.all(['Ann', 'Bo', 'Cy', 'Di', 'Ed'].map((n) => new P(n).in())); const [ann] = ps;
  let w = ann.wait((m) => m.t === 'room'); ann.send({ t: 'create', pack: 'mix', rounds: 3 }); const room = await w; assert.match(room.code, /^[A-Z0-9]{4}$/);
  w = ann.wait((m) => m.t === 'oops'); ann.send({ t: 'start' }); await w;
  const full = ann.wait((m) => m.t === 'room' && m.players.length === 5); for (const p of ps.slice(1)) p.send({ t: 'join', code: room.code.toLowerCase() }); await full;
  w = ps[1].wait((m) => m.t === 'room' && m.phase === 'question', 700).then(() => 'started', () => 'no'); ps[1].send({ t: 'start' }); assert.equal(await w, 'no', 'only the host starts');
  let qs = ps.map((p) => p.wait((m) => m.t === 'room' && m.phase === 'question' && m.i === 0)); const fin = ps.map((p) => p.wait((m) => m.t === 'final', 30000)); ann.send({ t: 'start' });
  const want = [0, 0, 0, 0, 0], had = new Set([...g.entries].filter((e) => gave.has(e.id)).map((e) => e.n));
  for (let i = 0; i < 3; i++) {
    const q = await Promise.all(qs); assert.equal(new Set(q.map((x) => x.q)).size, 1, 'everyone sees the same question');
    qs = ps.map((p) => p.wait((m) => m.t === 'room' && m.phase === 'question' && m.i === i + 1, 20000).catch(() => null)); const rev = ps.map((p) => p.wait((m) => m.t === 'reveal' && m.i === i));
    ps.forEach((p, k) => { if (k === 1 && i === 1) { for (const e of g.entries) if (gave.has(e.id)) had.add(e.n); const id = byText(q[0].q), n = g.tierList(id)[0].map((e) => e.n).find((x) => /^[a-z ]{9,}$/i.test(x) && g.resolve(id, x.slice(0, 4) + x.slice(5)).status === 'maybe' && !had.has(g.resolve(id, x.slice(0, 4) + x.slice(5)).entry.n) && g.rarity(id, g.resolve(id, x.slice(0, 4) + x.slice(5)).entry).tier === 0); want[1] += 10; return p.send({ t: 'answer', text: n.slice(0, 4) + n.slice(5) }); } const tier = [3, 0, 1, 2, -1][k]; if (tier < 0) return p.send({ t: 'answer', text: 'flibber glorp' }); p.send({ t: 'answer', text: ansOf(q[0].q, tier) }); want[k] += E.TIERS[tier].points; });
    const r = await Promise.all(rev); for (const x of r) { assert.deepEqual(x.list, r[0].list); assert.equal(x.list.at(-1).name, 'Ann', 'the rarest answer is revealed last'); assert.equal(x.list[0].tried, 'flibber glorp'); }
  }
  const f = await Promise.all(fin); assert.deepEqual(f[0].list.map((x) => [x.name, x.score]), [['Ann', want[0]], ['Di', want[3]], ['Cy', want[2]], ['Bo', want[1]], ['Ed', 0]]);
  for (const p of ps) for (const m of p.log) if (m.t === 'room') assert.ok(!JSON.stringify(m).includes('"ans"'));
  w = ps[3].wait((m) => m.t === 'room' && m.phase === 'question'); ann.send({ t: 'start' }); await w;
  // a dropped player comes back to the same seat and score
  ps[2].ws.close(); await ann.wait((m) => m.t === 'room' && m.players.find((x) => x.name === 'Cy' && !x.on)); const back = ann.wait((m) => m.t === 'room' && m.players.find((x) => x.name === 'Cy' && x.on)); await ps[2].open(); await back;
  // the host leaves and someone else takes over
  w = ps[1].wait((m) => m.t === 'room' && m.host !== ann.id); ann.send({ t: 'leave' }); await w; for (const p of ps) p.ws.close();
});
test('quick match pairs strangers and starts by itself', async () => {
  const a = await new P('Q1').in(), b = await new P('Q2').in(); const s = [a, b].map((p) => p.wait((m) => m.t === 'room' && m.phase === 'question' && m.pub)); a.send({ t: 'queue' }); assert.equal((await a.wait((m) => m.t === 'queue')).n, 1); b.send({ t: 'queue' }); const r = await Promise.all(s); assert.equal(r[0].code, r[1].code);
  const rv = a.wait((m) => m.t === 'reveal'); a.send({ t: 'answer', text: 'rude unknown words' }); const x = await rv; assert.ok(x.list.every((p) => p.tried === null), 'strangers never see each other\'s rejected text'); a.ws.close(); b.ws.close();
});

test('packs save progress, the archive refuses today, friends share a board', async () => {
  const a = await api('hello', { name: 'Pia' }), b = await api('hello', { name: 'Quin' }), t = a.token; let s = await api('start', { token: t, mode: 'pack', pack: 'people' }); assert.equal(s.n, 10); assert.equal(a.me.sizes.people, 10);
  for (let i = 0; i < 3; i++) { const q = await api('next', { token: t, gid: s.gid }); await api('answer', { token: t, gid: s.gid, text: ansOf(q.q, 2) }); }
  s = await api('start', { token: t, mode: 'pack', pack: 'people' }); assert.deepEqual([s.i, s.total, s.rows.length], [3, 90, 3]); assert.equal((await api('profile', { token: t })).me.packs.people.i, 3);
  await assert.rejects(api('start', { token: t, mode: 'archive', day: a.me.today })); await assert.rejects(api('start', { token: t, mode: 'archive', day: '2020-01-01' }));
  await api('befriend', { token: t, code: b.me.code }); assert.deepEqual((await api('friends', { token: b.token })).friends.map((x) => x.name).sort(), ['Pia', 'Quin']); await assert.rejects(api('befriend', { token: t, code: 'nope' }));
});
test('Low Battery: turns, no repeats, lives, a winner', async () => {
  const ps = [await new P('H1').in(), await new P('H2').in(), await new P('H3').in()], [h] = ps; let w = h.wait((m) => m.t === 'room'); h.send({ t: 'create', mode: 'hot' }); const code = (await w).code; w = h.wait((m) => m.t === 'room' && m.players.length === 3); ps.slice(1).forEach((p) => p.send({ t: 'join', code })); assert.equal((await w).mode, 'hot');
  const go = h.wait((m) => m.t === 'hot' && m.ev === 'go'), fin = ps.map((p) => p.wait((m) => m.t === 'final', 30000)); h.send({ t: 'start' }); const g0 = await go, hold = ps.find((p) => p.id === g0.holder), other = ps.find((p) => p.id !== g0.holder), word = ansOf(g0.q, 0);
  other.send({ t: 'answer', text: ansOf(g0.q, 1) }); w = h.wait((m) => m.t === 'hot' && m.ev === 'pass'); hold.send({ t: 'answer', text: word }); const p1 = await w; assert.equal(p1.from, hold.id, 'only the holder can answer'); assert.notEqual(p1.holder, hold.id); assert.equal(p1.count, 1);
  const nx = ps.find((p) => p.id === p1.holder); w = nx.wait((m) => m.t === 'judge'); nx.send({ t: 'answer', text: word }); assert.equal((await w).status, 'used'); const dead = await h.wait((m) => m.t === 'hot' && m.ev === 'dead'); assert.equal(dead.players.find((p) => p.id === dead.who).lives, 1);
  const f = await Promise.all(fin); assert.equal(f[0].hot, true); assert.equal(f[0].list.filter((x) => x.lives > 0).length, 1); assert.ok(f[0].list[0].lives > 0); ps.forEach((p) => p.ws.close());
});
