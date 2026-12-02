/* The ten screens around the game: navigation, local progress, hub, results and comparison.
   One Phaser canvas is moved between the startup, preview and gameplay screens. */
const ui = {screen:null, paused:true, settingsReturn:'menu', compareReturn:'menu', requestReturn:'menu',
  playReturn:'hub', previewState:'idle', ratedSession:null, runs:[]};
const TARGETS = ['easy','medium','hard'];
const TITLE = {easy:'Easy', medium:'Medium', hard:'Hard'};
const SLOTS = {startup:'slot-startup', preview:'slot-preview', play:'slot-play'};

// Local progress and preferences. Never API keys: those stay encrypted on the server side.
const STORE_KEY = 'reach-the-door.v1';
const store = (() => { try { return JSON.parse(localStorage.getItem(STORE_KEY)) || {}; } catch { return {}; } })();
store.prefs ||= {};
store.draft ||= {};
function save() { try { localStorage.setItem(STORE_KEY,JSON.stringify(store)); } catch { /* progress still works for this visit */ } }

// ---------- campaign: three requested stages, unlocked only by reaching the door ----------
const campaign = () => store.campaign || null;
function newCampaign() {
  store.campaign = {started:new Date().toISOString(), stages:TARGETS.map(target => ({target, run:null, done:false, best:null}))};
  save();
}
function currentIndex() { return campaign() ? campaign().stages.findIndex(stage => !stage.done) : -1; }
function stageState(i) {
  const c = campaign(), stage = c?.stages[i];
  if (!stage) return 'locked';
  if (stage.done) return 'done';
  if (i !== currentIndex()) return 'locked';
  return stage.run ? 'ready' : 'next';
}
const STATE_TEXT = {done:'Done', next:'Next', ready:'Ready to play', locked:'Locked'};
function stageOf(runId) { return campaign() ? campaign().stages.findIndex(stage => stage.run?.id === runId) : -1; }
function hasProgress() { return Boolean(campaign()?.stages.some(stage => stage.run || stage.done)); }
const seconds = s => s == null ? 'Not recorded' : s.toFixed(1) + ' s';

// ---------- navigation ----------
function go(name) {
  if (ui.screen === 'play' && name !== 'play') pauseGame();
  // A message from an earlier screen should not linger; one set just before this move stays.
  if (Date.now() - (tell.at || 0) > 300) tell('');
  for (const section of document.querySelectorAll('.screen')) section.hidden = section.id !== 'screen-' + name;
  ui.screen = name;
  const slot = SLOTS[name];
  if (slot && el('game').parentElement.id !== slot) el(slot).appendChild(el('game'));
  document.title = el('screen-' + name).dataset.title + ' · Reach the door';
  if (game.input?.keyboard) game.input.keyboard.enabled = false;
  (RENDER[name] || (() => {}))();
  // The canvas was hidden or moved, so Phaser has to measure it again.
  requestAnimationFrame(() => { if (game.isBooted) game.scale.refresh(); });
  window.scrollTo(0,0);
  el('screen-' + name).querySelector('h1')?.focus({preventScroll:true});
}

// ---------- level map (menu and hub) ----------
const NODE_POS = [[18,72],[50,48],[82,24]];
function renderMap(box,interactive) {
  box.replaceChildren();
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 100 100');
  svg.setAttribute('preserveAspectRatio','none');
  svg.setAttribute('aria-hidden','true');
  for (let i=0; i<2; i++) {
    const line = document.createElementNS('http://www.w3.org/2000/svg','line');
    const [x1,y1] = NODE_POS[i], [x2,y2] = NODE_POS[i+1];
    Object.entries({x1,y1,x2,y2,stroke:stageState(i) === 'done' ? '#2f6f73' : '#9db3b0','stroke-width':1.2,
      'stroke-dasharray':stageState(i) === 'done' ? '0' : '3 2','vector-effect':'non-scaling-stroke'})
      .forEach(([k,v]) => line.setAttribute(k,v));
    svg.append(line);
  }
  const ground = document.createElement('div');
  ground.className = 'ground';
  box.append(svg,ground);
  TARGETS.forEach((target,i) => {
    const state = campaign() ? stageState(i) : (i === 0 ? 'next' : 'locked');
    const playable = interactive && (state === 'done' || state === 'ready');
    const node = document.createElement(interactive ? 'button' : 'div');
    node.className = 'map-node';
    node.dataset.state = state;
    node.dataset.stage = String(i);
    node.style.left = NODE_POS[i][0] + '%';
    node.style.top = NODE_POS[i][1] + '%';
    node.innerHTML = '<b>' + (i+1) + '</b>' + TITLE[target] + '<br>' + STATE_TEXT[state];
    if (interactive) {
      node.type = 'button';
      node.disabled = !playable;
      node.setAttribute('aria-label','Level ' + (i+1) + ', ' + TITLE[target] + ', ' + STATE_TEXT[state] + (playable ? '. Play it.' : ''));
      if (playable) node.addEventListener('click',() => playStage(i));
    }
    box.append(node);
  });
}
function progressLines() {
  const c = campaign();
  if (!c) return ['No game in progress.'];
  return c.stages.map((stage,i) => {
    const state = stageState(i), name = 'Level ' + (i+1) + ' (' + TITLE[stage.target] + ')';
    if (state === 'done') return name + ': complete' + (stage.best ? ' — ' + plural(stage.best.deaths,'death') + ', ' + seconds(stage.best.seconds) : '');
    if (state === 'ready') return name + ': ready to play — ' + stage.run.title;
    if (state === 'next') return name + ': available';
    return name + ': locked';
  });
}

