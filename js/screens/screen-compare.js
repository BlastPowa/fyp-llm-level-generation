// Screen 10: model comparison, two saved levels side by side.

const RESULT_TEXT = {valid: 'Passed checks', invalid_output: 'Rejected by checks', api_error: 'No reply'};

function resultText(run) {
  return RESULT_TEXT[run.status] || run.status;
}

// One line in the drop-down lists.
function runLabel(run) {
  const set = DATA_SETS.find(s => s.id === run.data_set);
  let label = savedDate(run.created_at) + ' · ';
  if (set) label += set.name + ' set · ';
  label += runModel(run) + ' · ' + resultText(run);
  if (run.layout) label += ' · ' + run.layout.title;
  return label;
}

async function renderCompare() {
  try {
    ui.runs = (await api('/api/runs')).runs;
  } catch (error) {
    ui.runs = [];
    tell('Saved levels could not be read: ' + error.message, true);
  }
  fillRunList('a', 0);
  fillRunList('b', 1);
  showComparison();
}

// Keeps the level already picked if it is still there, otherwise picks the newest (a) or the one after it (b).
function fillRunList(side, fallback) {
  const select = document.getElementById('compare-select-' + side);
  const keep = select.value;
  select.replaceChildren(...ui.runs.map(run => new Option(runLabel(run), run.id)));
  if (ui.runs.some(run => run.id === keep)) select.value = keep;
  else select.value = ui.runs[fallback] ? ui.runs[fallback].id : '';
}

function pickedRun(side) {
  return ui.runs.find(run => run.id === document.getElementById('compare-select-' + side).value);
}

// A comparison is only fair with the same request, difficulty and game rules.
function sameRequest(a, b) {
  return a.prompt === b.prompt && a.difficulty === b.difficulty && a.rules_hash === b.rules_hash;
}

// The request is shown once at the top, or on each card when the two are different.
function showComparison() {
  const a = pickedRun('a');
  const b = pickedRun('b');
  const match = document.getElementById('compare-match');
  const same = a && b && sameRequest(a, b);
  if (!ui.runs.length) match.textContent = 'No saved levels yet. Generate a level first.';
  else if (!a || !b) match.textContent = 'Pick two saved levels.';
  else if (same) match.replaceChildren(createElement('strong', {textContent: 'Level Prompt: '}), a.prompt);
  else match.textContent = 'Different requests or game rules, so this is not a fair comparison.';
  document.getElementById('compare-a').querySelector('.compare-body').replaceChildren(...(a ? compareCard(a, !same) : []));
  document.getElementById('compare-b').querySelector('.compare-body').replaceChildren(...(b ? compareCard(b, !same) : []));
}

document.getElementById('compare-select-a').addEventListener('change', showComparison);
document.getElementById('compare-select-b').addEventListener('change', showComparison);
document.getElementById('compare-back').addEventListener('click', () => go('menu'));

// One card: model, side view, result, player notes, replay button.
function lastOf(list) {
  return list.length ? list[list.length - 1] : null;
}

// Returns the elements of the card, in order.
function compareCard(run, showRequest) {
  const feedback = run.human_feedback || [];
  const reached = feedback.some(f => f.kind === 'play' && f.completed);
  const rating = lastOf(feedback.filter(f => f.kind === 'rating'));
  const card = [createElement('h2', {textContent: runModel(run)})];
  let shape = null;
  let reasons = [];
  if (run.status === 'invalid_output') {
    shape = drawableLayout(run.rejected_layout);
    reasons = rejectionReasons(run.validation_errors, shape);
  }
  if (run.layout || shape) {
    const canvas = createElement('canvas', {width: 960, height: 540});
    const marks = shape ? {platforms: markedPlatforms(reasons)} : null;
    drawLayout(canvas, run.layout || shape, marks);
    card.push(canvas);
  }
  if (reasons.length) card.push(whyRejected(reasons));
  const lines = [
    'Difficulty: ' + (TITLE[run.difficulty] || run.difficulty),
    'Result: ' + resultText(run),
    'Door reached: ' + (reached ? 'Yes' : 'Not recorded'),
    'Player rating: ' + (rating ? rating.difficulty + '/5' : 'Not rated')
  ];
  if (showRequest) lines.unshift('Request: ' + run.prompt);
  for (const text of lines) card.push(createElement('p', {textContent: text}));
  if (rating) card.push(playerNotes(rating, feedback));
  card.push(replayButton(run));
  if (!run.replayable) {
    const why = run.layout ? 'Made under older game rules, so it cannot be replayed.' : 'There is no level to replay.';
    card.push(createElement('p', {className: 'note', textContent: why}));
  }
  return card;
}

// The latest rating in full: what the player thought after playing it.
function playerNotes(rating, feedback) {
  let played = plural(rating.deaths, 'death') + (rating.completed ? ', reached the door' : ', did not reach the door');
  const lastWin = lastOf(feedback.filter(f => f.kind === 'play' && f.completed));
  if (lastWin) played += ' in ' + lastWin.seconds + ' s';
  const box = createElement('div', {className: 'box player-note'});
  box.append(createElement('strong', {textContent: 'Player notes'}));
  box.append(createElement('p', {textContent: 'Matched the request: ' + rating.matched + '. Fair: ' + rating.fair + '.'}));
  box.append(createElement('p', {textContent: played + '.'}));
  if (rating.comment) box.append(createElement('p', {className: 'comment', textContent: '“' + rating.comment + '”'}));
  return box;
}

// Replays the saved reply.
function replayButton(run) {
  const button = createElement('button', {type: 'button', textContent: 'Replay saved level', disabled: !run.replayable});
  button.addEventListener('click', () => playSavedFromCompare(run.id));
  return button;
}
