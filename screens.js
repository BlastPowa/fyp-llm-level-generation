/* The ten screens from the wireframes: navigation, saved progress, hub, results and comparison.
   One Phaser canvas is moved between the startup, preview and gameplay screens. */
// The *Return fields are the screens that each Back button goes to.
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
// The first level not finished yet, or -1.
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
  if (Date.now() - toldAt > 300) tell('');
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
    NODE_POS[i+1][0] + '%" y2="' + NODE_POS[i+1][1] + '%" stroke="#2f6f73" stroke-width="3" stroke-dasharray="8 6"/>').join('');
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
  // The player stands on the level that is up next.
  const here = TARGETS.findIndex((t,i) => stageState(i) === 'next');
  if (here >= 0 && SPRITES.hero) {
    const hero = Object.assign(document.createElement('img'),{className:'hero',src:SPRITES.hero,alt:''});
    hero.style.left = NODE_POS[here][0] + '%';
    hero.style.top = 'calc(' + NODE_POS[here][1] + '% - 26px)';
    box.append(hero);
  }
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
  if (study.run?.id === run.id) { startRun(study.run); go('play'); }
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
  el('rising').checked = Math.random() < .7;
  el('moving').checked = Math.random() < .5;
  el('reacting').checked = Math.random() < .5;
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
    label.dataset.model = model.id;
    label.append(input,' ' + model.label,Object.assign(document.createElement('span'),{className:'model-key note'}));
    el('model-choices').append(label,document.createElement('br'));
  }
}
function renderModel() { if (study.config) showConnection(); }
el('model-choices').addEventListener('change',renderModel);
el('model-back').addEventListener('click',() => go('request'));
el('model-settings').addEventListener('click',() => { ui.settingsReturn = 'model'; go('settings'); });
el('generate').addEventListener('click',() => {
  if (study.busy || study.reviewing || !modelReady()) return;
  go('preview');
  generateLevel();
});

// ---------- 07 generation and preview ----------
const PREVIEW_STATUS = {loading:'Generating…', review:'Passed checks, waiting for your review', accepted:'Accepted, ready to play',
  rejected:'Rejected by you', invalid:'Rejected by the checks', error:'No level returned'};
const CHOICE_NAMES = {platforms:'platform count', lava_pits:'lava pit count', rising_lava:'rising lava',
  moving_platforms:'moving platforms', reacting_platforms:'reacting platforms', door:'door height'};
function setPreview(state,info={}) {
  ui.previewState = state;
  const run = info.run;
  el('preview-state').textContent = PREVIEW_STATUS[state] || 'Waiting';
  const checks = state === 'loading' ? ['Checking the reply…']
    : state === 'invalid' ? ['!Format, sizes and positions: failed']
    : state === 'error' ? ['No reply to check']
    : ['Format and fields: passed','Sizes and positions: passed'];
  // Did the reply give what the user picked? Shown and recorded; the level is not changed.
  const missed = Object.entries(run?.choice_checks || {}).filter(([,ok]) => !ok).map(([k]) => CHOICE_NAMES[k]);
  if (run?.choice_checks && Object.keys(run.choice_checks).length && state !== 'loading')
    checks.push(missed.length ? '!Matches your choices: no, ' + missed.join(', ') + ' differ' : 'Matches your choices: yes');
  checks.push('Route to the door: not tested (play it to find out)');
  el('preview-checks').replaceChildren(...checks.map(text => Object.assign(document.createElement('li'),
    {textContent:text.replace(/^!/,''), className:text.startsWith('!') ? 'fail' : ''})));
  el('preview-difficulty').textContent = TITLE[info.difficulty] || '–';
  el('preview-model').textContent = info.model ? modelLabel(info.model) : '–';
  el('preview-message').textContent = {
    review:'The level is locked until you accept it.',
    accepted:'You accepted this level. The checks do not prove the door can be reached.',
    rejected:'You rejected it (' + (info.reason || '') + '). Your previous level is back.',
    invalid:(info.message || 'The reply could not be loaded.') + ' Nothing was repaired.',
    error:info.message || 'No level was returned.'
  }[state] || '';
  if (['loading','rejected','invalid','error'].includes(state)) el('build-log').replaceChildren();
  el('build-box').hidden = !el('build-log').children.length;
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
// Retry keeps the same layout; moving platforms start again from where they began.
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
    : ['Level: ' + run.layout.title, 'Model: ' + runModel(run),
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
  // Same layout, new counters. No API call.
  startRun(study.run);
  go('play');
});
el('results-next').addEventListener('click',() => { prepareRequest('hub'); go('request'); });

