// Tiktokrillion server: static files, one-player API, multiplayer rooms, matchmaking, SQLite storage.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');
const { WebSocket, WebSocketServer } = require('ws');
const Engine = require('./public/engine.js'), Rules = require('./public/rules.js'), Game = require('./public/game.js'), Hot = require('./public/hot.js'), Verify = require('./public/verify.js'), claude = require('./claude.js');

const PORT = +process.env.PORT || 3000, DB_FILE = process.env.DB_FILE || path.join(__dirname, 'tikrillion.sqlite');
const REVEAL_SCALE = process.env.FAST ? 0.05 : 1; // tests shorten the pauses between phases
const SECS = +process.env.ROUND_SECS || Game.SECS;
const Stats = require('./stats.js');
const engine = Engine.create(JSON.parse(fs.readFileSync(path.join(__dirname, 'public/db.json'), 'utf8')));
const id = (n) => { const A = 'abcdefghjkmnpqrstuvwxyz23456789'; let s = ''; while (s.length < n) s += A[crypto.randomInt(A.length)]; return s; };
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const TZ = process.env.DAILY_TZ || Rules.ZONE, HOUR = +(process.env.DAILY_HOUR || Rules.RESET); // the daily set changes at this hour here, for everyone
const today = () => Rules.dailyDay(Date.now(), TZ, HOUR), before = (d) => Rules.shift(d, -1);