// ---------- 01 startup and 02 menu ----------
el('start').addEventListener('click',() => go('menu'));
function renderMenu() {
  renderMap(el('menu-map'),false);
  const c = campaign();
  el('menu-progress').textContent = c ? progressLines().join(' · ') : 'No game in progress yet.';
  el('continue').disabled = !c;
  el('continue-note').textContent = c ? '' : 'No saved game yet. Choose New game to start.';
  el('new-game-confirm').hidden = true;
}
function startNewGame() {
  newCampaign();
  prepareRequest('menu');
  go('request');
}
el('new-game').addEventListener('click',() => {
  if (hasProgress()) { el('new-game-confirm').hidden = false; el('new-game-yes').focus(); }
  else startNewGame();
});
el('new-game-yes').addEventListener('click',startNewGame);
el('new-game-no').addEventListener('click',() => { el('new-game-confirm').hidden = true; el('new-game').focus(); });
el('continue').addEventListener('click',() => { if (campaign()) go('hub'); });
el('open-settings').addEventListener('click',() => { ui.settingsReturn = 'menu'; go('settings'); });
el('open-compare').addEventListener('click',() => { ui.compareReturn = 'menu'; go('compare'); });

// ---------- 03 settings ----------
function applyTextSize(size) {
  document.documentElement.dataset.textSize = size;
  const radio = document.querySelector('input[name="text-size"][value="' + size + '"]');
  if (radio) radio.checked = true;
}
for (const radio of document.querySelectorAll('input[name="text-size"]')) {
  radio.addEventListener('change',() => { store.prefs.textSize = radio.value; save(); applyTextSize(radio.value); });
}
el('settings-back').addEventListener('click',() => go(ui.settingsReturn));

// ---------- 04 level hub ----------
function renderHub() {
  renderMap(el('hub-map'),true);
  el('hub-progress').replaceChildren(...progressLines().map(text => Object.assign(document.createElement('li'),{textContent:text})));
  const c = campaign(), i = currentIndex();
  el('hub-play').hidden = !(c && i >= 0 && c.stages[i].run);
  el('hub-play').textContent = 'Play level ' + (i+1);
  el('hub-create').disabled = Boolean(c) && i < 0;
  el('hub-create').textContent = !c ? 'New game' : i < 0 ? 'All levels complete'
    : c.stages[i].run ? 'Create a different level ' + (i+1) : 'Create level ' + (i+1);
  el('hub-note').textContent = !c ? 'Start a game to create your first level.'
    : i < 0 ? 'All three levels are complete. Start a new game from the menu to go again.'
    : 'Level ' + (i+1) + ' asks for a ' + c.stages[i].target + ' level. That is a request, not a measured difficulty.';
}
async function playStage(i) {
  const run = campaign()?.stages[i]?.run;
  if (!run) return;
  ui.playReturn = 'hub';
  if (study.run?.id === run.id) { startRun(study.run,study.source); go('play'); return; }
  if (await loadSaved(run.id)) go('play');
}
el('hub-play').addEventListener('click',() => playStage(currentIndex()));
el('hub-create').addEventListener('click',() => {
  if (!campaign()) newCampaign();
  if (currentIndex() < 0) return;
  prepareRequest('hub');
  go('request');
});
el('hub-practice').addEventListener('click',() => {
  startRun({id:'baseline',layout:study.config.baseline},'practice');
  ui.playReturn = 'hub';
  go('play');
});
el('replay-load').addEventListener('click',async () => {
  ui.playReturn = 'hub';
  if (await loadSaved(el('replay').value)) go('play');
});
el('hub-menu').addEventListener('click',() => go('menu'));
el('hub-compare').addEventListener('click',() => { ui.compareReturn = 'hub'; go('compare'); });

