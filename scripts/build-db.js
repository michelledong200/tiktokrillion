// Builds public/db.json from data/src (hand-written entries), data/lists (names read from published pages) and data/raw (open datasets).
// Every entry records its sources, how its popularity was worked out, and when it was on TikTok, kept apart from when it was released.
const fs = require('fs'), path = require('path');
const E = require('../public/engine.js'); const Rules = require('../public/rules.js');
const root = path.join(__dirname, '..'), at = (...p) => path.join(root, 'data', ...p), read = (...p) => fs.readFileSync(at(...p), 'utf8'), json = (...p) => JSON.parse(read(...p));
const SOURCES = json('sources.json'), drop = new Set(read('src', '_drop.txt').split('\n').map((s) => s.trim()).filter(Boolean));
const slug = (s) => E.norm(s).replace(/ /g, '-').slice(0, 48), map = new Map(), keyIx = new Map();
const halves = (n) => { const m = n.match(/^(.+?)\s*[\(\[]([^\)\]]+)[\)\]]/); return m ? [m[1], m[2]].filter((x) => E.norm(x).length > 2) : []; };
const HIDE = /bussy|gooning|\bdih\b|cunt|\bsybau\b|\bsyfm\b|smash$|\bffs\b|n[i1]gga|f[a@]g+ot|porn|rape|suicid|kill myself|cock|coochie|\bpuss\b|gerbil|dick|pussy|hentai|slut|whore|nude|xxx|orgasm|cocaine|heroin|traumacore|drugcore|gorecore|nazi|goyslop|bdsm|nymphet|\bthots?\b|fuk\b|f\W?u\W?c\W?k|bitch|b\*tch|cholo\b|skinhead/i; // accepted when typed, never shown as an example or used as the top answer
const NEVER = /n[i1]gg(er|a)|f[a@]ggot|\bcoon\b/i;

function keysFor(e) { const s = new Set(); for (const x of [e.n, ...e.a]) for (const k of E.keysOf(x)) if (k[0] !== '~') s.add(k); return s; }
function index(e) { for (const k of keysFor(e)) { const K = e.k + '|' + k; if (!keyIx.has(K)) keyIx.set(K, e); } }
const find = (kind, names) => { for (const n of names) for (const k of E.keysOf(n)) { const e = k[0] !== '~' && keyIx.get(kind + '|' + k); if (e) return e; } return null; };
const uniq = (a) => [...new Set(a)];
function add(kind, o) { // merges into an entry that already answers to one of these names
  let e = kind === 'song' || kind === 'artist' ? map.get(kind + ':' + slug(o.n)) : find(kind, [o.n]);
  if (!e) { let id = kind + ':' + slug(o.n); e = { id, n: o.n, a: [], k: kind, w: [], p: 0, t: [], s: [], b: '' }; if (kind === 'song') e.v = []; map.set(id, e); }
  e.a = uniq([...e.a, ...(o.a || []), ...(o.n === e.n ? [] : [o.n])]); e.t = uniq([...e.t, ...(o.t || [])]); e.s = uniq([...e.s, ...(o.s || [])]);
  for (const w of o.w || []) if (!e.w.some((x) => x[0] === w[0] && x[1] === w[1])) e.w.push(w);
  for (const v of o.v || []) { const x = e.v.find((y) => E.norm(y[0]) === E.norm(v[0])); if (!x) e.v.push(v); else if (v[1] && (!x[1] || v[1] < x[1])) x[1] = v[1]; }
  if (o.p > e.p) { e.p = o.p; e.b = o.b || e.b; } if (o.g) e.g = 1; index(e); return e;
}

