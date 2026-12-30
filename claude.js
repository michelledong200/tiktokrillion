// The calls this game makes to Claude: is this answer real, and does it fit? First from what Claude knows, then, if it is not sure, with Anthropic's web search tool.
const KEY = process.env.ANTHROPIC_API_KEY || '', BASE = (process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com').replace(/\/$/, ''), MODEL = process.env.VERIFY_MODEL || 'claude-haiku-5-5';
let rest = 0; // after a rate limit or an outage, wait before calling again
async function ask(prompt, signal, web = true) {
  if (Date.now() < rest) throw new Error('resting'); const messages = [{ role: 'user', content: prompt }], urls = []; let text = '';
  for (let i = 0; i < 2; i++) {
    const r = await fetch(BASE + '/v1/messages', { method: 'POST', signal, headers: { 'content-type': 'application/json', 'x-api-key': KEY, 'anthropic-version': '2023-06-01' }, body: JSON.stringify({ model: MODEL, max_tokens: web ? 1200 : 300, messages, ...(web ? { tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 2 }] } : {}) }) });
    if (!r.ok) { rest = Date.now() + (r.status === 401 || r.status === 403 ? 600e3 : 20e3); const m = (await r.text()).slice(0, 300); console.error('Claude check failed:', r.status, m); throw new Error('HTTP ' + r.status); }
    const j = await r.json(); for (const b of j.content || []) { if (b.type === 'text') text += b.text; if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) for (const x of b.content) if (x.url) urls.push(x.url); }
    if (j.stop_reason !== 'pause_turn') break; messages.push({ role: 'assistant', content: j.content });
  }
  return { text, urls };
}
module.exports = { ready: !!KEY, ask, quick: (prompt, signal) => ask(prompt, signal, false) };
