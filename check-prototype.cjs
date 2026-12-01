// Session log, quick note, lava deaths, typing safety and saved-level replay, against the offline fixture.
// The last step only loads the live page on 8871 (GET requests) and makes no API call.
const {chromium} = require(process.env.PLAYWRIGHT_PACKAGE || 'playwright');
const assert = require('node:assert/strict');
const {openGame,newRequest,generateAndPlay} = require('./check-helpers.cjs');
(async () => {
  const browser = await chromium.launch({channel:'chrome',headless:true});
  const context = await browser.newContext({viewport:{width:1440,height:1050},permissions:['clipboard-read','clipboard-write']});
  const page = await context.newPage();
  const errors = [], posts = [];
  page.on('pageerror',error => errors.push(error.message));
  page.on('request',request => { if (request.method() === 'POST') posts.push(new URL(request.url()).pathname); });
  const latest = () => page.evaluate(() => [...document.querySelector('#results tbody tr').cells].map(cell => cell.textContent));
  try {
    await openGame(page,'http://127.0.0.1:8872/');
    await newRequest(page);
    // Typing letters used by the game into the request box never moves the player.
    const frozen = await page.evaluate(() => game.scene.getScene('Gameplay').player.x);
    await page.locator('#request').pressSequentially('d a w d');
    assert.equal(await page.evaluate(() => game.scene.getScene('Gameplay').player.x),frozen);
    await page.locator('#request').fill('Create two platforms and a short lava pit');
    await page.locator('#platforms').selectOption('2');
    await page.locator('#lava-count').selectOption('1');
    await generateAndPlay(page);
    const original = await page.evaluate(() => study.run);
    const row = await latest();
    assert.equal(row[2],'Passed checks'); assert.equal(row[4],'2 platforms, 1 lava pit');
    assert.equal(row[5],'Accepted'); assert.equal(row[7],'Not yet');
    assert.match(row[3],/100 in \/ 200 out tokens/);
    console.log('Session log records the generation, the review and the token use');

    // Lava restarts the same level and is counted in the log and on screen.
    await page.evaluate(() => { const s = game.scene.getScene('Gameplay'); s.player.body.reset(650,420); s.player.setVelocity(0,0); });
    await page.waitForFunction(() => game.scene.getScene('Gameplay').ended);
    await page.waitForFunction(() => !game.scene.getScene('Gameplay').ended && game.scene.getScene('Gameplay').player.x === 70);
    assert.deepEqual(await page.evaluate(() => study.run.layout),original.layout);
    assert.equal((await latest())[6],'1');
    assert.equal(await page.locator('#hud-deaths').innerText(),'1');
    console.log('Lava restarts the same level; the death is counted');

    // End the level without the door: not finished, and the quick note still works.
    await page.locator('#pause').click();
    await page.locator('#end-level').click();
    assert.equal(await page.locator('#results-title').innerText(),'Level not finished');
    assert.match(await page.locator('#results-play').innerText(),/Door reached\s*No/);
    assert.ok(!posts.includes('/api/sessions'));
    await page.locator('#screen-results summary').click();
    await page.locator('#issue').fill('The second platform needs a jump.');
    await page.locator('#copy-note').click();
    const note = await page.evaluate(() => navigator.clipboard.readText());
    assert.match(note,/Request:\r?\nCreate a medium level with 2 platforms/);
    assert.match(note,/Issue noted:\r?\nThe second platform needs a jump\./);
    console.log('Unfinished levels are shown as not finished; the quick note copies request, result and Issue noted');

    // Saved levels replay from the hub with no API call and are labelled as replays.
    await page.locator('#results-hub').click();
    await page.waitForFunction(() => !document.getElementById('replay-box').hidden);
    const before = posts.length;
    await page.locator('#replay').selectOption(original.id);
    await page.locator('#replay-load').click();
    await page.waitForFunction(id => ui.screen === 'play' && study.run.id === id,original.id);
    assert.equal(posts.length,before,'Replay must not POST anything');
    assert.match((await latest())[2],/^Saved reply from .*\(no API call\)$/);
    assert.match(await page.locator('#play-source').innerText(),/Saved level: no API call/);
    console.log('Saved level replays from the hub with no API call');

    assert.deepEqual(errors,[]);
    await page.goto('http://127.0.0.1:8871/');
    await page.waitForFunction(() => typeof study !== 'undefined' && study.config && game.scene.getScene('Gameplay')?.player);
    await page.screenshot({path:'prototype-preview.png',fullPage:true});
    assert.deepEqual(errors,[]);
    console.log('Live page loads; preview captured. No live API calls made.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
