/* The ten screens from the wireframes: navigation, saved progress, hub, results and comparison.
   One Phaser canvas is moved between the startup, preview and gameplay screens. */
const ui = {screen:null, paused:true, settingsReturn:'menu', compareReturn:'menu', requestReturn:'menu',
  playReturn:'hub', previewState:'idle', ratedSession:null, runs:[]};
const TARGETS = ['easy','medium','hard'];
const TITLE = {easy:'Easy', medium:'Medium', hard:'Hard'};
const SLOTS = {startup:'slot-startup', preview:'slot-preview', play:'slot-play'};

// Saved in the browser on this computer: level progress and text size. Never the API key.
const STORE_KEY = 'reach-the-door.v1';
let store = {};
try { store = JSON.parse(localStorage.getItem(STORE_KEY)) || {}; } catch { store = {}; }
function save() {
  try { localStorage.setItem(STORE_KEY,JSON.stringify(store)); } catch { /* progress still works for this visit */ }
}

// ---------- progress: three levels, each unlocked only by reaching the door of the one before ----------
const campaign = () => store.campaign || null;
function newCampaign() {
  store.campaign = {stages:TARGETS.map(target => ({target, run:null, done:false}))};
  save();
}
function currentIndex() { return campaign() ? campaign().stages.findIndex(stage => !stage.done) : -1; }
function stageState(i) {
  const stage = campaign()?.stages[i];
  if (!stage) return i === 0 ? 'next' : 'locked';
  if (stage.done) return 'done';
  return i === currentIndex() ? 'next' : 'locked';
}
const STATE_TEXT = {done:'Done', next:'Next', locked:'Locked'};
function stageOf(runId) { return campaign() ? campaign().stages.findIndex(stage => stage.run?.id === runId) : -1; }
function hasProgress() { return Boolean(campaign()?.stages.some(stage => stage.run || stage.done)); }

// ---------- moving between screens ----------
function go(name) {
  if (ui.screen === 'play' && name !== 'play') pauseGame();
  // A message from an earlier screen should not stay on the next one.
  if (Date.now() - (tell.at || 0) > 300) tell('');
  for (const section of document.querySelectorAll('.screen')) section.hidden = section.id !== 'screen-' + name;
  ui.screen = name;
  const slot = SLOTS[name];
  if (slot && el('game').parentElement.id !== slot) el(slot).appendChild(el('game'));
  if (game.input?.keyboard) game.input.keyboard.enabled = false;
  if (RENDER[name]) RENDER[name]();
  // The canvas was moved, so Phaser has to measure it again.
  requestAnimationFrame(() => { if (game.isBooted) game.scale.refresh(); });
  window.scrollTo(0,0);
}

// ---------- level map on the menu and hub ----------
const NODE_POS = [[20,75],[50,50],[80,25]];
function renderMap(box,clickable) {
  const lines = [0,1].map(i => '<line x1="' + NODE_POS[i][0] + '%" y1="' + NODE_POS[i][1] + '%" x2="' +
    NODE_POS[i+1][0] + '%" y2="' + NODE_POS[i+1][1] + '%" stroke="#000"/>').join('');
  box.innerHTML = '<svg aria-hidden="true">' + lines + '</svg>';
  TARGETS.forEach((target,i) => {
    const state = stageState(i);
    const playable = clickable && Boolean(campaign()?.stages[i].run);
    const node = document.createElement(playable ? 'button' : 'div');
    node.className = 'node';
    node.dataset.state = state;
    node.dataset.stage = String(i);
    node.style.left = NODE_POS[i][0] + '%';
    node.style.top = NODE_POS[i][1] + '%';
    node.innerHTML = (i+1) + '<br>' + STATE_TEXT[state];
    if (playable) {
      node.type = 'button';
      node.title = 'Play level ' + (i+1) + ' again';
      node.addEventListener('click',() => playStage(i));
    }
    box.append(node);
  });
}

