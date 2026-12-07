// Screens 04 level hub, 05 level request and 06 model and difficulty.

// Level hub.
function hubLine(stage, i) {
  const state = stageState(i);
  let text = 'locked';
  if (state === 'done') text = 'complete';
  else if (state === 'next') text = stage.run ? 'accepted, not finished yet' : 'available';
  return 'Level ' + (i + 1) + ' (' + TITLE[stage.target] + '): ' + text;
}

function renderHub() {
  renderMap(document.getElementById('hub-map'), true);
  const progress = campaign();
  const lines = progress ? progress.stages.map(hubLine) : ['No game in progress.'];
  document.getElementById('hub-progress').replaceChildren(...lines.map(text => createElement('li', {textContent: text})));
  const allDone = Boolean(progress) && currentIndex() < 0;
  document.getElementById('hub-create').disabled = allDone;
  document.getElementById('hub-create').textContent = allDone ? 'All levels complete' : 'Create next level';
}

// Plays a level that was already accepted, from the saved reply.
async function playStage(i) {
  const stage = campaign() ? campaign().stages[i] : null;
  if (!stage || !stage.run) return;
  const run = stage.run;
  ui.playReturn = 'hub';
  if (study.run && study.run.id === run.id) {
    startRun(study.run);
    go('play');
  } else if (await loadSaved(run.id)) {
    go('play');
  }
}

document.getElementById('hub-create').addEventListener('click', () => {
  if (!campaign()) newCampaign();
  prepareRequest('hub');
  go('request');
});
document.getElementById('hub-menu').addEventListener('click', () => go('menu'));

// Level request.
function prepareRequest(from) {
  ui.requestReturn = from;
  const i = currentIndex();
  if (i >= 0) document.querySelector('input[name="difficulty"][value="' + TARGETS[i] + '"]').checked = true;
}

function renderRequest() {
  const i = currentIndex();
  const which = campaign() && i >= 0 ? 'level ' + (i + 1) : 'the next level';
  document.getElementById('request-title').textContent = 'What would you like in ' + which + '?';
}

// Rising lava needs a raised door, otherwise the lava would cover it, and pits under it would do nothing.
function lockDoorAndLava() {
  document.getElementById('door').disabled = study.busy || document.getElementById('rising').checked;
  document.getElementById('lava-count').disabled = study.busy || document.getElementById('rising').checked;
}

function syncForm() {
  if (document.getElementById('rising').checked) {
    document.getElementById('door').value = 'high';
    document.getElementById('lava-count').value = '0';
  }
  lockDoorAndLava();
}

function pickOne(list) {
  return list[Math.floor(Math.random() * list.length)];
}

// Fills the form with supported features only.
function surpriseMe() {
  document.getElementById('platforms').value = pickOne(['3', '4', '5']);
  document.getElementById('lava-count').value = pickOne(['1', '2']);
  document.getElementById('door').value = pickOne(['normal', 'high']);
  document.getElementById('rising').checked = Math.random() < 0.7;
  document.getElementById('moving').checked = Math.random() < 0.5;
  document.getElementById('reacting').checked = Math.random() < 0.5;
  document.getElementById('request').value = pickOne(['Let me reach the door with a few simple jumps.', 'Make the last jump the hardest.',
    'Use the platforms to climb over the lava.']);
  syncForm();
}

document.getElementById('rising').addEventListener('change', syncForm);
syncForm();
document.getElementById('surprise').addEventListener('click', surpriseMe);
document.getElementById('request-back').addEventListener('click', () => {
  const back = ui.requestReturn === 'menu' && !hasProgress() ? 'menu' : 'hub';
  go(back);
});
document.getElementById('request-next').addEventListener('click', () => go('model'));

// Model and difficulty.
function renderModels(config) {
  document.getElementById('model-choices').replaceChildren();
  for (const model of config.models || []) {
    const input = createElement('input', {type: 'radio', name: 'model', value: model.id, checked: model.id === config.model});
    const label = createElement('label');
    label.dataset.model = model.id;
    label.append(input, ' ' + model.label, createElement('span', {className: 'model-key note'}));
    document.getElementById('model-choices').append(label, createElement('br'));
  }
}

function renderModel() {
  if (study.config) showConnection();
}

document.getElementById('model-choices').addEventListener('change', renderModel);
document.getElementById('model-back').addEventListener('click', () => go('request'));
document.getElementById('model-settings').addEventListener('click', () => {
  ui.settingsReturn = 'model';
  go('settings');
});
document.getElementById('generate').addEventListener('click', () => {
  if (study.busy || study.reviewing || !modelReady()) return;
  go('preview');
  generateLevel();
});
