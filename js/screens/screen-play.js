// Screen 08: gameplay.

// Deaths, restarts and play time under the game.
function updateHud() {
  const session = study.session;
  if (!session) return;
  document.getElementById('hud-deaths').textContent = session.deaths;
  document.getElementById('hud-restarts').textContent = session.restarts;
  document.getElementById('hud-time').textContent = session.started ? session.seconds.toFixed(1) + ' s' : 'not started';
}

function renderPlay() {
  const run = study.run;
  const i = stageOf(run.id);
  let name = 'Saved level';
  if (run.id === 'baseline') name = 'Practice';
  else if (i >= 0) name = 'Level ' + (i + 1);
  document.getElementById('play-title').textContent = name + ' | Reach the door';
  document.getElementById('leave-play').textContent = ui.playReturn === 'compare' ? 'Back to comparison' : 'Return to hub';
  updateHud();
  pauseGame(study.session && study.session.started ? 'Paused' : 'Ready');
}

// title: 'Ready' before the first Start, otherwise 'Paused'.
function pauseGame(title = 'Paused') {
  ui.paused = true;
  if (game.input && game.input.keyboard) game.input.keyboard.enabled = false;
  if (scene() && scene().player) scene().pausePlay();
  if (ui.screen !== 'play') return;
  const ready = title === 'Ready';
  document.getElementById('pause-title').textContent = title;
  const text = ready ? 'Press Start. The timer starts on your first move.' : 'Nothing moves until you resume.';
  document.getElementById('pause-text').textContent = text;
  document.getElementById('resume').textContent = ready ? 'Start' : 'Resume';
  document.getElementById('pause-overlay').hidden = false;
  document.getElementById('resume').focus({preventScroll: true});
}

function resumeGame() {
  if (ui.screen !== 'play' || study.busy) return;
  ui.paused = false;
  document.getElementById('pause-overlay').hidden = true;
  document.getElementById('game').focus({preventScroll: true});
  game.input.keyboard.enabled = true;
  if (scene() && scene().player) scene().resumePlay();
}

// Retry keeps the same layout; moving platforms start again from where they began.
function retryLevel() {
  if (study.busy) return;
  ui.paused = false;
  document.getElementById('pause-overlay').hidden = true;
  game.input.keyboard.enabled = true;
  scene().restartLevel(true);
  document.getElementById('game').focus({preventScroll: true});
}

// Called by the scene when the player touches the door.
function onLevelCompleted() {
  const run = study.run;
  const session = study.session;
  const i = stageOf(run.id);
  const time = session.started ? Number(session.seconds.toFixed(1)) : null;
  if (i >= 0) {
    campaign().stages[i].done = true;
    saveStore();
  }
  if (run.id !== 'baseline') {
    sendFeedback({kind: 'play', completed: true, deaths: session.deaths, restarts: session.restarts, seconds: time}, run.id)
      .catch(error => tell('Door reached, but the result could not be saved: ' + error.message, true));
  }
  setTimeout(() => {
    if (ui.screen === 'play' && study.run === run) go('results');
  }, 900);
}

function playing() {
  return ui.screen === 'play' && !ui.paused;
}

document.getElementById('resume').addEventListener('click', resumeGame);
document.getElementById('pause').addEventListener('click', () => pauseGame());
document.getElementById('retry').addEventListener('click', retryLevel);
document.getElementById('restart').addEventListener('click', retryLevel);
document.getElementById('end-level').addEventListener('click', () => go('results'));
document.getElementById('leave-play').addEventListener('click', () => go(ui.playReturn === 'compare' ? 'compare' : 'hub'));

// Esc or P pauses.
document.addEventListener('keydown', event => {
  if (!playing() || event.repeat) return;
  if (event.key === 'Escape' || event.key === 'p' || event.key === 'P') {
    event.preventDefault();
    pauseGame();
  }
});
window.addEventListener('blur', () => {
  if (playing()) pauseGame();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && playing()) pauseGame();
});

// Keyboard focus: typing in any field must never move the player.
document.addEventListener('focusin', event => {
  if (!event.target.matches('input,select,textarea')) return;
  game.input.keyboard.enabled = false;
  if (ui.screen === 'play' && !ui.paused) pauseGame();
  else if (scene() && scene().player) scene().pausePlay();
});

document.addEventListener('focusout', () => {
  game.input.keyboard.enabled = canPlay();
});

// Clicking the game during play gives it the keyboard back.
document.getElementById('game').addEventListener('pointerdown', () => {
  if (!canPlay()) return;
  if (document.activeElement) document.activeElement.blur();
  document.getElementById('game').focus();
  game.input.keyboard.enabled = true;
  if (scene() && scene().player) scene().resumePlay();
});