// ---------- 05 request ----------
function stageLabel() {
  const i = currentIndex(), c = campaign();
  return c && i >= 0 ? 'Level ' + (i+1) + ' · target: ' + TITLE[c.stages[i].target] : 'Free level';
}
function prepareRequest(from) {
  ui.requestReturn = from;
  const i = currentIndex(), c = campaign();
  // A new stage starts from its target difficulty; the rest of the draft is kept for the player to edit.
  if (c && i >= 0 && store.draft.stage !== i) {
    const radio = document.querySelector('input[name="difficulty"][value="' + c.stages[i].target + '"]');
    if (radio) radio.checked = true;
    store.draft.stage = i;
    saveDraft();
  }
  syncForm();
}
function renderRequest() {
  const i = currentIndex();
  el('request-stage').textContent = stageLabel();
  el('request-title').textContent = campaign() && i >= 0 ? 'What would you like in level ' + (i+1) + '?' : 'What would you like in the next level?';
}
const SURPRISE = {
  easy:{platforms:[3,4], lava:[0,1], high:0, rising:0, tricks:0,
    notes:['Leave a straightforward route to the door.','Keep the jumps short and even.']},
  medium:{platforms:[4,5], lava:[1,2], high:.5, rising:.4, tricks:.3,
    notes:['Make the last jump a little harder than the first.','Use the platforms to climb over the lava.']},
  hard:{platforms:[5,6], lava:[2,3], high:1, rising:.8, tricks:.8,
    notes:['Make the climb tight but possible.','Put the trickiest jump near the door.']}
};
// Fills the form from the supported features only. It does not call the model.
el('surprise').addEventListener('click',() => {
  const pick = list => list[Math.floor(Math.random()*list.length)];
  const plan = SURPRISE[difficulty()];
  el('platforms').value = String(pick(plan.platforms));
  el('lava-count').value = String(pick(plan.lava));
  el('rising').checked = Math.random() < plan.rising;
  el('tricks').checked = Math.random() < plan.tricks;
  el('door').value = el('rising').checked || Math.random() < plan.high ? 'high' : 'normal';
  el('request').value = pick(plan.notes);
  syncForm();
  saveDraft();
  tell('Request filled in. Change anything you like before you continue.');
});
// Study requests: four fixed requests from easy to hard. Every model gets the same wording, so runs can be compared.
const STUDY = [
  {id:'S1', difficulty:'easy', platforms:'3', lava:'1', door:'normal', rising:false, tricks:false},
  {id:'S2', difficulty:'medium', platforms:'4', lava:'2', door:'high', rising:false, tricks:false},
  {id:'S3', difficulty:'hard', platforms:'5', lava:'3', door:'high', rising:false, tricks:true},
  {id:'S4', difficulty:'hard', platforms:'5', lava:'2', door:'high', rising:true, tricks:false}
];
const studyChoices = r => ({platforms:Number(r.platforms), lava:Number(r.lava), rising_lava:r.rising,
  trick_platforms:r.tricks, door:r.door, notes:''});
function studyLabel(r) {
  return 'Study ' + r.id.slice(1) + ' · ' + TITLE[r.difficulty] + ': ' + plural(Number(r.platforms),'platform') + ', ' +
    plural(Number(r.lava),'lava pit') + (r.rising ? ', rising lava' : '') + (r.tricks ? ', trick platforms' : '') +
    (r.door === 'high' ? ', high door' : '');
}
for (const r of STUDY) el('study-request').add(new Option(studyLabel(r),r.id));
// Called by syncForm: puts the study request's values back in the form and returns it, or null for the player's own request.
function applyStudyRequest() {
  const r = STUDY.find(item => item.id === el('study-request').value);
  el('study-note').hidden = !r;
  el('study-request').disabled = study.busy;
  if (!r) return null;
  el('platforms').value = r.platforms;
  el('lava-count').value = r.lava;
  el('door').value = r.door;
  el('rising').checked = r.rising;
  el('tricks').checked = r.tricks;
  el('request').value = '';
  const radio = document.querySelector('input[name="difficulty"][value="' + r.difficulty + '"]');
  if (radio) radio.checked = true;
  return r;
}
el('study-request').addEventListener('change',() => { syncForm(); saveDraft(); });
el('request-back').addEventListener('click',() => go(ui.requestReturn === 'menu' && !hasProgress() ? 'menu' : 'hub'));
el('request-next').addEventListener('click',() => go('model'));

