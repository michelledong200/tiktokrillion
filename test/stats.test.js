const test = require('node:test'), assert = require('node:assert'), Stats = require('../stats.js');
test('stats: counts people, players, returners and Pacific days', () => {
  const T = { players: [{ id: 'a', games: 2, created: '2026-12-29T06:30:00Z' }, { id: 'b', games: 0, created: '2026-12-29T20:00:00Z' }, { id: 'c', games: 1, created: '2026-11-01T20:00:00Z' }], answers: [{ p: 'a', at: '2026-12-29T06:31:00Z' }, { p: 'a', at: '2026-12-29T20:00:00Z' }] };
  const n = Stats.numbers((q) => (/players/.test(q) ? T.players : T.answers), 'America/Los_Angeles', Date.parse('2026-12-29T21:00:00Z'));
  assert.deepEqual([n.opened, n.played, n.back, n.games], [3, 2, 1, 3]); assert.equal(n.days.length, 14);
  assert.deepEqual(n.days.slice(0, 2), [{ day: '2026-12-29', opened: 1, played: 1 }, { day: '2026-12-28', opened: 1, played: 1 }]);
});
test('stats: only the right password opens the page', () => {
  const b = (s) => 'Basic ' + Buffer.from(s).toString('base64');
  assert.equal(Stats.allowed(b('me:p:w'), 'p:w'), true); for (const x of [undefined, '', 'Basic', b('me:no'), b('p:w'), 'Bearer p:w']) assert.equal(Stats.allowed(x, 'p:w'), false);
});