// ---------- 01 startup and 02 menu ----------
el('start').addEventListener('click',() => go('menu'));
function renderMenu() {
  renderMap(el('menu-map'),false);
  el('continue').disabled = !campaign();
  el('new-game-confirm').hidden = true;
}
function startNewGame() {
  newCampaign();
  prepareRequest('menu');
  go('request');
}
el('new-game').addEventListener('click',() => {
  if (hasProgress()) el('new-game-confirm').hidden = false;
  else startNewGame();
});
el('new-game-yes').addEventListener('click',startNewGame);
el('new-game-no').addEventListener('click',() => { el('new-game-confirm').hidden = true; });
el('continue').addEventListener('click',() => go('hub'));
el('open-settings').addEventListener('click',() => { ui.settingsReturn = 'menu'; go('settings'); });
el('open-compare').addEventListener('click',() => { ui.compareReturn = 'menu'; go('compare'); });

// ---------- 03 settings ----------
function applyTextSize(size) {
  document.documentElement.dataset.textSize = size;
  el('text-size').value = size;
}
el('text-size').addEventListener('change',() => {
  store.textSize = el('text-size').value;
  save();
  applyTextSize(store.textSize);
});
el('settings-back').addEventListener('click',() => go(ui.settingsReturn));

// ---------- 04 level hub ----------
function renderHub() {
  renderMap(el('hub-map'),true);
  const c = campaign();
  const lines = !c ? ['No game in progress.'] : c.stages.map((stage,i) => 'Level ' + (i+1) + ' (' + TITLE[stage.target] + '): ' +
    {done:'complete', next:stage.run ? 'accepted, not finished yet' : 'available', locked:'locked'}[stageState(i)]);
  el('hub-progress').replaceChildren(...lines.map(text => Object.assign(document.createElement('li'),{textContent:text})));
  const done = Boolean(c) && currentIndex() < 0;
  el('hub-create').disabled = done;
  el('hub-create').textContent = done ? 'All levels complete' : 'Create next level';
}
// Plays a level that was already accepted, from the saved reply. No API call.
async function playStage(i) {
  const run = campaign()?.stages[i]?.run;
  if (!run) return;
  ui.playReturn = 'hub';
  if (study.run?.id === run.id) { startRun(study.run,study.source); go('play'); }
  else if (await loadSaved(run.id)) go('play');
}
el('hub-create').addEventListener('click',() => {
  if (!campaign()) newCampaign();
  prepareRequest('hub');
  go('request');
});
el('hub-menu').addEventListener('click',() => go('menu'));

// ---------- 05 level request ----------
function prepareRequest(from) {
  ui.requestReturn = from;
  // Each level starts from its target difficulty: easy, then medium, then hard.
  const i = currentIndex();
  if (i >= 0) document.querySelector('input[name="difficulty"][value="' + TARGETS[i] + '"]').checked = true;
}
function renderRequest() {
  const i = currentIndex();
  el('request-title').textContent = 'What would you like in ' + (campaign() && i >= 0 ? 'level ' + (i+1) : 'the next level') + '?';
}
// Fills the form with supported features only. It does not call the model.
el('surprise').addEventListener('click',() => {
  const pick = list => list[Math.floor(Math.random()*list.length)];
  el('platforms').value = pick(['3','4','5']);
  el('lava-count').value = pick(['1','2']);
  el('door').value = pick(['normal','high']);
  el('rising').checked = Math.random() < .3;
  el('tricks').checked = Math.random() < .3;
  el('request').value = pick(['Let me reach the door with a few simple jumps.','Make the last jump the hardest.',
    'Use the platforms to climb over the lava.']);
  syncForm();
});
el('request-back').addEventListener('click',() => go(ui.requestReturn === 'menu' && !hasProgress() ? 'menu' : 'hub'));
el('request-next').addEventListener('click',() => go('model'));

// ---------- 06 model and difficulty ----------
function renderModels(config) {
  el('model-choices').replaceChildren();
  for (const model of config.models || []) {
    const input = Object.assign(document.createElement('input'),{type:'radio', name:'model', value:model.id, checked:model.id === config.model});
    const label = document.createElement('label');
    label.append(input,' ' + model.label);
    el('model-choices').append(label,document.createElement('br'));
  }
}
function renderModel() { if (study.config) showConnection(); }
el('model-back').addEventListener('click',() => go('request'));
el('model-settings').addEventListener('click',() => { ui.settingsReturn = 'model'; go('settings'); });
el('generate').addEventListener('click',() => {
  if (study.busy || study.reviewing || !study.config?.configured) return;
  go('preview');
  generateLevel();
});

