// Screen 09: results, the rating, the session log and the quick note.

function renderResults() {
  const run = study.run;
  const session = study.session;
  const practice = run.id === 'baseline';
  document.getElementById('results-title').textContent = session.completed ? 'Level complete' : 'Level not finished';
  drawLayout(document.getElementById('results-map'), run.layout);
  document.getElementById('results-play').innerText = [
    'Time: ' + (session.started ? session.seconds.toFixed(1) + ' s' : 'not started'),
    'Deaths: ' + session.deaths,
    'Restarts: ' + session.restarts,
    'Door reached: ' + (session.completed ? 'Yes' : 'No')
  ].join('\n');
  if (practice) {
    document.getElementById('results-level').innerText = 'Practice level (hand-written)';
  } else {
    document.getElementById('results-level').innerText = [
      'Level: ' + run.layout.title,
      'Model: ' + runModel(run),
      'Requested difficulty: ' + (TITLE[run.difficulty] || run.difficulty)
    ].join('\n');
  }
  document.getElementById('rating-box').hidden = practice;
  if (ui.ratedSession !== session) {
    resetRating();
    ui.ratedSession = session;
  }
  const progress = campaign();
  const steps = TARGETS.map((target, n) => {
    const done = progress && progress.stages[n].done ? ' (done)' : '';
    return 'Level ' + (n + 1) + ': ' + TITLE[target] + done;
  });
  document.getElementById('progression').textContent = steps.join(' -> ');
  document.getElementById('results-next').disabled = !progress || currentIndex() < 0;
}

document.getElementById('results-hub').addEventListener('click', () => go('hub'));
// Same layout, new counters.
document.getElementById('results-replay').addEventListener('click', () => {
  startRun(study.run);
  go('play');
});
document.getElementById('results-next').addEventListener('click', () => {
  prepareRequest('hub');
  go('request');
});

// The quick note: request, result and the issue noted, ready to paste into a document.
document.getElementById('copy-note').addEventListener('click', async () => {
  const text = 'Request:\n' + document.getElementById('note-prompt').textContent + '\n\nResult:\n' +
    document.getElementById('note-result').textContent + '\n\nIssue noted:\n' + document.getElementById('issue').value;
  try {
    await navigator.clipboard.writeText(text);
    document.getElementById('note-status').textContent = 'Copied — ready to paste into your document.';
  } catch {
    document.getElementById('note-status').textContent = 'Clipboard unavailable. Select and copy the note text instead.';
  }
});

// Rating (optional, generated levels only).
function resetRating() {
  for (const input of document.getElementById('rating-box').querySelectorAll('input')) {
    if (input.type === 'radio') input.checked = false;
    else input.value = '';
  }
  document.getElementById('rating-status').textContent = '';
  document.getElementById('rating-save').hidden = false;
}

async function saveRating() {
  const rated = checked('rate-difficulty');
  const matched = checked('rate-matched');
  const fair = checked('rate-fair');
  if (!rated || !matched || !fair) {
    document.getElementById('rating-status').textContent = 'Answer all three questions first.';
    return;
  }
  const row = study.row;
  const session = study.session;
  const body = {
    kind: 'rating', difficulty: Number(rated), matched, fair,
    completed: Boolean(session && session.completed),
    deaths: session && session.deaths ? session.deaths : 0,
    comment: document.getElementById('rating-comment').value.trim()
  };
  try {
    await sendFeedback(body);
    setLogCell(row, LOG.rating, rated + '/5, matched: ' + matched + ', fair: ' + fair);
    document.getElementById('rating-status').textContent = 'Rating saved. Thank you.';
    document.getElementById('rating-save').hidden = true;
  } catch (error) {
    document.getElementById('rating-status').textContent = 'The rating could not be saved: ' + error.message;
  }
}

document.getElementById('rating-save').addEventListener('click', saveRating);

// Session log: one row per generated or replayed level.
const LOG = {review: 5, deaths: 6, door: 7, rating: 8};

function logRun(run, result) {
  const loaded = run.status === 'valid';
  const row = document.getElementById('results').tBodies[0].insertRow(0);
  const time = new Date().toLocaleTimeString('en-IE', {hour: '2-digit', minute: '2-digit'});
  let cells;
  if (loaded) cells = [time, runModel(run), result, replyText(run), countText(run.layout), '–', '0', 'Not yet', '–'];
  else cells = [time, runModel(run), result, replyText(run), '–', '–', '–', '–', '–'];
  for (const text of cells) row.insertCell().textContent = text;
  const empty = document.getElementById('results-empty');
  if (empty) empty.remove();
  study.row = loaded ? row : null;
}

// Changes one column of a log row, if there is a row.
function setLogCell(row, column, text) {
  if (row) row.cells[column].textContent = text;
}

// Adds one to the lava deaths of the current level.
function addLogDeath() {
  if (!study.row) return;
  const cell = study.row.cells[LOG.deaths];
  cell.textContent = String(Number(cell.textContent) + 1);
}
