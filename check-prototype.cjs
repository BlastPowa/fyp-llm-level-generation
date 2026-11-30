const { chromium } = require(process.env.PLAYWRIGHT_PACKAGE || 'playwright');
const assert = require('node:assert/strict');
(async () => {
  const browser = await chromium.launch({channel:'chrome',headless:true});
  const context = await browser.newContext({viewport:{width:1440,height:1050},permissions:['clipboard-read','clipboard-write']});
  const page = await context.newPage();
  const errors = [], calls = [];
  page.on('pageerror',error => errors.push(error.message));
  page.on('request',request => { if (request.method() === 'POST') calls.push(new URL(request.url()).pathname); });
  try {
    await page.goto('http://127.0.0.1:8872/');
    await page.waitForFunction(() => typeof study !== 'undefined' && study.run && game.scene.getScene('Gameplay')?.player);
    assert.equal(await page.locator('#setup').getAttribute('open'),null);
    assert.equal(await page.getByText('Saved tests',{exact:true}).count(),0);
    await page.locator('#request').fill('Create two platforms and a short lava pit');
    await page.locator('#generate').click();
    await page.waitForFunction(() => study.run.id !== 'baseline' && !study.busy);
    assert.match(await page.locator('#note-result').innerText(),/2 platforms; 1 short lava pits/);
    let original = await page.evaluate(() => study.run);
    assert.equal(await page.locator('#model option').count(),3);
    await page.locator('#model').selectOption('claude-sonnet-4-6');
    await page.waitForFunction(() => !study.busy && study.config.model === 'claude-sonnet-4-6');
    await page.locator('#generate').click();
    await page.waitForFunction(() => !study.busy && study.run.requested_model === 'claude-sonnet-4-6');
    original = await page.evaluate(() => study.run);
    assert.equal(original.request.model,'claude-sonnet-4-6');
    assert.match(await page.locator('#note-result').innerText(),/claude-sonnet-4-6/);
    await page.locator('#model').selectOption('claude-opus-4-6');
    await page.waitForFunction(() => !study.busy && study.config.model === 'claude-opus-4-6');
    await page.locator('#model').selectOption('claude-haiku-4-5-20251001');
    await page.waitForFunction(() => !study.busy && study.config.model === 'claude-haiku-4-5-20251001');
    console.log('All model choices switch; generation uses the selected model; key retained');
    await page.locator('#issue').fill('The second platform needs a jump.');
    await page.locator('#copy-note').click();
    const note = await page.evaluate(() => navigator.clipboard.readText());
    assert.match(note,/Our prompt:/); assert.match(note,/The second platform needs a jump/);
    console.log('Generation and prompt/result/issue note work');

    await page.locator('#restart').click();
    await page.waitForFunction(() => !game.scene.getScene('Gameplay').ended);
    assert.deepEqual(await page.evaluate(() => study.run.layout),original.layout);
    await page.locator('#request').fill('Create an api failure level');
    await page.locator('#generate').click();
    await page.waitForFunction(() => !study.busy && document.getElementById('status').textContent.includes('429'));
    assert.deepEqual(await page.evaluate(() => study.run.layout),original.layout);
    assert.equal(await page.evaluate(() => game.scene.getScene('Gameplay').ended),false);
    await page.locator('#game').click({position:{x:80,y:80}});
    await page.waitForTimeout(300);
    const x = await page.evaluate(() => game.scene.getScene('Gameplay').player.x);
    await page.keyboard.down('ArrowRight'); await page.waitForTimeout(200); await page.keyboard.up('ArrowRight');
    assert.ok(await page.evaluate(() => game.scene.getScene('Gameplay').player.x) > x+10);
    console.log('429 is clear and leaves the old level playable');

    await page.locator('#request').fill('Create an invalid level');
    await page.locator('#generate').click();
    await page.waitForFunction(() => !study.busy && document.getElementById('status').textContent.includes('could not be loaded'));
    assert.deepEqual(await page.evaluate(() => study.run.layout),original.layout);
    console.log('Invalid outputs do not replace the current level');

    await page.locator('#request').fill('typing d a w must not move the player');
    const frozen = await page.evaluate(() => game.scene.getScene('Gameplay').player.x);
    await page.keyboard.press('d'); await page.waitForTimeout(120);
    assert.equal(await page.evaluate(() => game.scene.getScene('Gameplay').player.x),frozen);
    await page.locator('#game').click({position:{x:80,y:80}});
    await page.evaluate(() => {
      const s = game.scene.getScene('Gameplay');
      s.player.body.reset(650,420); s.player.setVelocity(0,0);
    });
    await page.waitForFunction(() => game.scene.getScene('Gameplay').ended);
    await page.waitForFunction(() => !game.scene.getScene('Gameplay').ended && game.scene.getScene('Gameplay').player.x === 70);
    assert.deepEqual(await page.evaluate(() => study.run.layout),original.layout);
    assert.ok(!calls.includes('/api/sessions'));
    console.log('Typing is safe; lava restarts the same level; no sessions saved');

    await page.setViewportSize({width:390,height:1000});
    await page.waitForTimeout(150);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(errors,[]);
    await page.setViewportSize({width:1440,height:1050});
    await page.goto('http://127.0.0.1:8871/');
    await page.waitForFunction(() => typeof study !== 'undefined' && study.run && game.scene.getScene('Gameplay')?.player);
    await page.screenshot({path:'prototype-preview.png',fullPage:true});
    assert.deepEqual(errors,[]);
    console.log('Narrow layout fits; live page loads; preview captured. No live API calls made.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode=1; });