// ---------- 1. hand-written entries ----------
for (const f of fs.readdirSync(at('src')).filter((x) => /^[a-z]+\.txt$/.test(x))) {
  const kind = f.replace('.txt', '');
  for (const line of read('src', f).split('\n')) {
    if (!line.trim()) continue; const [names, y, p, ...rest] = line.split('|'), [n, ...a] = names.split(';').map((s) => s.trim()).filter(Boolean); if (drop.has(kind + ':' + n)) continue;
    const extra = rest.join(' '), art = (rest.find((x) => x.startsWith('@')) || '').slice(1).trim(), tags = [...extra.matchAll(/#(\S+)/g)].map((m) => m[1]);
    if (!+y || !+p) throw new Error('bad line in ' + f + ': ' + line);
    // for songs y is the release year; one released in the TikTok era trended around then, an older one has no known trend year here
    const w = kind === 'song' ? (+y >= 2019 ? [[+y, +y + 1]] : []) : [[+y, +y]];
    add(kind, { n, a: kind === 'song' ? [...a, ...halves(n)] : a, w, p: +p, b: 'editorial', t: tags.filter((t) => !t.startsWith('a:')), s: tags.filter((t) => t.startsWith('a:')).map((t) => t.slice(2)), v: kind === 'song' ? [[art, +y]] : undefined, g: kind === 'song' });
  }
}
// ---------- 2. names read from published lists ----------
for (const line of read('lists', 'phenomena.txt').split('\n').filter(Boolean)) {
  const [names, y, p] = line.split('|'), [n, ...a] = names.split(';').map((s) => s.trim()); for (const k of ['challenge', 'dance', 'sound', 'brainrot', 'trend']) { const e = find(k, [n]); if (e) { e.s = uniq([...e.s, 'wip']); } }
  const old = find('meme', [n]); if (old) { old.a = uniq([...old.a, ...a]); old.s = uniq([...old.s, 'wip']); index(old); } else add('meme', { n, a, w: [[+y, +y]], p: +p, b: 'editorial', s: ['wip'], t: +y < 2020 ? ['pre'] : [] });
}
for (const line of read('lists', 'slang.txt').split('\n').filter(Boolean)) { const [src, l] = line.split('|'); for (const n of l.split(';').map((s) => s.trim())) { const e = find('slang', [n]); if (e) { e.s = uniq([...e.s, src]); if (E.norm(n) !== E.norm(e.n)) { e.a = uniq([...e.a, n]); index(e); } } else add('slang', { n: n[0].toUpperCase() + n.slice(1), p: src === 'wgz' ? 16 : 9, b: 'glossary', s: [src], w: [] }); } }
for (const e of map.values()) if (e.k === 'slang' && e.s.includes('mf26')) e.s = uniq(e.s);
for (const line of read('lists', 'creators.txt').split('\n').filter(Boolean)) { const [src, l] = line.split('|'); l.split(';').map((s) => s.trim()).forEach((n, i) => { const e = find('creator', [n]); if (e) e.s = uniq([...e.s, src]); else if (n.length > 2) add('creator', { n, p: Math.round(34 - i * 0.26), b: 'list rank', s: [src], w: [] }); }); }
read('raw', 'top_creators_2025.csv').split('\n').slice(1).filter(Boolean).forEach((l) => { const n = l.split(',')[1]; const e = n && find('creator', [n]); if (e) e.s = uniq([...e.s, 'c100']); });
for (const [n, u, f] of json('raw', 'creators_1k.json')) { const e = find('creator', [n]) || find('creator', [u]), p = Math.round(Math.max(3, Math.min(40, 9 * Math.log2(Math.max(f, 1e5) / 1e6) - 6))); if (NEVER.test(n + u)) continue; if (e) { e.s = uniq([...e.s, 'c1k']); e.a = uniq([...e.a, u, ...(E.norm(n) === E.norm(e.n) ? [] : [n])]); index(e); } else add('creator', { n, a: n === u ? [] : [u], p, b: 'followers', s: ['c1k'], w: [] }); }
for (const line of read('lists', 'food.txt').split('\n').filter(Boolean)) { const [src, l] = line.split('|'); for (const x of l.split(';')) { const [n, ...a] = x.split('=').map((s) => s.trim()), e = find('food', [n, ...a]); if (e) { e.a = uniq([...e.a, ...(E.norm(n) === E.norm(e.n) ? [] : [n]), ...a]); if (e.b === 'lists' && !e.s.includes(src)) e.p = 24; e.s = uniq([...e.s, src]); index(e); } else add('food', { n, a, p: 14, b: 'lists', s: [src], w: [] }); } }
const DY = { cap: 2020, bf20: 2020, dis19: 2019, sk22: 2022, gs: 0, hom: 0 };
for (const line of read('lists', 'dances.txt').split('\n').filter(Boolean)) { const [src, ...r] = line.split('|'); for (const x of r.join('|').split(';')) { const [ns] = x.split('|'), [n, ...a] = ns.split('=').map((s) => s.trim()), e = find('dance', [n, ...a]); if (e) { e.s = uniq([...e.s, src]); e.a = uniq([...e.a, ...a]); index(e); } else add('dance', { n, a, p: 18, b: 'lists', s: [src], w: DY[src] ? [[DY[src], DY[src]]] : [] }); } }
for (const line of read('lists', 'more.txt').split('\n').filter(Boolean)) { const [kind, src, l] = line.split('|'); for (const x of l.split(';')) { const [n, ...a] = x.split('=').map((z) => z.trim()), e = find(kind, [n, ...a]); if (e) { e.a = uniq([...e.a, ...a, ...(E.norm(n) === E.norm(e.n) ? [] : [n])]); e.s = uniq([...e.s, src]); index(e); } else add(kind, { n, a, p: 14, b: 'lists', s: [src], w: [] }); } }
for (const line of read('lists', 'extra.txt').split('\n').filter(Boolean)) { const [kind, src, p, y, tags, ...l] = line.split('|'); for (const x of l.join('|').split(';')) { if (!x.trim()) continue; const [n, ...a] = x.split('=').map((z) => z.trim()), t = tags ? tags.split(',') : [], w = +y ? [[+y, +y]] : [], S = src === '-' ? [] : [src], e = find(kind, [n, ...a]); if (e) { e.a = uniq([...e.a, ...a, ...(E.norm(n) === E.norm(e.n) ? [] : [n])]); e.s = uniq([...e.s, ...S]); e.t = uniq([...e.t, ...t]); if (w.length && !e.w.length) e.w = w; index(e); } else add(kind, { n, a, p: +p, b: S.length ? 'lists' : 'editorial', s: S, w: kind === 'song' ? [] : w, t, v: kind === 'song' ? [] : undefined }); } }
for (const n of ['Loren Gray', 'Baby Ariel', 'Jacob Sartorius', 'Lisa and Lena', 'Kristen Hancher', 'Mackenzie Ziegler', 'JoJo Siwa', 'Danielle Cohn']) { const e = find('creator', [n]) || add('creator', { n, p: 34, b: 'editorial', s: [], w: [] }); e.w = [[2015, 2018]]; index(e); }
for (const n of read('src', '_template.txt').split(/[;\n]/).map((x) => x.trim()).filter(Boolean)) { const e = find('meme', [n]); if (!e) throw new Error('_template.txt: ' + n); e.t = uniq([...e.t, 'template']); }
const noEntry = [];
const GP = { common: 16, rare: 14, epic: 12, legendary: 10, mythic: 8, god: 6, secret: 5, og: 30 }, sabIds = new Set();
for (const [f, key] of [['aliases_brainrot.txt', 'sab'], ['brainrot_index.txt', 'gb']]) for (const line of read('lists', f).split('\n').filter(Boolean)) { const [r, l] = line.split('|'); for (const n of l.split(';').map((s) => s.trim())) sabIds.add(add('brainrot', { n, p: GP[r], b: 'game rarity', s: [key], w: [[2025, 2026]], t: ['char', ...(/skibidi toilet|sigma|meowl|strawberry|penguin tree/i.test(n) ? [] : ['italian'])] }).id); }

// ---------- 3. open datasets ----------
for (const c of json('raw', 'characters.json')) { if (c.name.length > 60) continue; const n = c.name.replace(/(^|\s)\p{L}/gu, (m) => m.toUpperCase()), e = find('brainrot', [n, ...c.aliases]); if (e) { e.a = uniq([...e.a, ...(E.norm(n) === E.norm(e.n) ? [] : [n]), ...c.aliases]); e.s = uniq([...e.s, 'ib']); e.t = uniq([...e.t, 'char', 'italian']); index(e); } else add('brainrot', { n, a: c.aliases, w: [[2025, 2026]], p: 6 + 6 * (Object.keys(c.sources).length - 1), b: 'listings', t: ['char', 'italian'], s: ['ib'] }); }
{ // one entry per character: fold spellings a couple of letters apart, unless the game lists both as separate characters
  const L = [...map.values()].filter((e) => e.k === 'brainrot' && e.t.includes('char')), gone = new Set(), fl = (e) => [e.n, ...e.a].map((x) => E.norm(x).replace(/^(il|la|los|las) /, '').replace(/ /g, '')).filter((x) => x.length >= 8);
  for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) { const a = L[i], b = L[j]; if (gone.has(a.id) || gone.has(b.id) || (sabIds.has(a.id) && sabIds.has(b.id))) continue; if (!fl(a).some((x) => fl(b).some((y) => E.dist(x, y, 4) <= Math.min(3, Math.floor(Math.min(x.length, y.length) / 6))))) continue; const [keep, lose] = a.p >= b.p ? [a, b] : [b, a]; keep.a = uniq([...keep.a, lose.n, ...lose.a]); keep.t = uniq([...keep.t, ...lose.t]); keep.s = uniq([...keep.s, ...lose.s]); keep.w.push(...lose.w); gone.add(lose.id); map.delete(lose.id); for (const [k, v] of keyIx) if (v === lose) keyIx.set(k, keep); }
}
json('raw', 'aesthetics.json').forEach((x, i, L) => { const n = x.n.replace(/_/g, ' '); add('aesthetic', { n, p: Math.round(3 + 57 * (1 - i / L.length) ** 2.2), b: 'wiki links', s: ['aw'], w: [], t: /core$/i.test(n) ? ['core'] : [] }); });
for (const e of map.values()) if (e.k === 'aesthetic' && /core$/i.test(e.n)) e.t = uniq([...e.t, 'core']);
for (const x of json('raw', 'meme_templates.json')) { const e = find('meme', [x.n, ...x.a]), p = Math.round(4 + 62 * (1 - x.rank / 480)); if (e) { e.a = uniq([...e.a, x.n, ...x.a]).filter((q) => E.norm(q) !== E.norm(e.n)); e.s = uniq([...e.s, 'mt']); e.t = uniq([...e.t, 'template']); index(e); } else add('meme', { n: x.n, a: x.a, p, b: 'template use', s: ['mt'], w: [], t: ['template'] }); }

for (const l of read('src', '_describe.txt').split('\n').filter(Boolean)) { const [n, a] = l.split('|'), e = find('meme', [n]); if (!e) { noEntry.push(n); continue; } e.a = uniq([...e.a, ...a.split(';')]); index(e); } // what people call it when they only remember the picture
if (noEntry.length) console.log('_describe.txt, no entry:', noEntry.join('; '));
for (const l of read('src', '_years.txt').split('\n').filter(Boolean)) { const [k, y, names] = l.split('|'); for (const n of names.split(';').map((x) => x.trim())) { const e = find(k, [n]); if (!e) throw new Error('_years.txt: ' + n); if (!e.w.length) e.w = [[+y, +y]]; } }

function csv(t) { const rows = []; let r = [], c = '', q = false; for (let i = 0; i < t.length; i++) { const ch = t[i]; if (q) { if (ch === '"') { if (t[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += ch; } else if (ch === '"') q = true; else if (ch === ',') { r.push(c); c = ''; } else if (ch === '\n' || ch === '\r') { if (ch === '\r' && t[i + 1] === '\n') i++; r.push(c); rows.push(r); r = []; c = ''; } else c += ch; } if (c || r.length) { r.push(c); rows.push(r); } const h = rows.shift().map((x) => x.replace(/^\ufeff/, '')); return rows.filter((x) => x.length >= h.length - 1).map((x) => Object.fromEntries(h.map((k, i) => [k, x[i]]))); }
const clean = (t) => t.replace(/[\u2018\u2019]/g, "'").replace(/^"(.*)"$/, '$1').replace(/\s*[\(\[](feat|ft|with|from|w\/|prod|remaster|original|bonus|official|main|radio|deluxe|explicit)\b[^\)\]]*[\)\]]/gi, '').replace(/\s*[\(\[][^\)\]]*(remix|version|edit|mix|remaster(ed)?|tiktok|bootleg|flip|sped up|slowed|female|cover|karaoke|instrumental|acoustic|live)[^\)\]]*[\)\]]/gi, '').replace(/\s+[-–]\s+.*$/, '').replace(/\s+(feat\.?|ft\.?)\s.*$/i, '').replace(/\s*[\(\[][^\)\]]*$/, '').trim();
const songs = new Map(), lead = (a) => a.replace(/\s+(featuring|feat\.?|ft\.?|x|&|,)\s.*$/i, '').split(',')[0].trim();
const fame = new Map(), tracks = new Map(); // artist -> best evidence of their own fame, number of tracks
function song(title, artist, rel, pop, o) {
  const n = clean(title), k = E.norm(n); if (!k || n.length > 60 || /\ufffd/.test(title + artist) || NEVER.test(n + ' ' + artist) || !/[\p{L}\p{N}]/u.test(n)) return;
  let x = songs.get(k); if (!x) songs.set(k, (x = { n, v: new Map(), c: 0, pop: 0, s: new Set(), w: new Map(), bb: 0, al: new Set(), g: 0 })); if (o.s === 'td') x.c++; x.pop = Math.max(x.pop, pop); x.s.add(o.s); x.w.set(o.w.join(), o.w); if (o.bb) x.bb = Math.max(x.bb, o.bb);
  { const ak = E.norm(lead(artist)); if (ak) { fame.set(ak, Math.max(fame.get(ak) || 0, o.bb ? Math.max(o.bb, 45) : 0, (o.ap || 0) * 0.92, pop * 0.85)); (tracks.get(ak) || tracks.set(ak, new Set()).get(ak)).add(k); } }
  const base = title.replace(/\s*[\(\[](feat|ft|with)\b[^\)\]]*[\)\]]/gi, ''); for (const q of halves(n)) x.al.add(q); if (E.norm(base) !== k && base.length < 60) x.al.add(base);
  const a = lead(artist), ak = E.norm(a), old = x.v.get(ak); if (!ak) return; if (!old) x.v.set(ak, [a, rel || 0, pop]); else { if (rel && (!old[1] || rel < old[1])) old[1] = rel; old[2] = Math.max(old[2], pop); }
}
for (const r of csv(read('raw', 'tiktok_edited.csv'))) { const y = +(String(r.release_date).match(/(\d{4})/) || [])[1] || 0; song(r.track_name || '', r.artist_name || '', y, +r.popularity || 0, { s: 'td', w: [Math.min(2021, Math.max(2019, y)), 2021] }); }
for (const r of json('raw', 'tiktok_songs_2020.json')) song(r.n, r.a, 0, r.pop, { s: 's20', w: [2020, 2020] });
for (const [f, y, s] of [['TikTok_songs_2021.csv', 2021, 's21'], ['TikTok_songs_2022.csv', 2022, 's22']]) for (const r of csv(read('raw', f))) song(r.track_name || '', r.artist_name || '', 0, +r.track_pop || 0, { s, ap: +r.artist_pop || 0, w: [y, y] });
for (const r of json('raw', 'billboard_tiktok50.json')) for (const y of r.y) song(r.n, r.a, 0, 0, { s: 'bb', w: [y, y], bb: 28 + (50 - r.peak) * 0.6 + Math.min(r.weeks, 15) * 1.6 });
const noArtist = []; for (const line of read('lists', 'songs_recent.txt').split('\n').filter(Boolean)) { const [s, l] = line.split('|'), y = s === 'ssfs' ? 2026 : 2000 + +s.slice(2), L = l.split(';').map((x) => x.split('~').map((z) => z.trim())); L.forEach(([t, a], i) => { if (a) song(t, a, 0, 0, { s, w: [y, y], bb: s === 'ssfs' ? 40 : 52 - i * 0.28 }); else noArtist.push([t, s, y, Math.round(46 - i * 0.28)]); }); }
// big Hot 100 hits. They are real songs that players say, but the chart does not show that TikTok used them, so they are accepted (h100) and never counted as verified
const chart = [], known = new Set(); for (const [title, artist, y, peak, weeks] of json('raw', 'hot100_hits.json')) { const n = clean(title); if (!n || NEVER.test(n + artist)) continue; chart.push({ n, a: halves(title), art: lead(artist.replace(/ (Featuring|With|Duet With|X|Or|Starring|Introducing) .*$/i, '')), y, p: Math.round(Math.min(46, 16 + (y >= 2010 ? 12 : y >= 1998 ? 9 : 2) + (peak === 1 ? 10 : peak <= 5 ? 6 : 2) + Math.min(weeks, 40) * 0.22)) }); }
const TITLE = { 'taylor swift': 'Taylor Swift', 'kanye west': 'Kanye West', beyonce: 'Beyoncé', sza: 'SZA' }, cap1 = (s) => TITLE[s] || s.replace(/(^|\s)\w/g, (m) => m.toUpperCase());
{ const seen = new Map(chart.map((c) => [E.norm(c.n) + '|' + E.norm(c.art), c])); for (const [title, artist, y, peak, weeks, by] of json('raw', 'hot100_artists.json')) { const n = clean(title); if (!n || n.length > 60 || NEVER.test(n + artist)) continue; const art = lead(artist.replace(/ (Featuring|With|Duet With|X|Or|Starring|Introducing) .*$/i, '')), k = E.norm(n) + '|' + E.norm(art), o = seen.get(k), x = o || { n, a: halves(title), art, y, p: Math.round(Math.max(2, Math.min(40, 30 - peak * 0.28 + Math.min(weeks, 30) * 0.4))) }; x.by = uniq([...(x.by || []), ...by]); if (!o) { chart.push(x); seen.set(k, x); } } }
// album tracks by the artists in the four-artist prompts: real songs, so they are accepted there, but not counted as charted
const albums = json('raw', 'album_tracks.json');
const artists = new Map(), act = (n, p, s) => { const k = E.norm(n); if (!k || n.length > 34 || NEVER.test(n)) return; let a = artists.get(k); if (!a) artists.set(k, (a = { n, c: 0, m: 0, s: new Set() })); a.c++; a.m = Math.max(a.m, p); for (const x of s) a.s.add(x); };
for (const x of songs.values()) {
  const vs = [...x.v.values()].sort((a, b) => b[2] - a[2]).slice(0, 8), lists = ['s20', 's21', 's22'].filter((s) => x.s.has(s)).length;
  const p = Math.round(Math.max(1, Math.min(88, Math.max(x.bb, 0.42 * x.pop + 42 * Math.min(1, Math.log(1 + x.c) / Math.log(40)) + lists * 9 - 14)))); x.p = p;
  add('song', { n: x.n, a: [...x.al], w: [...x.w.values()], p, b: x.bb ? 'chart' : 'playlists and Spotify', s: [...x.s], v: vs.map((v) => [v[0], v[1]]) });
}
// accounts that upload covers and remixes of other people's hits: their answers count, but they never set an answer's fame or hold the top spot
const mill = (n) => { const k = E.norm(n), f = fame.get(k) || 0, c = (tracks.get(k) || new Set()).size; return /remix|cover|karaoke|quarantine|challenge|tik ?tok|viral|trend|tribute|hits|workout|kids superstars|party cats|lofi|sound effects|playlist|gill the ill|slowed/i.test(n) || (c >= 7 && f < 58); };
for (const [n, s, y, p] of noArtist) { const e = map.get('song:' + slug(n)); if (e) { e.s = uniq([...e.s, s]); if (e.p < p) e.p = p; e.w.push([y, y]); } else add('song', { n: clean(n), a: halves(n), w: [[y, y]], p, b: 'chart', s: [s], v: [] }); }
for (const e of map.values()) if (e.k === 'song') e.v.forEach((v, i) => { if (v[0]) act(v[0], Math.max(fame.get(E.norm(v[0])) || 0, e.b === 'editorial' && !i ? e.p : 0), e.s); });
for (const e of map.values()) if (e.k === 'song') { const real = e.v.filter((v) => v[0] && !mill(v[0])); if (real.length && real.some((v) => (fame.get(E.norm(v[0])) || 0) >= 22)) e.g = 1; else delete e.g; }
for (const c of chart) { const s = map.get('song:' + slug(c.n)) || find('song', [c.n]); if (s) { // a cover or a namesake in the playlists must not make the famous song look obscure
    if (s.b !== 'editorial' && s.b !== 'chart' && s.p < c.p && c.y >= 1975) { s.p = c.p; s.b = 'Hot 100 hit'; } if (!s.v.some((v) => E.norm(v[0]) === E.norm(c.art))) s.v.push([c.art, c.y, 1]); for (const b of c.by || []) if (!s.v.some((v) => E.norm(v[0]) === b)) s.v.push([cap1(b), c.y, 1]); if (c.by && c.by.length) s.c = 1; continue; }
  const e = add('song', { n: c.n, a: c.a, w: c.y >= 2019 ? [[c.y, c.y]] : [], p: c.p, b: 'Hot 100 hit', s: [], v: [[c.art, c.y, 1], ...(c.by || []).filter((b) => b !== E.norm(c.art)).map((b) => [cap1(b), c.y, 1])] }); e.u = 1; if (c.by && c.by.length) e.c = 1; }
