// The private numbers page at /stats. It exists only when STATS_KEY is set, and that is its password (any user name works).
const crypto = require('crypto');
const h = (s) => crypto.createHash('sha256').update(String(s)).digest();

function allowed(header, key) {
  const m = /^Basic (.+)$/.exec(header || ''); if (!m) return false;
  const t = Buffer.from(m[1], 'base64').toString('utf8');
  return crypto.timingSafeEqual(h(t.slice(t.indexOf(':') + 1)), h(key));
}

/** Everything is counted from what the game already stores. A person is one browser, so a phone and a laptop count twice. */
function numbers(all, tz, now = Date.now()) {
  const dayOf = (t) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date(t)), today = dayOf(now);
  const people = all('SELECT id, games, created FROM players'), days = new Map(), active = new Map();
  const list = Array.from({ length: 14 }, (_, i) => new Date(Date.parse(today + 'T12:00Z') - i * 864e5).toISOString().slice(0, 10));
  for (const d of list) days.set(d, { day: d, opened: 0, played: new Set() });
  for (const p of people) { const d = days.get(dayOf(p.created)); if (d) d.opened++; }
  for (const a of all('SELECT p, at FROM answers')) { const k = dayOf(a.at), d = days.get(k); if (d) d.played.add(a.p); if (!active.has(a.p)) active.set(a.p, new Set()); active.get(a.p).add(k); }
  const played = new Set(active.keys()); let games = 0; for (const p of people) { games += p.games; if (p.games) played.add(p.id); }
  return { opened: people.length, played: played.size, games, back: [...active.values()].filter((s) => s.size > 1).length, days: list.map((d) => ({ day: d, opened: days.get(d).opened, played: days.get(d).played.size })) };
}

function page(n) {
  const c = (x) => x.toLocaleString('en-US'), box = (v, t) => `<div><b>${c(v)}</b><span>${t}</span></div>`;
  return `<!DOCTYPE html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Tiktokrillion stats</title><link rel="icon" href="/favicon.ico"><style>
body{margin:0;background:#15172e;color:#eee6f7;font:16px/1.5 system-ui,sans-serif}main{max-width:640px;margin:auto;padding:32px 16px}h1{font-size:24px;margin:0 0 20px}
.b{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:12px}.b div{background:#232849;padding:16px}.b b{display:block;font-size:32px;line-height:1.2;color:#8ff5dc}.b span,p{color:#b9b4d0}p{font-size:14px}
table{width:100%;border-collapse:collapse;margin-top:28px;font-variant-numeric:tabular-nums}th,td{text-align:right;padding:8px 4px;border-bottom:1px solid #323a5e}th{color:#b9b4d0;font-weight:500}th:first-child,td:first-child{text-align:left}</style>
<main><h1>Tiktokrillion stats</h1><div class="b">${box(n.opened, 'people opened it')}${box(n.played, 'played')}${box(n.back, 'played on 2+ days')}${box(n.games, 'games finished')}</div>
<table><tr><th>Last 14 days</th><th>New people</th><th>Played</th></tr>${n.days.map((d) => `<tr><td>${new Date(d.day + 'T12:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })}</td><td>${c(d.opened)}</td><td>${c(d.played)}</td></tr>`).join('')}</table>
<p>One person is one browser, so someone on a phone and a laptop counts twice. "Played" means they got at least one answer right or finished a game. The daily column counts new right answers only, so it can run slightly low. Days are Pacific time.</p></main></html>`;
}
module.exports = { allowed, numbers, page };