// ---------- 06 model and difficulty ----------
function renderModels(config) {
  const box = el('model-choices');
  box.replaceChildren();
  const wanted = store.draft.model;
  const known = (config.models || []).map(model => model.id);
  for (const model of config.models || []) {
    const label = document.createElement('label');
    label.innerHTML = '<input type="radio" name="model"><span><b></b><small></small></span>';
    label.querySelector('input').value = model.id;
    label.querySelector('b').textContent = model.label;
    label.querySelector('small').textContent = model.id;
    box.append(label);
  }
  // Models from the other provider are shown but cannot be picked: this server only talks to one provider.
  const other = config.provider === 'openai' ? 'Claude models' : 'OpenAI GPT models';
  const off = document.createElement('label');
  off.className = 'unavailable';
  off.innerHTML = '<input type="radio" name="model" disabled data-unavailable><span><b></b><small></small></span>';
  off.querySelector('input').value = '';
  off.querySelector('b').textContent = other + ' — unavailable';
  off.querySelector('small').textContent = 'This server was started for ' + config.provider_name +
    '. Start it with the ' + (config.provider === 'openai' ? 'Claude' : 'OpenAI') + ' provider to use them.';
  box.append(off);
  const choice = known.includes(wanted) ? wanted : config.model;
  if (wanted && !known.includes(wanted)) tell('Your earlier model choice (' + wanted + ') is not available on this server. ' + modelLabel(choice) + ' is selected instead.',true);
  const radio = [...box.querySelectorAll('input')].find(input => input.value === choice);
  if (radio) radio.checked = true;
  for (const input of box.querySelectorAll('input')) input.addEventListener('change',saveDraft);
}
function blindPick() {
  const models = (study.config?.models || []).map(model => model.id);
  return store.prefs.blind && models.length ? models[Math.floor(Math.random()*models.length)] : null;
}
el('blind').checked = Boolean(store.prefs.blind);
el('blind').addEventListener('change',() => { store.prefs.blind = el('blind').checked; save(); });
function renderModel() {
  el('model-fieldset').hidden = Boolean(store.prefs.blind);
  el('blind-note').hidden = !store.prefs.blind;
  const c = campaign(), i = currentIndex();
  el('model-stage').textContent = stageLabel();
  const target = c && i >= 0 ? c.stages[i].target : null;
  el('difficulty-note').textContent = (target ? 'Level ' + (i+1) + ' target: ' + TITLE[target] + '. ' : '') +
    'Later levels ask for harder levels in the same world. This is what will be asked for, not a guarantee of how hard the level turns out.' +
    (target && difficulty() !== target ? ' You picked ' + TITLE[difficulty()] + ' instead of the target.' : '');
  syncForm();
  if (study.config) showConnection();
}
for (const input of document.querySelectorAll('input[name="difficulty"]')) input.addEventListener('change',() => { saveDraft(); if (ui.screen === 'model') renderModel(); });
el('model-back').addEventListener('click',() => go('request'));
el('model-settings').addEventListener('click',() => { ui.settingsReturn = 'model'; go('settings'); });
el('generate').addEventListener('click',() => {
  if (study.busy || study.reviewing || !study.config?.configured) return;
  go('preview');
  generateLevel();
});