for (const [t, a, y] of albums) { const s = map.get('song:' + slug(t)) || find('song', [t]); if (s) { if (!s.v.some((v) => E.norm(v[0]) === E.norm(a))) s.v.push([a, y, 1]); } else add('song', { n: t, a: halves(t), w: [], p: 12, b: 'album track', s: [], v: [[a, y]] }).x = 1; }
{ const n = new Map(); for (const c of chart) { const k = E.norm(c.art), x = n.get(k) || { n: c.art, c: 0, p: 0 }; x.c++; x.p = Math.max(x.p, c.p); n.set(k, x); } for (const x of n.values()) { const k = E.norm(x.n), a = artists.get(k), p = Math.min(60, x.p + 5 * Math.log2(x.c)); if (a) { if (!mill(a.n)) a.m = Math.max(a.m, p); } else if (x.c >= 2 && x.n.length <= 34) chart['a:' + k] = add('artist', { n: x.n, p: Math.round(p * 0.8), b: 'Hot 100 hits', s: [], w: [] }).u = 1; } }
for (const a of artists.values()) { const m = mill(a.n); add('artist', { n: a.n, p: Math.max(1, Math.round(m ? Math.min(14, a.m * 0.3) : Math.min(97, a.m * 0.82 + 6 * Math.log2(a.c + 0.5)))), b: 'their TikTok songs', s: [...a.s], w: [], g: !m && a.m >= 15 }); if (process.argv.includes('-mill') && m) console.log('mill', a.n, a.c); }
for (const l of read('src', '_pop.txt').split('\n').filter((x) => x && x[0] !== '#')) { const [k, p] = l.split('|'), i = k.indexOf(':'), e = find(k.slice(0, i), [k.slice(i + 1)]); if (!e) throw new Error('_pop.txt: no entry ' + k); e.p = +p; e.b = 'editorial'; }
for (const l of read('src', '_artists.txt').split('\n').filter(Boolean)) { const [names, p] = l.split('|'), [n, ...a] = names.split(';'), e = find('artist', [n]); if (e) { e.a = uniq([...e.a, ...a]); if (e.p < +p) { e.p = +p; e.b = 'editorial'; } index(e); } else add('artist', { n, a, p: +p, b: 'editorial', s: [], w: [] }); }
// a dance named after its song counts as sourced when that song is itself on file as a TikTok song
for (const e of map.values()) if ((e.k === 'dance' || e.k === 'challenge') && !e.s.length) { let x = null; for (const n of [e.n, ...e.a].flatMap((n) => [n, n.replace(/ (challenge|dance)$/i, '')])) { const c = map.get('song:' + slug(n)) || find('song', [n]); if (c && c.s.length) { x = c; break; } } if (x) { e.s = [x.s.find((s) => s === 'bb') || x.s[0]]; e.d = 1; } }
const NOTOP = new Set(read('src', '_notop.txt').split('\n').map((x) => x.trim()).filter(Boolean)); // reviewed by hand: too famous, too vague or not fit to be the one hidden answer
for (const e of map.values()) { if (HIDE.test(e.n)) e.h = 1; e.g = (e.k === 'song' || e.k === 'artist' ? e.g : e.s.length && !e.h) && !NOTOP.has(e.n) ? 1 : 0; if (!e.g) delete e.g; e.p = Math.max(1, Math.min(100, e.p)); }

