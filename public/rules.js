/* Scoring rules and labels, shared by the server, the engine and the page. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TikRules = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  // points per answer; min is where the tier starts on the 0-100 obscurity score
  const TIERS = [
    { id: 'npc', name: 'NPC', points: 10, min: 0, c: '#b9bfd0', say: 'The first thing everyone says' },
    { id: 'casual', name: 'Casual Scroller', points: 15, min: 34, c: '#6fb1ff', say: 'You have seen a For You Page' },
    { id: 'certified', name: 'Certified Scroller', points: 30, min: 56, c: '#5cf0b8', say: 'You stayed after the trend died' },
    { id: 'creator', name: 'Creator', points: 60, min: 74, c: '#c08bff', say: 'You were there when it started' },
    { id: 'og', name: 'OG', points: 85, min: 87, c: '#ffc53d', say: 'Almost nobody remembers this one' },
    { id: 'tikrillion', name: '1 in a Tiktokrillion', points: 100, min: 101, c: '#ffe36e', say: 'The one hidden answer in each prompt' },
  ];
  const TOP = TIERS[5].points;
  const ROUNDS = 7; // questions in every climb: daily, archive, unlimited, packs and challenges. Also the longest race
  // the Chronically Online Scale: at = lowest whole percent of the maximum score
  const SCALE = [
    { at: 0, name: 'Offline', c: '#7fc26a', say: ['You opened the app once, by accident.', 'Your grandma has a longer watch history.', 'The algorithm has no idea who you are.'] },
    { at: 13, name: 'Casual Scroller', c: '#6fb1ff', say: ['Two videos and then bed. Suspiciously healthy.', 'You hear about trends from the news.', 'You still say "the TikTok".'] },
    { at: 26, name: 'Algorithm Victim', c: '#8f93ff', say: ['You said one more video at 11 PM. It is 3 AM.', 'You did not pick this life. Your For You Page did.', 'You watched a man restore a rug for an hour.'] },
    { at: 43, name: 'Chronically Online', c: '#f07aa8', say: ['You knew that sound from 2019. Who hurt you?', 'Your screen time report stopped asking questions.', 'You explain memes at family dinners.'] },
    { at: 65, name: 'Touch Some Grass', c: '#ffe36e', say: ['Grass is the green stuff outside. Go say hi.', 'You remember things the internet tried to delete.', 'Your phone wants to see other people.'] },
  ];
  function online(score, rounds) {
    const max = rounds * TOP, pct = max ? Math.round((score / max) * 100) : 0; let i = 0; SCALE.forEach((z, k) => { if (pct >= z.at) i = k; });
    return { i, name: SCALE[i].name, pct, max, say: SCALE[i].say[score % SCALE[i].say.length] };
  }
  // height in the city: followers for a score, by share of the maximum, so every mode can reach the top
  const CURVE = [[0, 0], [0.06, 50e3], [0.13, 100e3], [0.22, 250e3], [0.32, 500e3], [0.43, 1e6], [0.6, 3e6], [0.8, 7e6], [1, 10e6]];
  function followers(score, rounds) { const x = Math.min(1, score / (rounds * TOP || 1)); for (let i = 1; i < CURVE.length; i++) if (x <= CURVE[i][0]) { const [a, b] = CURVE[i - 1], [c, d] = CURVE[i]; return Math.round(b + ((x - a) / (c - a)) * (d - b)); } return 10e6; }
  // The Daily Climb: one set of questions for everyone. A new set opens at 9 PM Pacific and stays up until 9 PM the next night.
  // A day is named after the date on which it opens; before the very first 9 PM it is already Day 1.
  const EPOCH = '2026-12-28', RESET = 21, ZONE = 'America/Los_Angeles';
  const shift = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
  function dailyDay(now, zone = ZONE, hour = RESET) { const p = {}; for (const x of new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(now)) p[x.type] = x.value; let d = `${p.year}-${p.month}-${p.day}`; if (+p.hour < hour) d = shift(d, -1); return d < EPOCH ? EPOCH : d; }
  // the moment the next set opens
  function nextReset(now, zone, hour) { const d = dailyDay(now, zone, hour); let a = now, b = now + 50 * 3600e3; while (b - a > 1000) { const m = Math.floor((a + b) / 2); if (dailyDay(m, zone, hour) === d) a = m; else b = m; } return Math.round(b / 6e4) * 6e4; }
  return { EPOCH, RESET, ZONE, shift, dailyDay, nextReset, ROUNDS, TIERS, TOP, SCALE, online, followers };
});
