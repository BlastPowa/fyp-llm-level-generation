# Reach the Door

Final year project prototype for **Large Language Models for Playable Level Generation and Difficulty Progression**.

## Summary

Reach the Door is a small 2D browser platformer used to test how well AI language models design playable levels. The player fills in a short request form, for example a hard level with rising lava and a high door. A local server sends that request, together with the fixed game rules, to a model. The model replies with a level layout in JSON. The layout is checked, and if it passes, the game builds it. The player then reviews the level, accepts or rejects it, plays it and rates it.

The model never works alone. A person decides what is asked for, decides whether each returned level is good enough to play, and judges how hard and how fair it was.

The game stays the same for every model. Only the level layout comes from the model. This makes it possible to compare models on the same requests, objects and movement rules.

## Research question

How reliably can AI models generate platformer levels with increasing difficulty?

A model can include every object that was asked for and still place the door out of reach. A level can load without errors and still be far easier than requested. A valid reply is therefore not the same as a good, playable level, and each of these has to be tested on its own.

## Aim and objectives

**Aim:** compare how well different AI models generate playable levels that follow a request and get harder when asked, inside one 2D browser platformer with fixed objects and movement rules.

**Objectives:**

1. Build a browser game that loads levels from one shared format.
2. Connect several model APIs through one server.
3. Check every reply for format, objects and positions.
4. Test whether each level can be completed.
5. Compare easy, medium and hard requests.
6. Record errors, time and cost per usable level.

## Background

The project builds on recent work on language models for level generation:

- **MarioGPT** (Sudhakaran et al., 2023): 88.4% of levels could be completed, but enemies matched the prompt only 68% of the time. Completion and following the request need separate checks.
- **Sokoban levels** (Todd et al., 2023): simple layout features were easy to control, but solution length, which is closer to difficulty, was much harder.
- **Metavoidal** (Nasir and Togelius, 2023): 37% of rooms were usable, but only after human repairs and retraining. This project rejects broken layouts instead of repairing them.
- **Word2World** (Nasir et al., 2024): compared GPT-4 Turbo and Claude 3 Opus directly on playable worlds.
- **Function calling** (Gallotta et al., 2024): structured output stopped broken replies, but design requests could still be missed.
- **PCG Benchmark** (Khalifa et al., 2025): measures quality, variety and control separately.

**Gap:** no study compares current API models on difficulty in a trap-based platformer.

## Gameplay

The player runs and jumps from the left of the screen to a door on the right. Touching lava restarts the level. Restarting always reloads the same layout, so a level can be learned and retried.

Controls: A / D or arrow keys to move, Space / W / Up to jump, R to restart.

A level can contain:

- **Platforms:** up to 8 solid platforms.
- **Lava pits:** up to 4 short pits on the ground.
- **Rising lava:** the whole floor is lava, and it starts rising the moment the player first moves. The player has to climb the platforms to the door before the lava catches up. The model chooses the speed (2 to 12 pixels per second) and how high it rises (80 to 240 pixels).
- **A raised door:** the door can sit high up on a ledge, so the level becomes a climb.
- **Trick platforms:** one or two platforms move aside just before the player lands on them. They move the same way on every retry of a level, so the player can learn them.

The game opens on a hand-written practice level: a staircase of five platforms up to a raised door, with rising lava. It is labelled as practice and is not an AI output.

## Screens

The game is a short journey across ten screens, all around one Phaser canvas:

1. **Start:** the hand-written practice level as a preview, labelled as not made by AI.
2. **Menu:** New game, Continue (only when there is saved progress), Settings and Compare models.
3. **Settings:** the encrypted API key, the controls, a working text size option and **Blind play** for the study. There is no sound yet, so the page says so rather than showing a switch.
4. **Level hub:** three levels with requested targets Easy, Medium and Hard. A level only unlocks when the door of the one before it is reached. Finished levels, the practice level and saved levels can be played again with no API call.
5. **Level request:** one of the four fixed study requests or the player's own request, Surprise me (fills the form from the supported features, no API call) and a preview of the exact text that will be sent.
6. **Model and difficulty:** the models offered by the running server. Models from the other provider are shown as unavailable. With blind play on, the model is picked at random instead.
7. **Preview:** generating, passed checks, rejected by the checks or no reply. The player accepts or rejects the level. Play is only possible after accepting, and the page says the route has not been tested.
8. **Gameplay:** Start or Resume is needed before anything moves. Pause (Esc or P) offers Resume, Retry, End level, Settings and Return to hub. Deaths, restarts and play time from the first move are counted, with pauses left out.
9. **Results:** what happened in play, the level and model, an optional rating, the progress strip and Create next level. The session log and the quick note with **Issue noted** are kept here.
10. **Compare:** any two saved runs side by side with their request, difficulty, rules, result, reply time, tokens and any real play or rating data. Runs that differ in request, difficulty or rules are labelled as not a controlled comparison. Nothing is scored automatically. **Download all runs (CSV)** saves every run with its play data and rating for analysis.

