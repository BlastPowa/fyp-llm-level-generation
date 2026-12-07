# Reach the Door

Final year project prototype for **Large Language Models for Playable Level Generation and Difficulty Progression** (Paul Adelabu, TU Dublin).

Reach the Door is a small 2D browser platformer used to test how well AI models design playable levels. The player asks for a level, a model designs it, the game checks it, and the player reviews, plays and rates it. The game stays the same for every model; only the level layout comes from the model.

**Research question:** how reliably can AI models generate platformer levels with increasing difficulty?

## How it works

1. **Request:** the player picks platforms, lava, door height, rising lava, moving or reacting platforms, a difficulty and a model.
2. **Ask the model:** a local Python server sends the request, the fixed game rules and the level format to the model.
3. **Check:** the reply is checked for format, sizes and positions. A broken reply is rejected, never repaired.
4. **Review:** Phaser builds the level and the player accepts or rejects it with a reason.
5. **Play and rate:** deaths, restarts and time are counted; the player rates difficulty, match to the request and fairness.

Every reply, including failures, is saved with its request, timing and token use.

## Three data sets

Following the supervisor's plan, models are compared in three sets: **Gemini first as the baseline, then GPT, then Claude**, all with the same request, rules and checks. On the Compare screen, **Run Gemini, then GPT, then Claude** sends one request to Gemini 3.5 Flash-Lite, GPT-5.4 mini and Claude Haiku 4.5 in turn and shows the result, reply time and tokens for each.

## Running it

Requirements: Windows, Python 3 and a browser.

1. Open `Start-Game.cmd`.
2. In **Settings**, save an API key for Claude, OpenAI or Gemini. Keys are encrypted for the Windows account, stored outside this folder and never sent to the page.
3. Click **Start**, then **New game**, fill in the request and generate a level.

Saved levels can be replayed from the level map or the Compare screen without calling a model.

## Testing

```
python test_server.py -v            # 27 backend tests, fixture replies only
python test_server.py --serve-fixture
node check-screens.cjs              # browser checks (Playwright), no real API calls
```

Other browser checks: `check-prototype`, `check-rising-lava`, `check-moving-platforms`, `check-reacting-platforms`.

## Files

| File | Purpose |
|---|---|
| `index.html`, `style.css`, `screens.js` | The ten screens |
| `game.js` | Phaser game scene, requests, review, rating and replay |
| `server.py` | Local server: model calls, checks and saved records |
| `level_testing.py` | Game rules, level format and validator |
| `providers.py` | Claude, OpenAI and Gemini adapters |
| `key_store.py` | Encrypted API key storage |
| `test_server.py`, `check-*.cjs` | Backend tests and browser checks |

The prototype was built before it was put in git, so the earlier work was added one part at a time on 30 November 2026; later commits follow the order of the work. Phaser 3.90.0 is included in `vendor/` under its MIT licence.
