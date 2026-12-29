# Tiktokrillion

A rare-answer party game about TikTok, Musical.ly, memes and brainrot. A rider on a hoverboard climbs a pixel city. Any right answer scores, and the fewer people who would say it, the higher you fly. Every game ends on the Chronically Online Scale.

## Run it

Needs Node 22.13 or newer.

    npm install
    npm start          # http://localhost:3000
    npm test           # engine, scoring, daily and room tests

To let friends on your Wi-Fi join, open `http://<your computer's IP>:3000` on their phones.

## Put it online

It is one Node process with a SQLite file, so use a host that keeps a server running and gives it a disk (Fly.io, Railway, Render, any VPS). Serverless hosts such as Vercel will not work, because rooms live in memory and use WebSockets. Run a single instance.

    docker build -t tikrillion . && docker run -p 3000:3000 -v tikdata:/data tikrillion

| Variable | What it does |
|---|---|
| `PORT` | Port, default 3000 |
| `DB_FILE` | Where the SQLite file lives. Put it on the persistent disk |
| `TRUST_PROXY=1` | Set when a proxy sits in front, so rate limits use the real visitor address |
| `DAILY_TZ`, `DAILY_HOUR` | When a new daily set opens: default 21 (9 PM) in `America/Los_Angeles` |

| `ANTHROPIC_API_KEY` | Turns on the web check for answers the archive does not know. Without it those answers get "Try again." |
| `VERIFY_DAILY`, `VERIFY_PLAYER` | Most look-ups a day in total (1500) and per player (40) |
| `VERIFY_MODEL`, `VERIFY_MS` | Model (default `claude-haiku-5-5`) and how long a player waits (12000 ms) |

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
| Daily Climb | Ten prompts, 25 seconds each, same for everyone, one try. Leaving halfway keeps the clock running. After every round the rider climbs to the new height |
| Unlimited | Ten random prompts, as often as you like |
| Packs | Four themed climbs of ten prompts, progress saved |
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

## Before you launch publicly

- Entries marked with an empty `s` in `db.json` are editorial: written from general knowledge, not checked against a page. Spot-check them.
- The song and chart datasets are community re-uploads of a Kaggle set. Check their licenses before commercial use.
- The name plays on both Krillion and TikTok. Get advice on trademarks before you spend money on it.

## How prompts are chosen

The daily set is five prompts about TikTok culture and five about music. Each day takes the prompts that have rested longest, so none returns within three days. Days already played are frozen in `db.sets` when the archive is rebuilt. Unlimited games and rooms avoid the prompts of the last two games. `/healthz/rooms` checks that online rooms can be reached.
