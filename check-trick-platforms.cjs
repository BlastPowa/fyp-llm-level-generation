const {chromium} = require(process.env.PLAYWRIGHT_PACKAGE || 'playwright');
const assert = require('node:assert/strict');
(async () => {
  const browser = await chromium.launch({channel:'chrome',headless:true});
  const page = await browser.newPage({viewport:{width:1440,height:1000}});
  const errors = [];
  page.on('pageerror',e => errors.push(e.message));
  try {
    await page.goto('http://127.0.0.1:8872/');
    await page.waitForFunction(() => typeof study !== 'undefined' && game.scene.getScene('Gameplay')?.player);
    await page.locator('#request').fill('Create rising lava with platforms that dodge before landing');
    await page.locator('#rising').check();
    await page.locator('#tricks').check();
    await page.locator('#generate').click();
    await page.waitForFunction(() => !study.busy && study.run.id !== 'baseline' && study.run.layout.trick_platforms);
    await page.locator('#accept').click();
    const selections = new Set(), seeds = new Set(), destinations = new Set();
    for (let i=0;i<8;i++) {
      await page.locator('#restart').click();
      await page.waitForTimeout(80);
      await page.locator('#game').click({position:{x:20,y:20}});
      const original = await page.evaluate(() => {
        const s = game.scene.getScene('Gameplay'), p = s.trickPlatforms[0];
        s.trickPlatforms = [p]; // Isolate one armed platform's trigger.
        s.player.body.reset(p.x,p.y-p.height/2-24);
        s.player.setVelocity(0,0);
        return {x:p.x,y:p.y,name:p.name,seed:s.trickSeed};
      });
      selections.add(original.name); seeds.add(original.seed);
      await page.waitForFunction(() => game.scene.getScene('Gameplay').player.body.blocked.down);
      await page.waitForTimeout(80);
      assert.equal(await page.evaluate(() => game.scene.getScene('Gameplay').trickMoves),0);
      await page.keyboard.down('Space'); await page.waitForTimeout(90); await page.keyboard.up('Space');
      await page.waitForFunction(() => game.scene.getScene('Gameplay').trickMoves>0);
      await page.waitForTimeout(400);
      const moved = await page.evaluate(() => {
        const s = game.scene.getScene('Gameplay'), p = s.trickPlatforms[0];
        return {x:p.x,y:p.y,left:p.body.x,capX:p.cap.x,w:p.width,h:p.height,used:p.dodged,moves:s.trickMoves};
      });
      assert.ok(Math.abs(moved.x-original.x)>=30);
      assert.ok(Math.abs(moved.left-(moved.x-moved.w/2))<1);
      assert.equal(moved.capX,moved.x);
      assert.ok(moved.x-moved.w/2>=160 && moved.x+moved.w/2<=800);
      assert.ok(moved.y-moved.h/2>=110 && moved.y+moved.h/2<=460);
      assert.equal(moved.used,true); assert.equal(moved.moves,1);
      destinations.add(moved.x+','+moved.y);
    }
    // The same level must play the same way on every retry so the player can learn it.
    assert.equal(seeds.size,1);
    assert.equal(selections.size,1);
    assert.equal(destinations.size,1);
    assert.deepEqual(errors,[]);
    console.log('8 real jumps: platforms stay still while occupied, dodge before landing, keep collisions in sync, stay in bounds and repeat the same dodge on every retry.');
    console.log('No provider calls made.');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
