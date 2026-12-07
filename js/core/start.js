// Start-up, loaded last: the one Phaser game canvas, then the game rules and models from the local server.

const game = new Phaser.Game({
  type: Phaser.AUTO, parent: 'game', width: 960, height: 540, pixelArt: true,
  physics: {default: 'arcade', arcade: {gravity: {y: 1100}}},
  scale: {mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH},
  scene: [], autoFocus: false
});

game.events.once('ready', () => {
  game.scene.add('Gameplay', Gameplay, false);
  api('/api/status').then(config => {
    study.config = config;
    if (!config.rules || !config.baseline) throw new Error('Restart the local server with Start-Game.cmd.');
    renderKeys(config);
    renderModels(config);
    const wantsReact = new URLSearchParams(location.search).get('practice') === 'react';
    const practice = wantsReact && config.trap_practice ? config.trap_practice : config.baseline;
    startRun({id: 'baseline', layout: practice});
    setBusy(false);
    showConnection();
    renderScreen(ui.screen);
    game.scale.refresh();
    const anyKey = config.providers.some(provider => provider.configured);
    tell(anyKey ? 'Ready.' : 'No API key saved yet. Add one in Settings to generate levels.');
  }).catch(error => tell(error.message, true));
});

applyTextSize(store.textSize || 'normal');
go('startup');
