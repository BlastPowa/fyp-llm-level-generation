// Saved progress, moving between the ten screens, and the level map on the menu and hub.

// Progress: three levels, each unlocked only by reaching the door of the one before.
const STORE_KEY = 'reach-the-door.v1';
let store = {};
try {
  store = JSON.parse(localStorage.getItem(STORE_KEY)) || {};
} catch {
  store = {};
}

function saveStore() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(store));
  } catch {
  }
}

// The game in progress, or null.
function campaign() { return store.campaign || null; }

function newCampaign() {
  store.campaign = {stages: TARGETS.map(target => ({target, run: null, done: false}))};
  saveStore();
}

// The first level not finished yet, or -1.
function currentIndex() { return campaign() ? campaign().stages.findIndex(stage => !stage.done) : -1; }

// 'done', 'next' or 'locked'.
function stageState(i) {
  const stage = campaign() ? campaign().stages[i] : null;
  if (!stage) return i === 0 ? 'next' : 'locked';
  if (stage.done) return 'done';
  return i === currentIndex() ? 'next' : 'locked';
}

// Which level of the game a run was accepted for, or -1.
function stageOf(runId) { return campaign() ? campaign().stages.findIndex(stage => stage.run && stage.run.id === runId) : -1; }
function hasProgress() { return Boolean(campaign() && campaign().stages.some(stage => stage.run || stage.done)); }

// Moving between screens: the one Phaser canvas is moved into the screen that shows it.
const SLOTS = {startup: 'slot-startup', preview: 'slot-preview', play: 'slot-play'};

function go(name) {
  if (ui.screen === 'play' && name !== 'play') pauseGame();
  if (Date.now() - toldAt > 300) tell('');
  for (const section of document.querySelectorAll('.screen')) section.hidden = section.id !== 'screen-' + name;
  ui.screen = name;
  const slot = SLOTS[name];
  const canvas = document.getElementById('game');
  if (slot && canvas.parentElement.id !== slot) document.getElementById(slot).appendChild(canvas);
  if (game.input && game.input.keyboard) game.input.keyboard.enabled = false;
  renderScreen(name);
  requestAnimationFrame(() => {
    if (game.isBooted) game.scale.refresh();
  });
  window.scrollTo(0, 0);
}

// Fills in a screen with the latest data each time it is opened.
function renderScreen(name) {
  if (name === 'menu') renderMenu();
  else if (name === 'hub') renderHub();
  else if (name === 'request') renderRequest();
  else if (name === 'model') renderModel();
  else if (name === 'play') renderPlay();
  else if (name === 'results') renderResults();
  else if (name === 'compare') renderCompare();
}

// Level map: three brick platforms joined by a dashed path.
const NODE_POS = [[20, 75], [50, 50], [80, 25]];
const STATE_TEXT = {done: 'Done', next: 'Next', locked: 'Locked'};

// clickable: levels already accepted can be clicked to play again (on the hub).
function renderMap(box, clickable) {
  let lines = '';
  for (let i = 0; i < NODE_POS.length - 1; i++) {
    const [x1, y1] = NODE_POS[i];
    const [x2, y2] = NODE_POS[i + 1];
    lines += '<line x1="' + x1 + '%" y1="' + y1 + '%" x2="' + x2 + '%" y2="' + y2 + '%"' +
      ' stroke="#2f6f73" stroke-width="3" stroke-dasharray="8 6"/>';
  }
  box.innerHTML = '<svg aria-hidden="true">' + lines + '</svg>';
  let here = -1;
  for (let i = 0; i < TARGETS.length; i++) {
    box.append(mapNode(i, clickable));
    if (here < 0 && stageState(i) === 'next') here = i;
  }
  if (here >= 0 && SPRITES.hero) {
    const hero = createElement('img', {className: 'hero', src: SPRITES.hero, alt: ''});
    hero.style.left = NODE_POS[here][0] + '%';
    hero.style.top = 'calc(' + NODE_POS[here][1] + '% - 26px)';
    box.append(hero);
  }
}

function mapNode(i, clickable) {
  const state = stageState(i);
  const playable = clickable && Boolean(campaign() && campaign().stages[i].run);
  const node = createElement(playable ? 'button' : 'div', {className: 'node'});
  node.dataset.state = state;
  node.dataset.stage = String(i);
  node.style.left = NODE_POS[i][0] + '%';
  node.style.top = NODE_POS[i][1] + '%';
  node.innerHTML = (i + 1) + '<br>' + STATE_TEXT[state];
  if (playable) {
    node.type = 'button';
    node.title = 'Play level ' + (i + 1) + ' again';
    node.addEventListener('click', () => playStage(i));
  }
  return node;
}
