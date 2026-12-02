// Study features against the offline fixture: fixed study requests, blind play and the CSV download.
const {chromium} = require(process.env.PLAYWRIGHT_PACKAGE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {openGame,newRequest} = require('./check-helpers.cjs');
(async () => {
  const browser = await chromium.launch({channel:'chrome',headless:true});
  const page = await browser.newPage({viewport:{width:1366,height:900},acceptDownloads:true});
  const errors = [];
  page.on('pageerror',error => errors.push(error.message));
  try {
    await openGame(page,'http://127.0.0.1:8872/');
    await newRequest(page);

    // A study request fixes the wording; nothing in the form can be changed until "Your own request" is picked.
    await page.locator('#study-request').selectOption('S3');
    const sent = 'Create a hard level with 5 platforms and 3 lava pits. No rising lava. Add trick platforms that dodge before landing. Put the door high up on a ledge.';
    assert.equal(await page.locator('#request-preview').innerText(),sent);
    for (const id of ['#platforms','#lava-count','#door','#tricks','#rising','#request','#surprise']) assert.ok(await page.locator(id).isDisabled(),id);
    assert.ok(await page.locator('#study-note').isVisible());
    console.log('Study request fixes the request text and locks the form');

    // Blind play: the model list is replaced by a note and the model is picked at random.
    await page.evaluate(() => { ui.settingsReturn = 'request'; go('settings'); });
    await page.locator('#blind').check();
    await page.locator('#settings-back').click();
    await page.locator('#request-next').click();
    assert.ok(await page.locator('#model-fieldset').isHidden());
    assert.ok(await page.locator('#blind-note').isVisible());
    assert.ok(await page.locator('input[name="difficulty"][value="hard"]').isChecked());
    assert.ok(await page.locator('input[name="difficulty"][value="easy"]').isDisabled());
    assert.equal(await page.locator('#model-preview').innerText(),sent);
    await page.locator('#generate').click();
    await page.waitForFunction(() => !study.busy && ui.previewState === 'review');
    assert.match(await page.locator('#preview-facts').innerText(),/Model\s*Hidden until you rate the level/);
    const model = await page.evaluate(() => study.run.returned_model || study.run.requested_model);
    const label = await page.evaluate(id => modelLabel(id),model);
    await page.locator('#accept').click();
    await page.locator('#play-level').click();
    assert.match(await page.locator('#play-source').innerText(),/hidden model/);
    assert.ok(!(await page.locator('#screen-play').innerText()).includes(label),'Model name shown during blind play');
    await page.locator('#resume').click();
    await page.locator('#pause').click();
    await page.locator('#end-level').click();
    assert.match(await page.locator('#results-level').innerText(),/Model\s*Hidden until you save your rating/);
    console.log('Blind play hides the model on the preview, gameplay and results screens');

    // Rating reveals the model, and the rating is saved as blind.
    await page.locator('input[name="rate-difficulty"][value="4"]').check();
    await page.locator('input[name="rate-matched"][value="yes"]').check();
    await page.locator('input[name="rate-fair"][value="yes"]').check();
    await page.locator('#rating-save').click();
    await page.waitForFunction(() => /made by/.test(document.getElementById('rating-status').textContent));
    assert.ok((await page.locator('#rating-status').innerText()).includes(label));
    assert.ok((await page.locator('#results-level').innerText()).includes(model));
    const runId = await page.evaluate(() => study.run.id);
    console.log('Saving the rating reveals the model');

    // CSV download of all saved runs, with the study request and blind rating.
    await page.locator('#results-hub').click();
    await page.locator('#hub-compare').click();
    await page.waitForFunction(() => ui.runs.length > 0);
    const [download] = await Promise.all([page.waitForEvent('download'),page.locator('#export-csv').click()]);
    assert.match(download.suggestedFilename(),/^level-runs-\d{4}-\d{2}-\d{2}\.csv$/);
    const csv = fs.readFileSync(await download.path(),'utf8').replace(/^﻿/,'');
    const [head,...rows] = csv.trim().split('\r\n');
    assert.match(head,/^run_id,created_at,requested_model,.*,study_request,prompt,.*,rated_difficulty,matched_request,fair,rated_blind,rules_version$/);
    const row = rows.find(line => line.startsWith(runId + ','));
    assert.ok(row,'Run missing from the CSV');
    assert.match(row,/,hard,S3,"?Create a hard level/);
    assert.match(row,/,4,yes,yes,yes,level-generation-/);
    console.log('CSV download has one row per saved run, including study request and blind rating');

    // Back to the player's own request: the form can be edited again.
    await page.locator('#compare-back').click();
    await page.evaluate(() => { prepareRequest('hub'); go('request'); });
    await page.locator('#study-request').selectOption('');
    assert.ok(await page.locator('#platforms').isEnabled());
    assert.ok(await page.locator('#surprise').isEnabled());
    console.log('Own request unlocks the form');
    assert.deepEqual(errors,[]);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