// ---------- 07 generation and preview ----------
function setPreview(state,info={}) {
  ui.previewState = state;
  const run = info.run;
  const pill = el('preview-state');
  const STATES = {
    loading:['Generating','busy'], review:['Passed checks','good'], accepted:['Ready to play — route not yet tested','good'],
    rejected:['Rejected by you','bad'], invalid:['Rejected by checks','bad'], error:['No level returned','bad']};
  [pill.textContent,pill.dataset.tone] = STATES[state] || ['Waiting',''];
  const checks = {
    loading:[['wait','Reply format and fields'],['wait','Sizes and positions within the limits']],
    invalid:[['fail','Format, sizes or positions: ' + (run?.validation_errors || []).join(' ')]],
    error:[['untested','No reply to check']],
  }[state] || [['pass','Reply format and fields'],['pass','Sizes and positions within the limits']];
  checks.push(['untested','Route to the door: not tested. Only playing it shows whether it can be finished.']);
  el('preview-checks').replaceChildren(...checks.map(([result,text]) => {
    const li = document.createElement('li'); li.dataset.result = result; li.textContent = text; return li;
  }));
  const facts = [['Requested difficulty',TITLE[info.difficulty] || info.difficulty || '–'],
    ['Model',study.hideModel ? 'Hidden until you rate the level' : info.model || '–']];
  if (run && state !== 'loading') facts.push(['Reply',replyText(run)]);
  if (run?.layout && ['review','accepted','rejected'].includes(state)) facts.push(['Returned',countText(run.layout)]);
  el('preview-facts').replaceChildren(...facts.flatMap(([k,v]) => [
    Object.assign(document.createElement('dt'),{textContent:k}), Object.assign(document.createElement('dd'),{textContent:v})]));
  el('preview-message').textContent = {
    loading:'Asking ' + shownModel(info.model) + ' for a level. This usually takes a few seconds.',
    review:'The reply passed the checks and is shown on the left. It is locked until you accept it.',
    accepted:'You accepted this level. The checks do not prove the door can be reached: play it to find out.',
    rejected:'You rejected it (' + (info.reason || '') + '). Your previous level is back.',
    invalid:(info.message || 'The reply could not be loaded.') + ' Nothing was repaired.',
    error:info.message || 'No level was returned.'
  }[state] || '';
  el('preview-cover').hidden = state !== 'loading';
  el('preview-cover-text').textContent = 'Generating with ' + shownModel(info.model) + '…';
  el('preview-caption').textContent = {
    review:'Returned level: ' + (run?.layout?.title || '') + '.',
    accepted:'Accepted level: ' + (run?.layout?.title || '') + '.',
    rejected:'Showing your previous level again.',
    invalid:'Showing your previous level. The new reply was not loaded.',
    error:'Showing your previous level.'
  }[state] || '';
  el('review-box').hidden = state !== 'review';
  el('regenerate').hidden = state !== 'rejected';
  el('retry-generation').hidden = !['invalid','error'].includes(state);
  el('play-level').disabled = state !== 'accepted';
  el('edit-request').disabled = state === 'loading' || state === 'review';
  el('preview-stage').textContent = stageLabel();
}
function onAccepted(run) {
  const c = campaign(), i = currentIndex();
  if (c && i >= 0) {
    c.stages[i].run = {id:run.id, title:run.layout.title, model:run.returned_model || run.requested_model, difficulty:run.difficulty};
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
  el('play-title').textContent = run.id === 'baseline' ? 'Practice level · Reach the door'
    : (i >= 0 ? 'Level ' + (i+1) + ' · ' : 'Saved level · ') + run.layout.title;
  el('play-source').textContent = {practice:'Practice: hand-written', new:'New level from ' + shownModel(run.returned_model || run.requested_model),
    replay:'Saved level: no API call'}[study.source] || '';
  el('leave-play').textContent = ui.playReturn === 'compare' ? 'Back to comparison' : 'Return to hub';
  updateHud();
  pauseGame(study.session?.started ? 'Paused' : 'Ready');
}
function pauseGame(title='Paused') {
  ui.paused = true;
  if (game.input?.keyboard) game.input.keyboard.enabled = false;
  scene()?.player && scene().pausePlay();
  if (ui.screen !== 'play') return;
  el('pause-title').textContent = title;
  el('pause-text').textContent = title === 'Ready'
    ? 'Press Start, then use the keyboard. The timer starts on your first move.'
    : 'The game is paused. Nothing moves until you resume.';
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
  scene()?.player && scene().resumePlay();
}
el('resume').addEventListener('click',resumeGame);
el('pause').addEventListener('click',() => pauseGame());
function retryLevel() {
  if (study.busy) return;
  ui.paused = false;
  el('pause-overlay').hidden = true;
  game.input.keyboard.enabled = true;
  scene().restartLevel(true);
  el('game').focus({preventScroll:true});
}
el('retry').addEventListener('click',retryLevel);
el('restart').addEventListener('click',retryLevel);
el('end-level').addEventListener('click',() => go('results'));
el('play-settings').addEventListener('click',() => { ui.settingsReturn = 'play'; go('settings'); });
el('leave-play').addEventListener('click',() => go(ui.playReturn === 'compare' ? 'compare' : 'hub'));
document.addEventListener('keydown',event => {
  if (ui.screen !== 'play' || ui.paused || event.repeat) return;
  if (event.key === 'Escape' || event.key === 'p' || event.key === 'P') { event.preventDefault(); pauseGame(); }
});
window.addEventListener('blur',() => { if (ui.screen === 'play' && !ui.paused) pauseGame(); });
document.addEventListener('visibilitychange',() => { if (document.hidden && ui.screen === 'play' && !ui.paused) pauseGame(); });
// Called by the scene when the player overlaps the door. Nothing else unlocks a level.
function onLevelCompleted() {
  const run = study.run, session = study.session, c = campaign(), i = stageOf(run.id);
  const time = session.started ? Number(session.seconds.toFixed(1)) : null;
  if (c && i >= 0 && !c.stages[i].done) {
    c.stages[i].done = true;
    c.stages[i].best = {deaths:session.deaths, restarts:session.restarts, seconds:time};
    save();
  }
  if (run.id !== 'baseline') {
    sendFeedback({kind:'play',completed:true,deaths:session.deaths,restarts:session.restarts,seconds:time},run.id)
      .catch(error => tell('Door reached, but the result could not be saved: ' + error.message,true));
  }
  setTimeout(() => { if (ui.screen === 'play' && study.run === run) go('results'); },900);
}

// ---------- 09 results ----------
function facts(target,pairs) {
  target.replaceChildren(...pairs.flatMap(([k,v]) => [
    Object.assign(document.createElement('dt'),{textContent:k}), Object.assign(document.createElement('dd'),{textContent:v})]));
}
function renderResults() {
  const run = study.run, s = study.session, c = campaign(), i = currentIndex();
  el('results-title').textContent = s.completed ? 'Level complete' : 'Level not finished';
  drawLayout(el('results-map'),run.layout);
  facts(el('results-play'),[
    ['Door reached',s.completed ? 'Yes' : 'No'],
    ['Deaths',String(s.deaths)], ['Restarts',String(s.restarts)],
    ['Play time',s.started ? seconds(s.seconds) + ' (from your first move, pauses not counted)' : 'Not recorded: you did not move']]);
  const baseline = run.id === 'baseline';
  facts(el('results-level'),[
    ['Level',run.layout.title],
    ['Source',baseline ? 'Practice level, hand-written' : study.source === 'replay' ? 'Saved level from ' + savedDate(run.created_at) + ' (no API call)' : 'New level, generated this session'],
    ['Model',baseline ? 'None' : study.hideModel ? 'Hidden until you save your rating'
      : modelLabel(run.returned_model || run.requested_model) + ' (' + (run.returned_model || run.requested_model) + ')'],
    ['Requested difficulty',baseline ? '–' : TITLE[run.difficulty] || run.difficulty],
    ['Reply',baseline ? '–' : replyText(run)],
    ['Checks',baseline ? '–' : 'Passed format and limit checks. Route not tested by the game.']]);
  el('rating-box').hidden = baseline;
  if (ui.ratedSession !== s) { resetRating(); ui.ratedSession = s; }
  const strip = el('progression');
  strip.replaceChildren();
  if (c) {
    c.stages.forEach((stage,n) => {
      const li = document.createElement('li');
      li.dataset.state = stageState(n);
      li.textContent = 'Level ' + (n+1) + ': ' + TITLE[stage.target] + ' — ' + STATE_TEXT[stageState(n)];
      strip.append(li);
    });
  }
  el('next-note').textContent = !c ? 'No game in progress. Start a new game from the menu to build levels in order.'
    : i < 0 ? 'All three levels are complete.'
    : 'Next: level ' + (i+1) + ', asking for ' + (c.stages[i].target === 'easy' ? 'an ' : 'a ') + c.stages[i].target + ' level in the same world and rules. The target is a request, not a measured difficulty.';
  el('results-next').disabled = !c || i < 0;
  el('results-next').textContent = c && i >= 0 && c.stages[i].run && !c.stages[i].done ? 'Create a different level ' + (i+1) : 'Create next level';
}
el('results-hub').addEventListener('click',() => go('hub'));
el('results-replay').addEventListener('click',() => {
  // Same layout, same seeded tricks, fresh lava and counters. No API call.
  startRun(study.run,study.source);
  go('play');
});
el('results-next').addEventListener('click',() => { prepareRequest('hub'); go('request'); });

// ---------- 10 comparison ----------
const STATUS_TEXT = {valid:'Passed checks', invalid_output:'Rejected by checks', api_error:'No reply', pending:'Unfinished'};
function runLabel(run) {
  const when = new Date(run.created_at);
  const date = isNaN(when) ? run.created_at : when.toLocaleString('en-IE',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
  return date + ' · ' + modelLabel(run.returned_model || run.requested_model) + ' · ' + (STATUS_TEXT[run.status] || run.status) +
    (run.layout?.title ? ' · ' + run.layout.title : '');
}
async function renderCompare() {
  el('compare-match').textContent = 'Loading saved runs…';
  try { ui.runs = (await api('/api/runs')).runs; }
  catch (error) { ui.runs = []; tell('Saved runs could not be read: ' + error.message,true); }
  for (const side of ['a','b']) {
    const select = el('compare-select-' + side), keep = select.value;
    select.replaceChildren(new Option(ui.runs.length ? (side === 'a' ? 'Pick a run' : 'Pick a second run') : 'No saved runs',''));
    for (const run of ui.runs) select.add(new Option(runLabel(run),run.id));
    select.disabled = !ui.runs.length;
    select.value = ui.runs.some(run => run.id === keep) ? keep : (ui.runs[side === 'a' ? 0 : 1]?.id || '');
  }
  showComparison();
}
function feedbackSummary(run) {
  const feedback = run.human_feedback || [];
  const plays = feedback.filter(f => f.kind === 'play' && f.completed);
  const ratings = feedback.filter(f => f.kind === 'rating');
  const reviews = feedback.filter(f => f.kind === 'review');
  const times = plays.map(p => p.seconds).filter(t => t != null);
  return {
    door:plays.length ? 'Reached ' + plural(plays.length,'time') + (times.length ? ', best ' + seconds(Math.min(...times)) : '') : 'No completed play recorded',
    rating:ratings.length ? (ratings.reduce((a,r) => a + r.difficulty,0)/ratings.length).toFixed(1) + '/5 from ' + plural(ratings.length,'rating') : 'Not rated',
    review:reviews.length ? reviews.map(r => r.decision + (r.reason ? ' (' + (REASONS[r.reason] || r.reason) + ')' : '')).join(', ') : 'Not reviewed'
  };
}
function showComparison() {
  const pick = side => ui.runs.find(run => run.id === el('compare-select-' + side).value);
  const a = pick('a'), b = pick('b'), banner = el('compare-match');
  banner.dataset.tone = '';
  if (!ui.runs.length) banner.textContent = 'No saved runs yet. Generate a level, then come back to compare.';
  else if (!a || !b) banner.textContent = 'Pick two runs to compare them side by side.';
  else if (a.id === b.id) { banner.textContent = 'Both sides show the same run.'; banner.dataset.tone = 'warn'; }
  else {
    const differs = [a.prompt !== b.prompt && 'request', a.difficulty !== b.difficulty && 'difficulty',
      a.rules_hash !== b.rules_hash && 'game rules'].filter(Boolean);
    banner.dataset.tone = differs.length ? 'warn' : '';
    banner.textContent = differs.length
      ? 'Not a controlled comparison: the runs differ in ' + differs.join(', ') + '.'
      : 'Same request, difficulty and game rules. This is one pair of runs, not a study result.';
  }
  for (const [side,run] of [['a',a],['b',b]]) {
    const body = el('compare-' + side).querySelector('.compare-body');
    body.replaceChildren();
    if (!run) continue;
    if (run.layout) {
      const canvas = Object.assign(document.createElement('canvas'),{className:'mini-map',width:960,height:540});
      canvas.setAttribute('aria-label','Side view of ' + run.layout.title);
      drawLayout(canvas,run.layout);
      body.append(canvas);
    } else {
      body.append(Object.assign(document.createElement('div'),{className:'no-layout',
        textContent:run.status === 'api_error' ? 'No level: the API returned an error.' : 'No level: the reply was rejected by the checks. ' + (run.validation_errors || []).join(' ')}));
    }
    const quote = document.createElement('blockquote');
    quote.textContent = run.prompt || '–';
    const list = document.createElement('dl');
    list.className = 'facts';
    const f = feedbackSummary(run);
    facts(list,[
      ['Model',run.requested_model + (run.returned_model && run.returned_model !== run.requested_model ? ' (returned ' + run.returned_model + ')' : '')],
      ['Created',new Date(run.created_at).toLocaleString('en-IE')],
      ['Difficulty',TITLE[run.difficulty] || run.difficulty || '–'],
      ['Rules',(run.version || '–') + ' · ' + (run.rules_hash || '').slice(0,10)],
      ['Result',STATUS_TEXT[run.status] || run.status],
      ['Reply',replyText(run)],
      ['Your review',f.review],
      ['Door reached',f.door],
      ['Player rating',f.rating],
      ['Follows request','Not measured automatically'],
      ['World consistency','Not measured']]);
    const replay = document.createElement('button');
    replay.type = 'button';
    replay.textContent = 'Replay saved level';
    replay.disabled = !run.replayable;
    const why = document.createElement('p');
    why.className = 'muted small';
    why.textContent = run.replayable ? '' : run.layout
      ? "Cannot replay: this level does not pass today’s game rules, and saved levels are never repaired."
      : 'Cannot replay: there is no level to load.';
    replay.addEventListener('click',async () => {
      ui.playReturn = 'compare';
      if (await loadSaved(run.id)) go('play');
    });
    body.append(Object.assign(document.createElement('h2'),{textContent:'Request'}),quote,list,replay,why);
  }
}
el('compare-select-a').addEventListener('change',showComparison);
el('compare-select-b').addEventListener('change',showComparison);
el('compare-back').addEventListener('click',() => go(ui.compareReturn));
// One row per saved run. Play data is the first completed play; review and rating are the latest ones.
function runsCsv(runs) {
  const cell = value => {
    const text = value == null ? '' : String(value);
    return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g,'""') + '"' : text;
  };
  const head = ['run_id','created_at','requested_model','returned_model','status','requested_difficulty','study_request','prompt',
    'check_errors','latency_s','input_tokens','output_tokens','review','reject_reason','door_reached','deaths','restarts',
    'play_seconds','rated_difficulty','matched_request','fair','rated_blind','rules_version'];
  const rows = runs.map(run => {
    const feedback = run.human_feedback || [];
    const latest = kind => feedback.filter(f => f.kind === kind).at(-1);
    const play = feedback.find(f => f.kind === 'play'), review = latest('review'), rating = latest('rating');
    const asked = STUDY.find(r => (run.prompt || '').startsWith(buildPrompt(studyChoices(r),r.difficulty)));
    return [run.id, run.created_at, run.requested_model, run.returned_model, run.status, run.difficulty, asked?.id, run.prompt,
      (run.validation_errors || []).join(' '), run.latency_ms != null ? (run.latency_ms/1000).toFixed(1) : '',
      run.usage?.input_tokens, run.usage?.output_tokens, review?.decision, review?.reason,
      play ? 'yes' : rating ? (rating.completed ? 'yes' : 'no') : '', play?.deaths ?? rating?.deaths, play?.restarts,
      play?.seconds, rating?.difficulty, rating?.matched, rating?.fair, rating ? (rating.blind ? 'yes' : 'no') : '', run.version];
  });
  return [head,...rows].map(row => row.map(cell).join(',')).join('\r\n') + '\r\n';
}
el('export-csv').addEventListener('click',() => {
  if (!ui.runs?.length) { tell('There are no saved runs to download yet.',true); return; }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob(['\ufeff' + runsCsv(ui.runs)],{type:'text/csv'}));
  link.download = 'level-runs-' + new Date().toISOString().slice(0,10) + '.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href),1000);
  tell('Downloaded ' + plural(ui.runs.length,'saved run') + ' as a CSV file.');
});