// ---------- 10 model comparison ----------
const RESULT_TEXT = {valid:'Passed checks', invalid_output:'Rejected by checks', api_error:'No reply'};
function runLabel(run) {
  const set = DATA_SETS.find(s => s.id === run.data_set);
  return savedDate(run.created_at) + ' · ' + (set ? set.name + ' set · ' : '') + runModel(run) + ' · ' +
    (RESULT_TEXT[run.status] || run.status) + (run.layout ? ' · ' + run.layout.title : '');
}
async function renderCompare() {
  try { ui.runs = (await api('/api/runs')).runs; }
  catch (error) { ui.runs = []; tell('Saved levels could not be read: ' + error.message,true); }
  showSetsRequest();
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
    el('compare-' + side).querySelector('.compare-body').replaceChildren(...(run ? compareCard(run) : []));
  }
}
// One side of the comparison: model, side view, request, result, play and rating, and a replay button.
function compareCard(run) {
  const feedback = run.human_feedback || [];
  const reached = feedback.some(f => f.kind === 'play' && f.completed);
  const ratings = feedback.filter(f => f.kind === 'rating');
  const card = [Object.assign(document.createElement('h2'),{textContent:runModel(run)})];
  if (run.layout) {
    const canvas = Object.assign(document.createElement('canvas'),{width:960,height:540});
    drawLayout(canvas,run.layout);
    card.push(canvas);
  }
  for (const text of ['Request: ' + run.prompt,
    'Difficulty: ' + (TITLE[run.difficulty] || run.difficulty),
    'Result: ' + (RESULT_TEXT[run.status] || run.status) + (run.validation_errors?.length ? ' (' + run.validation_errors.join(' ') + ')' : ''),
    'Door reached: ' + (reached ? 'Yes' : 'Not recorded'),
    'Player rating: ' + (ratings.length ? ratings.at(-1).difficulty + '/5' : 'Not rated')]) {
    card.push(Object.assign(document.createElement('p'),{textContent:text}));
  }
  const replay = Object.assign(document.createElement('button'),{type:'button', textContent:'Replay saved level', disabled:!run.replayable});
  replay.addEventListener('click',async () => {
    ui.playReturn = 'compare';
    if (await loadSaved(run.id)) go('play');
  });
  card.push(replay);
  if (!run.replayable) card.push(Object.assign(document.createElement('p'),{className:'note',
    textContent:run.layout ? 'Made under older game rules, so it cannot be replayed.' : 'There is no level to replay.'}));
  return card;
}
el('compare-select-a').addEventListener('change',showComparison);
el('compare-select-b').addEventListener('change',showComparison);
el('compare-back').addEventListener('click',() => go(ui.compareReturn));

// ---------- three data sets: the same request to Gemini, then GPT, then Claude ----------
const DATA_SETS = [{id:'gemini', name:'Gemini', model:'gemini-3.5-flash-lite'},
  {id:'gpt', name:'GPT', model:'gpt-5.4-mini-2026-03-17'}, {id:'claude', name:'Claude', model:'claude-haiku-4-5-20251001'}];
