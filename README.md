# Reach the door

Prototype for the final year project *Large Language Models for Playable Level Generation and Difficulty Progression*. A written level request goes to a language model through a local Python server, the returned JSON layout is checked, and Phaser builds a level that can be played.

## Use it

Open Start-Game.cmd. In the page, open Setup, enter your Claude Console API key and save. The key and selected model are encrypted with Windows DPAPI for the current Windows account, outside the project folder, and load again after a server restart. A page reload also keeps the connection. Setup includes Forget saved key. The default model is claude-haiku-4-5-20251001. The key must belong to the Console organisation holding your API credit.

Eligible Claude Max subscribers can claim monthly API credit in Claude Settings > Billing > API credits by linking a Console organisation. Check the offer and credited balance in your own account. No API key is included in this project. The native Anthropic Messages API is called from the local Python server.

Choose Haiku 4.5, Sonnet 4.6 or Opus 4.6 from the Model dropdown, type a level request and click Generate with Claude. Changing the model saves the selection and keeps the key. Each generation also submits its chosen model explicitly, so it cannot silently use an older setup selection. Actual availability depends on the Console account.

Difficulty sits beside Model. If the typed request names exactly one of easy, medium or hard, the Difficulty list follows it, so the request and the difficulty sent to the model agree. Setup contains the API key.

Five stages under Generate match the Design slide: 1. Request (getRequest), 2. Ask model (callAPI), 3. Check (checkLevel), 4. Build (buildLevel), 5. Play (playLevel). They light up in turn during a generation. A failed call stops at stage 2 and a rejected layout stops at stage 3 in red with the reason; the current level stays. The page paces stages 3 to 5 by under half a second so they can be followed; the time shown at stage 2 is the server's recorded latency.

Replay a saved level (no API call) lists saved valid replies made under the current game rules. Loading one re-runs today's checks on the saved layout without repairing it, marks stage 2 as a replay, and labels the level and the quick note as a replay with its original date. Use it as the demo fallback if a live call fails or is slow. A valid response replaces the practice level. Click the game to play. Use A/D or arrows to move, Space/W/Up to jump and R or Restart level to retry the same layout.

The supported objects are static platforms, short lava pits and full-width rising floor lava. Ask for rising lava and a higher door in the prompt. The model chooses enabled, speed (2–12 px/s), delay (3–15 seconds) and maximum rise (80–240 px). It also chooses the door's vertical position; its x stays at 880.

Rising mode adds a safe starting ledge and a supporting exit ledge. Lava covers the full floor immediately, waits for the first movement and chosen countdown, then rises. It kills when the player's collision body touches its actual surface. Editing, leaving the window and generating pause gameplay. Restart and death reset the same layout, lava height and countdown. The validator requires the exit ledge to stay above the final lava surface. Format and position checks still do not prove that every generated level can be completed.

The initial rising-lava practice level is hand-written and labelled as practice. It demonstrates the mechanics without claiming it is an AI output.

Ask for trick platforms, dodging platforms or rage-bait to set trick_platforms=true. Each retry secretly selects one or two generated platforms. When a jumping player is about to land, those platforms dodge to a random nearby position, at a random short delay and speed. Start and exit ledges never dodge. Occupied platforms stay still. Each selected platform dodges once per retry; selection and destinations reroll on restart. The collision body moves with the visible platform. Editing pauses the tweens. These reactions do not make API calls.

Platform bounds are described beside each generated coordinate, with centre-position formulas and vertical examples. Platforms can now extend up to y=110 to support a climb. The validator still rejects invalid layouts without clamping, silently repairing or replacing them. Rejected layouts, flood settings, door height and the selected model appear in Quick note.

Rising lava was introduced in level-generation-v2-rising-lava. Trick platforms use level-generation-v3-trick-platforms with another rules hash. Earlier records are preserved under their original rules. Random dodges vary per retry, so earlier fixed-layout completion comparisons should not be treated as equivalent to trick-platform attempts.

Quick note shows the request and a description of the returned layout. Write any issue you saw, then use Copy note to paste it into your project document. Notes are only held in the open page; copy them before reloading. The page has no participant forms, timers or export controls.

## When Generate fails

The current level stays playable and an error appears next to Generate. The page does not substitute a hand-written level and claim it was generated.

Provider errors include the HTTP status and a redacted provider message where available. Check Claude Console credit, key permissions and limits as directed by the message. Repeated clicks will not resolve exhausted credit. Invalid or incomplete model output leaves the current level unchanged.

The OpenAI adapter remains available for a later model comparison using python server.py --provider openai. Each provider reads only its own key environment variable; switching providers does not transfer a key to another company. No provider selector or extra test panels have been added to the interface.

The server keeps one JSON record per generation in ../level-generation-runs/generations, outside the game folder, so records are not part of this repository. The page does not create player records.

## Verification

Run the offline fixture server with python test_server.py --serve-fixture on port 8872, then node check-prototype.cjs with Playwright available. The browser check uses native Claude-shaped fixture replies, never real provider calls. It checks generation, quick notes, clipboard copying, invalid output, HTTP 429 recovery, keyboard focus, lava restarting the same layout, narrow screens and live-page loading. The live page screenshot is prototype-preview.png.

The Python backend tests (17) run with python test_server.py -v.

Run node check-rising-lava.cjs against the offline fixture server for countdown, rise, pause, surface collisions, death/reset, height cap, raised-exit clearance and a full keyboard climbing route. It makes no real provider calls.

Run node check-trick-platforms.cjs against the fixture for occupied-platform protection, pre-landing movement, collision alignment, bounds and randomness across retries. Python tests also verify encrypted save, restoration by a new server instance, and forgetting a key. Credential tests use temporary folders and fake keys.

The Haiku and Sonnet live responses checked on 18 November each produced four platforms and one short lava pit, under older game rules; that result is kept in live-verification.json. On 25 November one Haiku 4.5 reply (run 30414f50) passed the current rules. Run node check-live-levels.cjs with the real server on port 8871 to replay every saved valid reply made under the current rules through the page's replay control, with no POST requests. Results go to live-verification-YYYY-MM-DD.json so earlier records are kept. This checks saved examples, not all possible prompts. Opus has not been tested with a live call.

## History

The prototype was built from October to November 2026 without version control. It was added to this repository on 30 November 2026 in small commits, one per part. Later commits are the changes made after that, in the order they were made. On 30 November the five-stage display, saved-level replay and difficulty selector were added, and session-saving, export, summary-statistics and cost-estimate code that the page never used was removed.

## Sources

- [Phaser tutorial](https://docs.phaser.io/phaser/getting-started/making-your-first-phaser-game)
- [OpenAI Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create)
- [Structured outputs](https://developers.openai.com/api/docs/guides/structured-outputs)
- [OpenAI error codes](https://developers.openai.com/api/docs/guides/error-codes)
- [Claude Messages API](https://platform.claude.com/docs/en/api/messages/create)
- [Claude structured outputs](https://platform.claude.com/docs/en/build-with-claude/structured-outputs)
- [Claude API credits benefit](https://support.claude.com/en/articles/17154008-monthly-api-credits-for-max-ultra-and-team-plans)

Phaser 3.90.0 is vendored with its MIT licence header.
