// Saved levels: replaying them with no API call, and the three data sets runner on the comparison screen.

// Returns true if the level loaded.
async function loadSaved(id) {
  if (study.busy || study.reviewing || !id) return false;
  setBusy(true);
  if (scene()) scene().pausePlay();
  try {
    const {run, check_errors} = await api('/api/replay/' + encodeURIComponent(id));
    const when = savedDate(run.created_at);
    document.getElementById('note-prompt').textContent = run.prompt;
    if (check_errors.length) {
      logRun({...run, status: 'invalid_output'}, 'Saved reply rejected: ' + check_errors.join(' '));
      tell('The saved level no longer passes the checks. Your current level is unchanged.', true);
      return false;
    }
    startRun(run);
    logRun(run, 'Saved reply from ' + when + ' (no API call)');
    document.getElementById('play-status').textContent = 'Saved level from ' + when + ': ' + run.layout.title + '. No API call made.';
    document.getElementById('note-result').textContent = 'Replay of a saved reply from ' + when + '. No new API call.\nModel: ' +
      (run.returned_model || run.requested_model) + '\n' + describeLayout(run.layout);
    tell('Saved level loaded from ' + when + '. No API call made.');
    return true;
  } catch (error) {
    tell('The saved level could not be loaded: ' + error.message + ' Your current level is unchanged.', true);
    return false;
  } finally {
    setBusy(false);
  }
}

// Plays a saved level from the comparison screen; Back on the gameplay screen returns there.
async function playSavedFromCompare(id) {
  ui.playReturn = 'compare';
  if (await loadSaved(id)) go('play');
}

// The three data sets the saved levels were made in: Gemini (the baseline), then GPT, then Claude.
const DATA_SETS = [
  {id: 'gemini', name: 'Gemini'},
  {id: 'gpt', name: 'GPT'},
  {id: 'claude', name: 'Claude'}
];
