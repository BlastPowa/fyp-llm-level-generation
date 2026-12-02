// Hand-planned route for the 2 Dec Claude Opus 4.6 level "Lava Surge: Race to the Top" (run 65294409).
// The general replay strategies cannot finish it: platform 5 hangs just above platform 3 and platform 6 just above
// the right end of platform 4, so each jump must be timed. Real key presses only; no API call.
// Route: ledge -> 1 -> 2 -> 3 (step to its right end) -> 4 when 5 is near the top of its path -> left end of 4 -> 6 -> door.
module.exports = async function playLavaSurge(page, run) {
  const until = (fn,arg,t=8000) => page.waitForFunction(fn,arg,{timeout:t});
  const jump = async () => { await page.keyboard.down('Space'); await page.waitForTimeout(90); await page.keyboard.up('Space'); };
  const onTop = n => until(n => { const s = game.scene.getScene('Gameplay'), m = s.namedObjects.get('platform-'+n);
    return (s.player.body.blocked.down || s.player.body.touching.down) && Math.abs(s.player.body.bottom-(m.y-m.height/2)) < 4
      && Math.abs(s.player.x-m.x) < m.width/2+4; },n,2500);
  await page.evaluate(run => { startRun(run,'replay'); go('play'); },run);
  await page.waitForTimeout(400); await page.locator('#resume').click(); await page.waitForTimeout(200);
  let step = 'start';
  try {
    const ledge = await page.evaluate(() => study.config.rules.rising_lava.start_ledge);
    await page.keyboard.down('ArrowRight');
    await until(x => game.scene.getScene('Gameplay').player.x >= x, ledge.x+ledge.width/2-30);
    await page.keyboard.up('ArrowRight');
    for (const n of [1,2]) {
      await until(n => { const m = game.scene.getScene('Gameplay').namedObjects.get('platform-'+n); return !m.move || Math.abs(m.x-m.move.home) < 10; },n);
      await page.keyboard.down('ArrowRight'); await jump();
      await until(n => game.scene.getScene('Gameplay').player.x >= game.scene.getScene('Gameplay').namedObjects.get('platform-'+n).x-3,n,2000);
      await page.keyboard.up('ArrowRight'); await onTop(n); step = 'on ' + n;
    }
    // 3 moves up and down: jump to it at its lowest point, then step to its right end.
    await until(() => { const m = game.scene.getScene('Gameplay').namedObjects.get('platform-3'); return m.y > m.move.home+m.move.distance-12; });
    await page.keyboard.down('ArrowRight'); await jump();
    await until(() => game.scene.getScene('Gameplay').player.x >= game.scene.getScene('Gameplay').namedObjects.get('platform-3').x-3,null,2000);
    await page.keyboard.up('ArrowRight'); await onTop(3); step = 'on 3';
    await page.keyboard.down('ArrowRight');
    await until(() => { const s = game.scene.getScene('Gameplay'), m = s.namedObjects.get('platform-3'); return s.player.x >= m.x+m.width/2-13; },null,2000);
    await page.keyboard.up('ArrowRight');
    await page.evaluate(() => game.scene.getScene('Gameplay').player.x);
    // Jump to 4 when 5 (directly above) is near the top of its path, 3 is not low and 4 is not far right.
    await until(() => { const s = game.scene.getScene('Gameplay'), a = s.namedObjects.get('platform-3'),
      b = s.namedObjects.get('platform-4'), c = s.namedObjects.get('platform-5');
      return c.y < c.move.home-c.move.distance+12 && a.y <= a.move.home+10 && b.x < b.move.home+20; },null,10000);
    // Same key timing as the run that was checked by hand: hold right for about 0.3 s of the jump.
    await page.evaluate(() => game.scene.getScene('Gameplay').namedObjects.get('platform-4').x);
    await page.keyboard.down('ArrowRight'); await jump();
    for (let k = 0; k < 8; k++) {
      await page.waitForTimeout(100);
      if (k === 2) await page.keyboard.up('ArrowRight');
      await page.evaluate(() => game.scene.getScene('Gameplay').player.x);
    }
    await onTop(4); step = 'on 4';
    // 6 hangs low over the right end of 4: walk to the left end of 4, then jump to 6 and on to the door.
    await page.keyboard.down('ArrowLeft');
    await until(() => { const s = game.scene.getScene('Gameplay'), m = s.namedObjects.get('platform-4');
      return s.player.x <= m.x-m.width/2+12 || s.player.x <= 606; },null,3000);
    await page.keyboard.up('ArrowLeft');
    await until(() => game.scene.getScene('Gameplay').player.x <= 612,null,4000);
    await page.keyboard.down('ArrowRight'); await jump();
    await until(() => game.scene.getScene('Gameplay').player.x >= 690,null,2000);
    await page.keyboard.up('ArrowRight'); await onTop(6); step = 'on 6';
    await page.keyboard.down('ArrowRight'); await page.waitForTimeout(150); await jump();
    await until(() => game.scene.getScene('Gameplay').ended,null,4000);
  } catch (error) {
    if (process.env.ROUTE_DEBUG) console.log('route stopped after', step, error.message.split(String.fromCharCode(10))[0], await page.evaluate(() => {
      const s = game.scene.getScene('Gameplay'); return [Math.round(s.player.x), Math.round(s.player.body.bottom), s.message.text, ui.screen]; }));
  }
  await page.keyboard.up('ArrowRight'); await page.keyboard.up('ArrowLeft');
  return await page.evaluate(() => game.scene.getScene('Gameplay').message.text) === 'Door reached!' ? 'completed' : 'death';
};