Progress, the request draft and the text size are kept in the browser on this computer. The API key never is.

## How a level is made

1. **Request (player):** the player picks a model and a difficulty, then fills in the form: number of platforms and lava pits (or let the model choose), door height, rising lava, trick platforms and optional extra notes. A preview under the form shows the exact request text that will be sent. Ticking rising lava forces a high door, so the lava cannot cover it.
2. **Ask model:** the server sends the request, the game rules and the level format to the model.
3. **Check:** the reply is checked for format, sizes and positions. Anything broken or out of bounds is rejected and never quietly fixed. The current level stays playable.
4. **Build:** Phaser draws the platforms, lava and door, but the level cannot be played yet.
5. **Review (player):** the page shows what was asked for next to what came back. The player accepts the level, or rejects it with a reason (door unreachable, too easy, too hard, something missing, or other) and an optional comment. A rejected level is removed and the previous level comes back. The player can then generate again with their reason added to the request.
6. **Play (player):** the player tries to reach the door. Lava deaths, restarts and play time are counted. Reaching the door is saved with the run and unlocks the next level.
7. **Rate (player):** after reaching the door, or at any time with **Rate this level**, the player answers three questions: how hard it was (1 to 5), whether it matched the request (yes, partly or no) and whether it was fair (yes or no).

Reviews and ratings are saved in the same record as the model's reply. Saving them never calls the model.

A results table under the game records each attempt: time, model, result of the checks, reply time and tokens, what the level contains, the player's review, lava deaths, whether the door was reached, and the player's rating.

## Study plan

The player is part of the measurement, not only someone using the game. A model's reply can show that a level loads; only playing it shows whether it is as hard as asked.

- **What is controlled:** four fixed study requests, from easy to hard, worded the same for every model. One of them is the original rising-lava idea. Picking a study request locks the form so the wording cannot drift.
- **Repeats:** each study request is sent to each model several times, keeping every reply, including failures.
- **What the model is judged on:** valid replies, requested features present, reply time and cost per usable level.
- **What the player measures:** accept or reject with a reason, door reached, deaths, restarts, play time, and the rating (difficulty 1 to 5, matched the request, fair).
- **Blind play:** the model is picked at random and its name stays hidden until the rating is saved, so knowing the model cannot sway the rating.
- **Analysis:** the CSV download gives one row per run. The main question is whether deaths, play time and rated difficulty rise from easy to hard requests for each model, and whether the levels stay possible to finish.
- **Who plays:** the developer first, as a pilot and for the benchmark, then a small group of players with blind play on.

## Results so far

These are single examples, not averages, and they say nothing yet about difficulty.

**18 November, first rising-lava request.** The first live request was the original idea for the game: floor lava that rises, with a staircase of platforms up to a higher door. Three OpenAI calls failed with API errors (HTTP 429). A Claude Haiku reply was rejected because the game rules at the time only allowed low platforms. After the rules were changed to allow higher platforms and rising lava, Claude Sonnet 4.6 returned a valid five-platform climb in 3.9 seconds (1,866 input and 140 output tokens). The same day, Haiku and Sonnet each returned a valid easy level with four platforms and one lava pit.

**25 November, current result.** Claude Haiku 4.5 was asked for an easy level with four static platforms and one short lava pit. It passed every check on the first reply in 3.8 seconds (2,034 input and 137 output tokens), and the level was completed with the keyboard.

**Lesson so far:** the game rules decide what a model can return. The rising-lava request only worked once the rules allowed it.