// ---------- 07 generation and preview ----------
const PREVIEW_STATUS = {loading:'Generating…', review:'Passed checks, waiting for your review', accepted:'Accepted, ready to play',
  rejected:'Rejected by you', invalid:'Rejected by the checks', error:'No level returned'};
function setPreview(state,info={}) {
  ui.previewState = state;
  const run = info.run;
  el('preview-state').textContent = PREVIEW_STATUS[state] || 'Waiting';
  const checks = state === 'loading' ? ['Checking the reply…']
    : state === 'invalid' ? ['Format, sizes and positions: failed']
    : state === 'error' ? ['No reply to check']
    : ['Format and fields: passed','Sizes and positions: passed'];
  checks.push('Route to the door: not tested (play it to find out)');
  el('preview-checks').replaceChildren(...checks.map(text => Object.assign(document.createElement('li'),{textContent:text})));
  el('preview-difficulty').textContent = TITLE[info.difficulty] || '–';
  el('preview-model').textContent = info.model ? modelLabel(info.model) : '–';
  el('preview-message').textContent = {
    review:'The level is locked until you accept it.',
    accepted:'You accepted this level. The checks do not prove the door can be reached.',
    rejected:'You rejected it (' + (info.reason || '') + '). Your previous level is back.',
    invalid:(info.message || 'The reply could not be loaded.') + ' Nothing was repaired.',
    error:info.message || 'No level was returned.'
  }[state] || '';
  el('review-box').hidden = state !== 'review';
  el('regenerate').hidden = state !== 'rejected';
  el('retry-generation').hidden = !['invalid','error'].includes(state);
  el('play-level').disabled = state !== 'accepted';
  el('edit-request').disabled = state === 'loading' || state === 'review';
  if (run && state !== 'loading') tell('');
}
function onAccepted(run) {
  const i = currentIndex();
  if (campaign() && i >= 0) {
    campaign().stages[i].run = {id:run.id, title:run.layout.title};
    save();
  }
}
el('edit-request').addEventListener('click',() => { if (!study.busy && !study.reviewing) go('request'); });
el('play-level').addEventListener('click',() => {
  if (ui.previewState !== 'accepted') return;
  ui.playReturn = 'hub';
  go('play');
});

// ---------- 08 gameplay ----------
function renderPlay() {
  const run = study.run, i = stageOf(run.id);
  el('play-title').textContent = (run.id === 'baseline' ? 'Practice' : i >= 0 ? 'Level ' + (i+1) : 'Saved level') + ' | Reach the door';
  el('leave-play').textContent = ui.playReturn === 'compare' ? 'Back to comparison' : 'Return to hub';
  updateHud();
  pauseGame(study.session?.started ? 'Paused' : 'Ready');
}
function pauseGame(title='Paused') {
  ui.paused = true;
  if (game.input?.keyboard) game.input.keyboard.enabled = false;
  if (scene()?.player) scene().pausePlay();
  if (ui.screen !== 'play') return;
  el('pause-title').textContent = title;
  el('pause-text').textContent = title === 'Ready' ? 'Press Start. The timer starts on your first move.' : 'Nothing moves until you resume.';
  el('resume').textContent = title === 'Ready' ? 'Start' : 'Resume';
  el('pause-overlay').hidden = false;
  el('resume').focus({preventScroll:true});
}
function resumeGame() {
  if (ui.screen !== 'play' || study.busy) return;
  ui.paused = false;
  el('pause-overlay').hidden = true;
  el('game').focus({preventScroll:true});
  game.input.keyboard.enabled = true;
  if (scene()?.player) scene().resumePlay();
}
// Retry keeps the same layout and the same trick platforms.
function retryLevel() {
  if (study.busy) return;
  ui.paused = false;
  el('pause-overlay').hidden = true;
  game.input.keyboard.enabled = true;
  scene().restartLevel(true);
  el('game').focus({preventScroll:true});
}
el('resume').addEventListener('click',resumeGame);
el('pause').addEventListener('click',() => pauseGame());
el('retry').addEventListener('click',retryLevel);
el('restart').addEventListener('click',retryLevel);
el('end-level').addEventListener('click',() => go('results'));
el('leave-play').addEventListener('click',() => go(ui.playReturn === 'compare' ? 'compare' : 'hub'));
document.addEventListener('keydown',event => {
  if (ui.screen !== 'play' || ui.paused || event.repeat) return;
  if (event.key === 'Escape' || event.key === 'p' || event.key === 'P') { event.preventDefault(); pauseGame(); }
});
window.addEventListener('blur',() => { if (ui.screen === 'play' && !ui.paused) pauseGame(); });
document.addEventListener('visibilitychange',() => { if (document.hidden && ui.screen === 'play' && !ui.paused) pauseGame(); });
// Called by the scene when the player touches the door. Nothing else completes a level.
function onLevelCompleted() {
  const run = study.run, session = study.session, i = stageOf(run.id);
  const time = session.started ? Number(session.seconds.toFixed(1)) : null;
  if (i >= 0) { campaign().stages[i].done = true; save(); }
  if (run.id !== 'baseline') {
    sendFeedback({kind:'play',completed:true,deaths:session.deaths,restarts:session.restarts,seconds:time},run.id)
      .catch(error => tell('Door reached, but the result could not be saved: ' + error.message,true));
  }
  setTimeout(() => { if (ui.screen === 'play' && study.run === run) go('results'); },900);
}

