// Shared state, small helpers, calls to the local server and greying out controls while busy.

// The level on show.
const study = {config: null, run: null, row: null, session: null, busy: false, reviewing: false,
  pending: null, feedback: '', lastFeedback: '', builtRun: null};
// The screen on show.
const ui = {screen: null, paused: true, settingsReturn: 'menu', compareReturn: 'menu', requestReturn: 'menu',
  playReturn: 'hub', previewState: 'idle', ratedSession: null, runs: []};
// The three levels of a game, in order, and their names.
const TARGETS = ['easy', 'medium', 'hard'];
const TITLE = {easy: 'Easy', medium: 'Medium', hard: 'Hard'};


// Makes a page element and sets some of its properties.
function createElement(tag, properties = {}) {
  const element = document.createElement(tag);
  Object.assign(element, properties);
  return element;
}

// The status line at the top of the page.
let toldAt = 0;
function tell(text, error = false) {
  toldAt = Date.now();
  document.getElementById('status').textContent = text;
  document.getElementById('status').dataset.error = String(error);
}

// "1 platform", "2 platforms".
function plural(n, word) { return n === 1 ? n + ' ' + word : n + ' ' + word + 's'; }

// The value of the ticked radio button in a group, or undefined.
function checked(name) {
  const input = document.querySelector('input[name="' + name + '"]:checked');
  return input ? input.value : undefined;
}

function difficulty() { return checked('difficulty') || 'medium'; }
function selectedModel() {
  if (checked('model')) return checked('model');
  return study.config ? study.config.model : undefined;
}

function findModel(id) {
  if (!study.config) return undefined;
  return study.config.models.find(model => model.id === id);
}

// The name shown for a model id, and for the model that made a level.
function modelLabel(id) {
  const model = findModel(id);
  return model ? model.label : id;
}

function runModel(run) { return modelLabel(run.returned_model || run.requested_model); }

// The company behind a model, and whether its key is saved.
function providerOf(modelId) {
  const model = findModel(modelId);
  if (!model) return undefined;
  return study.config.providers.find(provider => provider.id === model.provider);
}

function keySaved(modelId) {
  const provider = providerOf(modelId);
  return Boolean(provider && provider.configured);
}

function modelReady() { return keySaved(selectedModel()); }

// Play only runs on the gameplay screen, after the player has pressed Start, with nothing else in the way.
function canPlay() {
  return ui.screen === 'play' && !ui.paused && !study.busy && !study.reviewing && !document.hidden;
}

// "7 Dec 2026" from a saved date.
function savedDate(iso) {
  const date = new Date(iso);
  if (isNaN(date)) return iso;
  return date.toLocaleDateString('en-IE', {day: 'numeric', month: 'short', year: 'numeric'});
}

// Sends a request to the local server, which is the only part that calls the AI models.
async function api(path, body) {
  const options = {method: 'GET', headers: {}, signal: AbortSignal.timeout(45000)};
  if (body) {
    options.method = 'POST';
    options.headers = {'Content-Type': 'application/json'};
    options.body = JSON.stringify(body);
  }
  const response = await fetch(path, options);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'The local server could not complete the request.');
  return result;
}

// Saves a review, a rating or a play result for a level (the current one unless another id is given).
function sendFeedback(body, runId = study.run.id) { return api('/api/feedback', {run_id: runId, ...body}); }

// The message shown when no level came back.
function apiIssue(error) {
  const message = error && error.message ? error.message : String(error);
  if (/timeout|timed out|abort/i.test(message)) {
    return 'No level returned before the connection timed out. Your previous level is unchanged.';
  }
  return 'No level generated: ' + message + ' Your previous level is unchanged.';
}

// Busy: controls are greyed out while a request runs, so nothing is sent twice.
const BUSY_BUTTONS = ['restart', 'request', 'platforms', 'lava-count', 'rising', 'moving', 'reacting',
  'accept', 'reject', 'reject-confirm', 'regenerate', 'retry-generation', 'rating-save', 'surprise', 'results-replay'];

function setBusy(busy) {
  study.busy = busy;
  for (const input of document.querySelectorAll('.key-form input,.key-form button')) input.disabled = busy;
  for (const id of BUSY_BUTTONS) document.getElementById(id).disabled = busy;
  for (const input of document.querySelectorAll('input[name="difficulty"],input[name="model"]')) input.disabled = busy;
  lockDoorAndLava();
  document.getElementById('generate').disabled = busy || !modelReady();
  document.getElementById('generate').textContent = busy ? 'Generating…' : 'Generate level';
}
