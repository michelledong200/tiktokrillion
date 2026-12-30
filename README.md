# Tiktokrillion

**Play it: [www.tiktokrillion.com](https://www.tiktokrillion.com)**

A multiplayer trivia game about TikTok, memes and brainrot. Any right answer scores, but the fewer people who would say it, the higher your rider climbs through a pixel city. Inspired by Krillion.

| | |
|---|---|
| ![Home screen: a hoverboard rider in a pixel city at night](docs/home.png) | ![A round asking the player to name an aesthetic, with a countdown](docs/question.png) |
| ![A rare answer lights up every window in the city gold](docs/reveal.png) | ![The results screen: a score of 390 out of 700, rated Chronically Online](docs/results.png) |

## What's inside

- **Real-time multiplayer.** Private rooms, random matchmaking and a hot-potato mode over WebSockets, with the server deciding every score.
- **Free-text answer matching.** Handles typos, nicknames, text-speak and "by <artist>", and asks "Did you mean ...?" on a near miss.
- **AI answer checking.** An answer the archive doesn't know goes to Claude: first a quick question about what it already knows, then a web search if it isn't sure. Accepted answers are saved for every player, and ones without a source are never worth more than a mid-tier answer.
- **A 23,000+ entry archive** built by script from open datasets and published lists. Every prompt has at least 400 sourced answers across six rarity tiers.
- **A daily puzzle** that is the same for everyone, changes at 9 PM Pacific and doesn't repeat a prompt within three days.
- **Pixel art drawn in code** on a canvas: no image files in the game itself.
- **48 automated tests** covering matching, scoring, daily sets and live rooms.

**Stack:** Node.js, WebSockets, SQLite, vanilla JavaScript, Canvas, Claude API, Docker, Railway. The server has one runtime dependency (`ws`) and there is no front-end framework or build step.

Made by [Michelle Dong](https://github.com/michelledong200), built with Claude.

## Run it

Needs Node 22.13 or newer.

    npm install
    npm start          # http://localhost:3000
    npm test           # engine, scoring, daily and room tests

To let friends on your Wi-Fi join, open `http://<your computer's IP>:3000` on their phones.

## Put it online

It is one Node process with a SQLite file, so use a host that keeps a server running and gives it a disk (Fly.io, Railway, Render, any VPS). Serverless hosts such as Vercel will not work, because rooms live in memory and use WebSockets. Run a single instance.

    docker build -t tiktokrillion . && docker run -p 3000:3000 -v tikdata:/data tiktokrillion

| Variable | What it does |
|---|---|
| `PORT` | Port, default 3000 |
| `DB_FILE` | Where the SQLite file lives. Put it on the persistent disk |
| `TRUST_PROXY=1` | Set when a proxy sits in front, so rate limits use the real visitor address |
| `DAILY_TZ`, `DAILY_HOUR` | When a new daily set opens: default 21 (9 PM) in `America/Los_Angeles` |
| `STATS_KEY` | Password for the private numbers page at `/stats`. Without it the page does not exist |
| `ANTHROPIC_API_KEY` | Turns on the web check for answers the archive does not know. Without it those answers get "Try again." |
| `VERIFY_DAILY`, `VERIFY_PLAYER` | Web searches per day for everyone (1000) and per player (40) |
| `QUICK_DAILY`, `QUICK_PLAYER` | Quick checks without a web search per day for everyone (20000) and per player (300) |
| `VERIFY_MODEL`, `VERIFY_MS` | Model (default `claude-haiku-5-5`) and how long a player waits (15000 ms) |

Set a spending limit on the API key. Each new answer costs one model call with up to two web searches, and a known answer never costs anything again. Everything players tried that the archive did not know is logged with the verdict: `node scripts/review.js` lists it, most tried first.

## How it fits together

| File | Job |
|---|---|
| `public/engine.js` | Matching, rarity, question choice, answer lookup |
| `public/game.js` | One-player sessions |
| `server.js` | API, rooms, matchmaking, records, SQLite |
| `public/rules.js` | Tier names and points, the Chronically Online Scale, height in the city |
| `public/scale.js` | Draws the Chronically Online tower |
| `public/hot.js` | Low Battery rules |
| `public/scene.js` | The pixel city, riders and districts, all drawn in code |
| `public/app.js` | The interface |
| `data/src/*.txt` | Hand-written archive: `Name;alias;alias\|year\|popularity 1-100\|#tags` |
| `data/lists/*.txt` | Names read from published pages |
| `data/raw/*` | Open datasets |
| `data/src/_pop.txt`, `_notop.txt`, `_artists.txt` | Hand corrections: popularity, answers never used as the hidden one, extra artists |
| `data/sources.json` | Pages and datasets that back the entries |
| `data/src/_pin.json` | One day's questions and hidden answers, kept as they were when the archive changed. Safe to empty after December 29, 2026 |
| `data/src/_genres.txt` | Artists by genre, for prompts such as "Name a country song." |
| `scripts/build-db.js` | Builds `public/db.json` and all questions. Run `npm run build:db` after editing data |
| `scripts/review.js` | Lists what players typed that the archive did not know, and the verdict |

## Modes

| Mode | What it is |
|---|---|
| Daily Climb | Seven prompts, 25 seconds each, same for everyone, one try. Leaving halfway keeps the clock running. After every round the rider climbs to the new height |
| Unlimited | Seven random prompts, as often as you like |
| Packs | Four themed climbs of seven prompts, progress saved |
| Archive | Past Daily Climbs. Day 01 is the `EPOCH` date in `public/rules.js` |
| Race | Same prompt for everyone, answers revealed together. Private room, random match or one device |
| Low Battery | Take turns on one prompt while a phone dies. No repeats, two lives, rare answers earn a life back |
| Friends | A link that puts two players on each other's daily board |

Points are in `TIERS` (`public/rules.js`) and district heights in `DISTRICTS` (`public/scene.js`).

## Checking answers

1. Case, punctuation, accents, spacing, text-speak, number words, other names and "by <artist>" are ignored. A match is accepted at once.
2. A near match asks "Did you mean ...?" Enter means yes. A second no ends in "Try again." If time runs out while it is asking, it counts as yes.
3. Anything else is looked up (`public/verify.js`, `claude.js`). The clock stops, Claude searches the web, and the answer counts only if the reply names the thing, fits the prompt's rules, and points to a page that the search really returned. A description of something already on file maps to that entry.
4. An accepted answer joins the archive for everyone, for good, under its own name and whatever the player typed. Its tier is set once, from Creator down, so it is the same for every player. A refusal is remembered for two weeks, because new things go viral. Failed calls are not remembered.
5. "Try again" is what is left. An answer counts once per game. A player can start three look-ups a round, and keyboard mash never starts one.

In the browser-only build on claude.ai the player's own Claude does the look-up, if they are signed in and agree. Those finds stay in that browser and are always worth Certified Scroller. Sharing finds between players needs this server.

Each entry keeps the years it was viral (`w`) apart from the year a song came out (`v`).

## Rarity

1. Each entry has a popularity from 1 to 100, and `b` says where it came from: chart position, Spotify popularity and playlist counts, list rank, wiki links or an editorial estimate.
2. Within a prompt, answers with a source are ranked by popularity and split into five tiers of at least 50 each. The builder drops any prompt with fewer than 400 (`MIN_ANSWERS`).
3. Real answers with no TikTok source (`s` is empty; `u` marks Hot 100 hits) are accepted, placed by popularity and capped at Creator.
4. The game's seed picks one 1 in a Tiktokrillion from the least known tenth, so it is the same for everyone in a game and changes between games.
5. From 30 players on a question, the real share giving each answer is blended in, with weight `n / (n + 200)`.

## Data notes

- Entries marked with an empty `s` in `db.json` are editorial: written from general knowledge, not checked against a page.
- The song and chart datasets are community re-uploads of a Kaggle set. Check their licenses before commercial use.
- Not affiliated with TikTok or Krillion.

## How prompts are chosen

Every climb is seven prompts (`ROUNDS` in `public/rules.js`). The daily set alternates between TikTok culture and music, and the two take turns having the extra prompt. Each day takes the prompts that have rested longest, so none returns within three days. Days already played are frozen in `db.sets` when the archive is rebuilt. Unlimited games and rooms avoid the prompts of the last two games. `/healthz/rooms` checks that online rooms can be reached.
