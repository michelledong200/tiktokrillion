/* Tiktokrillion engine: answer matching, rarity, question selection.
   Shared by the Node server and by the browser-only build. No dependencies. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./rules.js'));
  else root.TikEngine = factory(root.TikRules);
})(typeof self !== 'undefined' ? self : this, function (Rules) {
  'use strict';

  const { TIERS } = Rules;
  const PACK_OF = { memes: ['meme', 'brainrot', 'slang'], people: ['creator', 'artist'], trends: ['trend', 'aesthetic', 'dance', 'challenge', 'food', 'era', 'recent'], music: ['song', 'sound', 'artist', 'by', 'genre', 'title'] }, MUSIC = ['song', 'artist', 'by', 'genre', 'title'];
  const MIN_TIER = 50;      // verified answers every ordinary tier must hold, or the prompt is not used
  const UNSOURCED_CAP = 3;  // a real answer nobody has sourced yet still counts, up to Creator

  // ---------- text normalising ----------
  const GENERIC = new Set('the a an that this one name trend trends dance dances challenge challenges meme memes filter filters song songs sound sounds audio tiktok tik tok tiktoks viral aesthetic effect thing recipe video videos where people do and of when from by with on to in is it was'.split(' '));
  const TAIL = new Set('trend trends dance dances challenge challenges meme memes filter filters song sound audio tiktok aesthetic effect recipe girl guy core'.split(' '));
  const NUM = { zero:'0', one:'1', two:'2', three:'3', four:'4', five:'5', six:'6', seven:'7', eight:'8', nine:'9', ten:'10' };

  function norm(s) {
    return String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/ı/g, 'i')
      .replace(/[\u2018\u2019'`´]/g, '').replace(/&/g, ' and ').replace(/\bversus\b/g, 'vs')
      .replace(/\$/g, 's').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
  }
  const squash = (s) => s.replace(/ /g, '');
  function strip(n) {
    let t = n.split(' ');
    while (t.length > 1 && (t[0] === 'the' || t[0] === 'a' || t[0] === 'that')) t.shift();
    while (t.length > 1 && (t[t.length - 1] === 'tiktok' || (TAIL.has(t[t.length - 1]) && !/^(girl|guy|core)$/.test(t[t.length - 1])))) t.pop();
    return t.join(' ');
  }
  const digits = (n) => n.split(' ').map((w) => NUM[w] || w).join(' ');
  // text-speak and dropped letters: "luv u 2" = "love you to", "talkin" = "talking"
  const SOFT = { u:'you', ur:'your', youre:'your', r:'are', luv:'love', n:'and', nd:'and', w:'with', wit:'with', da:'the', tha:'the', dat:'that', dis:'this', gurl:'girl', gworl:'girl', gurls:'girls', cuz:'because', bc:'because', im:'i am', ima:'imma', wanna:'want to', gonna:'going to', gotta:'got to', thru:'through', tho:'though', nite:'night', tonite:'tonight', lil:'little', bby:'baby', til:'till', ok:'okay', thats:'that is', its:'it is', hes:'he is', shes:'she is', whats:'what is', dont:'do not', cant:'can not', wont:'will not', isnt:'is not', aint:'is not', pt:'part', '2':'to', two:'to', too:'to', '4':'for', four:'for', st:'saint', dr:'doctor', mr:'mister', mrs:'missus' };
  const soft = (n) => n.split(' ').map((w) => SOFT[w] || (w.length > 4 && w.endsWith('in') ? w + 'g' : w)).join(' ');
  // "bought a stanley cup", "making dalgona coffee": the thing itself is the answer
  const DID = /^(?:people |they |we |i )?(?:started |tried |began )?(?:buy|bought|buying|make|made|making|get|got|getting|eat|ate|eating|drink|drank|drinking|read|reading|learn|learned|learning|try|tried|trying|wear|wore|wearing|use|used|using|do|did|doing|cook|cooked|cooking|cut|cutting|steal|stole|stealing|watch|watched|watching|play|played|playing|dance|danced|dancing to) (?:a |an |the |my |their |some |to )?(.{3,})$/;
  function keysOf(s) {
    const n = norm(s);
    if (!n) return [];
    const st = strip(n);
    const out = new Set([squash(n), squash(st), squash(digits(n)), squash(digits(st))]);
    const sf = squash(soft(st)); if (sf !== squash(st)) out.add(sf); // both sides pass through soft(), so spellings meet here
    const sorted = st.split(' ');
    if (sorted.length > 1) out.add('~' + sorted.sort().join(''));
    out.delete('');
    return [...out];
  }
  // how it sounds: doubled letters, silent pairs and vowels removed
  const phon = (s) => { const x = s.replace(/ph/g, 'f').replace(/ck/g, 'k').replace(/c(?=[eiy])/g, 's').replace(/[cq]/g, 'k').replace(/x/g, 'ks').replace(/z/g, 's').replace(/gh/g, 'g').replace(/wh/g, 'w').replace(/(.)\1+/g, '$1'); return x[0] + x.slice(1).replace(/[aeiouyh]/g, ''); };
  const grams = (s) => { const g = new Set(), t = '^' + s + '$'; for (let i = 0; i < t.length - 1; i++) g.add(t.slice(i, i + 2)); return g; };
  const dice = (a, b) => { let c = 0; for (const x of a) if (b.has(x)) c++; return (2 * c) / (a.size + b.size); };

  // Damerau-Levenshtein with early exit
  function dist(a, b, max) {
    const la = a.length, lb = b.length;
    if (Math.abs(la - lb) > max) return max + 1;
    let p2 = null, p = Array.from({ length: lb + 1 }, (_, i) => i);
    for (let i = 1; i <= la; i++) {
      const c = [i]; let best = i;
      for (let j = 1; j <= lb; j++) {
        const k = a[i - 1] === b[j - 1] ? 0 : 1;
        let v = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + k);
        if (p2 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, p2[j - 2] + 1);
        c.push(v); if (v < best) best = v;
      }
      if (best > max) return max + 1;
      p2 = p; p = c;
    }
    return p[lb];
  }
  const allow = (len) => (len < 5 ? 0 : len < 8 ? 1 : len < 12 ? 2 : 3); // only real typos: a wrong "Did you mean" is worse than looking the answer up

  // one letter missing, doubled or swapped in a long name is a slip of the finger, not a question worth asking
  const slip = (a, b) => { if (Math.min(a.length, b.length) < 7 || /\d/.test(a + b)) return false; if (a.length !== b.length) return true; let i = 0; while (a[i] === b[i]) i++; return a[i] === b[i + 1] && a[i + 1] === b[i]; };

  function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15; return h >>> 0; }
  function rng(seed) { let a = hash(String(seed)); return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  // ---------- engine ----------
  // entry: {id, n:name, a:[other names], k:kind, w:[[first, last] years it was on TikTok or viral], v:[[artist, release year]],
  //         u:1 = a real hit with no TikTok evidence on file, p:popularity 1-100, b:how p was worked out, t:[tags], s:[source keys], h:1 accepted but never shown as an example}
  // prompt: {id, q:text, f:family, w:{k:[kinds], y0, y1 (viral years), r0, r1 (release years), t, nt, src, ls:first letters, n0, n1 (words), len, words}}
  function create(db) {
    const entries = db.entries, questions = db.questions, byId = new Map(), qById = new Map(), index = new Map(), flat = [];
    for (const e of entries) {
      byId.set(e.id, e); const ks = new Set(); for (const s of [e.n, ...(e.a || [])]) for (const k of keysOf(s)) ks.add(k);
      e._k = ks; e._name = norm(e.n); e._bare = norm(e.n.replace(/\s*[\(\[][^\)\]]*[\)\]]/g, '')) || e._name; e.w = e.w || [];
      for (const k of ks) { let l = index.get(k); if (!l) index.set(k, (l = [])); l.push(e); if (k[0] !== '~') flat.push({ key: k, e }); }
    }
    for (const l of index.values()) l.sort((a, b) => b.p - a.p);
    for (const q of questions) qById.set(q.id, q); const pin = db.pin || null; if (pin) for (const q of pin.extra) if (!qById.has(q.id)) qById.set(q.id, q); for (const q of db.past || []) if (!qById.has(q.id)) qById.set(q.id, q); // pin: one day's set, kept as it was when the archive changed
    const grants = new Map(); // prompt -> answers checked and accepted for it later
    const words = (s) => s.split(' ').length;

    // strict: we can show it fits. loose: nothing we know rules it out, so it is accepted when a player says it.
    function fits(q, e, loose) {
      if (loose && grants.has(q.id) && grants.get(q.id).has(e.id)) return true; if (e.f !== undefined && (!loose || !e.wide)) return false; // e.f: tier of an answer learned during play
      const w = q.w, tags = e.t || [];
      if (w.k && !w.k.includes(e.k) && !(loose && w.k2 && w.k2.includes(e.k))) return false;
      if (e.x && !w.by && !w.words) return false; // x: an album track with nothing linking it to TikTok
      if (w.low && w.low.includes(e.k) && !w.k.includes(e.k) && !e.s.length) return false; // low: a TikTok song named where a dance was asked for
      if (w.t && !(loose && w.lt) && !w.t.some((t) => tags.includes(t))) return false; // lt: any entry of the kind may be said, tagged or not
      if (w.nt && w.nt.some((t) => tags.includes(t))) return false;
      if (w.src && !e.s.some((x) => (Array.isArray(w.src) ? w.src.includes(x) : w.src === x))) return false;
      if (w.y0 || w.y1) {
        const a = w.y0 || 0, b = w.y1 || 9999;
        if (loose) { if (!e.w.length && e.k === 'creator') return false; if (e.w.length ? !e.w.some((x) => x[1] >= a - 1 && x[0] <= b + 1) : e.u) return false; }
        else if (!e.w.some((x) => x[0] >= a && x[1] <= b)) return false;
      }
      if (w.r0 || w.r1) { const a = w.r0 || 0, b = w.r1 || 9999; if (!(e.v || []).some((v) => (v[1] ? (loose ? v[1] >= a - 1 && v[1] <= b + 3 : !v[2] && v[1] >= a && v[1] <= b) : loose))) return false; }
      if (w.by) { const l = (w.gen && !loose ? (e.v || []).slice(0, 1) : e.v || []).filter((v) => { const n = norm(v[0]); return w.by.includes(n) || (loose && !w.gen && w.by.some((x) => (' ' + n + ' ').includes(' ' + x + ' '))); }); if (!l.length) return false; }
      if (w.ls) { const F = (n) => w.ls.includes(n[0]) || (n.startsWith('the ') && w.ls.includes(n[4])); if (!F(e._name) && !(loose && (e.a || []).some((x) => F(norm(x) || '#')))) return false; }
      if (w.n0 || w.n1) { const N = (n) => words(n) >= (w.n0 || 0) && words(n) <= (w.n1 || 99); if (!N(e._bare) && !(loose && N(e._name))) return false; }
      if (w.len && squash(e._bare).length > w.len) return false;
      if (w.words) { const tk = ' ' + e._name + ' '; if (!w.words.some((x) => tk.includes(' ' + x + ' ')) && !(w.num && /\d/.test(tk))) return false; }
      return true;
    }

    // Tiers are ranks within the prompt: the best known verified answers are NPC, the least known OG,
    // every tier holds at least 50, and one answer from the least known tenth is the 1 in a Tiktokrillion.
    const SHARE = [0.13, 0.2, 0.25, 0.23, 0.19], EDGE = [0, 34, 56, 74, 87, 100], pools = new Map();
    function pool(q) {
      let P = pools.get(q.id); if (P) return P;
      let list = entries.filter((e) => (e.s.length || (q.w.by && e.c) || ((q.w.gen || q.w.words || q.w.by) && e.u)) && fits(q, e, false)); const ids = new Set(list.map((e) => e.id)); for (const e of entries) if (!ids.has(e.id) && fits(q, e, true)) ids.add(e.id);
      const eff = (e) => { let p = e.p; for (const k of e._k) for (const o of index.get(k) || []) if (o.p > p && o.f === undefined && ids.has(o.id)) p = o.p; return p; }, pop = new Map(); for (const id of ids) pop.set(id, eff(byId.get(id))); // same spelling, same fame
      list.sort((a, b) => pop.get(b.id) - pop.get(a.id) || b.s.length - a.s.length || (a.id < b.id ? -1 : 1));
      // the same words filed twice (a meme that is also slang, two songs with one title) are one answer to a player, so they count once
      const took = new Map(), twin = []; list = list.filter((e) => { const k = squash(e._bare) || squash(e._name), o = took.get(k) || took.get(squash(e._name)); if (o) { twin.push([e.id, o]); return false; } for (const x of e._k) if (x[0] !== '~' && !took.has(x)) took.set(x, e.id); return true; });
      const typeable = list.filter((e) => !e.h && pop.get(e.id) === e.p && e.g && e.n.length <= 34 && !/[^\u0000-\u024f\u2018\u2019]/.test(e.n));
      const gems = typeable.slice(-Math.max(8, Math.min(60, Math.round(typeable.length * 0.1)))).map((e) => e.id); // the least known tenth: each game hides one of these
      const rank = list, n = rank.length, need = (t) => MIN_TIER + (t === 4 ? 1 : 0), sizes = SHARE.map((x, t) => Math.max(need(t), Math.round(n * x))); let extra = sizes.reduce((a, b) => a + b, 0) - n;
      for (const t of [2, 3, 1, 4, 0]) { const cut = Math.max(0, Math.min(extra, sizes[t] - need(t))); sizes[t] -= cut; extra -= cut; } if (extra < 0) sizes[2] -= extra;
      const fair = n >= MIN_TIER * 5 + 1 && gems.length > 0, score = new Map(), rep = new Map(), floor = []; if (extra > 0) for (let t = 0, left = n; t < 5; t++) { sizes[t] = Math.ceil(left / (5 - t)); left -= sizes[t]; }
      let i = 0; for (let t = 0; t < 5; t++) { for (let j = 0; j < sizes[t] && i < n; j++, i++) score.set(rank[i].id, EDGE[t] + ((j + 0.5) / sizes[t]) * (EDGE[t + 1] - EDGE[t]) * 0.98); floor.push(n ? pop.get(rank[Math.min(n, i) - 1].id) : 0); }
      for (const [id, o] of twin) { score.set(id, score.get(o)); rep.set(id, o); }
      for (const id of ids) if (!score.has(id)) { const e = byId.get(id), o = took.get(squash(e._bare)) || took.get(squash(e._name)); if (o) { score.set(id, score.get(o)); rep.set(id, o); } }
      const cap = EDGE[UNSOURCED_CAP + 1] - 0.5; for (const id of ids) if (!score.has(id)) { const f = q.w.low && q.w.low.includes(byId.get(id).k) ? 1 : byId.get(id).f; if (f !== undefined) { score.set(id, (EDGE[f] + EDGE[f + 1]) / 2); continue; } const p = pop.get(id); let t = floor.findIndex((f) => p >= f); if (t < 0) t = 4; score.set(id, Math.min(cap, (EDGE[t] + EDGE[t + 1]) / 2)); }
      P = { list, ids, score, gems, rep, sizes, fair }; pools.set(q.id, P); return P;
    }

    // ---------- answer checking ----------
    // exact: same name once case, punctuation, spacing, accents, text-speak, known nicknames, filler words and "by <artist>" are ignored
    function exact(raw, ok) {
      const n = norm(raw); if (!n) return null; const by = n.match(/^(.+) by (.+)$/), all = n.split(' '), generic = all.every((w) => GENERIC.has(w));
      const did = n.match(DID); for (const t of [raw, ...(by ? [by[1]] : []), ...(did ? [did[1]] : [])]) for (const k of keysOf(t)) { const l = (index.get(k) || []).filter(ok), e = l.find((x) => x._name === n || x._bare === n) || l[0]; if (e) return e; } if (generic) return null; // its own name beats somebody else's nickname
      let best = null; for (let i = 0; i < all.length; i++) for (let j = all.length; j > i; j--) { if (j - i === all.length) continue; const part = all.slice(i, j).join(' '), l = index.get(squash(part)); if (!l) continue; const rest = all.filter((_, x) => x < i || x >= j);
        for (const e of l) { if (!ok(e)) continue; const ctx = new Set(((e.v || []).map((v) => norm(v[0])).join(' ') + ' ' + (e.a || []).map(norm).join(' ')).split(' ')); if (rest.every((r) => GENERIC.has(r) || ctx.has(r)) && (!best || part.length > best.l)) best = { e, l: part.length }; } }
      return best && best.e;
    }
    // near: the single best guess, always confirmed by the player before it counts
    function near(raw, ok) {
      const n = norm(raw), st = strip(n), all = n.split(' '); if (squash(n).length < 3 || all.every((w) => GENERIC.has(w))) return null;
      const by = n.match(/^(.+) by (.+)$/), tail = TAIL.has(all[all.length - 1]), forms = [...new Set([squash(st), ...(tail && st !== n ? [] : [squash(n)]), squash(soft(st)), ...(by ? [squash(by[1])] : []), ...(DID.test(n) ? [squash(n.match(DID)[1])] : [])])]; let hit = null; const offer = (e, cost, sure) => { if (!hit || cost < hit.cost - 1e-9 || (Math.abs(cost - hit.cost) < 1e-9 && e.p > hit.e.p)) hit = { e, cost, sure: !!sure }; };
      const fp = forms.map(phon), fg = forms.map(grams);
      for (const x of flat) {
        const { key, e } = x; if (key.length < 3 || !ok(e)) continue;
        for (let f = 0; f < forms.length; f++) { const F = forms[f], long = Math.max(F.length, key.length), max = Math.min(allow(F.length), allow(key.length));
          if (Math.abs(F.length - key.length) <= max) { const d = dist(F, key, max); if (d <= max && (F[0] === key[0] || (d === 1 && long > 5))) offer(e, d / long + (F[0] === key[0] ? 0 : 0.08), f === 0 && d === 1 && F[0] === key[0] && slip(F, key)); }
          if (F.length >= 6 && key.length >= 6 && Math.abs(F.length - key.length) <= 5) { if (x.ph === undefined) x.ph = phon(key); if (x.ph.length >= 4 && Math.abs(F.length - key.length) <= 3 && x.ph === fp[f] && dist(F, key, Math.floor(long * 0.3)) <= long * 0.3) offer(e, 0.24); else if (F.length >= 8) { if (!x.g) x.g = grams(key); const z = dice(fg[f], x.g); if (z >= 0.76) offer(e, 0.62 - z * 0.45); } } }
      }
      const sq = squash(st);
      if (sq.length >= 4 && !GENERIC.has(st)) for (const e of entries) { if (!ok(e)) continue; for (const s of [e.n, ...(e.a || [])]) { const m = norm(s); if (m.length > st.length && st.length >= m.length * 0.6 && (' ' + m + ' ').includes(' ' + st + ' ')) offer(e, (sq.length >= 6 ? 0.28 : 0.42) - 0.2 * (st.length / m.length) - e.p / 2000); } }
      if (/^[a-z0-9]{3,8}$/.test(n)) for (const e of entries) if (ok(e)) { const w = e._bare.split(' '); if (w.length >= 3 && w.map((x) => x[0]).join('') === n) offer(e, 0.3 - e.p / 2000); } // "wibf"
      if (!hit && all.length > 1) for (let i = 0; i < all.length; i++) for (let j = all.length; j > i; j--) { const part = squash(all.slice(i, j).join(' ')); if (j - i === all.length || part.length < 5 || part.length < squash(n).length * 0.7 || GENERIC.has(part)) continue; const e = (index.get(part) || []).find(ok); if (e) offer(e, 0.6 - part.length / 100); } // extra words around a real name
      if (!hit) { // a description: most of its telling words are in one name
        const T = [...new Set(all)].filter((w) => w.length > 1 && !GENERIC.has(w)); if (T.length >= 2) { const Qw = T.reduce((a, w) => a + idf(w), 0), sum = new Map(); for (const w of T) for (const i of (toks.get(w) || []).slice(0, 1500)) sum.set(i, (sum.get(i) || 0) + idf(w)); const cnt = (i) => T.filter((w) => names[i].t.includes(w)).length;
          for (const [i, m] of sum) { const N = names[i]; if (!ok(N.e)) continue; const F = (2 * m) / (Qw + N.w()); if (F >= 0.75 && cnt(i) >= 2) offer(N.e, 0.6 - 0.3 * F); } } }
      return hit;
    }
    const toks = new Map(), names = [], idf = (w) => Math.log(1 + names.length / (1 + (toks.get(w) || []).length));
    function words1(e) { for (const s of [e.n, ...(e.a || [])]) { const t = [...new Set(norm(s).split(' '))].filter((w) => w.length > 1 && !GENERIC.has(w)); if (t.length < 2) continue; const i = names.length; let c = 0; names.push({ e, t, w: () => c || (c = t.reduce((a, w) => a + idf(w), 0)) }); for (const w of t) { const l = toks.get(w); l ? l.push(i) : toks.set(w, [i]); } } }
    for (const e of entries) words1(e);

    // an answer that was checked during play joins the archive, with everything people called it
    function addKeys(e, s) { for (const k of keysOf(s)) if (!e._k.has(k)) { e._k.add(k); const l = index.get(k); l ? l.push(e) : index.set(k, [e]); if (k[0] !== '~') flat.push({ key: k, e }); } }
    function learn({ qid, text, v }) {
      const q = qById.get(qid), kinds = q ? [v.kind, ...q.w.k, ...(q.w.k2 || [])] : [v.kind]; let e = null; for (const n of [v.name, ...(v.artist ? [v.name + ' by ' + v.artist] : [])]) for (const k of kinds) e = e || exact(n, (x) => x.k === k && (!v.artist || x.k !== 'song' || !(x.v || []).length || x.v.some((a) => norm(a[0]) === norm(v.artist)) || x._bare === norm(v.name)));
      if (!e) { const id = 'x:' + v.kind + ':' + (squash(norm(v.name)) || hash(v.name).toString(36)); e = byId.get(id); if (!e) { e = { id, n: v.name, a: [], k: v.kind, p: 20, b: 'checked', s: [], t: [], w: v.year ? [[v.year, v.year]] : [], f: v.tier, src: v.url, _k: new Set(), _name: norm(v.name), _bare: norm(v.name) }; e.wide = v.year ? 1 : 0; if (v.kind === 'song') e.v = v.artist ? [[v.artist, v.released || 0]] : []; if (v.by && e.v && !e.v.some((x) => norm(x[0]) === v.by)) e.v.push([v.by, v.released || 0]); entries.push(e); byId.set(id, e); addKeys(e, v.name); } }
      if (!e.a) e.a = []; if (norm(text) !== e._name && !e.a.some((x) => norm(x) === norm(text))) { e.a.push(text); addKeys(e, text); }
      if (q) { let G = grants.get(qid); if (!G) grants.set(qid, (G = new Set())); G.add(e.id); }
      for (const [id, P] of pools) { const x = qById.get(id); if (!P.ids.has(e.id) && fits(x, e, true)) { P.ids.add(e.id); const f = e.f === undefined ? 2 : e.f; P.score.set(e.id, (EDGE[f] + EDGE[f + 1]) / 2); } }
      return e;
    }
    function resolve(qid, raw, not) {
      const P = pool(qById.get(qid)), no = new Set(not || []), said = new Set([...no].map((i) => byId.get(i)).filter(Boolean).map((e) => e._bare)), inside = (e) => P.ids.has(e.id) && !no.has(e.id) && !said.has(e._bare); // a no covers every entry with that name
      if (!no.size) { const e = exact(raw, inside); if (e) return { status: 'ok', entry: e, via: 'exact' }; }
      if (!no.size && /[,;\/]/.test(raw)) for (const s of String(raw).split(/[,;\/]/)) { const e = squash(norm(s)).length > 2 && exact(s, inside); if (e) return { status: 'ok', entry: e, via: 'list' }; } // two answers in one go: the first right one counts
      const el = exact(raw, (e) => !P.ids.has(e.id)), g = near(raw, inside);
      if (g && g.sure && !el && !no.size) return { status: 'ok', entry: g.e, via: 'slip' };
      if (g && (!el || g.cost < 0.12)) return { status: 'maybe', entry: g.e };
      if (el) return { status: 'offtopic', entry: el };
      return { status: 'unknown' };
    }

    // ---------- rarity ----------
    // Observed share p -> the same 0-100 scale, using the odds in the tier table as anchors.
    function shareToScore(p) {
      const x = -Math.log10(Math.max(p, 1e-9));
      const pts = [[0, 0], [0.3, 17], [1, 45], [2, 65], [3, 80], [5, 93], [9, 100]];
      for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) { const [a, b] = pts[i - 1], [c, d] = pts[i]; return b + ((x - a) / (c - a)) * (d - b); }
      return 100;
    }
    // stats: {total, count} = distinct players who answered this prompt, and who gave this answer
    // salt = the game's seed. It decides which obscure answer is the 1 in a Tiktokrillion this time, so everyone in the same game has the same one
    const tikOf = (qid, salt) => { const G = pool(qById.get(qid)).gems; if (pin && salt === pin.seed && pin.tik[qid]) return pin.tik[qid]; return G[hash('tik' + qid + (salt || '')) % G.length]; };
    function rarity(qid, entry, stats, salt) {
      const P = pool(qById.get(qid)), total = (stats && stats.total) || 0, count = (stats && stats.count) || 0;
      let score = P.score.has(entry.id) ? P.score.get(entry.id) : 50; if (total >= 30) { const w = total / (total + 200); score = (1 - w) * score + w * shareToScore((count + 0.5) / (total + 1)); }
      let t = 0; for (let i = 0; i < 5; i++) if (score >= TIERS[i].min) t = i;
      if (tikOf(qid, salt) === (P.rep.get(entry.id) || entry.id)) t = 5;
      return { tier: t, score: Math.round(score), basis: total >= 30 ? 'players' : 'editorial', points: TIERS[t].points };
    }

    function tierList(qid, statsFor, salt) {
      const P = pool(qById.get(qid)), out = [[], [], [], [], [], []];
      for (const e of P.list) out[rarity(qid, e, statsFor && statsFor(e.id), salt).tier].push(e);
      return out;
    }
    // looking answers up after a game: by name, by tier, or a few of each. The hidden answer is always given
    function browse(qid, salt, text, tier, statsFor) {
      const Q = qById.get(qid), P = pool(Q), tik = tikOf(qid, salt), row = (e) => { const k = rarity(qid, e, statsFor && statsFor(e.id), salt), S = source(e); return { name: e.n, by: e.v && e.v.length ? e.v[0][0] : null, tier: k.tier, points: k.points, score: k.tier === 5 ? 100 : Math.min(99, k.score), src: S && S.t, u: S && S.u }; };
      const fam = (a, b) => b.p - a.p || (a.id < b.id ? -1 : 1), t = norm(text), sq = squash(t); let l = [], more = 0, near1 = null;
      if (sq) { const seen = new Set(), hit = []; for (const id of P.ids) { const e = byId.get(id); let m = e._name === t || e._bare === t ? 3 : 0; if (!m) for (const x of [e.n, ...(e.a || []), ...(e.v || []).map((v) => v[0])]) { const y = norm(x); if (y === t) m = Math.max(m, 2.5); else if ((' ' + y).includes(' ' + t)) m = Math.max(m, 2); else if (sq.length > 3 && squash(y).includes(sq)) m = Math.max(m, 1); } if (m && (!e.h || m >= 2.5)) hit.push([m, e]); }
        hit.sort((a, b) => b[0] - a[0] || fam(a[1], b[1])); for (const [, e] of hit) { const k = P.rep.get(e.id) || e.id; if (!seen.has(k)) { seen.add(k); l.push(e); } } if (!l.length) { const z = resolve(qid, text); if (z.entry && z.status !== 'offtopic') { l = [z.entry]; near1 = z.entry.n; } } }
      else { const T = tierList(qid, statsFor, salt).map((x) => x.filter((e) => !e.h).sort(fam)); l = tier == null ? [4, 3, 2, 1, 0].flatMap((k) => T[k].slice(0, 5)) : T[tier] || []; }
      more = Math.max(0, l.length - 40); return { q: Q.q, size: P.ids.size, sourced: P.list.length, tik: row(byId.get(tik)), items: l.slice(0, 40).map(row), more, near: near1 };
    }

    // ---------- question choice ----------
    const packs = { mix: questions };
    for (const [p, fam] of Object.entries(PACK_OF)) packs[p] = questions.filter((q) => fam.includes(q.f));
    // a mixed game takes turns between TikTok culture and music, so neither crowds out the other
    const lanes = [questions.filter((q) => !MUSIC.includes(q.f)), questions.filter((q) => MUSIC.includes(q.f))].filter((l) => l.length), days = new Map();
    const shuffle = (l, r) => { for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; } return l; };
    function pick(seed, n, pack) {
      const day = /^daily-(\d{4}-\d\d-\d\d)$/.exec(seed); if (day) return daily(day[1]).slice(0, n);
      const r = rng(seed), decks = (packs[pack] && pack !== 'mix' ? [packs[pack]] : lanes).map((src) => ({ src, used: new Set(), bag: [], last: null })), out = [], first = r() < 0.5 ? 0 : 1;
      while (out.length < n) {
        const D = decks[(out.length + first) % decks.length]; if (D.used.size === D.src.length) { D.used.clear(); if (D.src.length > 1) D.used.add(D.last); D.bag = []; } // a small pack comes round again, never twice in a row
        if (!D.bag.length) D.bag = shuffle([...new Set(D.src.filter((q) => !D.used.has(q.id)).map((q) => q.f))].sort(), r);
        const f = D.bag.pop(), l = D.src.filter((q) => q.f === f && !D.used.has(q.id)); if (!l.length) continue;
        const q = l[Math.floor(r() * l.length)]; D.used.add(q.id); D.last = q.id; out.push(q);
      }
      return out;
    }
    // a seed for the next game whose prompts were not in this player's last few games, as far as the bank allows
    function fresh(make, n, pack, recent) { let best = null, low = Infinity; for (let i = 0; i < (recent.length ? 40 : 1) && low > 0; i++) { const s = make(), c = pick(s, n, pack).reduce((a, q) => a + (recent.lastIndexOf(q.id) + 1 ? 1 + (recent.lastIndexOf(q.id) + 1) / recent.length : 0), 0); if (c < low) { low = c; best = s; } } return best; }
    // The daily set: each lane gives the prompts that have rested longest, so one only returns after the rest have had their turn.
    // Every day follows from the days before it, back to the first; days already played are stored in db.sets and never change.
    function daily(day) {
      if (days.has(day)) return days.get(day); const sets = db.sets || {}, start = Object.keys(sets).sort()[0] || day, last = new Map(); if (day < start) return build(day, last, 0);
      let out; for (let t = Date.parse(start), i = 1; ; t += 864e5, i++) { const d = new Date(t).toISOString().slice(0, 10); out = days.get(d); if (!out) { out = sets[d] ? sets[d].map((x) => qById.get(x)).filter(Boolean).slice(0, Rules.ROUNDS) : build(d, last, i); days.set(d, out); } for (const q of out) last.set(q.id, i); if (d >= day) return out; }
    }
    function build(d, last, i) {
      const r = rng('set-' + d), got = lanes.map((src, k) => { const need = k === i % lanes.length ? Math.ceil(Rules.ROUNDS / 2) : Math.floor(Rules.ROUNDS / 2), l = shuffle([...src], r).sort((a, b) => (last.get(a.id) || 0) - (last.get(b.id) || 0)), c = {}, out = [];
        for (let rest = Math.ceil(src.length / (Rules.ROUNDS / 2)) - 1; out.length < need && rest >= 0; rest--) for (let cap = 1; cap <= (rest ? 2 : need); cap++) for (const q of l) if (out.length < need && !out.includes(q) && (c[q.f] || 0) < cap && (!last.has(q.id) || i - last.get(q.id) > rest)) { c[q.f] = (c[q.f] || 0) + 1; out.push(q); }
        return shuffle(out, r); });
      const a = got[i % got.length], b = got[(i + 1) % got.length], out = []; for (let j = 0; j < Rules.ROUNDS; j++) { if (a[j]) out.push(a[j]); if (b[j] && b !== a) out.push(b[j]); } return out.slice(0, Rules.ROUNDS);
    }

    // the page that backs an entry, for showing next to a result
    const source = (e) => { if (e.src) { let h = ''; try { h = new URL(e.src).hostname.replace(/^www\./, ''); } catch {} return h ? { t: h, u: e.src } : null; } const k = (e.s || [])[0] || (e.u || e.c ? 'h100' : 0), S = k && db.sources && db.sources[k]; return S ? { t: S.t, u: S.u } : null; };
    return { TIERS, entries, questions, byId, qById, packs, resolve, rarity, tierList, tikOf, browse, learn, pick, fresh, pool, fits, shareToScore, source, stamp: db.stamp };
  }

  const generic = (n) => n.split(' ').every((w) => GENERIC.has(w));
  return { create, TIERS, generic, norm, keysOf, dist, hash, rng };
});