// ---------- 09 results and next level ----------
function renderResults() {
  const run = study.run, s = study.session, baseline = run.id === 'baseline';
  el('results-title').textContent = s.completed ? 'Level complete' : 'Level not finished';
  drawLayout(el('results-map'),run.layout);
  el('results-play').innerText = ['Time: ' + (s.started ? s.seconds.toFixed(1) + ' s' : 'not started'),
    'Deaths: ' + s.deaths, 'Restarts: ' + s.restarts, 'Door reached: ' + (s.completed ? 'Yes' : 'No')].join('\n');
  el('results-level').innerText = baseline ? 'Practice level (hand-written)'
    : ['Level: ' + run.layout.title, 'Model: ' + modelLabel(run.returned_model || run.requested_model),
      'Requested difficulty: ' + (TITLE[run.difficulty] || run.difficulty)].join('\n');
  el('rating-box').hidden = baseline;
  if (ui.ratedSession !== s) { resetRating(); ui.ratedSession = s; }
  const c = campaign();
  el('progression').textContent = TARGETS.map((target,n) => 'Level ' + (n+1) + ': ' + TITLE[target] +
    (c?.stages[n].done ? ' (done)' : '')).join(' -> ');
  el('results-next').disabled = !c || currentIndex() < 0;
}
el('results-hub').addEventListener('click',() => go('hub'));
el('results-replay').addEventListener('click',() => {
  // Same layout and trick platforms, new counters. No API call.
  startRun(study.run,study.source);
  go('play');
});
el('results-next').addEventListener('click',() => { prepareRequest('hub'); go('request'); });

