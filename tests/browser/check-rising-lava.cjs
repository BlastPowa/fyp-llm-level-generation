const {chromium} = require(process.env.PLAYWRIGHT_PACKAGE || 'playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const {openGame,newRequest,generateAndPlay,playPractice} = require('./check-helpers.cjs');
(async () => {
  const browser = await chromium.launch({channel:'chrome',headless:true});
  const page = await browser.newPage({viewport:{width:1440,height:1000}});
  const errors = [];
  page.on('pageerror',e => errors.push(e.message));
  const state = () => page.evaluate(() => {
    const s = game.scene.getScene('Gameplay');
    return {top:s.lavaTop,elapsed:s.floodElapsed,started:s.floodStarted,ended:s.ended,
      layout:study.run.layout,player:s.player.x,message:s.message.text};
  });
  try {
    await openGame(page,process.env.BASE_URL || 'http://127.0.0.1:8872/');
    await page.waitForTimeout(400);
    assert.equal((await state()).top,460);
    assert.equal((await state()).started,false);
    await playPractice(page);
    await page.keyboard.down('ArrowRight'); await page.waitForTimeout(70); await page.keyboard.up('ArrowRight');
    assert.equal((await state()).started,true);
    await page.waitForTimeout(600);
    assert.ok((await state()).top < 460,'Lava must start rising straight after the first move');
    console.log('Full-floor lava stays still until the first move, then rises straight away');
    await page.keyboard.press('Escape');
    const paused = await state();
    await page.waitForTimeout(250);
    assert.equal((await state()).elapsed,paused.elapsed);
    await page.locator('#resume').click();
    await page.waitForTimeout(200);
    assert.ok((await state()).top < paused.top);
    console.log('Pausing stops the rise; Resume carries on from the same height');

    // Isolate full-width collision above the old floor strip.
    await page.evaluate(() => {
      const s = game.scene.getScene('Gameplay');
      s.floodElapsed = 160/s.flood.speed*1000;
      s.player.body.reset(500,290);
      s.player.setVelocity(0,0);
    });
    await page.waitForFunction(() => game.scene.getScene('Gameplay').ended);
    assert.match((await state()).message,/Lava/);
    await page.waitForFunction(() => !game.scene.getScene('Gameplay').ended && !game.scene.getScene('Gameplay').floodStarted);
    assert.equal((await state()).top,460);
    assert.equal((await state()).elapsed,0);
    console.log('The elevated lava surface kills; death resets the same layout and timer');

    await page.evaluate(() => go('menu'));
    await page.reload();
    await page.waitForFunction(() => study.config && game.scene.getScene('Gameplay')?.player);
    await newRequest(page);
    await page.locator('#rising').check();
    await generateAndPlay(page);
    const generated = await state();
    assert.equal(generated.layout.rising_lava.enabled,true);
    assert.equal(generated.layout.exit_y,132);
    assert.match(await page.locator('#note-result').textContent(),/Full-floor rising lava/);
    await page.waitForFunction(() => game.scene.getScene('Gameplay').player.body.blocked.down);
    for (const platform of generated.layout.platforms) {
      await page.keyboard.down('Space'); await page.keyboard.down('ArrowRight');
      await page.waitForTimeout(90); await page.keyboard.up('Space');
      await page.waitForFunction(x => game.scene.getScene('Gameplay').player.x >= x-3,platform.x,{timeout:2000});
      await page.keyboard.up('ArrowRight');
      await page.waitForFunction(y => {
        const s = game.scene.getScene('Gameplay');
        return s.player.body.blocked.down && Math.abs(s.player.body.bottom-y)<3;
      },platform.y-platform.height/2,{timeout:2000});
    }
    await page.keyboard.down('Space'); await page.keyboard.down('ArrowRight');
    await page.waitForTimeout(90); await page.keyboard.up('Space');
    await page.waitForFunction(() => game.scene.getScene('Gameplay').message.text === 'Door reached!',null,{timeout:3000});
    await page.keyboard.up('ArrowRight');
    console.log('Generated rising-lava fixture loads; full climbing route completed with keyboard input');

    // Door reached: the results screen, then the same layout again with fresh lava.
    await page.waitForFunction(() => ui.screen === 'results');
    await page.locator('#results-replay').click();
    await page.locator('#resume').click();
    await page.waitForFunction(() => !game.scene.getScene('Gameplay').ended);
    assert.deepEqual((await state()).layout,generated.layout);
    assert.equal((await state()).top,460);
    // Cap and safe exit clearance.
    await page.evaluate(() => {
      const s = game.scene.getScene('Gameplay');
      s.floodStarted = true; s.floodElapsed = 100000;
      s.player.body.reset(500,130); s.player.setVelocity(0,0);
    });
    await page.waitForTimeout(40);
    assert.equal((await state()).top,240);
    assert.ok(generated.layout.exit_y+48 < (await state()).top);
    await page.locator('#restart').click();
    await page.waitForTimeout(150);
    await page.setViewportSize({width:780,height:1100});
    await page.waitForTimeout(200);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const size = await page.locator('#game canvas').boundingBox();
    assert.ok(Math.abs(size.width/size.height-16/9)<.02);
    assert.deepEqual(errors,[]);
    await page.screenshot({path:path.join(__dirname,'..','..','results','rising-lava-preview.png'),fullPage:true});
    console.log('Rise is capped, restart resets it, raised exit is safe and responsive canvas fits');
  } finally { await browser.close(); }
})().catch(e => {console.error(e); process.exitCode=1;});