## Next steps

- Run the same prompt set across the chosen models, several times each.
- Play-test every level for completion and requested difficulty.
- Repeat the rising-lava request on every model.
- Run a small blind player test with the study requests.

## Running the prototype

Requirements: Windows, Python 3 and a browser. No packages need installing for the game itself.

1. Open `Start-Game.cmd`. It starts the local server and opens the game.
2. Open **Setup** on the page, enter a Claude API key and save. The key is encrypted for the current Windows account and stored outside the project folder. It is never sent to the page. No key is included in this repository.
3. Click **Start**, then **New game**. Fill in the request, pick a model (Claude Haiku 4.5, Sonnet 4.6 or Opus 4.6) and click **Generate level**. Each generation is a paid API call. Accept or reject the level, play it, then rate it.
4. Saved levels can be played from the hub or the comparison screen with no API call. They are checked again with today's rules and are never repaired.

An OpenAI adapter is kept for the model comparison: `python server.py --provider openai`.

The server saves one JSON record per generation in `../level-generation-runs/generations`, outside this repository.

## Testing

Backend tests (21), using fixture replies and temporary folders:

```
python test_server.py -v
```

Browser checks use Playwright against an offline fixture server, so they never call a real model:

```
python test_server.py --serve-fixture
node check-screens.cjs
node check-study.cjs
node check-prototype.cjs
node check-rising-lava.cjs
node check-trick-platforms.cjs
```

`check-screens` walks all ten screens: navigation and Back, the kept draft, Surprise me, unavailable models, one request per click, accept and reject, invalid replies and API errors, Start and pause, retry with the same layout, completion only at the door, refresh and Continue, the comparison and replay without any request, and a 390 px wide screen. `check-study` covers the study requests locking the form, blind play hiding the model until the rating is saved, and the CSV download. `check-prototype` covers the session log, lava deaths, typing safety, the quick note and saved-level replay. `check-rising-lava` covers the rise, death and reset, and a full keyboard climb to the door. `check-trick-platforms` checks that platforms move before landing, stay in bounds and repeat the same way on every retry.

`node check-live-levels.cjs` replays the saved real replies through the page with the real server running. It makes no API calls and blocks the completed-play record, so the saved runs are not changed. The result is written to `live-verification-YYYY-MM-DD.json`.

## Files

| File | Purpose |
|---|---|
| `index.html`, `style.css` | The ten screens and their layout |
| `screens.js` | Screen navigation, saved progress, hub, results and comparison |
| `game.js` | Phaser game scene, requests, checks, review, rating and saved-level replay |
| `server.py` | Local server: model calls, checks, saved records, reviews, ratings and completed plays |
| `level_testing.py` | Game rules, level format and layout validator |
| `providers.py` | Claude and OpenAI request adapters |
| `key_store.py` | Encrypted API key storage (Windows DPAPI) |
| `test_server.py` | Backend tests and the offline fixture server |
| `check-*.cjs` | Browser checks (`check-helpers.cjs` holds shared steps) |
| `start_game.py`, `Start-Game.cmd` | Launcher |

## History

The prototype was built in October and November 2026 before it was put in git, so it was added to this repository one part at a time on 30 November 2026. Later commits are the changes made after that, in order.

## References

- Gallotta, R., Liapis, A. and Yannakakis, G.N. (2024) Consistent game content creation via function calling for large language models. IEEE CoG. https://doi.org/10.1109/CoG60054.2024.10645599
- Khalifa, A. et al. (2025) The procedural content generation benchmark. FDG 2025. https://doi.org/10.1145/3723498.3723794
- Nasir, M.U. and Togelius, J. (2023) Practical PCG through large language models. IEEE CoG. https://doi.org/10.1109/CoG57401.2023.10333197
- Nasir, M.U., James, S. and Togelius, J. (2024) Word2World: Generating stories and worlds through large language models. arXiv:2405.06686.
- Sudhakaran, S. et al. (2023) MarioGPT: Open-ended text2level generation through large language models. NeurIPS 36, pp. 54213–54227.
- Todd, G. et al. (2023) Level generation through large language models. https://doi.org/10.1145/3582437.3587211

Phaser 3.90.0 is included in `vendor/` with its MIT licence header.