// ---------- storage ----------
const sql = new DatabaseSync(DB_FILE);
sql.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;
CREATE TABLE IF NOT EXISTS players(id TEXT PRIMARY KEY, token TEXT UNIQUE, name TEXT, avatar INTEGER, games INTEGER DEFAULT 0, best INTEGER DEFAULT 0, wins INTEGER DEFAULT 0, streak INTEGER DEFAULT 0, last_daily TEXT, created TEXT);
CREATE TABLE IF NOT EXISTS answers(q TEXT, e TEXT, p TEXT, at TEXT, PRIMARY KEY(q,e,p));
CREATE INDEX IF NOT EXISTS answers_q ON answers(q);
CREATE TABLE IF NOT EXISTS finds(p TEXT, e TEXT, name TEXT, tier INTEGER, q TEXT, at TEXT, PRIMARY KEY(p,e));
CREATE INDEX IF NOT EXISTS finds_t ON finds(tier, at);
CREATE TABLE IF NOT EXISTS firsts(e TEXT, q TEXT, name TEXT, p TEXT, at TEXT, PRIMARY KEY(q,e));
CREATE TABLE IF NOT EXISTS daily(day TEXT, p TEXT, score INTEGER, rows TEXT, PRIMARY KEY(day,p));
CREATE TABLE IF NOT EXISTS archive(day TEXT, p TEXT, score INTEGER, rows TEXT, PRIMARY KEY(day,p));
CREATE TABLE IF NOT EXISTS packs(p TEXT, pack TEXT, best INTEGER, PRIMARY KEY(p,pack));
CREATE TABLE IF NOT EXISTS drafts(p TEXT, k TEXT, v TEXT, PRIMARY KEY(p,k));
CREATE TABLE IF NOT EXISTS friends(a TEXT, b TEXT, PRIMARY KEY(a,b));
CREATE TABLE IF NOT EXISTS review(q TEXT, k TEXT, text TEXT, status TEXT, n INTEGER DEFAULT 1, at TEXT, PRIMARY KEY(q,k));
CREATE TABLE IF NOT EXISTS checked(q TEXT, k TEXT, text TEXT, ok INTEGER, v TEXT, at INTEGER, PRIMARY KEY(q,k));
CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT);
DROP TABLE IF EXISTS verdicts;`);
// earlier versions scored on other scales: rebuild scores from the saved tiers
if (sql.prepare('PRAGMA user_version').get().user_version < 3) {
  sql.exec('UPDATE players SET best=0; DELETE FROM packs; DELETE FROM drafts');
  for (const tb of ['daily', 'archive']) for (const d of sql.prepare(`SELECT day, p, rows FROM ${tb}`).all()) { const rows = JSON.parse(d.rows).map((r) => ({ ...r, points: r.tier < 0 ? 0 : Engine.TIERS[r.tier].points })), t = rows.reduce((a, r) => a + r.points, 0); sql.prepare(`UPDATE ${tb} SET rows=?, score=? WHERE day=? AND p=?`).run(JSON.stringify(rows), t, d.day, d.p); sql.prepare('UPDATE players SET best=MAX(best,?) WHERE id=?').run(t, d.p); }
  sql.exec('PRAGMA user_version=3');
}
// climbs went from ten questions to seven: finished ones keep their first seven answers, so every score has the same maximum. The old results stay in the ten_* tables
if (sql.prepare('PRAGMA user_version').get().user_version < 4) {
  sql.exec('BEGIN'); for (const tb of ['players', 'daily', 'archive', 'packs', 'drafts']) sql.exec(`CREATE TABLE IF NOT EXISTS ten_${tb} AS SELECT * FROM ${tb}`);
  const N = Rules.ROUNDS, sum = (l) => l.reduce((a, r) => a + (r.points || 0), 0); sql.exec('UPDATE players SET best=0; DELETE FROM packs');
  for (const d of sql.prepare("SELECT p, k, v FROM drafts").all()) { // half-finished climbs already past question seven are done
    const v = JSON.parse(d.v); if (v.i < N) continue; sql.prepare('DELETE FROM drafts WHERE p=? AND k=?').run(d.p, d.k); const day = /^daily-(.+)$/.exec(d.k); if (!day) continue;
    const l = v.rows.slice(0, N).map((r) => ({ q: r.q, name: r.name || null, tier: r.ok ? r.tier : -1, points: r.points || 0 })), today1 = day[1] === Rules.dailyDay(Date.now(), TZ, HOUR);
    if (sql.prepare(`INSERT OR IGNORE INTO ${today1 ? 'daily' : 'archive'} VALUES(?,?,?,?)`).run(day[1], d.p, sum(l), JSON.stringify(l)).changes) { sql.prepare('UPDATE players SET games=games+1 WHERE id=?').run(d.p); if (today1) sql.prepare('UPDATE players SET streak=CASE WHEN last_daily=? THEN streak+1 ELSE 1 END, last_daily=? WHERE id=?').run(Rules.shift(day[1], -1), day[1], d.p); }
  }
  for (const tb of ['daily', 'archive']) for (const d of sql.prepare(`SELECT day, p, rows FROM ${tb}`).all()) { const l = JSON.parse(d.rows).slice(0, N), t = sum(l); sql.prepare(`UPDATE ${tb} SET rows=?, score=? WHERE day=? AND p=?`).run(JSON.stringify(l), t, d.day, d.p); sql.prepare('UPDATE players SET best=MAX(best,?) WHERE id=?').run(t, d.p); }
  sql.exec('PRAGMA user_version=4; COMMIT');
}
// the first checks were too strict, so nothing they refused is held against an answer any more
if (sql.prepare('PRAGMA user_version').get().user_version < 5) sql.exec("DELETE FROM checked WHERE ok=0; UPDATE review SET status='open' WHERE status='rejected'; PRAGMA user_version=5");
const P = {}; const run = (s, ...a) => (P[s] = P[s] || sql.prepare(s)).run(...a), one = (s, ...a) => (P[s] = P[s] || sql.prepare(s)).get(...a), all = (s, ...a) => (P[s] = P[s] || sql.prepare(s)).all(...a);
if ((one("SELECT v FROM meta WHERE k='stamp'") || {}).v !== engine.stamp) { sql.exec('DELETE FROM drafts'); run("INSERT OR REPLACE INTO meta VALUES('stamp',?)", engine.stamp); } // new question set: half-finished climbs would point at the wrong prompts
const iso = () => new Date().toISOString();

const store = {
  stats: (q, e) => ({ total: one('SELECT COUNT(DISTINCT p) c FROM answers WHERE q=?', q).c, count: one('SELECT COUNT(*) c FROM answers WHERE q=? AND e=?', q, e).c }),
  record({ player, qid, entry, tier }) {
    run('INSERT OR IGNORE INTO answers VALUES(?,?,?,?)', qid, entry.id, player, iso());
    const old = one('SELECT tier FROM finds WHERE p=? AND e=?', player, entry.id);
    if (!old) run('INSERT INTO finds VALUES(?,?,?,?,?,?)', player, entry.id, entry.n, tier, engine.qById.get(qid).q, iso());
    else if (tier > old.tier) run('UPDATE finds SET tier=?, q=?, at=? WHERE p=? AND e=?', tier, engine.qById.get(qid).q, iso(), player, entry.id);
    if (tier === 5) run('INSERT OR IGNORE INTO firsts VALUES(?,?,?,?,?)', entry.id, qid, entry.n, player, iso());
    if (tier >= 4) shout(player, entry.n, tier);
  },
  miss({ qid, text, status }) {
    if (status !== 'unknown') return; const k = Engine.norm(text).slice(0, 80); if (k.length < 3) return;
    run('INSERT INTO review(q,k,text,status,at) VALUES(?,?,?,?,?) ON CONFLICT(q,k) DO UPDATE SET n=n+1, at=excluded.at', qid, k, text, 'open', iso());
  },
  draft: (p, k) => { const d = one('SELECT v FROM drafts WHERE p=? AND k=?', p, k); return d ? JSON.parse(d.v) : null; },
  saveDraft: (p, k, v) => { if (v) run('INSERT OR REPLACE INTO drafts VALUES(?,?,?)', p, k, JSON.stringify(v)); else run('DELETE FROM drafts WHERE p=? AND k=?', p, k); },
  finish({ player, mode, total, day, pack, rows }) {
    run('UPDATE players SET games=games+1 WHERE id=?', player);
    if (mode === 'party') return {};
    if (mode === 'pack') { const b = (one('SELECT best FROM packs WHERE p=? AND pack=?', player, pack) || { best: 0 }).best; run('INSERT OR REPLACE INTO packs VALUES(?,?,?)', player, pack, Math.max(b, total)); return { best: Math.max(b, total), newBest: total > b }; }
    const b = one('SELECT best FROM players WHERE id=?', player).best, out = { best: Math.max(b, total), newBest: total > b };
    if (out.newBest) run('UPDATE players SET best=? WHERE id=?', total, player);
    const slim = JSON.stringify(rows.map((r) => ({ q: r.q, name: r.name || null, tier: r.ok ? r.tier : -1, points: r.points || 0 })));
    if (mode === 'archive') run('INSERT OR IGNORE INTO archive VALUES(?,?,?,?)', day, player, total, slim);
    if (mode === 'daily') {
      const ins = run('INSERT OR IGNORE INTO daily VALUES(?,?,?,?)', day, player, total, slim);
      if (ins.changes) { const y = before(day), pl = one('SELECT last_daily l, streak s FROM players WHERE id=?', player); run('UPDATE players SET streak=?, last_daily=? WHERE id=?', pl.l === y ? pl.s + 1 : 1, day, player); }
      Object.assign(out, dailyBoard(day, player));
    }
    return out;
  },
};
function dailyBoard(day, player) {
  const top = all('SELECT p.name, p.avatar, d.score, d.p=? me FROM daily d JOIN players p ON p.id=d.p WHERE d.day=? ORDER BY d.score DESC, d.rowid LIMIT 20', player, day);
  const n = one('SELECT COUNT(*) c FROM daily WHERE day=?', day).c, mine = one('SELECT score, rows FROM daily WHERE day=? AND p=?', day, player);
  const rank = mine ? one('SELECT COUNT(*) c FROM daily WHERE day=? AND score>?', day, mine.score).c + 1 : null;
  const beat = mine && n >= 5 ? Math.round((one('SELECT COUNT(*) c FROM daily WHERE day=? AND score<?', day, mine.score).c / (n - 1)) * 100) : null;
  const friends = all('SELECT p.name, p.avatar, d.score, p.id=? me FROM players p LEFT JOIN daily d ON d.p=p.id AND d.day=? WHERE p.id=? OR p.id IN (SELECT b FROM friends WHERE a=?) ORDER BY d.score DESC LIMIT 100', player, day, player, player);
  return { day, board: top, friends, beat, players: n, rank, mine: mine ? { score: mine.score, rows: JSON.parse(mine.rows) } : null };
}

// ---------- answers the archive does not know ----------
// With ANTHROPIC_API_KEY set, they are looked up on the web by Claude. Every verdict is kept for good, and an accepted answer joins the archive for everyone.
// Two steps: a quick question to Claude settles most answers for a fraction of the price, and only the rest need a web search.
const limiter = (key, day, player) => { const spent = { day: '', all: 0, by: new Map() }; return (who) => { const t = new Date().toISOString().slice(0, 10); if (spent.day !== t) { spent.day = t; spent.all = +((one('SELECT v FROM meta WHERE k=?', key + t) || {}).v || 0); spent.by.clear(); } const n = spent.by.get(who) || 0; if (spent.all >= day || n >= player) return false; spent.all++; spent.by.set(who, n + 1); run('INSERT OR REPLACE INTO meta VALUES(?,?)', key + t, String(spent.all)); return true; }; };
const allow = limiter('looked-', +(process.env.VERIFY_DAILY || 1000), +(process.env.VERIFY_PLAYER || 40)), allowQuick = limiter('quick-', +(process.env.QUICK_DAILY || 20000), +(process.env.QUICK_PLAYER || 300));
const verify = claude.ready ? Verify.create({ engine, ask: claude.ask, quick: claude.quick, allow, allowQuick, ms: +(process.env.VERIFY_MS || 15000), saved: all('SELECT q, text, v, at FROM checked ORDER BY at').map((r) => ({ q: r.q, text: r.text, v: JSON.parse(r.v), at: r.at })),
  keep: (r) => { const k = Engine.norm(r.text).slice(0, 80); run('INSERT OR REPLACE INTO checked VALUES(?,?,?,?,?,?)', r.q, k, r.text, r.v.ok ? 1 : 0, JSON.stringify(r.v), r.at); run('INSERT INTO review(q,k,text,status,at) VALUES(?,?,?,?,?) ON CONFLICT(q,k) DO UPDATE SET status=excluded.status', r.q, k, r.text, r.v.ok ? 'accepted' : 'rejected', iso()); } }) : null;
if (!verify) for (const r of all('SELECT q, text, v FROM checked WHERE ok=1 ORDER BY at')) engine.learn({ qid: r.q, text: r.text, v: JSON.parse(r.v) }); // earlier finds stay valid without a key
const lookup = (qid, text, who, salt) => (verify && text && verify.worth(qid, text) ? verify.check(qid, text, who).then((e) => { if (e) return Game.award(engine, store, qid, e, salt); store.miss({ qid, text, status: 'unknown' }); return e; }) /* null = refused, undefined = could not tell */ : null);

const solo = Game.create({ engine, store, id, verify });

// ---------- players ----------
const BLOCK = /n[i1!]gg|f[a@]gg|r[e3]tard|cunt|rape|nazi|hitler|porn|kys\b/i;
const cleanName = (s) => { s = String(s || '').replace(/[^\p{L}\p{N} _.\-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 16); return !s || BLOCK.test(s.replace(/[ _.\-]/g, '')) ? 'Scroller ' + crypto.randomInt(100, 999) : s; };
const byToken = (t) => (typeof t === 'string' && t.length >= 20 ? one('SELECT * FROM players WHERE token=?', sha(t)) : null);
function hello({ token, name, avatar }) {
  avatar = Math.max(0, Math.min(11, avatar | 0)); let p = byToken(token);
  if (!p) { token = crypto.randomBytes(24).toString('hex'); const pid = id(10); run('INSERT INTO players(id,token,name,avatar,created) VALUES(?,?,?,?,?)', pid, sha(token), cleanName(name), avatar, iso()); p = byToken(token); }
  else if (name !== undefined) { run('UPDATE players SET name=?, avatar=? WHERE id=?', cleanName(name), avatar, p.id); p = byToken(token); }
  return { token, me: profile(p) };
}
function profile(p) {
  const tiers = [0, 0, 0, 0, 0, 0]; for (const r of all('SELECT tier, COUNT(*) c FROM finds WHERE p=? GROUP BY tier', p.id)) tiers[r.tier] = r.c;
  const y = before(today());
  const packs = {}; for (const d of all("SELECT k, v FROM drafts WHERE p=? AND k LIKE 'pack-%'", p.id)) { const v = JSON.parse(d.v); packs[d.k.slice(5)] = { i: v.i, total: v.total }; } for (const b of all('SELECT pack, best FROM packs WHERE p=?', p.id)) packs[b.pack] = { ...(packs[b.pack] || { i: 0, total: 0 }), best: b.best };
  return { name: p.name, avatar: p.avatar, code: p.id, packs, sizes: Object.fromEntries(Object.entries(engine.packs).map(([k, l]) => [k, Game.PACK_ROUNDS])), today: today(), next: Rules.nextReset(Date.now(), TZ, HOUR), games: p.games, best: p.best, wins: p.wins, streak: p.last_daily >= y ? p.streak : 0, dailyDone: p.last_daily === today(), tiers };
}
const ops = {
  start: (p, b) => {
    const t = today(), mode = ['daily', 'archive', 'pack', 'challenge', 'party'].includes(b.mode) ? b.mode : 'solo'; let day = t;
    if (mode === 'daily' && one('SELECT 1 x FROM daily WHERE day=? AND p=?', t, p.id)) return { played: true, ...dailyBoard(t, p.id) };
    if (mode === 'archive') { day = String(b.day || ''); if (!/^\d{4}-\d\d-\d\d$/.test(day) || !(Game.dayNo(day) >= 1) || day >= t) throw new Error('That day is not in the archive.'); for (const tb of ['daily', 'archive']) { const m = one(`SELECT score, rows FROM ${tb} WHERE day=? AND p=?`, day, p.id); if (m) return { played: true, day, mine: { score: m.score, rows: JSON.parse(m.rows) } }; } }
    return solo.start({ player: p.id, mode, pack: String(b.pack || 'mix'), seed: /^[a-z0-9]{4,12}$/.test(b.seed || '') ? b.seed : undefined, day });
  },
  archive: (p) => { const s = {}; for (const r of [...all('SELECT day, score FROM archive WHERE p=?', p.id), ...all('SELECT day, score FROM daily WHERE p=?', p.id)]) s[r.day] = r.score; return { today: today(), scores: s }; },
  befriend: (p, b) => { const f = one('SELECT id, name FROM players WHERE id=?', String(b.code || '')); if (!f || f.id === p.id) throw new Error('That friend link does not work.'); run('INSERT OR IGNORE INTO friends VALUES(?,?)', p.id, f.id); run('INSERT OR IGNORE INTO friends VALUES(?,?)', f.id, p.id); return { name: f.name }; },
  friends: (p) => ({ me: profile(p), ...dailyBoard(today(), p.id) }),
  next: (p, b) => solo.next({ gid: b.gid, player: p.id }),
  answer: (p, b) => solo.answer({ gid: b.gid, player: p.id, text: b.text, act: b.act }),
  check: (p, b) => solo.check({ gid: b.gid, player: p.id }),
  browse: (p, b) => { if (b.day && !['daily', 'archive'].some((t) => one(`SELECT 1 x FROM ${t} WHERE day=? AND p=?`, String(b.day), p.id))) throw new Error('Finish that day first, then you can look up its answers.'); return solo.browse({ player: p.id, i: b.i, text: b.text, tier: b.tier, day: b.day ? String(b.day) : null }); },
  skip: (p, b) => solo.skip({ gid: b.gid, player: p.id }),
  profile: (p) => ({ me: profile(p) }),
  collection: (p) => ({ me: profile(p), finds: all('SELECT name, tier, q, at FROM finds WHERE p=? ORDER BY tier DESC, at DESC LIMIT 400', p.id) }),
  records: (p) => ({
    ...dailyBoard(today(), p.id),
    firsts: all('SELECT f.name answer, f.q qid, p.name, p.avatar, f.at FROM firsts f JOIN players p ON p.id=f.p ORDER BY f.at DESC LIMIT 20').map((x) => ({ ...x, q: (engine.qById.get(x.qid) || {}).q })),
    rare: all('SELECT f.name answer, f.tier, f.q, p.name, p.avatar, f.at FROM finds f JOIN players p ON p.id=f.p WHERE f.tier>=4 ORDER BY f.at DESC LIMIT 30'),
    found: one('SELECT COUNT(*) c FROM firsts').c,
  }),
};

// ---------- http ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
const HIDDEN = new Set(['/db.json', '/engine.js', '/game.js', '/hot.js', '/verify.js']); // the answers stay on the server
const hits = new Map(); setInterval(() => hits.clear(), 10e3).unref();
const limited = (k, max) => { const n = (hits.get(k) || 0) + 1; hits.set(k, n); return n > max; };
const ipOf = (req) => (process.env.TRUST_PROXY && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()) || req.socket.remoteAddress;
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x'), send = (c, o) => { res.writeHead(c, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(o)); };
  if (url.pathname === '/api' && req.method === 'POST') {
    if (limited('h' + ipOf(req), 200)) return send(429, { error: 'Too many requests. Wait a few seconds.' });
    let b = ''; req.on('data', (d) => { b += d; if (b.length > 4000) req.destroy(); });
    req.on('end', async () => {
      try {
        const m = JSON.parse(b);
        if (m.op === 'hello') { if (!byToken(m.token) && limited('n' + ipOf(req), 20)) return send(429, { error: 'Too many new players from here. Wait a few seconds.' }); return send(200, { ...hello(m), server: true, online: wss.clients.size }); }
        const p = byToken(m.token); if (!p) return send(401, { error: 'Your session is gone. Reload the page.' });
        if (!Object.hasOwn(ops, m.op)) return send(400, { error: 'Unknown request.' });
        send(200, await ops[m.op](p, m));
      } catch (e) { send(400, { error: e instanceof SyntaxError ? 'Bad request.' : e.message }); }
    });
    return;
  }
  if (url.pathname === '/healthz') return send(200, { ok: true });
  if (url.pathname === '/stats' && process.env.STATS_KEY) {
    const auth = req.headers.authorization;
    if (!Stats.allowed(auth, process.env.STATS_KEY)) { const slow = auth && limited('s' + ipOf(req), 5); res.writeHead(slow ? 429 : 401, { ...(slow ? {} : { 'www-authenticate': 'Basic realm="Tiktokrillion stats"' }), 'cache-control': 'no-store' }); return res.end(slow ? 'Too many tries. Wait a few seconds.' : 'Password needed.'); }
    res.writeHead(200, { 'content-type': TYPES['.html'], 'cache-control': 'no-store' }); return res.end(Stats.page(Stats.numbers(all, TZ)));
  }
  if (url.pathname === '/healthz/rooms') return roomsCheck().then((r) => send(r.ok ? 200 : 503, r));
  if (url.pathname === '/') { res.writeHead(200, { 'content-type': TYPES['.html'], 'cache-control': 'no-cache' }); return res.end(fs.readFileSync(path.join(__dirname, 'public/index.html'), 'utf8').replace('<!--server-->', '<script>window.TIK_SERVER=1</script>').replace(/<meta name="claude:search"[^>]*>/, '<meta name="description" content="A rare-answer game about TikTok, memes and brainrot. How chronically online are you?"><meta property="og:title" content="Tiktokrillion"><meta property="og:description" content="How chronically online are you?">')); }
  let f = url.pathname;
  const file = path.normalize(path.join(__dirname, 'public', f));
  if (HIDDEN.has(f) || !file.startsWith(path.join(__dirname, 'public') + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end('Not found'); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' }); fs.createReadStream(file).pipe(res);
});

// ---------- rooms ----------
// Status check: two connections go out to the site's public address and back in, like two players would, and share a room. Reused for a minute.
let checked = null, checkedAt = 0;
function roomsCheck() {
  if (checked && Date.now() - checkedAt < 60e3) return checked; checkedAt = Date.now();
  const host = process.env.RAILWAY_PUBLIC_DOMAIN, at = host ? `wss://${host}/ws` : `ws://127.0.0.1:${server.address().port}/ws`, open = [], made = [];
  const player = (first, on) => { const { token } = hello({ name: 'Status check' }), w = new WebSocket(at, { handshakeTimeout: 8000 }); open.push(w); made.push(sha(token)); w.on('open', () => w.send(JSON.stringify({ t: 'auth', token }))); w.on('message', (d) => { const m = JSON.parse(d); if (m.t === 'hi') w.send(JSON.stringify(first)); else on(m); }); return w; };
  return (checked = new Promise((ok) => {
    const done = (r) => { clearTimeout(t); for (const w of open) { if (w.readyState === 1) w.send(JSON.stringify({ t: 'leave' })); w.close(); } setTimeout(() => made.forEach((k) => run('DELETE FROM players WHERE token=?', k)), 2000); ok({ ...r, through: host || 'local' }); };
    const bad = (e) => done({ ok: false, error: String(e.message || e) }), t = setTimeout(() => bad('timed out'), 12e3); let two = false;
    player({ t: 'create' }, (m) => { if (m.t !== 'room') return; if (m.players.length === 2) return done({ ok: true, players: 2 }); if (!two) { two = true; player({ t: 'join', code: m.code }, () => {}).on('error', bad); } }).on('error', bad);
  }));
}
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 2048 }), rooms = new Map(), socks = new Map(); // player id -> socket
const MAX = 10; const queues = { race: { q: [], timer: null, at: 0 }, hot: { q: [], timer: null, at: 0 } };
const tell = (pid, m) => { const w = socks.get(pid); if (w && w.readyState === 1) w.send(JSON.stringify(m)); };
const cast = (r, m) => { for (const x of r.players.values()) tell(x.id, m); };
const wait = (r, ms, fn) => { clearTimeout(r.timer); r.timer = setTimeout(fn, ms); };
function shout(pid, answer, tier) { const p = one('SELECT name FROM players WHERE id=?', pid); if (!p) return; const m = JSON.stringify({ t: 'shout', name: p.name, answer, tier }); for (const w of wss.clients) if (w.pid && w.pid !== pid && !w.room && w.readyState === 1) w.send(m); }
const seat = (x) => ({ id: x.id, name: x.name, avatar: x.avatar, score: x.score, on: x.on, locked: !!x.ans });
function state(r, to) { const m = { t: 'room', code: r.code, pub: r.pub, mode: r.mode, host: r.host, phase: r.phase, pack: r.pack, rounds: r.rounds, i: r.i, players: [...r.players.values()].map(seat), ...(r.phase === 'question' ? { q: r.qs[r.i].q, secs: SECS, left: Math.max(0, r.end - Date.now()) } : {}) }; for (const x of r.players.values()) if (!to || to === x.id) tell(x.id, { ...m, you: x.id }); }
function newRoom(host, o = {}) { let code; do code = id(4).toUpperCase(); while (rooms.has(code)); const r = { code, pub: !!o.pub, mode: o.mode === 'hot' ? 'hot' : 'race', host, phase: 'lobby', pack: engine.packs[o.pack] ? o.pack : 'mix', rounds: [3, 5, 7].includes(o.rounds) ? o.rounds : 5, i: 0, players: new Map(), qs: [], used: new Set() }; rooms.set(code, r); return r; }
function enter(r, pid) {
  const p = one('SELECT name, avatar FROM players WHERE id=?', pid), old = r.players.get(pid);
  if (!old && r.players.size >= MAX) return tell(pid, { t: 'oops', m: 'That room is full (10 players).' });
  if (old) { old.on = true; clearTimeout(old.gone); } else r.players.set(pid, { id: pid, name: p.name, avatar: p.avatar, score: 0, on: true, ans: null, h: {} });
  const w = socks.get(pid); if (w) w.room = r.code; state(r);
}
function leave(pid, hard) {
  for (const m in queues) if (queues[m].q.includes(pid)) { queues[m].q = queues[m].q.filter((x) => x !== pid); match(m); } const w = socks.get(pid);
  for (const r of rooms.values()) { const x = r.players.get(pid); if (!x) continue; x.on = false; clearTimeout(x.gone);
    const drop = () => { r.players.delete(pid); if (r.hot) r.hot.gone(pid); if (r.host === pid) r.host = ([...r.players.values()].find((y) => y.on) || {}).id || null; if (!r.players.size) { clearTimeout(r.timer); if (r.hot) r.hot.stop(); rooms.delete(r.code); } else { state(r); early(r); } };
    if (hard) { if (w) w.room = null; drop(); } else { x.gone = setTimeout(drop, 45e3); state(r); early(r); } }
}
function startHot(r) {
  if (r.hot) r.hot.stop(); r.phase = 'hot'; const ps = [...r.players.values()].filter((x) => x.on);
  r.hot = Hot({ engine, attempt: (...a) => Game.tryAnswer(engine, store, ...a), players: ps, seed: id(8), pack: r.pack, scale: REVEAL_SCALE, fuse: process.env.FAST ? 1500 : 0, send: (m) => { r.last = m; cast(r, m); },
    verify: (qid, text, pid) => lookup(qid, text, pid, r.hot && r.hot.salt()), deny: (pid, v) => tell(pid, { t: 'judge', state: 'no', text: v.text, status: v.status, real: v.real }),
    record: (pid, q, a) => store.record({ player: pid, qid: q, entry: a.entry, tier: a.tier }),
    over: (list, qs) => { for (const x of list) solo.finished(x.id, qs); r.phase = 'final'; r.hot = null; r.last = null; for (const x of list) run('UPDATE players SET games=games+1 WHERE id=?', x.id); run('UPDATE players SET wins=wins+1 WHERE id=?', list[0].id); cast(r, { t: 'final', hot: true, list, qs: qs.map(([q]) => engine.qById.get(q).q) }); state(r); } });
  state(r); r.hot.begin();
}
function startGame(r) { if (r.mode === 'hot') return startHot(r); r.seed = engine.fresh(() => id(8), r.rounds, r.pack, r.had || []); r.qs = engine.pick(r.seed, r.rounds, r.pack); r.had = [...(r.had || []), ...r.qs.map((q) => q.id)].slice(-20); r.i = -1; for (const x of r.players.values()) { x.score = 0; x.used = []; } r.rows = []; nextQ(r); }
function nextQ(r) {
  r.i++; if (r.i >= r.qs.length) return finale(r);
  for (const x of r.players.values()) { x.ans = null; x.wait = 0; x.h = { used: x.used || (x.used = []), salt: r.seed }; }
  r.phase = 'question'; r.end = Date.now() + SECS * 1000; state(r); wait(r, SECS * 1000 + 1200, () => closeQ(r));
}
function early(r) { if (r.phase !== 'question') return; const on = [...r.players.values()].filter((x) => x.on); if (on.length && on.every((x) => x.ans)) wait(r, 500 * REVEAL_SCALE, () => closeQ(r)); }
function closeQ(r) {
  if (r.phase !== 'question') return;
  if ([...r.players.values()].some((x) => x.wait && !x.ans) && r.held !== r.i) { r.held = r.i; cast(r, { t: 'held' }); return wait(r, 8000, () => closeQ(r)); } // an answer is still being looked up
  r.phase = 'reveal'; const q = r.qs[r.i];
  for (const x of r.players.values()) if (!x.ans && x.h.hint) { const v = Game.tryAnswer(engine, store, q.id, x.h, '', 'yes'); if (v.ok) x.ans = { ...v, at: Date.now() }; } // an open "Did you mean ...?" counts as yes
  const list = [...r.players.values()].map((x) => { const a = x.ans; if (a) x.score += a.points; return { id: x.id, name: x.name, avatar: x.avatar, ok: !!a, answer: a ? a.name : null, by: a ? a.by : null, tier: a ? a.tier : -1, points: a ? a.points : 0, at: a ? a.at : 1e9, total: x.score, tried: r.pub || a ? null : x.tried || null }; }).sort((a, b) => a.points - b.points || b.at - a.at);
  for (const x of r.players.values()) if (x.ans) { (x.used || (x.used = [])).push(x.ans.id); store.record({ player: x.id, qid: q.id, entry: x.ans.entry, tier: x.ans.tier }); }
  const m = { t: 'reveal', i: r.i, n: r.qs.length, q: q.q, list }; r.last = m; cast(r, m);
  for (const x of r.players.values()) x.tried = null;
  const ms = 2200 + list.reduce((s, x) => s + 1500 + Math.max(0, x.tier) * 380 + (x.tier === 5 ? 6000 : 0), 0) + 5600 + 3400; // the last part is the shared climb
  wait(r, ms * REVEAL_SCALE, () => nextQ(r));
}
function finale(r) {
  r.phase = 'final'; const list = [...r.players.values()].sort((a, b) => b.score - a.score).map(seat); const top = list[0] && list[0].score;
  for (const x of list) { run('UPDATE players SET games=games+1 WHERE id=?', x.id); if (list.length > 1 && x.score === top && top > 0) run('UPDATE players SET wins=wins+1 WHERE id=?', x.id); }
  for (const x of list) solo.finished(x.id, r.qs.map((q) => [q.id, r.seed])); cast(r, { t: 'final', list, rounds: r.qs.length, qs: r.qs.map((q) => q.q) }); state(r);
}
function roomAnswer(pid, r, text, act) {
  const x = r.players.get(pid); if (r.phase !== 'question' || !x || x.ans || Date.now() > r.end + 1200) return;
  text = String(text || '').trim().slice(0, 80); if (!text && !act) return; const q = r.qs[r.i], v = Game.tryAnswer(engine, store, q.id, x.h, text, act); if (text) x.tried = text;
  if (!v.ok && (v.status === 'unknown' || v.status === 'offtopic') && (x.h.checks || 0) < Game.CHECKS) {
    const i = r.i, job = lookup(q.id, v.text, pid, r.seed); if (job) { x.h.checks = (x.h.checks || 0) + 1; x.wait++; tell(pid, { t: 'judge', state: 'checking', text: v.text });
      return job.then((a) => { if (r.i !== i || r.phase !== 'question') return; x.wait--; if (x.ans || !r.players.has(pid)) return; if (a && !(x.used || []).includes(a.id)) { x.ans = { ...a, at: Date.now() }; tell(pid, { t: 'judge', state: 'locked', name: a.name }); state(r); } else tell(pid, { t: 'judge', state: 'no', text: v.text, status: a ? 'used' : a === undefined ? 'unsure' : v.status, real: a ? a.name : v.real }); if (Date.now() > r.end) { if (![...r.players.values()].some((y) => y.wait && !y.ans)) closeQ(r); } else early(r); }); } }
  if (!v.ok) { if (v.status !== 'maybe') store.miss({ player: pid, qid: q.id, text: v.text || text, status: v.status }); return tell(pid, { t: 'judge', state: 'no', text: v.text || text, status: v.status, real: v.real }); }
  x.ans = { ...v, at: Date.now() }; tell(pid, { t: 'judge', state: 'locked', name: v.name }); state(r); if (Date.now() > r.end) closeQ(r); else early(r);
}
function match(mode) {
  const Q = queues[mode], tellAll = () => { for (const p of Q.q) tell(p, { t: 'queue', n: Q.q.length, mode }); };
  const go = () => { clearTimeout(Q.timer); Q.timer = null; const ps = Q.q.splice(0, 6); if (ps.length < 2) { Q.q.unshift(...ps); return tellAll(); } const r = newRoom(ps[0], { pub: true, rounds: 5, mode }); ps.forEach((p) => enter(r, p)); startGame(r); if (Q.q.length) match(mode); };
  if (Q.q.length >= 6) return go(); if (Q.q.length < 2) { clearTimeout(Q.timer); Q.timer = null; return tellAll(); }
  if (!Q.timer) { Q.at = Date.now() + 10e3 * REVEAL_SCALE; Q.timer = setTimeout(go, 10e3 * REVEAL_SCALE); } tellAll();
}
wss.on('connection', (w) => {
  w.alive = true; w.on('pong', () => (w.alive = true)); w.n = 0;
  w.on('message', (raw) => {
    if (++w.n > 60) return; let m; try { m = JSON.parse(raw); } catch { return; } if (!m || typeof m !== 'object') return;
    if (m.t === 'auth') { const p = byToken(m.token); if (!p) return w.close(); const old = socks.get(p.id); if (old && old !== w) { old.pid = null; old.close(4001, 'opened elsewhere'); } w.pid = p.id; socks.set(p.id, w); w.send(JSON.stringify({ t: 'hi', id: p.id })); for (const r of rooms.values()) if (r.players.has(p.id)) { enter(r, p.id); if ((r.phase === 'reveal' || r.phase === 'hot') && r.last) tell(p.id, r.last); } return; }
    const pid = w.pid; if (!pid) return; const r = w.room && rooms.get(w.room);
    if (m.t === 'create') { leave(pid, true); enter(newRoom(pid, m), pid); }
    else if (m.t === 'join') { const c = String(m.code || '').toUpperCase(), to = rooms.get(c); if (!to) return tell(pid, { t: 'oops', m: 'No room has the code ' + c.slice(0, 6) + '. Check it with the host.' }); if (r !== to) { leave(pid, true); enter(to, pid); } else state(to, pid); }
    else if (m.t === 'queue') { leave(pid, true); const k = m.mode === 'hot' ? 'hot' : 'race'; queues[k].q.push(pid); match(k); }
    else if (m.t === 'leave') { leave(pid, true); }
    else if (r && m.t === 'set' && r.host === pid && (r.phase === 'lobby' || r.phase === 'final')) { if (Object.hasOwn(engine.packs, m.pack)) r.pack = m.pack; if (m.mode === 'hot' || m.mode === 'race') r.mode = m.mode; if ([3, 5, 7, 10].includes(m.rounds)) r.rounds = m.rounds; state(r); }
    else if (r && m.t === 'start' && r.host === pid && (r.phase === 'lobby' || r.phase === 'final')) { if ([...r.players.values()].filter((x) => x.on).length < 2) return tell(pid, { t: 'oops', m: 'You need at least two players. Send the code to a friend.' }); startGame(r); }
    else if (r && m.t === 'answer' && r.phase === 'hot') { const v = r.hot && r.hot.answer(pid, m.text, m.act); if (v && v.status !== 'late') tell(pid, { t: 'judge', state: 'no', text: v.text || String(m.text || '').slice(0, 80), status: v.status, real: v.real }); }
    else if (r && m.t === 'answer') roomAnswer(pid, r, m.text, m.act);
  });
  w.on('close', () => { if (w.pid && socks.get(w.pid) === w) { socks.delete(w.pid); leave(w.pid, false); } });
});
setInterval(() => { for (const w of wss.clients) w.n = 0; }, 10e3).unref();
setInterval(() => { for (const w of wss.clients) { if (!w.alive) { w.terminate(); continue; } w.alive = false; w.ping(); } }, 25e3).unref();
// what players typed that did not count, for the owner's deploy log: no names, no ids
function logMisses() { const by = new Map(); for (const r of all('SELECT q, text, status, n FROM review ORDER BY n DESC, at DESC LIMIT 600')) { const k = (engine.qById.get(r.q) || { q: r.q }).q; by.set(k, [...(by.get(k) || []), `${r.text.slice(0, 60)}${r.n > 1 ? ' x' + r.n : ''}${r.status === 'accepted' ? ' (+)' : r.status === 'rejected' ? ' (-)' : ''}`]); } for (const [q, l] of by) console.log('MISSED | ' + q + ' | ' + l.join(' ; ')); const c = all('SELECT ok, COUNT(*) n FROM checked GROUP BY ok'); console.log('LOOKUPS | ' + c.map((x) => (x.ok ? 'accepted ' : 'refused ') + x.n).join(', ')); }
server.listen(PORT, () => console.log(`Tiktokrillion on http://localhost:${PORT}  (${engine.entries.length} answers, ${engine.questions.length} questions, web checks ${verify ? 'on' : 'off: set ANTHROPIC_API_KEY'})`) || logMisses());
if (verify) { let was = ''; setInterval(() => { const x = verify.tally, t = `CHECKS | ${x.quick} settled from memory, ${x.web} by web search, ${x.unsure} not settled${verify.error ? ' | last error: ' + String(verify.error.message || verify.error).slice(0, 120) : ''}`; if (t !== was) { console.log((was = t)); const u = Verify.create.unsure || []; if (u.length) console.log('UNSURE | ' + u.join(' ; ') + ' | last reply: ' + String((verify.last || {}).text).replace(/\s+/g, ' ').slice(0, 300)); Verify.create.unsure = []; } }, 60e3).unref(); }