// The request comes from the level request screen, so every set gets exactly the same words.
function setsRequest() {
  const picked = choices(), level = difficulty();
  return {picked, level, prompt:buildPrompt(picked,level)};
}
function showSetsRequest() {
  const {level,prompt} = setsRequest();
  el('sets-request').textContent = 'Request (' + TITLE[level] + '): ' + prompt + ' Change it on the level request screen.';
}
// Token counts are named differently by each company.
function tokenText(usage={}) {
  const input = usage.input_tokens ?? usage.prompt_tokens ?? usage.promptTokenCount;
  const output = usage.output_tokens ?? usage.completion_tokens ?? usage.candidatesTokenCount;
  return input == null ? '–' : input + ' / ' + output;
}
function setRow(set,run,result) {
  const row = document.createElement('tr');
  const level = document.createElement('td');
  if (run?.status === 'valid') {
    const play = Object.assign(document.createElement('button'),{type:'button', textContent:'Play'});
    play.addEventListener('click',async () => {
      ui.playReturn = 'compare';
      if (await loadSaved(run.id)) go('play');
    });
    level.append(play);
  } else level.textContent = '–';
  const cells = [set.name, modelLabel(set.model), result,
    run?.latency_ms != null ? (run.latency_ms/1000).toFixed(1) + ' s' : '–', tokenText(run?.usage)];
  row.append(...cells.map(text => Object.assign(document.createElement('td'),{textContent:text})), level);
  return row;
}
el('run-sets').addEventListener('click',async () => {
  if (study.busy || study.reviewing) return;
  const {picked,level,prompt} = setsRequest();
  const body = el('sets-table').querySelector('tbody');
  body.replaceChildren();
  el('sets-table').hidden = false;
  el('run-sets').disabled = true;
  try {
    for (const set of DATA_SETS) {
      el('run-sets').textContent = 'Waiting for ' + set.name + '…';
      if (!providerOf(set.model)?.configured) { body.append(setRow(set,null,'Skipped: no API key saved')); continue; }
      try {
        const run = await api('/api/generate',{prompt,difficulty:level,model:set.model,choices:picked,data_set:set.id});
        const errors = (run.validation_errors || []).join(' ');
        body.append(setRow(set,run,run.status === 'valid' ? 'Passed checks'
          : run.status === 'api_error' ? 'No reply: ' + (run.error || 'API error') : 'Rejected: ' + errors));
      } catch (error) {
        body.append(setRow(set,null,'No reply: ' + (error.message || error)));
      }
    }
  } finally {
    el('run-sets').disabled = false;
    el('run-sets').textContent = 'Run Gemini, then GPT, then Claude';
    await renderCompare();
  }
});

// ---------- side view for results and comparison, drawn with the game's sprites ----------
const SPRITES = {};
// Same colours as the Phaser scene: Phaser's tint multiplies the image by a colour, so this does too.
function tinted(img,colour) {
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const g = c.getContext('2d');
  g.drawImage(img,0,0);
  g.globalCompositeOperation = 'multiply';
  g.fillStyle = colour;
  g.fillRect(0,0,c.width,c.height);
  g.globalCompositeOperation = 'destination-in';
  g.drawImage(img,0,0);
  return c;
}
const spritesReady = Promise.all([['player','#4ca9bf'],['brick','#526c7a'],['door','#ffd89d']].map(([name,colour]) =>
  new Promise(done => {
    const img = new Image();
    img.onload = () => { SPRITES[name] = tinted(img,colour); done(); };
    img.onerror = done;
    img.src = 'assets/' + name + '.png';
  }))).then(() => {
  if (SPRITES.player) SPRITES.hero = SPRITES.player.toDataURL();
  if (['menu','hub'].includes(ui.screen)) RENDER[ui.screen]();
});

