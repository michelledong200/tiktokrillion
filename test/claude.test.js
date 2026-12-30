const test = require('node:test'), assert = require('node:assert'), http = require('http');
test('the call to Claude turns thinking off, and copes with a model that refuses that', async () => {
  const seen = []; let refuse = true; const api = http.createServer((q, s) => { let b = ''; q.on('data', (d) => (b += d)); q.on('end', () => { const j = JSON.parse(b); seen.push(j); if (refuse && j.thinking) { s.statusCode = 400; return s.end('{"error":"no"}'); } s.end(JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'hi' }] })); }); }); await new Promise((r) => api.listen(3196, r));
  process.env.ANTHROPIC_BASE_URL = 'http://localhost:3196'; process.env.ANTHROPIC_API_KEY = 'x'; const load = () => { delete require.cache[require.resolve('../claude.js')]; return require('../claude.js'); };
  try { refuse = false; assert.equal((await load().quick('a')).text, 'hi'); assert.deepEqual(seen[0].thinking, { type: 'disabled' }); assert.equal(seen[0].tools, undefined); assert.ok(seen[0].max_tokens >= 1500);
    refuse = true; const c = load(); assert.equal((await c.quick('a')).text, 'hi'); assert.equal((await c.ask('b')).text, 'hi'); assert.deepEqual(seen.slice(1).map((x) => !!x.thinking), [true, false, false]); assert.equal(seen.at(-1).tools[0].name, 'web_search'); } finally { api.close(); }
});
