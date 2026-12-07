// Screen 07: generation and preview, including the piece-by-piece build-up of a new level.

const PREVIEW_STATUS = {
  loading: 'Generating…', review: 'Passed checks, waiting for your review', accepted: 'Accepted, ready to play',
  rejected: 'Rejected by you', invalid: 'Rejected by the checks', error: 'No level returned'
};
// The names of the user's choices, for "Matches your choices".
const CHOICE_NAMES = {
  platforms: 'platform count', lava_pits: 'lava pit count', rising_lava: 'rising lava',
  moving_platforms: 'moving platforms', reacting_platforms: 'reacting platforms', door: 'door height'
};

// state: loading, review, accepted, rejected, invalid or error.
function setPreview(state, info = {}) {
  ui.previewState = state;
  const run = info.run;
  document.getElementById('preview-state').textContent = PREVIEW_STATUS[state] || 'Waiting';
  let shape = null;
  let reasons = [];
  if (state === 'invalid') {
    shape = drawableLayout(run.original_layout);
    reasons = rejectionReasons(run.validation_errors, shape);
  }
  const overlay = document.getElementById('preview-rejected');
  overlay.style.display = shape ? 'block' : 'none';
  if (shape) drawLayout(overlay, shape, {platforms: markedPlatforms(reasons)});
  showPreviewChecks(state, run, reasons);
  document.getElementById('preview-difficulty').textContent = TITLE[info.difficulty] || '–';
  document.getElementById('preview-model').textContent = info.model ? modelLabel(info.model) : '–';
  document.getElementById('preview-message').textContent = previewMessage(state, info);
  const failed = state === 'invalid' || state === 'error';
  if (state === 'loading' || state === 'rejected' || failed) document.getElementById('build-log').replaceChildren();
  document.getElementById('build-box').hidden = !document.getElementById('build-log').children.length;
  document.getElementById('review-box').hidden = state !== 'review';
  document.getElementById('regenerate').hidden = state !== 'rejected';
  document.getElementById('retry-generation').hidden = !failed;
  document.getElementById('play-level').disabled = state !== 'accepted';
  document.getElementById('edit-request').disabled = state === 'loading' || state === 'review';
  if (run && state !== 'loading') tell('');
}

// The list of checks, each marked passed (✓), failed (✗) or not tested (–) by the style sheet.
function showPreviewChecks(state, run, reasons) {
  const checks = [];
  const add = (text, failed = false) => checks.push({text, failed});
  if (state === 'loading') {
    add('Checking the reply…');
  } else if (state === 'invalid') {
    add('Game rules: failed', true);
    for (const reason of reasons) add(reason.text, true);
  } else if (state === 'error') {
    add('No reply to check');
  } else {
    add('Format and fields: passed');
    add('Sizes and positions: passed');
  }
  const choiceChecks = run ? run.choice_checks : null;
  if (choiceChecks && Object.keys(choiceChecks).length && state !== 'loading') {
    const missed = [];
    for (const [name, ok] of Object.entries(choiceChecks)) {
      if (!ok) missed.push(CHOICE_NAMES[name]);
    }
    if (missed.length) add('Matches your choices: no, ' + missed.join(', ') + ' differ', true);
    else add('Matches your choices: yes');
  }
  add('Route to the door: not tested (play it to find out)');
  const items = checks.map(check => createElement('li', {textContent: check.text, className: check.failed ? 'fail' : ''}));
  document.getElementById('preview-checks').replaceChildren(...items);
}

function previewMessage(state, info) {
  if (state === 'review') return 'The level is locked until you accept it.';
  if (state === 'accepted') return 'You accepted this level. The checks do not prove the door can be reached.';
  if (state === 'rejected') return 'You rejected it (' + (info.reason || '') + '). Your previous level is back.';
  if (state === 'invalid') return (info.message || 'The reply could not be loaded.') + ' Nothing was repaired.';
  if (state === 'error') return info.message || 'No level was returned.';
  return '';
}

// An accepted level becomes the current level of the game.
function onAccepted(run) {
  const i = currentIndex();
  if (campaign() && i >= 0) {
    campaign().stages[i].run = {id: run.id, title: run.layout.title};
    saveStore();
  }
}

document.getElementById('edit-request').addEventListener('click', () => {
  if (!study.busy && !study.reviewing) go('request');
});
document.getElementById('play-level').addEventListener('click', () => {
  if (ui.previewState !== 'accepted') return;
  ui.playReturn = 'hub';
  go('play');
});

// Build-up: a new level appears one piece at a time, each with a label.
function showBuildUp(scene) {
  study.builtRun = study.run.id;
  if (scene.floodLabel) scene.floodLabel.setVisible(false);
  document.getElementById('build-log').replaceChildren();
  scene.labels = [];
  for (const piece of scene.pieces) {
    for (const object of piece.objects) {
      object.fullAlpha = object.alpha;
      object.setAlpha(0);
    }
  }
  scene.pieces.forEach((piece, i) => {
    scene.time.delayedCall(400 + i * 380, () => showPiece(scene, piece));
  });
}

function showPiece(scene, piece) {
  for (const object of piece.objects) object.setAlpha(object.fullAlpha);
  const label = scene.add.text(piece.x, piece.y, piece.tag || piece.text, {
    fontFamily: 'Arial', fontSize: '19px', color: '#203e48', backgroundColor: '#fff8df', padding: {x: 6, y: 3}
  }).setOrigin(0.5, 1).setDepth(7);
  label.setX(Phaser.Math.Clamp(piece.x, label.width / 2 + 4, 956 - label.width / 2));
  scene.labels.push(label);
  document.getElementById('build-log').append(createElement('li', {textContent: piece.text}));
  document.getElementById('build-box').hidden = false;
}

// Skips the rest of the build-up and removes its labels before play.
function finishBuildUp(scene) {
  if (!scene.labels) return;
  scene.time.removeAllEvents();
  for (const label of scene.labels) label.destroy();
  scene.labels = null;
  if (scene.floodLabel) scene.floodLabel.setVisible(true);
  for (const piece of scene.pieces) {
    for (const object of piece.objects) object.setAlpha(object.fullAlpha);
  }
}
