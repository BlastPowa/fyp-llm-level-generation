// Walks the ten-screen journey against the offline fixture server (python test_server.py --serve-fixture).
// No real model is called. Optional: SHOTS=<folder> saves a capture of each screen.
const {chromium} = require(process.env.PLAYWRIGHT_PACKAGE || 'playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const BASE = 'http://127.0.0.1:8872/';
(async () => {
  const browser = await chromium.launch({channel:'chrome',headless:true});
  const context = await browser.newContext({viewport:{width:1366,height:900}});
  const page = await context.newPage();
  const errors = [], posts = [];
  page.on('pageerror',error => errors.push(error.message));
  page.on('request',request => { if (request.method() === 'POST') posts.push({path:new URL(request.url()).pathname, body:request.postDataJSON()}); });
  const shot = async name => { if (process.env.SHOTS) await page.screenshot({path:path.join(process.env.SHOTS,name + '.png'),fullPage:true}); };
  const screen = () => page.evaluate(() => ui.screen);
  const visible = id => page.locator('#' + id).isVisible();
  const canvases = () => page.evaluate(() => document.querySelectorAll('canvas:not(.mini-map)').length);
  const playerX = () => page.evaluate(() => game.scene.getScene('Gameplay').player.x);
  const generates = () => posts.filter(p => p.path === '/api/generate').length;
  const waitIdle = () => page.waitForFunction(() => !study.busy);
  try {
    await page.goto(BASE);
    await page.waitForFunction(() => study.config && game.scene.getScene('Gameplay')?.player);
    // 01 Startup: practice preview, honestly labelled, frozen.
    assert.equal(await screen(),'startup');
    assert.equal(await canvases(),1);
    assert.match(await page.locator('#screen-startup figcaption').innerText(),/hand-written/);
    const x0 = await playerX();
    await page.keyboard.down('d'); await page.waitForTimeout(250); await page.keyboard.up('d');
    assert.equal(await playerX(),x0,'The startup preview must not be playable');
    await shot('01-startup');
    await page.locator('#start').click();
    // 02 Menu: Continue needs real progress.
    assert.equal(await screen(),'menu');
    assert.equal(await page.locator('#continue').isDisabled(),true);
    assert.match(await page.locator('#continue-note').innerText(),/No saved game yet/);
    await shot('02-menu');
    // 03 Settings: working text size, no fake sound toggle, keys never in browser storage.
    await page.locator('#open-settings').click();
    assert.equal(await screen(),'settings');
    const base = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
    await page.locator('input[name="text-size"][value="larger"]').check();
    assert.ok(await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize)) > base);
    await page.locator('input[name="text-size"][value="normal"]').check();
    assert.match(await page.locator('#screen-settings').innerText(),/Sound\s*Not available/);
    // The only checkbox is blind play, which works; there is no sound toggle.
    assert.deepEqual(await page.locator('#screen-settings input[type="checkbox"]').evaluateAll(boxes => boxes.map(box => box.id)),['blind']);
    await page.locator('#api-key').fill('sk-ant-should-never-be-stored');
    assert.ok(!(await page.evaluate(() => JSON.stringify(localStorage))).includes('sk-ant'));
    await page.locator('#api-key').fill('');
    await shot('03-settings');
    await page.locator('#settings-back').click();
    assert.equal(await screen(),'menu');
    console.log('Startup, menu and settings work; text size changes; no key in browser storage');

    // Empty comparison is usable.
    await page.locator('#open-compare').click();
    await page.waitForFunction(() => !document.getElementById('compare-match').textContent.startsWith('Loading'));
    // Only a fresh fixture server has no runs yet; then the empty state must be usable.
    if (!(await page.evaluate(() => ui.runs.length))) {
      assert.match(await page.locator('#compare-match').innerText(),/No saved runs yet/);
      assert.equal(await page.locator('#compare-select-a').isDisabled(),true);
    }
    await page.locator('#compare-back').click();
    assert.equal(await screen(),'menu');

    // 05 Request: Surprise me fills supported choices only and calls nothing.
    await page.locator('#new-game').click();
    assert.equal(await screen(),'request');
    const before = generates();
    await page.locator('#surprise').click();
    assert.equal(generates(),before);
    assert.ok(Number(await page.locator('#platforms').inputValue()) >= 3);
    assert.ok((await page.locator('#request').inputValue()).length > 0);
    await page.locator('#platforms').selectOption('2');
    await page.locator('#lava-count').selectOption('1');
    await page.locator('#rising').uncheck(); await page.locator('#tricks').uncheck();
    await page.locator('#door').selectOption('normal');
    await page.locator('#request').fill('Create two platforms and a short lava pit');
    await shot('05-request');
    // Back and forth keeps the draft.
    await page.locator('#request-back').click();
    assert.equal(await screen(),'menu');
    assert.equal(await page.locator('#continue').isDisabled(),false);
    await page.locator('#continue').click();
    assert.equal(await screen(),'hub');
    assert.match(await page.locator('#hub-progress').innerText(),/Level 1 \(Easy\): available/);
    await page.locator('#hub-create').click();
    assert.equal(await page.locator('#platforms').inputValue(),'2');
    assert.equal(await page.locator('#request').inputValue(),'Create two platforms and a short lava pit');
    await page.locator('#request-next').click();
    // 06 Model and difficulty: models from /api/status, the other provider clearly unavailable.
    assert.equal(await screen(),'model');
    assert.equal(await page.locator('input[name="model"]:not([disabled])').count(),3);
    assert.equal(await page.locator('input[name="model"][data-unavailable]').isDisabled(),true);
    assert.match(await page.locator('#model-choices').innerText(),/OpenAI GPT models — unavailable/);
    assert.equal(await page.locator('input[name="difficulty"]:checked').inputValue(),'easy');
    assert.match(await page.locator('#model-preview').innerText(),/^Create an easy level with 2 platforms and 1 lava pit\./);
    await page.locator('input[name="model"][value="claude-sonnet-4-6"]').check();
    // The player may ask for more than the target; the page says so rather than hiding it.
    await page.locator('input[name="difficulty"][value="medium"]').check();
    assert.match(await page.locator('#difficulty-note').innerText(),/You picked Medium instead of the target/);
    await page.locator('#model-back').click();
    await page.locator('#request-next').click();
    assert.equal(await page.locator('input[name="model"]:checked').inputValue(),'claude-sonnet-4-6');
    await shot('06-model');
    console.log('Request draft and model choice survive Back; Surprise me calls nothing; GPT shown as unavailable');

    // 07 Preview: duplicate clicks send one request; the level is locked until accepted.
    await page.locator('#generate').dblclick();
    await page.locator('#generate').click({force:true}).catch(() => {});
    await page.waitForFunction(() => !study.busy && ui.previewState === 'review');
    assert.equal(generates(),before+1,'Repeated clicks must send one generation');
    assert.equal(posts.filter(p => p.path === '/api/generate').at(-1).body.model,'claude-sonnet-4-6');
    const first = await page.evaluate(() => study.run);
    assert.equal(first.requested_model,'claude-sonnet-4-6');
    assert.equal(first.difficulty,'medium');
    assert.equal(await page.locator('#play-level').isDisabled(),true);
    assert.equal(await canvases(),1);
    await page.locator('#reject').click();
    await page.locator('#reject-reason').selectOption('too_easy');
    await page.locator('#reject-confirm').click();
    await page.waitForFunction(() => ui.previewState === 'rejected');
    assert.equal(await page.evaluate(() => study.run.id),'baseline','Rejecting restores the previous level');
    await page.locator('#regenerate').click();
    await page.waitForFunction(() => !study.busy && ui.previewState === 'review');
    assert.match(await page.evaluate(() => study.run.prompt),/Feedback on the last attempt: it was rejected as too easy\./);
    await page.locator('#accept').click();
    await page.waitForFunction(() => ui.previewState === 'accepted');
    assert.equal(await page.locator('#preview-state').innerText(),'Ready to play — route not yet tested');
    assert.equal(await page.locator('#play-level').isDisabled(),false);
    const accepted = await page.evaluate(() => study.run);
    await shot('07-preview');
    // Invalid output and API errors: previous level kept, draft kept, recovery offered.
    await page.locator('#edit-request').click();
    await page.locator('#request').fill('Create an invalid level');
    await page.locator('#request-next').click();
    await page.locator('#generate').click();
    await page.waitForFunction(() => !study.busy && ui.previewState === 'invalid');
    assert.equal(await page.evaluate(() => study.run.id),accepted.id);
    assert.equal(await page.locator('#play-level').isDisabled(),true);
    assert.equal(await visible('retry-generation'),true);
    await page.locator('#edit-request').click();
    assert.equal(await page.locator('#request').inputValue(),'Create an invalid level');
    await page.locator('#request').fill('Create an api failure level');
    await page.locator('#request-next').click();
    await page.locator('#generate').click();
    await page.waitForFunction(() => !study.busy && ui.previewState === 'error');
    assert.equal(await page.evaluate(() => study.run.id),accepted.id);
    assert.match(await page.locator('#preview-message').innerText(),/429/);
    await page.locator('#edit-request').click();
    await page.locator('#request').fill('Create two platforms and a short lava pit');
    console.log('One request per click; reject, regenerate, accept; invalid output and API errors keep the old level');

    // 04 Hub: level 1 is ready (accepted) but not done.
    await page.locator('#request-back').click();
    assert.equal(await screen(),'hub');
    assert.match(await page.locator('#hub-progress').innerText(),/Level 1 \(Easy\): ready to play/);
    assert.equal(await page.locator('#hub-map .map-node[data-stage="1"]').isDisabled(),true);
    // 08 Gameplay: needs Start; pause freezes; Settings returns paused; one canvas.
    await page.locator('#hub-play').click();
    assert.equal(await screen(),'play');
    assert.equal(await page.evaluate(() => study.run.id),accepted.id);
    assert.equal(await canvases(),1);
    assert.equal(await visible('pause-overlay'),true);
    const start = await playerX();
    await page.keyboard.down('d'); await page.waitForTimeout(250); await page.keyboard.up('d');
    assert.equal(await playerX(),start,'Nothing moves before Start');
    assert.equal(await page.locator('#hud-time').innerText(),'not started');
    await page.locator('#resume').click();
    await page.keyboard.down('d'); await page.waitForTimeout(300); await page.keyboard.up('d');
    assert.ok(await playerX() > start+10);
    assert.notEqual(await page.locator('#hud-time').innerText(),'not started');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#pause-title').innerText(),'Paused');
    const paused = await playerX();
    await page.keyboard.down('d'); await page.waitForTimeout(250); await page.keyboard.up('d');
    assert.equal(await playerX(),paused,'Pause freezes the player');
    const timePaused = await page.evaluate(() => study.session.seconds);
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => study.session.seconds),timePaused,'Play time stops while paused');
    await page.locator('#play-settings').click();
    assert.equal(await screen(),'settings');
    await page.locator('#settings-back').click();
    assert.equal(await screen(),'play');
    assert.equal(await page.locator('#pause-title').innerText(),'Paused');
    await page.locator('#resume').click();
    // Retry: same layout, same seeded tricks, lava and position reset.
    const seed = await page.evaluate(() => game.scene.getScene('Gameplay').trickSeed);
    await page.locator('#restart').click();
    await page.waitForFunction(() => game.scene.getScene('Gameplay').player?.x === study.config.rules.player.spawn_x);
    assert.equal(await page.evaluate(() => game.scene.getScene('Gameplay').trickSeed),seed);
    assert.deepEqual(await page.evaluate(() => study.run.layout),accepted.layout);
    assert.equal(await page.locator('#hud-restarts').innerText(),'1');
    // A death is counted and restarts the same level.
    await page.evaluate(() => { const s = game.scene.getScene('Gameplay'); s.player.body.reset(650,420); });
    await page.waitForFunction(() => study.session.deaths === 1);
    await page.waitForFunction(() => !game.scene.getScene('Gameplay').ended);
    assert.equal(await page.locator('#hud-deaths').innerText(),'1');
    assert.equal(await canvases(),1);
    await page.locator('#pause').click();
    await shot('08-gameplay');
    // Leaving without the door never completes the level.
    await page.locator('#leave-play').click();
    assert.equal(await screen(),'hub');
    assert.match(await page.locator('#hub-progress').innerText(),/Level 1 \(Easy\): ready to play/);
    assert.equal(posts.filter(p => p.body?.kind === 'play').length,0);
    console.log('Gameplay waits for Start; pause, settings and retry keep the same layout; leaving does not complete');

    // Reaching the door is the only completion signal.
    await page.locator('#hub-play').click();
    await page.locator('#resume').click();
    await page.keyboard.down('d'); await page.waitForTimeout(150); await page.keyboard.up('d');
    await page.evaluate(() => {
      const s = game.scene.getScene('Gameplay');
      s.player.body.reset(s.exit.x,s.exit.y);
    });
    await page.waitForFunction(() => ui.screen === 'results');
    assert.equal(await page.locator('#results-title').innerText(),'Level complete');
    assert.match(await page.locator('#results-play').innerText(),/Door reached\s*Yes/);
    const play = posts.filter(p => p.body?.kind === 'play');
    assert.equal(play.length,1);
    assert.equal(play[0].body.run_id,accepted.id);
    assert.equal(play[0].body.completed,true);
    await page.locator('input[name="rate-difficulty"][value="2"]').check();
    await page.locator('input[name="rate-matched"][value="yes"]').check();
    await page.locator('input[name="rate-fair"][value="yes"]').check();
    await page.locator('#rating-save').click();
    await page.waitForFunction(() => /Rating saved/.test(document.getElementById('rating-status').textContent));
    assert.match(await page.locator('#progression').innerText(),/Level 1: Easy — Done[\s\S]*Level 2: Medium — Next/);
    await shot('09-results');
    console.log('Only the door completes a level; the result is saved and unlocks level 2');

    // Refresh and Continue keep real progress.
    await page.reload();
    await page.waitForFunction(() => study.config && game.scene.getScene('Gameplay')?.player);
    await page.locator('#start').click();
    await page.locator('#continue').click();
    assert.match(await page.locator('#hub-progress').innerText(),/Level 1 \(Easy\): complete[\s\S]*Level 2 \(Medium\): available/);
    assert.equal(await page.locator('#hub-map .map-node[data-stage="0"]').isDisabled(),false);
    await shot('04-hub');
    await page.locator('#hub-create').click();
    assert.equal(await page.locator('#request').inputValue(),'Create two platforms and a short lava pit');
    await page.locator('#request-next').click();
    assert.equal(await page.locator('input[name="difficulty"]:checked').inputValue(),'medium');
    await page.locator('#model-back').click();
    await page.locator('#request-back').click();
    console.log('Refresh and Continue restore progress and the draft; level 2 asks for Medium');

    // 10 Comparison: genuine runs, mismatch labelled, replay makes no API call.
    await page.locator('#hub-compare').click();
    await page.waitForFunction(() => ui.runs.length >= 4);
    await page.locator('#compare-select-a').selectOption(accepted.id);
    await page.locator('#compare-select-b').selectOption(first.id);
    assert.match(await page.locator('#compare-match').innerText(),/Not a controlled comparison: the runs differ in request/);
    assert.match(await page.locator('#compare-a').innerText(),/Door reached\s*Reached 1 time/);
    assert.match(await page.locator('#compare-a').innerText(),/Follows request\s*Not measured automatically/);
    assert.match(await page.locator('#compare-b').innerText(),/Your review\s*rejected \(too easy\)/);
    await shot('10-compare');
    const invalid = await page.evaluate(() => ui.runs.find(r => r.status === 'invalid_output').id);
    await page.locator('#compare-select-b').selectOption(invalid);
    assert.equal(await page.locator('#compare-b button').isDisabled(),true);
    assert.match(await page.locator('#compare-b').innerText(),/rejected by the checks/);
    const count = posts.length;
    await page.locator('#compare-a button').click();
    await page.waitForFunction(() => ui.screen === 'play');
    assert.equal(posts.length,count,'Replay must not POST anything');
    assert.match(await page.locator('#play-source').innerText(),/no API call/);
    assert.equal(await page.locator('#leave-play').innerText(),'Back to comparison');
    await page.locator('#leave-play').click();
    assert.equal(await screen(),'compare');
    console.log('Comparison shows real runs, labels mismatches, and replays without any request');

    // Narrow layout: every screen fits without sideways scrolling.
    await page.setViewportSize({width:390,height:900});
    for (const name of ['startup','menu','settings','hub','request','model','preview','play','results','compare']) {
      await page.evaluate(n => go(n),name);
      await page.waitForTimeout(80);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),'Narrow layout overflows on ' + name);
    }
    assert.equal(await canvases(),1);
    assert.deepEqual(errors,[]);
    console.log('All ten screens fit a 390 px screen; one canvas throughout; no page errors. Offline fixture only.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
