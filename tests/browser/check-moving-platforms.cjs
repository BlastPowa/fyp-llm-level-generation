// Moving platforms, against the offline fixture: they slide back and forth inside their path,
// carry the player, keep the brick cap in place and start again from home on retry.
const {chromium} = require(process.env.PLAYWRIGHT_PACKAGE || 'playwright');
const assert = require('node:assert/strict');
const {openGame,newRequest,generateAndPlay} = require('./check-helpers.cjs');
(async () => {
  const browser = await chromium.launch({channel:'chrome',headless:true});
  const page = await browser.newPage({viewport:{width:1440,height:1000}});
  const errors = [];
  page.on('pageerror',e => errors.push(e.message));
  const mover = () => page.evaluate(() => {
    const m = game.scene.getScene('Gameplay').movers[0];
    return {x:m.x, y:m.y, capX:m.cap.x, home:m.move.home, distance:m.move.distance, axis:m.move.axis, width:m.width, height:m.height};
  });
  try {
    await openGame(page,process.env.BASE_URL || 'http://127.0.0.1:8872/');
    await newRequest(page);
    await page.locator('#rising').check();
    await page.locator('#moving').check();
    await generateAndPlay(page);
    assert.match(await page.evaluate(() => study.run.prompt),/Make some platforms move on their own\./);
    assert.equal(await page.evaluate(() => game.scene.getScene('Gameplay').movers.length),1);
    const start = await mover();
    assert.equal(start.axis,'x');
    assert.equal(start.x,start.home,'A moving platform starts at its centre');
    // It moves by itself and never leaves its path.
    const seen = [];
    for (let i=0;i<12;i++) { await page.waitForTimeout(150); seen.push(await mover()); }
    assert.ok(seen.some(m => Math.abs(m.x-start.home) > 10),'The platform should move on its own');
    for (const m of seen) {
      assert.ok(Math.abs(m.x-m.home) <= m.distance+4,'The platform stays inside its path');
      assert.ok(Math.abs(m.capX-m.x) <= 4,'The brick cap follows the platform');
    }
    assert.ok(seen.some(m => m.x > start.home+20) && seen.some(m => m.x < start.home-20),'It goes both ways');
    // Standing on it carries the player along.
    const before = await page.evaluate(() => {
      const s = game.scene.getScene('Gameplay'), m = s.movers[0];
      s.player.body.reset(m.x,m.y-m.height/2-24);
      return {player:s.player.x, platform:m.x};
    });
    await page.waitForFunction(() => game.scene.getScene('Gameplay').player.body.blocked.down || game.scene.getScene('Gameplay').player.body.touching.down);
    await page.waitForTimeout(350);
    const after = await page.evaluate(() => { const s = game.scene.getScene('Gameplay'); return {player:s.player.x, platform:s.movers[0].x}; });
    assert.ok(Math.abs(after.player-after.platform) < 12,'The player rides on the platform');
    assert.ok(Math.abs(after.player-before.player) > 5,'The player is carried, not left behind');
    // Retry starts every moving platform from home again.
    await page.locator('#restart').click();
    await page.waitForFunction(() => game.scene.getScene('Gameplay').player?.x === study.config.rules.player.spawn_x);
    const again = await mover();
    assert.ok(Math.abs(again.x-again.home) <= 4);
    assert.deepEqual(errors,[]);
    console.log('A moving platform slides both ways inside its path, keeps its cap, carries the player and restarts from home on retry.');
    console.log('No provider calls made.');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
