// Screens 01 startup, 02 main menu and 03 settings, with the API key forms.

// Startup.
document.getElementById('start').addEventListener('click', () => go('menu'));

// Main menu.
function renderMenu() {
  renderMap(document.getElementById('menu-map'), false);
  document.getElementById('continue').disabled = !campaign();
  document.getElementById('new-game-confirm').hidden = true;
}

function startNewGame() {
  newCampaign();
  prepareRequest('menu');
  go('request');
}

// A new game clears level progress, so it asks first if there is any.
document.getElementById('new-game').addEventListener('click', () => {
  if (hasProgress()) document.getElementById('new-game-confirm').hidden = false;
  else startNewGame();
});
document.getElementById('new-game-yes').addEventListener('click', startNewGame);
document.getElementById('new-game-no').addEventListener('click', () => {
  document.getElementById('new-game-confirm').hidden = true;
});
document.getElementById('continue').addEventListener('click', () => go('hub'));
document.getElementById('open-settings').addEventListener('click', () => {
  ui.settingsReturn = 'menu';
  go('settings');
});
document.getElementById('open-compare').addEventListener('click', () => {
  ui.compareReturn = 'menu';
  go('compare');
});

// Settings.
function applyTextSize(size) {
  document.documentElement.dataset.textSize = size;
  document.getElementById('text-size').value = size;
}

document.getElementById('text-size').addEventListener('change', () => {
  store.textSize = document.getElementById('text-size').value;
  saveStore();
  applyTextSize(store.textSize);
});
document.getElementById('settings-back').addEventListener('click', () => go(ui.settingsReturn));

// API keys: one form per company.
function renderKeys(config) {
  document.getElementById('key-rows').replaceChildren();
  for (const provider of config.providers || []) {
    const form = createElement('form', {className: 'key-form'});
    form.dataset.provider = provider.id;
    const label = createElement('label', {htmlFor: 'key-' + provider.id, textContent: provider.name});
    const input = createElement('input', {
      id: 'key-' + provider.id, type: 'password', autocomplete: 'off', spellcheck: false, placeholder: provider.key_hint
    });
    const saveButton = createElement('button', {type: 'submit', className: 'primary', textContent: 'Save key'});
    const forgetButton = createElement('button', {type: 'button', textContent: 'Forget'});
    const status = createElement('p', {className: 'note', id: 'key-status-' + provider.id});
    form.append(label, input, saveButton, forgetButton, status);
    form.addEventListener('submit', event => {
      event.preventDefault();
      saveKey(provider.id, input.value);
    });
    forgetButton.addEventListener('click', () => forgetKey(provider.id));
    document.getElementById('key-rows').append(form);
  }
}

function keyStatusText(provider) {
  if (provider.storage_error) return provider.storage_error;
  if (!provider.configured) return 'No key saved.';
  if (provider.key_saved) return 'Key saved encrypted on this PC.';
  return 'Key set for this session.';
}

// Updates the key status lines and greys out models whose company has no key.
function showConnection() {
  for (const provider of study.config.providers || []) {
    const status = document.getElementById('key-status-' + provider.id);
    if (status) status.textContent = keyStatusText(provider);
  }
  for (const label of document.querySelectorAll('#model-choices label')) {
    const ready = keySaved(label.dataset.model);
    label.classList.toggle('model-off', !ready);
    label.querySelector('.model-key').textContent = ready ? '' : ' (no key yet)';
  }
  const provider = providerOf(selectedModel());
  const name = provider ? provider.name : '';
  document.getElementById('not-configured-text').textContent = 'No ' + name + ' API key saved, so this model cannot make levels.';
  document.getElementById('not-configured').hidden = modelReady();
  document.getElementById('generate').disabled = study.busy || !modelReady();
}

async function saveKey(provider, key) {
  if (study.busy) return;
  setBusy(true);
  try {
    Object.assign(study.config, await api('/api/configure', {provider, key, model: selectedModel()}));
    if (key) document.getElementById('key-' + provider).value = '';
    const name = study.config.providers.find(row => row.id === provider).name;
    tell(key ? name + ' key saved.' : 'Add a ' + name + ' key first.');
  } catch (error) {
    document.getElementById('key-status-' + provider).textContent = error.message;
    tell(error.message, true);
    setBusy(false);
    return;
  }
  setBusy(false);
  showConnection();
}

async function forgetKey(provider) {
  if (study.busy) return;
  setBusy(true);
  try {
    Object.assign(study.config, await api('/api/forget-key', {provider}));
    document.getElementById('key-' + provider).value = '';
    tell('Saved key removed.');
  } catch (error) {
    tell(error.message, true);
  } finally {
    setBusy(false);
    showConnection();
  }
}