// ---------- side view drawing for results and comparison ----------
function drawLayout(canvas,layout) {
  const rules = study.config?.rules;
  if (!rules || !layout) return;
  if (canvas.width !== 960) { canvas.width = 960; canvas.height = 540; }
  const g = canvas.getContext('2d');
  g.fillStyle = '#ddecdf'; g.fillRect(0,0,960,540);
  g.fillStyle = '#c9dfd1';
  for (const [x,y,r] of [[130,390,160],[470,430,230],[820,390,190]]) { g.beginPath(); g.arc(x,y,r,0,Math.PI*2); g.fill(); }
  const ground = rules.world.ground_y;
  const block = (x,y,w,h) => { g.fillStyle = '#526c7a'; g.fillRect(x-w/2,y-h/2,w,h); g.fillStyle = '#73d2b4'; g.fillRect(x-w/2,y-h/2,w,4); };
  g.fillStyle = '#526c7a'; g.fillRect(0,ground,960,540-ground);
  g.fillStyle = '#73d2b4'; g.fillRect(0,ground,960,4);
  for (const p of layout.platforms) block(p.x,p.y,p.width,p.height);
  for (const strip of layout.lava) { g.fillStyle = '#f16c45'; g.fillRect(strip.x-strip.width/2,446,strip.width,14); }
  const door = {...rules.exit,y:layout.exit_y ?? rules.exit.y};
  if (door.y+door.height/2 < ground) block(door.x,door.y+door.height/2+8,128,16);
  if (layout.rising_lava?.enabled) {
    const ledge = rules.rising_lava.start_ledge;
    block(ledge.x,ledge.top+8,ledge.width,16);
    const top = ground - layout.rising_lava.max_height;
    g.fillStyle = 'rgba(206,69,46,.25)'; g.fillRect(0,top,960,ground-top);
    g.strokeStyle = '#ce452e'; g.setLineDash([12,8]); g.lineWidth = 3;
    g.beginPath(); g.moveTo(0,top); g.lineTo(960,top); g.stroke(); g.setLineDash([]);
  }
  g.fillStyle = '#ffd89d'; g.strokeStyle = '#183b43'; g.lineWidth = 3;
  g.fillRect(door.x-door.width/2,door.y-door.height/2,door.width,door.height);
  g.strokeRect(door.x-door.width/2,door.y-door.height/2,door.width,door.height);
  g.fillStyle = '#4ca9bf';
  g.fillRect(rules.player.spawn_x-rules.player.width/2,rules.player.spawn_y-rules.player.height/2-(layout.rising_lava?.enabled ? 34 : 0),rules.player.width,rules.player.height);
  g.fillStyle = '#345b63'; g.font = '26px Arial';
  g.fillText(layout.title,24,40);
  const notes = [layout.rising_lava?.enabled && 'Rising lava (dashed: highest point)', layout.trick_platforms && 'Trick platforms on'].filter(Boolean);
  g.font = '22px Arial'; g.textAlign = 'right';
  notes.forEach((text,n) => g.fillText(text,936,40+n*28));
  g.textAlign = 'left';
}