// the same phenomenon filed under two headings shares its sources (a slang term that is also a listed meme, say)
{ const G = ['meme', 'slang', 'sound', 'trend', 'brainrot', 'challenge', 'aesthetic'], by = new Map(); for (const e of map.values()) if (G.includes(e.k)) for (const k of keysFor(e)) (by.get(k) || by.set(k, []).get(k)).push(e); for (const l of by.values()) { const s = uniq(l.flatMap((e) => e.s)); if (s.length) for (const e of l) if (!e.s.length) e.s = s; } }
// ---------- 4. prompts ----------
const entries = [...map.values()], cand = [];
function Q(f, q, w, o = {}) { cand.push({ id: slug(q).slice(0, 40) + '-' + E.hash(q).toString(36).slice(0, 5), q, f, w, pk: o.pk || [], ...(o.b ? { b: 1 } : {}), ...(o.narrow ? { narrow: 1 } : {}) }); }
const VIRAL = ['dance', 'challenge', 'sound', 'food', 'filter', 'brainrot', 'meme', 'aesthetic', 'trend', 'drama'], ALLK = [...VIRAL, 'slang', 'creator', 'song', 'artist'], TB = ['throwback'];
// plain prompts only: no years, no first letters, no word counts
Q('song', 'Name a viral TikTok song.', { k: ['song'] }, { b: 1 }); Q('song', 'Name an old song TikTok brought back.', { k: ['song'], r1: 2014 }, { b: 1 }); // the two Billboard TikTok Top 50 prompts are gone: that chart only began in 2023, so "Say So" was refused
Q('sound', 'Name a viral TikTok sound.', { k: ['song', 'sound'] }, { b: 1 });
Q('artist', 'Name an artist who went viral on TikTok.', { k: ['artist'] }, { b: 1 });
for (const l of [['Taylor Swift', 'Ariana Grande', 'Olivia Rodrigo', 'Sabrina Carpenter'], ['Drake', 'Kanye West', 'Future', 'Travis Scott'], ['Nicki Minaj', 'Beyoncé', 'Rihanna', 'Lil Wayne'], ['Justin Bieber', 'The Weeknd', 'Chris Brown', 'Kendrick Lamar'], ['Eminem', 'Post Malone', 'Morgan Wallen', 'Bad Bunny']]) Q('by', `Name a song by ${l.slice(0, 3).join(', ')} or ${l[3]}.`, { k: ['song'], by: l.map(E.norm) });
for (const l of [['Taylor Swift', 'Justin Bieber', 'Ed Sheeran', 'Harry Styles'], ['Kanye West', 'Kendrick Lamar', 'J. Cole', 'Tyler, the Creator'], ['Future', 'Lil Baby', 'Gunna', 'Lil Uzi Vert'], ['Morgan Wallen', 'Zach Bryan', 'Luke Combs', 'Taylor Swift'], ['Drake', '21 Savage', 'Travis Scott', 'SZA'], ['Eminem', 'Lil Wayne', 'Nicki Minaj', 'Cardi B'], ['The Weeknd', 'Chris Brown', 'Beyoncé', 'Rihanna'], ['Ariana Grande', 'Billie Eilish', 'Taylor Swift', 'Lady Gaga'], ['Bad Bunny', 'Drake', 'Cardi B', 'Karol G']]) Q('by', `Name a song by ${l.slice(0, 3).join(', ')} or ${l[3]}.`, { k: ['song'], by: l.map((x) => (/^Tyler/.test(x) ? 'tyler' : E.norm(x))) });
const GEN = Object.fromEntries(read('src', '_genres.txt').split('\n').filter((l) => l && l[0] !== '#').map((l) => { const [k, v] = l.split('|'); return [k, uniq(v.split(';').map(E.norm))]; }));
for (const [k, q, g] of [['rap', 'Name a rap song.', 'a rap or hip-hop song'], ['country', 'Name a country song.', 'a country song'], ['rnb', 'Name an R&B or soul song.', 'an R&B or soul song'], ['rock', 'Name a song by a rock or indie band.', 'a song by a rock, alternative or indie band or act'], ['women', 'Name a song by a female singer or rapper.', 'a song with a woman as lead or featured artist']]) Q('genre', q, { k: ['song'], by: GEN[k], gen: g });
const NUM = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty thirty forty fifty sixty seventy eighty ninety hundred thousand million billion once twice first second third'.split(' ');
for (const [q, words, o] of [['the word "love"', ['love', 'loves', 'loved', 'lover', 'lovers', 'loving', 'lovin', 'luv']], ['the word "you"', ['you', 'u', 'ya', 'youre', 'youll', 'youve', 'your']], ['"baby", "girl", "boy" or "man"', ['man', 'men', 'baby', 'babe', 'girl', 'girls', 'boy', 'boys', 'babys', 'babies', 'girlfriend', 'boyfriend']], ['"no", "don\'t", "can\'t" or "never"', ['no', 'not', 'dont', 'cant', 'never', 'wont', 'aint']], ['a number', NUM, { num: 1 }], ['a body part', 'heart hearts eye eyes hand hands lips lip body bodies face head mouth feet foot hair skin bone bones blood arm arms back leg legs hips hip booty ass butt shoulder shoulders knees knee neck nose ear ears tongue teeth brain chest finger fingers toes thighs waist'.split(' ')], ['a time of day, a weekday, a month or a season', ['night', 'nights', 'tonight', 'day', 'days', 'morning', 'midnight', 'evening', 'sunset', 'sunrise', 'dawn', 'noon', 'afternoon', 'nite', 'daylight', 'today', 'am', 'pm', ...'monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december summer winter spring fall autumn christmas'.split(' ')]], ['"up", "down", "in" or "out"', ['up', 'down', 'in', 'out']]]) Q('title', `Name a song with ${q} in the title.`, { k: ['song'], words, ...o });
Q('creator', 'Name someone TikTok made famous.', { k: ['creator', 'artist'] });
Q('creator', 'Name a TikToker.', { k: ['creator'] }, { b: 1 });
Q('meme', 'Name a meme.', { k: ['meme', 'sound', 'brainrot'] }, { b: 1 }); Q('meme', 'Name a reaction image or meme template.', { k: ['meme'], t: ['template'], lt: 1 }); Q('meme', 'Name a classic meme.', { k: ['meme', 'sound', 'challenge', 'dance', 'brainrot'], y1: 2019 });
Q('brainrot', 'Name a brainrot character.', { k: ['brainrot'], t: ['char'] }, { b: 1 }); Q('brainrot', 'Name anything brainrot.', { k: ['brainrot', 'slang'] }, { b: 1 });
Q('slang', 'Name a slang term or catchphrase from TikTok.', { k: ['slang', 'sound'] }, { b: 1 }); Q('slang', 'Name something chronically online people say.', { k: ['slang', 'meme', 'sound'], nt: ['template'] });
Q('aesthetic', 'Name an aesthetic.', { k: ['aesthetic'] }, { b: 1 });
Q('dance', 'Name a TikTok dance.', { k: ['dance'] }, { b: 1 }); Q('dance', 'Name a TikTok dance or challenge.', { k: ['dance', 'challenge'] }, { b: 1 });
Q('trend', 'Name a TikTok trend.', { k: ['dance', 'challenge', 'food', 'filter', 'trend'] }, { b: 1 }); // "something people did because of TikTok" is gone: any verb is a fair answer, so a list can never hold them
Q('era', 'Name something viral from the Musical.ly era.', { k: [...VIRAL, 'slang'], y1: 2018 }, { b: 1 });
Q('trend', 'Name a viral challenge or trend.', { k: ['challenge', 'trend', 'dance', 'filter'] });
Q('any', 'Name anything that went viral on TikTok.', { k: [...VIRAL, 'slang', 'creator', 'song'] }, { b: 1 });

