// Plays the reacting-platforms practice level with real key presses: bait the dodging platform, then climb to the door.
// Also checks the traps: jumping straight at the dodging platform misses it, and standing on the falling one drops you.
const {chromium} = require(process.env.PLAYWRIGHT_PACKAGE);
(async () => {
  const browser = await chromium.launch({channel:'chrome',headless:true});
  const page = await browser.newPage({viewport:{width:1440,height:1100}});
  const errors = [];
  page.on('pageerror',e => errors.push(e.message));
  await page.route('**/api/generate',r => r.abort());
  await page.goto('http://127.0.0.1:8871/?practice=react');
  await page.waitForFunction(() => study.config && game.scene.getScene('Gameplay')?.player);
  const S = () => game.scene.getScene('Gameplay');
  const until = (fn,arg,t=3000) => page.waitForFunction(fn,arg,{timeout:t});
  const tap = async () => { await page.keyboard.down('Space'); await page.waitForTimeout(90); await page.keyboard.up('Space'); };
  const onTop = name => until(name => { const s = game.scene.getScene('Gameplay'), m = s.namedObjects.get(name), b = s.player.body;
    return (b.blocked.down || b.touching.down) && Math.abs(b.bottom-(m.y-m.height/2)) < 4; },name);
  const x = () => page.evaluate(() => game.scene.getScene('Gameplay').player.x);
  async function start() {
    await page.keyboard.up('ArrowRight'); await page.keyboard.up('ArrowLeft');
    await page.evaluate(() => { startRun({id:'baseline',layout:study.config.trap_practice},'practice'); go('play'); });
    await page.waitForTimeout(400); await page.locator('#resume').click(); await page.waitForTimeout(200);
  }
  async function runTo(px) {
    await page.keyboard.down('ArrowRight');
    await until(px => game.scene.getScene('Gameplay').player.x >= px,px);
  }
  async function toP1() {
    await runTo(150); await tap();
    await until(() => game.scene.getScene('Gameplay').player.x >= 230);
    await page.keyboard.up('ArrowRight'); await onTop('platform-1');
  }
  const results = {};

  // 1. Jump straight at platform 2 without baiting it: it slides away and the player drops into the lava.
  await start(); await toP1();
  await runTo(280); await tap();
  await page.waitForTimeout(1200); await page.keyboard.up('ArrowRight');
  results.straight_jump = await page.evaluate(() => ({p2x:game.scene.getScene('Gameplay').namedObjects.get('platform-2').x,
    deaths:study.session.deaths}));

  // 2. Stand on the falling platform too long: it drops.
  // 3. Full route: bait platform 2 with a hop, jump to where it went, hop quickly over the falling one, then the door.
  await start(); await toP1();
  await runTo(276); await page.keyboard.up('ArrowRight');
  await tap(); await onTop('platform-1');
  results.p2_after_bait = await page.evaluate(() => game.scene.getScene('Gameplay').namedObjects.get('platform-2').x);
  await runTo(282); await tap();
  await until(() => game.scene.getScene('Gameplay').player.x >= 420); await page.keyboard.up('ArrowRight');
  await onTop('platform-2');
  await runTo(452); await tap();
  await until(() => game.scene.getScene('Gameplay').player.x >= 545); await page.keyboard.up('ArrowRight');
  await onTop('platform-3');
  await page.keyboard.down('ArrowRight'); await tap();
  await until(() => game.scene.getScene('Gameplay').player.x >= 690); await page.keyboard.up('ArrowRight');
  await onTop('platform-4');
  await page.waitForTimeout(600);
  results.p3_state = await page.evaluate(() => game.scene.getScene('Gameplay').namedObjects.get('platform-3').react.state);
  await runTo(724); await tap();
  await until(() => game.scene.getScene('Gameplay').ended,null,4000);
  await page.keyboard.up('ArrowRight');
  results.route = await page.evaluate(() => game.scene.getScene('Gameplay').message.text);
  

  // 2. Wait on the falling platform: it drops under you.
  await start(); await toP1();
  await runTo(276); await page.keyboard.up('ArrowRight'); await tap(); await onTop('platform-1');
  await runTo(282); await tap();
  await until(() => game.scene.getScene('Gameplay').player.x >= 420); await page.keyboard.up('ArrowRight');
  await onTop('platform-2'); await runTo(452); await tap();
  await until(() => game.scene.getScene('Gameplay').player.x >= 545); await page.keyboard.up('ArrowRight');
  await onTop('platform-3');
  await page.waitForTimeout(700);
  results.after_700ms = await page.evaluate(() => game.scene.getScene('Gameplay').namedObjects.get('platform-3').react.state);
  await page.waitForTimeout(800);
  results.wait_on_fall = await page.evaluate(() => ({state:game.scene.getScene('Gameplay').namedObjects.get('platform-3').react.state,
    deaths:study.session.deaths, playerY:Math.round(game.scene.getScene('Gameplay').player.y)}));
  console.log(JSON.stringify(results), 'errors:', errors.length ? errors : 'none');
  await browser.close();
})().catch(e => { console.error(e); process.exitCode = 1; });
