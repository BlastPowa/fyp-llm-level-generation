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

// Three data sets: the same request to Gemini (the baseline), then GPT, then Claude.
const DATA_SETS = [
  {id: 'gemini', name: 'Gemini', model: 'gemini-3.5-flash-lite'},
  {id: 'gpt', name: 'GPT', model: 'gpt-5.4-mini-2026-03-17'},
  {id: 'claude', name: 'Claude', model: 'claude-haiku-4-5-20251001'}
];

// The request comes from the level request screen, so every set gets exactly the same words.
function setsRequest() {
  const picked = choices();
  const level = difficulty();
  return {picked, level, prompt: buildPrompt(picked, level)};
}

function showSetsRequest() {
  const {level, prompt} = setsRequest();
  const text = 'Request (' + TITLE[level] + '): ' + prompt + ' Change it on the level request screen.';
  document.getElementById('sets-request').textContent = text;
}

// "in / out" token counts.
function tokenText(usage = {}) {
  // Each company names its token counts differently.
  let input = usage.input_tokens;
  let output = usage.output_tokens;
  if (input === undefined) {
    input = usage.prompt_tokens;
    output = usage.completion_tokens;
  }
  if (input === undefined) {
    input = usage.promptTokenCount;
    output = usage.candidatesTokenCount;
  }
  if (input === undefined || input === null) return '–';
  return input + ' / ' + output;
}

function setResult(run) {
  if (run.status === 'valid') return 'Passed checks';
  if (run.status === 'api_error') return 'No reply: ' + (run.error || 'API error');
  const reasons = rejectionReasons(run.validation_errors, drawableLayout(run.original_layout));
  return 'Rejected: ' + reasons.map(reason => reason.text).join('; ');
}

// One row of the table: set, model, result, reply time, tokens, and a Play button for a level that passed.
function setRow(set, run, result) {
  const row = createElement('tr');
  const time = run && typeof run.latency_ms === 'number' ? (run.latency_ms / 1000).toFixed(1) + ' s' : '–';
  for (const text of [set.name, modelLabel(set.model), result, time, tokenText(run ? run.usage : undefined)]) {
    row.append(createElement('td', {textContent: text}));
  }
  const level = createElement('td');
  if (run && run.status === 'valid') {
    const play = createElement('button', {type: 'button', textContent: 'Play'});
    play.addEventListener('click', () => playSavedFromCompare(run.id));
    level.append(play);
  } else {
    level.textContent = '–';
  }
  row.append(level);
  return row;
}

async function runDataSets() {
  if (study.busy || study.reviewing) return;
  const {picked, level, prompt} = setsRequest();
  const body = document.getElementById('sets-table').querySelector('tbody');
  body.replaceChildren();
  document.getElementById('sets-table').hidden = false;
  document.getElementById('run-sets').disabled = true;
  try {
    for (const set of DATA_SETS) {
      document.getElementById('run-sets').textContent = 'Waiting for ' + set.name + '…';
      if (!keySaved(set.model)) {
        body.append(setRow(set, null, 'Skipped: no API key saved'));
        continue;
      }
      try {
        const run = await api('/api/generate', {prompt, difficulty: level, model: set.model, choices: picked, data_set: set.id});
        body.append(setRow(set, run, setResult(run)));
      } catch (error) {
        body.append(setRow(set, null, 'No reply: ' + (error.message || error)));
      }
    }
  } finally {
    document.getElementById('run-sets').disabled = false;
    document.getElementById('run-sets').textContent = 'Run Gemini, then GPT, then Claude';
    await renderCompare();
  }
}

document.getElementById('run-sets').addEventListener('click', runDataSets);
