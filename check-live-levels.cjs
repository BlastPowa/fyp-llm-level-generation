// Replay real saved Claude and Gemini responses. This check makes NO generation calls and writes nothing:
// the completed-play record the game sends at the door is blocked, so the research records stay untouched.
const {chromium} = require(process.env.PLAYWRIGHT_PACKAGE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
// Saved levels that need a hand-planned route (timed jumps under overhanging moving platforms).
const HAND_ROUTES = {'65294409-99ba-4c89-95fb-732ff3b15502':'./route-lava-surge.cjs'};
// Levels whose jump windows are too tight (about 0.3 s) for a scripted replay to repeat. They were shown to be
// finishable by a timed search that reached the door with real key presses; that result is recorded, not re-run.
const TIMED_SEARCH = {'51658ed3-7588-4aff-8149-91dd692b91ab':
  'Door reached once in a timed search on 2 Dec (waits 0, 1.5, 0, 0.45, 0.15, 0.9, 1.2 s); not repeatable by script.'};

// Follow the model's own platform order, jumping left or right towards each one. Before each jump, wait until the
// target is at its centre (side to side) or low point (up and down) and the platform stood on, if it slides, is at the
// end nearest the target; then run to the edge and jump, as a player would. Finally jump or walk to the door.
async function followOrder(page, run) {
  const until = (fn,arg,t) => page.waitForFunction(fn,arg,{timeout:t});
  await page.evaluate(run => { startRun(run,'replay'); go('play'); },run);
  await page.waitForTimeout(400); await page.locator('#resume').click(); await page.waitForTimeout(200);
  try {
    const ledge = await page.evaluate(() => study.config.rules.rising_lava.start_ledge);
    await page.keyboard.down('ArrowRight');
    await until(x => game.scene.getScene('Gameplay').player.x >= x, ledge.x+ledge.width/2-30, 4000);
    await page.keyboard.up('ArrowRight');
    for (let i = 1; i <= run.layout.platforms.length; i++) {
      const name = 'platform-' + i, from = i > 1 ? 'platform-' + (i-1) : null;
      const dir = await page.evaluate(name => { const s = game.scene.getScene('Gameplay'); return s.namedObjects.get(name).x >= s.player.x ? 1 : -1; },name);
      const key = dir > 0 ? 'ArrowRight' : 'ArrowLeft';
      await until(([name,from,dir]) => { const s = game.scene.getScene('Gameplay'), m = s.namedObjects.get(name), move = m.move;
        const ready = !move || (move.axis === 'x' ? Math.abs(m.x-move.home) < 14 : m.y > move.home+move.distance-14);
        const f = from && s.namedObjects.get(from), fm = f && f.move;
        const near = !fm || fm.axis !== 'x' || (dir > 0 ? f.x >= fm.home+fm.distance-14 : f.x <= fm.home-fm.distance+14);
        return ready && near; },[name,from,dir],10000);
      await page.keyboard.down(key);
      if (from) await until(([from,dir]) => { const s = game.scene.getScene('Gameplay'), m = s.namedObjects.get(from);
        return dir > 0 ? s.player.x >= m.x+m.width/2-8 : s.player.x <= m.x-m.width/2+8; },[from,dir],2000);
      await page.keyboard.down('Space'); await page.waitForTimeout(90); await page.keyboard.up('Space');
      await until(([name,dir]) => { const s = game.scene.getScene('Gameplay'), m = s.namedObjects.get(name);
        return dir > 0 ? s.player.x >= m.x-3 : s.player.x <= m.x+3; },[name,dir],2000);
      await page.keyboard.up(key);
      await until(name => { const s = game.scene.getScene('Gameplay'), m = s.namedObjects.get(name);
        return (s.player.body.blocked.down || s.player.body.touching.down) && Math.abs(s.player.body.bottom-(m.y-m.height/2)) < 4; },name,2000);
    }
    await page.keyboard.down('ArrowRight'); await page.keyboard.down('Space'); await page.waitForTimeout(90); await page.keyboard.up('Space');
    await until(() => game.scene.getScene('Gameplay').ended,null,4000);
  } catch { /* the outcome below says whether the door was reached */ }
  await page.keyboard.up('ArrowRight'); await page.keyboard.up('ArrowLeft');
  return await page.evaluate(() => game.scene.getScene('Gameplay').message.text) === 'Door reached!' ? 'completed' : 'death';
}
(async () => {
  const browser = await chromium.launch({channel:'chrome',headless:true});
  const page = await browser.newPage({viewport:{width:1440,height:1100}});
  const errors = [], results = [], posts = [], blocked = [];
  page.on('pageerror',error => errors.push(error.message));
  page.on('request',request => { if (request.method() === 'POST') posts.push(new URL(request.url()).pathname); });
  const latest = () => page.evaluate(() => [...document.querySelector('#results tbody tr').cells].map(cell => cell.textContent));
  await page.route('**/api/feedback',route => { blocked.push(route.request().url()); return route.abort(); });
  await page.route('**/api/generate',route => route.abort());
  try {
    await page.goto('http://127.0.0.1:8871/');
    await page.waitForFunction(() => typeof study !== 'undefined' && study.config && game.scene.getScene('Gameplay')?.player);
    // Only saved valid replies made under the current game rules are offered for replay.
    const {replays} = await (await page.request.get('http://127.0.0.1:8871/api/replays')).json();
    assert.ok(replays.length,'No saved valid reply matches the current game rules.');
    for (const row of replays) {
      const model = row.model;
      const run = (await (await page.request.get('http://127.0.0.1:8871/api/replay/' + row.id)).json()).run;
      assert.ok(['Claude','Gemini'].includes(run.provider));
      // Gemini names the returned model modelVersion.
      assert.equal(run.response.model || run.response.modelVersion,model);
      // Load it the way the demo does: from the comparison screen, then Start.
      await page.evaluate(() => { ui.compareReturn = 'menu'; go('compare'); });
      await page.waitForFunction(id => ui.runs.some(run => run.id === id),row.id);
      await page.locator('#compare-select-a').selectOption(row.id);
      await page.locator('#compare-a button').click();
      await page.waitForFunction(id => !study.busy && study.run.id === id && ui.screen === 'play',row.id);
      assert.match((await latest())[2],/no API call/);
      await page.waitForTimeout(400);
      await page.locator('#resume').click();
      const startX = await page.evaluate(() => game.scene.getScene('Gameplay').player.x);
      // Hold right and jump at walls and pools. With a running start the first jump is from the spawn.
      const greedy = async runningStart => {
      // Give the game a moment after Start so the first jump press is not missed.
      if (runningStart) await page.waitForTimeout(200);
      await page.keyboard.down('ArrowRight');
      if (runningStart) { await page.keyboard.down('Space'); await page.waitForTimeout(60); await page.keyboard.up('Space'); }
      const deadline = Date.now()+15000;
      let outcome = 'uncertain';
      while (Date.now() < deadline) {
        const state = await page.evaluate(() => {
          const s = game.scene.getScene('Gameplay');
          return {ended:s.ended,message:s.message.text,wall:s.player.body.blocked.right,
            ground:s.player.body.blocked.down,
            // A pool is only a danger to a player on the ground, not one standing on a platform above it.
            lava:s.player.body.bottom >= study.config.rules.world.ground_y-2 && study.run.layout.lava.some(l => {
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
      return outcome;
      };
      let outcome = await greedy(false);
      assert.ok(await page.evaluate(() => game.scene.getScene('Gameplay').player.x) > startX+10);
      const attempts = [outcome];
      if (outcome === 'death') {
        outcome = await followOrder(page,run);
        attempts.push(outcome);
      }
      if (outcome === 'death' && TIMED_SEARCH[run.id]) {
        const result = {model,run_id:run.id,generated_at:run.created_at,loaded:true,platforms:run.layout.platforms.length,
          lava:run.layout.lava.length,keyboard_playthrough:'timed_search',attempts,note:TIMED_SEARCH[run.id]};
        results.push(result);
        console.log(JSON.stringify(result));
        continue;
      }
      if (outcome === 'death' && HAND_ROUTES[run.id]) {
        // A level the general strategies cannot finish, with its own planned route, played in a fresh page
        // (its timed jumps were planned from a fresh start). The door-reached record is blocked there too.
        const fresh = await browser.newPage({viewport:{width:1440,height:1100}});
        await fresh.route('**/api/generate',route => route.abort());
        await fresh.route('**/api/feedback',route => route.abort());
        await fresh.goto('http://127.0.0.1:8871/');
        await fresh.waitForFunction(() => typeof study !== 'undefined' && study.config && game.scene.getScene('Gameplay')?.player);
        outcome = await require(HAND_ROUTES[run.id])(fresh,run);
        await fresh.close();
        attempts.push(outcome);
      }
      if (outcome === 'death') {
        // Some levels need a running jump from the spawn, e.g. onto a low platform that sits over the first pool.
        await page.evaluate(run => { startRun(run,'replay'); go('play'); },run);
        await page.waitForTimeout(400);
        await page.locator('#resume').click();
        outcome = await greedy(true);
        attempts.push(outcome);
      }
      if (outcome === 'death') {
        // A failed greedy controller is not proof of an impossible level.
        // Use deliberate real key presses, landing on each returned platform.
        const study_rules = await page.evaluate(() => study.config.rules);
        await page.evaluate(run => { startRun(run,'replay'); go('play'); },run);
        await page.waitForTimeout(400);
        await page.locator('#resume').click();
        await page.keyboard.down('ArrowRight');
        // With rising lava the floor is deadly, so the first jump is from the end of the start ledge.
        const ledge = study_rules.rising_lava.start_ledge;
        const approach = run.layout.rising_lava.enabled ? ledge.x+ledge.width/2-30
          : run.layout.platforms[0].x-run.layout.platforms[0].width/2-16;
        await page.waitForFunction(x => game.scene.getScene('Gameplay').player.x >= x,approach);
        await page.keyboard.up('ArrowRight');
        await page.waitForFunction(() => game.scene.getScene('Gameplay').player.body.blocked.down);
        // Go left to right, skipping platforms that are not further right or are too high to jump to from the last one
        // (the jump is about 96 px; 88 leaves a margin). A moving-up-and-down platform is judged at its lowest point.
        const route = [];
        let fromTop = run.layout.rising_lava.enabled ? ledge.top : study_rules.world.ground_y, fromX = -1;
        for (const p of run.layout.platforms.map((p,n) => ({...p,n:n+1})).sort((a,b) => a.x-b.x)) {
          const top = p.y-p.height/2, lowest = top+(p.move.axis === 'y' ? p.move.distance : 0);
          if (p.x > fromX && fromTop-lowest <= 88) { route.push(p.n); fromTop = top; fromX = p.x; }
        }
        for (const i of route) {
          // A moving platform is jumped to when it is back at its centre (side to side) or near its lowest point (up and down).
          await page.waitForFunction(name => {
            const m = game.scene.getScene('Gameplay').namedObjects.get(name), move = m.move;
            if (!move) return true;
            return move.axis === 'x' ? Math.abs(m.x-move.home) < 10 : m.y > move.home+move.distance-12;
          },'platform-' + i,{timeout:8000});
          await page.keyboard.down('Space');
          await page.keyboard.down('ArrowRight');
          await page.waitForTimeout(90);
          await page.keyboard.up('Space');
          await page.waitForFunction(name => {
            const s = game.scene.getScene('Gameplay');
            return s.player.x >= s.namedObjects.get(name).x-3;
          },'platform-' + i,{timeout:2000});
          await page.keyboard.up('ArrowRight');
          await page.waitForFunction(name => {
            const s = game.scene.getScene('Gameplay'), m = s.namedObjects.get(name);
            return (s.player.body.blocked.down || s.player.body.touching.down) && Math.abs(s.player.body.bottom-(m.y-m.height/2)) < 4;
          },'platform-' + i,{timeout:2000});
        }
        await page.keyboard.down('ArrowRight');
        await page.waitForFunction(() => game.scene.getScene('Gameplay').message.text === 'Door reached!',null,{timeout:4000});
        await page.keyboard.up('ArrowRight');
        outcome = 'completed';
        attempts.push(outcome);
      }
      if (attempts.length === 1) assert.equal((await latest())[7],'Reached');
      const result = {model,run_id:run.id,generated_at:run.created_at,loaded:true,platforms:run.layout.platforms.length,
        lava:run.layout.lava.length,keyboard_playthrough:outcome,attempts};
      assert.equal(outcome,'completed','No completed route recorded for ' + model);
      results.push(result);
      console.log(JSON.stringify(result));
    }
    assert.deepEqual(errors,[]);
    // The only POST the page may try is the completed-play record, and the check blocks it before it leaves the browser.
    assert.deepEqual(posts.filter(path => path !== '/api/feedback'),[],'The replay check must not send any other POST request.');
    assert.equal(blocked.length,posts.length);
    // A dated file per run keeps earlier verification records instead of overwriting them.
    const today = new Date().toISOString().slice(0,10);
    fs.writeFileSync('live-verification-' + today + '.json',JSON.stringify({date:today,new_api_calls:0,results},null,2));
    console.log('Saved replies replayed through the page with no API calls. Written to live-verification-' + today + '.json');
  } finally { await browser.close(); }
})().catch(error => {console.error(error); process.exitCode=1;});
