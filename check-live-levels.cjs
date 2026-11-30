// Replay real saved Claude responses. This check makes NO generation calls.
const {chromium} = require(process.env.PLAYWRIGHT_PACKAGE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
(async () => {
  const browser = await chromium.launch({channel:'chrome',headless:true});
  const page = await browser.newPage({viewport:{width:1440,height:1100}});
  const errors = [], results = [];
  page.on('pageerror',error => errors.push(error.message));
  try {
    await page.goto('http://127.0.0.1:8871/');
    await page.waitForFunction(() => typeof study !== 'undefined' && study.run && game.scene.getScene('Gameplay')?.player);
    const summary = await (await page.request.get('http://127.0.0.1:8871/api/runs')).json();
    for (const model of ['claude-haiku-4-5-20251001','claude-sonnet-4-6']) {
      const row = summary.rows.find(r => r.valid && r.model === model);
      assert.ok(row,'Missing real valid output for ' + model);
      const run = await (await page.request.get('http://127.0.0.1:8871/api/runs/' + row.run_id)).json();
      assert.equal(run.provider,'Claude');
      assert.equal(run.response.model,model);
      assert.equal(run.layout.platforms.length,4);
      assert.equal(run.layout.lava.length,1);
      await page.evaluate(run => startRun(run),run);
      await page.waitForTimeout(400);
      await page.locator('#game').click({position:{x:80,y:80}});
      const startX = await page.evaluate(() => game.scene.getScene('Gameplay').player.x);
      await page.keyboard.down('ArrowRight');
      const deadline = Date.now()+15000;
      let outcome = 'uncertain';
      while (Date.now() < deadline) {
        const state = await page.evaluate(() => {
          const s = game.scene.getScene('Gameplay');
          return {ended:s.ended,message:s.message.text,wall:s.player.body.blocked.right,
            ground:s.player.body.blocked.down,
            lava:study.run.layout.lava.some(l => {
              const ahead = l.x-l.width/2-s.player.body.right;
              return ahead > 0 && ahead < 52;
            })};
        });
        if (state.ended) { outcome = state.message === 'Door reached!' ? 'completed' : 'death'; break; }
        if (state.ground && (state.wall || state.lava)) {
          await page.keyboard.down('Space');
          await page.waitForTimeout(90);
          await page.keyboard.up('Space');
        }
        await page.waitForTimeout(30);
      }
      await page.keyboard.up('ArrowRight');
      assert.ok(await page.evaluate(() => game.scene.getScene('Gameplay').player.x) > startX+10);
      const attempts = [outcome];
      if (outcome === 'death') {
        // A failed greedy controller is not proof of an impossible level.
        // Use deliberate real key presses, landing on each returned platform.
        await page.evaluate(run => startRun(run),run);
        await page.waitForTimeout(400);
        await page.locator('#game').click({position:{x:80,y:80}});
        await page.keyboard.down('ArrowRight');
        const approach = run.layout.platforms[0].x-run.layout.platforms[0].width/2-16;
        await page.waitForFunction(x => game.scene.getScene('Gameplay').player.x >= x,approach);
        await page.keyboard.up('ArrowRight');
        await page.waitForFunction(() => game.scene.getScene('Gameplay').player.body.blocked.down);
        for (const platform of run.layout.platforms) {
          await page.keyboard.down('Space');
          await page.keyboard.down('ArrowRight');
          await page.waitForTimeout(90);
          await page.keyboard.up('Space');
          await page.waitForFunction(x => game.scene.getScene('Gameplay').player.x >= x-3,platform.x,{timeout:2000});
          await page.keyboard.up('ArrowRight');
          await page.waitForFunction(y => {
            const s = game.scene.getScene('Gameplay');
            return s.player.body.blocked.down && Math.abs(s.player.body.bottom-y) < 3;
          },platform.y-platform.height/2,{timeout:2000});
        }
        await page.keyboard.down('ArrowRight');
        await page.waitForFunction(() => game.scene.getScene('Gameplay').message.text === 'Door reached!',null,{timeout:4000});
        await page.keyboard.up('ArrowRight');
        outcome = 'completed';
        attempts.push(outcome);
      }
      const result = {model,run_id:run.id,loaded:true,platforms:4,lava:1,keyboard_playthrough:outcome,attempts};
      assert.equal(outcome,'completed','No completed route recorded for ' + model);
      results.push(result);
      console.log(JSON.stringify(result));
    }
    assert.deepEqual(errors,[]);
    fs.writeFileSync('live-verification.json',JSON.stringify({date:'2026-11-18',new_api_calls:0,results},null,2));
  } finally { await browser.close(); }
})().catch(error => {console.error(error); process.exitCode=1;});
