// Shared steps for the browser checks: get through the screens to a playable level.
async function openGame(page,url) {
  await page.goto(url);
  await page.waitForFunction(() => typeof study !== 'undefined' && study.config && game.scene.getScene('Gameplay')?.player);
}
// Start -> menu -> new game -> request screen, with a clean draft.
async function newRequest(page) {
  await page.locator('#start').click();
  await page.locator('#new-game').click();
  if (await page.locator('#new-game-confirm').isVisible()) await page.locator('#new-game-yes').click();
  await page.locator('#study-request').selectOption('');
  for (const id of ['#rising','#tricks']) await page.locator(id).uncheck();
  await page.locator('#platforms').selectOption('');
  await page.locator('#lava-count').selectOption('');
  await page.locator('#door').selectOption('normal');
  await page.locator('#request').fill('');
}
// From the request screen: next, generate with the fixture, accept, play, press Start.
async function generateAndPlay(page,{difficulty='medium'}={}) {
  await page.locator('#request-next').click();
  await page.locator('input[name="difficulty"][value="' + difficulty + '"]').check();
  await page.locator('#generate').click();
  await page.waitForFunction(() => !study.busy && ui.previewState === 'review');
  await page.locator('#accept').click();
  await page.locator('#play-level').click();
  await page.locator('#resume').click();
}
// Practice level straight from the hub.
async function playPractice(page) {
  await page.evaluate(() => { startRun({id:'baseline',layout:study.config.baseline},'practice'); go('play'); });
  await page.locator('#resume').click();
}
module.exports = {openGame,newRequest,generateAndPlay,playPractice};