// ---------- draft request: kept across screens and reloads ----------
function saveDraft() {
  Object.assign(store.draft,{platforms:el('platforms').value, lava:el('lava-count').value, door:el('door').value,
    rising:el('rising').checked, tricks:el('tricks').checked, notes:el('request').value, difficulty:difficulty(),
    model:checked('model') || store.draft.model, study:el('study-request').value});
  save();
}
function restoreDraft() {
  const d = store.draft;
  if (d.study && STUDY.some(r => r.id === d.study)) el('study-request').value = d.study;
  if (d.platforms != null) el('platforms').value = d.platforms;
  if (d.lava != null) el('lava-count').value = d.lava;
  if (d.door) el('door').value = d.door;
  el('rising').checked = Boolean(d.rising);
  el('tricks').checked = Boolean(d.tricks);
  if (d.notes) el('request').value = d.notes;
  const radio = d.difficulty && document.querySelector('input[name="difficulty"][value="' + d.difficulty + '"]');
  if (radio) radio.checked = true;
  syncForm();
}
for (const id of ['platforms','lava-count','door','rising','tricks','request']) {
  el(id).addEventListener(id === 'request' ? 'input' : 'change',saveDraft);
}

const RENDER = {menu:renderMenu, hub:renderHub, request:renderRequest, model:renderModel, play:renderPlay,
  results:renderResults, compare:renderCompare};
function onConfigReady() {
  if (ui.screen && RENDER[ui.screen]) RENDER[ui.screen]();
  game.scale.refresh();
}
applyTextSize(store.prefs.textSize || 'normal');
restoreDraft();
go('startup');
