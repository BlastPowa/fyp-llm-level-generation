// Asking a model for a level, and the review: every returned level is accepted or rejected before play.

async function generateLevel(feedback = '') {
  if (study.busy || study.reviewing || !modelReady()) return;
  const picked = choices();
  const level = difficulty();
  const prompt = withFeedback(buildPrompt(picked, level), feedback);
  const model = selectedModel();
  const limitations = unsupportedChanges(prompt);
  study.lastFeedback = feedback;
  setBusy(true);
  if (scene()) scene().pausePlay();
  showWaitMessage('Waiting for ' + modelLabel(model) + '…');
  setPreview('loading', {model, difficulty: level});
  document.getElementById('note-prompt').textContent = prompt;
  document.getElementById('note-result').textContent = 'Waiting for ' + modelLabel(model) + '…';
  document.getElementById('note-status').textContent = '';
  tell('Generating a level with ' + modelLabel(model) + '… ' + limitations);
  try {
    const run = await api('/api/generate', {prompt, difficulty: level, model, choices: picked});
    if (run.status === 'valid') showNewLevel(run, picked, limitations);
    else showFailedReply(run, model, level, limitations);
  } catch (error) {
    showNoReply(error, model, level);
  } finally {
    setBusy(false);
    showWaitMessage('');
    if (scene() && scene().restartAfterGeneration) scene().restartLevel();
    else if (scene()) scene().resumePlay();
    syncForm();
  }
}

// Adds why the last level was rejected.
function withFeedback(request, feedback) {
  if (!feedback) return request;
  const stop = /[.!?]$/.test(request) ? '' : '.';
  return request + stop + ' Feedback on the last attempt: ' + feedback;
}

// Shows a message over the game while waiting, or hides it again when text is empty.
function showWaitMessage(text) {
  const current = scene();
  if (!current || !current.message || current.ended) return;
  if (text) current.message.setText(text).setVisible(true);
  else current.message.setVisible(false);
}

function limitNote(limitations) { return limitations ? '\n' + limitations : ''; }

// The level passed the checks: show it on the preview, ready to be accepted or rejected.
function showNewLevel(run, picked, limitations) {
  study.pending = {previous: study.run, previousRow: study.row};
  startRun(run);
  logRun(run, 'Passed checks');
  const note = 'Model: ' + run.requested_model + '\n' + describeLayout(run.layout);
  document.getElementById('note-result').textContent = note + limitNote(limitations);
  startReview(run, picked);
  tell('Level generated. Check it, then accept or reject it. ' + limitations);
}

// The model replied, but with an API error or a level that breaks the game rules.
function showFailedReply(run, model, level, limitations) {
  const apiError = run.status === 'api_error';
  const errors = (run.validation_errors || []).join(' ');
  logRun(run, apiError ? 'API error' : 'Rejected: ' + errors);
  const message = apiError ? apiIssue(run.error || 'The API did not return a level.')
    : modelLabel(model) + ' returned a level that breaks the game rules, so it was not loaded. Your previous level is unchanged.';
  tell(message, true);
  setPreview(apiError ? 'error' : 'invalid', {run, model, difficulty: level, message});
  const raw = run.original_layout;
  let note = 'Model: ' + run.requested_model + '\n' + message;
  if (raw && Array.isArray(raw.platforms) && Array.isArray(raw.lava)) note += '\nReturned layout (not loaded):\n' + describeLayout(raw);
  document.getElementById('note-result').textContent = note + limitNote(limitations);
}

// No reply at all, for example a timeout or a network error.
function showNoReply(error, model, level) {
  logRun({requested_model: model, status: 'api_error'}, 'No reply');
  const message = apiIssue(error);
  tell(message, true);
  setPreview('error', {model, difficulty: level, message});
  document.getElementById('note-result').textContent = message;
}

// Reviewing a level: accept it or reject it with a reason.
const REASONS = {door_unreachable: 'door unreachable', too_easy: 'too easy', too_hard: 'too hard',
  missing_requested: 'something asked for is missing', other: 'other'};

function startReview(run, picked) {
  study.reviewing = true;
  setLogCell(study.row, LOG.review, 'Waiting');
  document.getElementById('review-summary').textContent = 'You asked for: ' + asked(picked) + '. The model returned “' + run.layout.title + '”: ' +
    returned(run.layout) + '.';
  document.getElementById('reject-box').hidden = true;
  setPreview('review', {run, model: run.requested_model, difficulty: run.difficulty});
}

async function acceptLevel() {
  if (!study.reviewing) return;
  setLogCell(study.row, LOG.review, 'Accepted');
  study.reviewing = false;
  onAccepted(study.run);
  setPreview('accepted', {run: study.run, model: study.run.requested_model, difficulty: study.run.difficulty});
  try {
    await sendFeedback({kind: 'review', decision: 'accepted'});
  } catch (error) {
    tell('Accepted, but the review could not be saved: ' + error.message, true);
  }
}

async function rejectLevel() {
  if (!study.reviewing) return;
  const reason = document.getElementById('reject-reason').value;
  const comment = document.getElementById('reject-comment').value.trim();
  const rejected = study.run;
  setLogCell(study.row, LOG.review, 'Rejected: ' + REASONS[reason]);
  try {
    await sendFeedback({kind: 'review', decision: 'rejected', reason, comment}, rejected.id);
  } catch (error) {
    tell('Rejected, but the review could not be saved: ' + error.message, true);
  }
  study.reviewing = false;
  startRun(study.pending.previous);
  study.row = study.pending.previousRow;
  study.feedback = 'it was rejected as ' + REASONS[reason] + (comment ? ' (' + comment + ')' : '') + '.';
  document.getElementById('reject-comment').value = '';
  setPreview('rejected', {run: rejected, model: rejected.requested_model, difficulty: rejected.difficulty, reason: REASONS[reason]});
  tell('Level rejected. Your previous level is back.');
}

document.getElementById('accept').addEventListener('click', acceptLevel);
document.getElementById('reject').addEventListener('click', () => {
  document.getElementById('reject-box').hidden = false;
  document.getElementById('reject-reason').focus();
});
document.getElementById('reject-confirm').addEventListener('click', rejectLevel);
document.getElementById('regenerate').addEventListener('click', () => generateLevel(study.feedback));
document.getElementById('retry-generation').addEventListener('click', () => generateLevel(study.lastFeedback));