// ---------- 10 model comparison ----------
const RESULT_TEXT = {valid:'Passed checks', invalid_output:'Rejected by checks', api_error:'No reply'};
function runLabel(run) {
  return savedDate(run.created_at) + ' · ' + modelLabel(run.returned_model || run.requested_model) + ' · ' +
    (RESULT_TEXT[run.status] || run.status) + (run.layout ? ' · ' + run.layout.title : '');
}
async function renderCompare() {
  try { ui.runs = (await api('/api/runs')).runs; }
  catch (error) { ui.runs = []; tell('Saved levels could not be read: ' + error.message,true); }
  ['a','b'].forEach((side,n) => {
    const select = el('compare-select-' + side), keep = select.value;
    select.replaceChildren(...ui.runs.map(run => new Option(runLabel(run),run.id)));
    select.value = ui.runs.some(run => run.id === keep) ? keep : (ui.runs[n]?.id || '');
  });
  showComparison();
}
function showComparison() {
  const pick = side => ui.runs.find(run => run.id === el('compare-select-' + side).value);
  const a = pick('a'), b = pick('b');
  el('compare-match').textContent = !ui.runs.length ? 'No saved levels yet. Generate a level first.'
    : !a || !b ? 'Pick two saved levels.'
    : a.prompt === b.prompt && a.difficulty === b.difficulty && a.rules_hash === b.rules_hash ? 'Same request: ' + a.prompt
    : 'Different requests or game rules, so this is not a fair comparison.';
  for (const [side,run] of [['a',a],['b',b]]) {
    const body = el('compare-' + side).querySelector('.compare-body');
    body.replaceChildren();
    if (!run) continue;
    const feedback = run.human_feedback || [];
    const plays = feedback.filter(f => f.kind === 'play' && f.completed);
    const ratings = feedback.filter(f => f.kind === 'rating');
    body.append(Object.assign(document.createElement('h2'),{textContent:modelLabel(run.returned_model || run.requested_model)}));
    if (run.layout) {
      const canvas = Object.assign(document.createElement('canvas'),{width:960,height:540});
      drawLayout(canvas,run.layout);
      body.append(canvas);
    }
    for (const text of ['Request: ' + run.prompt,
      'Difficulty: ' + (TITLE[run.difficulty] || run.difficulty),
      'Result: ' + (RESULT_TEXT[run.status] || run.status) + (run.validation_errors?.length ? ' (' + run.validation_errors.join(' ') + ')' : ''),
      'Door reached: ' + (plays.length ? 'Yes' : 'Not recorded'),
      'Player rating: ' + (ratings.length ? ratings.at(-1).difficulty + '/5' : 'Not rated')]) {
      body.append(Object.assign(document.createElement('p'),{textContent:text}));
    }
    const replay = Object.assign(document.createElement('button'),{type:'button', textContent:'Replay saved level', disabled:!run.replayable});
    replay.addEventListener('click',async () => {
      ui.playReturn = 'compare';
      if (await loadSaved(run.id)) go('play');
    });
    body.append(replay);
    if (!run.replayable) body.append(Object.assign(document.createElement('p'),{className:'note',
      textContent:run.layout ? 'Made under older game rules, so it cannot be replayed.' : 'There is no level to replay.'}));
  }
}
el('compare-select-a').addEventListener('change',showComparison);
el('compare-select-b').addEventListener('change',showComparison);
el('compare-back').addEventListener('click',() => go(ui.compareReturn));

// ---------- side view for results and comparison, drawn like the wireframes ----------
function drawLayout(canvas,layout) {
  const rules = study.config?.rules;
  if (!rules || !layout) return;
  const g = canvas.getContext('2d');
  const ground = rules.world.ground_y;
  const box = (x,y,w,h,fill) => { g.fillStyle = fill; g.fillRect(x,y,w,h); g.strokeRect(x,y,w,h); };
  g.fillStyle = '#fff';
  g.fillRect(0,0,960,540);
  g.strokeStyle = '#000';
  g.lineWidth = 3;
  box(0,ground,960,540-ground,'#ddd');
  for (const p of layout.platforms) box(p.x-p.width/2,p.y-p.height/2,p.width,p.height,'#ddd');
  for (const strip of layout.lava) box(strip.x-strip.width/2,ground-14,strip.width,14,'#e4572e');
  const door = {...rules.exit, y:layout.exit_y ?? rules.exit.y};
  if (door.y+door.height/2 < ground) box(door.x-64,door.y+door.height/2,128,16,'#ddd');
  if (layout.rising_lava?.enabled) {
    const ledge = rules.rising_lava.start_ledge;
    box(ledge.x-ledge.width/2,ledge.top,ledge.width,16,'#ddd');
    const top = ground-layout.rising_lava.max_height;
    g.setLineDash([14,10]);
    g.beginPath(); g.moveTo(0,top); g.lineTo(960,top); g.stroke();
    g.setLineDash([]);
  }
  box(door.x-door.width/2,door.y-door.height/2,door.width,door.height,'#fff');
  const player = rules.player, py = player.spawn_y-(layout.rising_lava?.enabled ? 34 : 0);
  box(player.spawn_x-player.width/2,py-player.height/2,player.width,player.height,'#fff');
  g.fillStyle = '#000';
  g.font = '24px Arial';
  g.textAlign = 'center';
  g.fillText('Door',door.x,door.y+8);
  g.fillText('P',player.spawn_x,py+8);
  g.textAlign = 'left';
  g.fillText(layout.title + (layout.rising_lava?.enabled ? ' (dashed line: highest lava)' : ''),20,36);
}

const RENDER = {menu:renderMenu, hub:renderHub, request:renderRequest, model:renderModel, play:renderPlay,
  results:renderResults, compare:renderCompare};
// Called by game.js once the server has sent the game rules and models.
function onConfigReady() {
  if (RENDER[ui.screen]) RENDER[ui.screen]();
  game.scale.refresh();
}
applyTextSize(store.textSize || 'normal');
go('startup');