// what a player may also mean: accepted if said, but not counted towards the prompt's verified answers
const ANYV = [...VIRAL, 'slang'];
for (const q of cand) { const k = q.w.k, meme = k.includes('meme'); q.w.k2 = q.w.t && !k.includes('meme') ? undefined : k.length === 1 && k[0] === 'slang' ? ['meme', 'sound', 'brainrot', 'trend'] : k.includes('slang') || meme ? [...ANYV, ...(q.f === 'any' ? ['creator', 'artist'] : [])] : k[0] === 'aesthetic' ? (q.w.t ? undefined : ['trend', 'slang']) : k.includes('trend') ? ANYV : k.includes('challenge') ? ['trend', 'dance', 'challenge', 'song'] : k[0] === 'food' ? ['trend'] : k.includes('sound') ? ANYV : k[0] === 'artist' ? ['creator'] : undefined; if (q.f === 'dance') q.w.low = ['song']; if (q.f === 'era') q.w.k2 = [...ANYV, 'creator']; if (!q.w.k2) delete q.w.k2; }
const clone = entries.map((e) => ({ ...e })), g = E.create({ entries: clone, questions: cand }), seen = new Set(), report = [];
const MIN_ANSWERS = 400; // a prompt with fewer sourced answers is not used
const kept = cand.filter((q) => { const P = g.pool(q), n = P.list.length, ok = P.fair && n >= MIN_ANSWERS && P.sizes.every((x) => x >= 50) && !seen.has(q.id); seen.add(q.id); report.push([ok, n, P.sizes.join('/'), q.q]); return ok; });
const pin = json('src', '_pin.json'); pin.extra = pin.extra.filter((q) => !kept.some((k) => k.id === q.id));
// days already played keep their questions, also after the bank changes
const old = (() => { try { return JSON.parse(fs.readFileSync(path.join(root, 'public/db.json'), 'utf8')); } catch { return null; } })(), sets = { [pin.seed.slice(6)]: pin.ids }, past = []; if (old && old.sets) { const G = E.create(old), now = Rules.dailyDay(Date.now()); for (let d = pin.seed.slice(6); d <= now; d = Rules.shift(d, 1)) { const l = G.pick('daily-' + d, Rules.ROUNDS, 'mix'); sets[d] = l.map((q) => q.id); for (const q of l) if (!kept.some((k) => k.id === q.id) && !past.some((k) => k.id === q.id) && !pin.extra.some((k) => k.id === q.id)) past.push(q); } }
const out = entries.map((e) => { const o = { id: e.id, n: e.n, k: e.k, p: e.p, w: e.w, s: e.s, b: e.b }; if (e.a.length) o.a = e.a; if (e.t.length) o.t = e.t; if (e.v) o.v = e.v; if (e.u) o.u = 1; if (e.c) o.c = 1; if (e.x) o.x = 1; if (e.g) o.g = 1; if (e.h) o.h = 1; return o; });
const stamp = E.hash(JSON.stringify([out, kept, pin])).toString(36), db = { v: 2, stamp, sources: SOURCES, questions: kept, pin, sets, past, entries: out };
fs.writeFileSync(path.join(root, 'public/db.json'), JSON.stringify(db).replace(/\},\{"id"/g, '},\n{"id"'));
if (process.argv.includes('-v')) for (const r of report) console.log(r[0] ? 'ok  ' : 'CUT ', String(r[1]).padStart(5), r[2].padEnd(26), r[3]);
const by = {}; for (const e of entries) { by[e.k] = by[e.k] || { entries: 0, sourced: 0 }; by[e.k].entries++; if (e.s.length) by[e.k].sourced++; } console.table(by);
console.log('entries', entries.length, 'sourced', entries.filter((e) => e.s.length).length, 'prompts kept', kept.length, 'cut', cand.length - kept.length);