function drawLayout(canvas,layout) {
  const rules = study.config?.rules;
  if (!rules || !layout) return;
  if (!SPRITES.brick) { spritesReady.then(() => SPRITES.brick && drawLayout(canvas,layout)); return; }
  const g = canvas.getContext('2d');
  const ground = rules.world.ground_y;
  const circle = (x,y,r) => { g.beginPath(); g.arc(x,y,r,0,Math.PI*2); g.fill(); };
  // A brick block with the teal cap, like addSolid() in game.js (x and y are the centre).
  const bricks = (x,y,w,h) => {
    g.save();
    g.translate(x-w/2,y-h/2);
    g.fillStyle = g.createPattern(SPRITES.brick,'repeat'); g.fillRect(0,0,w,h);
    g.fillStyle = '#73d2b4'; g.fillRect(0,0,w,4);
    g.restore();
  };
  // Sky, hills and clouds from paintBackground()
  g.fillStyle = '#ddecdf'; g.fillRect(0,0,960,540);
  g.fillStyle = '#c9dfd1'; circle(130,390,160); circle(470,430,230); circle(820,390,190);
  g.fillStyle = '#eaf3e6'; g.fillRect(110,105,150,24); g.fillRect(615,135,170,24);
  g.fillStyle = '#aacbbc'; g.fillRect(0,425,960,35);
  bricks(480,500,960,80);
  for (const p of layout.platforms) {
    // A moving platform shows its whole path as a faint track, as in the game.
    if (isMoving(p)) {
      const w = p.width+(p.move.axis === 'x' ? 2*p.move.distance : 0), h = p.height+(p.move.axis === 'y' ? 2*p.move.distance : 0);
      g.fillStyle = 'rgba(115,210,180,.12)'; g.fillRect(p.x-w/2,p.y-h/2,w,h);
      g.strokeStyle = 'rgba(47,111,115,.45)'; g.lineWidth = 2; g.strokeRect(p.x-w/2,p.y-h/2,w,h);
    }
    bricks(p.x,p.y,p.width,p.height);
  }
  // Lava pools, drawn as paintPool() in game.js
  for (const {x,width} of layout.lava) {
    const left = x-width/2;
    g.fillStyle = 'rgba(255,179,92,.25)'; g.fillRect(left,436,width,18);
    g.fillStyle = '#2e3f48'; g.fillRect(left-3,458,width+6,42);
    g.fillStyle = '#ce452e'; g.fillRect(left,454,width,42);
    g.fillStyle = '#f16c45'; g.fillRect(left,454,width,14);
    g.fillStyle = '#ffb35c'; circle(x-width/4,474,3); circle(x+width/5,482,4); circle(x,490,2);
    g.strokeStyle = '#ffd875'; g.lineWidth = 3; g.beginPath();
    for (let dx=0; dx<=width; dx+=8) g.lineTo(left+dx,454+Math.sin(dx/6)*1.5);
    g.stroke();
  }
  const door = {...rules.exit, y:layout.exit_y ?? rules.exit.y};
  if (door.y+door.height/2 < ground) bricks(door.x,door.y+door.height/2+8,128,16);
  const flood = layout.rising_lava?.enabled;
  if (flood) {
    const ledge = rules.rising_lava.start_ledge;
    bricks(ledge.x,ledge.top+8,ledge.width,16);
  }
  g.fillStyle = 'rgba(137,211,188,.35)';
  g.fillRect(door.x-door.width/2-6,door.y-door.height/2-6,door.width+12,door.height+12);
  g.imageSmoothingEnabled = false;
  if (SPRITES.door) g.drawImage(SPRITES.door,door.x-door.width/2,door.y-door.height/2,door.width,door.height);
  // Feet on the ground, or on the start ledge when the lava rises, as in the game.
  const floor = flood ? rules.rising_lava.start_ledge.top : ground;
  if (SPRITES.player) g.drawImage(SPRITES.player,rules.player.spawn_x-16,floor-48,32,48);
  g.fillStyle = '#345b63'; g.font = '16px Arial'; g.textAlign = 'center';
  g.fillText('EXIT',door.x,door.y-58);
  if (flood) {
    // How high the lava can climb, see-through so the platforms still show.
    const top = ground-layout.rising_lava.max_height;
    g.fillStyle = 'rgba(206,69,46,.28)'; g.fillRect(0,top,960,540-top);
    g.fillStyle = '#ffd875'; g.fillRect(0,top-2,960,4);
    g.fillStyle = '#883c27'; g.textAlign = 'right';
    g.fillText('highest the lava rises',940,top-10);
  }
  g.fillStyle = '#345b63'; g.font = '22px Arial'; g.textAlign = 'left';
  g.fillText(layout.title,26,40);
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
