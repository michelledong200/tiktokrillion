const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), { spawn } = require('child_process'), { DatabaseSync } = require('node:sqlite'), R = require('../public/rules.js');
const F = '/tmp/tik-seven.sqlite', wipe = () => { for (const x of ['', '-wal', '-shm']) fs.rmSync(F + x, { force: true }); };
const boot = async () => { const p = spawn('node', ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT: 3197, DB_FILE: F, ANTHROPIC_API_KEY: '' }, stdio: ['ignore', 'pipe', 'inherit'] }); await new Promise((ok) => p.stdout.on('data', (d) => /localhost/.test(d) && ok())); p.kill(); await new Promise((r) => p.on('exit', r)); };
test('moving from ten questions to seven keeps the first seven answers, once, with a backup', async () => {
  wipe(); await boot(); let db = new DatabaseSync(F); const today = R.dailyDay(Date.now()), pts = [100, 85, 60, 30, 15, 10, 0, 100, 100, 100], slim = pts.map((p) => ({ q: 'x', name: p ? 'n' : null, tier: p ? 1 : -1, points: p }));
  for (const t of ['players', 'daily', 'archive', 'packs', 'drafts']) db.exec(`DROP TABLE ten_${t}`);
  for (const p of ['done', 'late', 'mid']) db.prepare('INSERT INTO players(id,token,name,avatar,games,best,created) VALUES(?,?,?,0,1,900,?)').run(p, p, p, new Date().toISOString());
  db.prepare('INSERT INTO daily VALUES(?,?,?,?)').run(today, 'done', 600, JSON.stringify(slim)); db.prepare('INSERT INTO packs VALUES(?,?,?)').run('done', 'memes', 700);
  for (const [p, i] of [['late', 8], ['mid', 3]]) db.prepare('INSERT INTO drafts VALUES(?,?,?)').run(p, 'daily-' + today, JSON.stringify({ i, seed: 'daily-' + today, total: 1, end: 0, rows: slim.slice(0, i).map((r) => ({ ...r, ok: r.points > 0 })) }));
  db.exec('PRAGMA user_version=3'); db.close(); await boot(); await boot(); db = new DatabaseSync(F);
  const d = db.prepare('SELECT p, score, rows FROM daily ORDER BY p').all(); assert.deepEqual(d.map((x) => [x.p, x.score, JSON.parse(x.rows).length]), [['done', 300, 7], ['late', 300, 7]]);
  assert.deepEqual(db.prepare('SELECT id, best, games, streak FROM players ORDER BY id').all().map((x) => ({ ...x })), [{ id: 'done', best: 300, games: 1, streak: 0 }, { id: 'late', best: 300, games: 2, streak: 1 }, { id: 'mid', best: 0, games: 1, streak: 0 }]);
  assert.deepEqual(db.prepare('SELECT p FROM drafts').all().map((x) => x.p), ['mid']); assert.equal(db.prepare('SELECT COUNT(*) c FROM packs').get().c, 0);
  assert.equal(db.prepare('SELECT score FROM ten_daily').get().score, 600); assert.equal(db.prepare('SELECT best FROM ten_players').get().best, 900); db.close(); wipe();
});
