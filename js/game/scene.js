// The Phaser scene that shows and plays the current level; the work is done by the scene-*.js functions.

class Gameplay extends Phaser.Scene {
  constructor() {
    super('Gameplay');
    this.hudTick = 0;
  }

  preload() {
    for (const name of ['player', 'brick', 'door']) this.load.image(name, 'assets/' + name + '.png');
  }

  // Runs on every start and restart.
  create() {
    this.ended = false;
    this.paused = false;
    this.restartAfterGeneration = false;
    this.moved = false;
    this.lastGround = -Infinity;
    this.flood = study.run.layout.rising_lava;
    this.floodElapsed = 0;
    this.floodStarted = false;
    this.lavaTop = study.config.rules.world.ground_y;
    buildLevelObjects(this);
    addControls(this);
    if (!canPlay()) this.pausePlay();
    if (ui.screen === 'preview' && study.reviewing && study.builtRun !== study.run.id) showBuildUp(this);
  }

  // Runs every frame.
  update(time, delta) {
    if (!this.player || this.ended || this.paused || !canPlay()) return;
    movePlayer(this, time, delta);
    updateRisingLava(this, delta);
    if (!this.ended) {
      updateMovers(this);
      updateReactors(this, time);
    }
  }

  pausePlay() {
    this.paused = true;
    this.physics.pause();
    this.tweens.pauseAll();
    this.input.keyboard.resetKeys();
  }

  resumePlay() {
    if (!canPlay()) return;
    finishBuildUp(this);
    this.paused = false;
    if (!this.ended) {
      this.physics.resume();
      this.tweens.resumeAll();
    }
  }

  // outcome is 'death' or 'completed'.
  endLevel(outcome) {
    if (this.ended || study.busy || this.paused) return;
    this.ended = true;
    this.player.setVelocity(0, 0);
    this.physics.pause();
    this.tweens.pauseAll();
    if (outcome === 'death') touchedLava(this);
    else reachedDoor(this);
  }

  // manual: the player pressed Retry or R, so it counts as a restart.
  restartLevel(manual = false) {
    if (study.busy) return;
    if (manual && study.session) {
      study.session.restarts++;
      updateHud();
    }
    this.scene.restart();
    document.getElementById('play-status').textContent = 'Same level — try again.';
  }
}

// The Gameplay scene, once it has been added to the game.
function scene() {
  return game.scene.getScene('Gameplay');
}

// Shows a level with fresh counters.
function startRun(run) {
  study.run = run;
  study.session = {runId: run.id, deaths: 0, restarts: 0, seconds: 0, started: false, completed: false};
  updateHud();
  if (game.scene.isActive('Gameplay') || game.scene.isPaused('Gameplay')) scene().scene.restart();
  else game.scene.start('Gameplay');
  document.getElementById('play-status').textContent = playStatusText(run);
}

function playStatusText(run) {
  if (run.id !== 'baseline') return run.layout.title + '. Try reaching the door.';
  if (hasRisingLava(run.layout)) return 'Hand-written practice level. The lava rises as soon as you move.';
  return 'Hand-written practice level. Some platforms fall or slide away as you get close.';
}

// How a try ends: touching lava, or reaching the door.
function touchedLava(scene) {
  study.session.deaths++;
  updateHud();
  scene.message.setText('Lava — try again').setVisible(true);
  document.getElementById('play-status').textContent = 'You touched the lava. Restarting the same level.';
  addLogDeath();
  scene.time.delayedCall(550, () => {
    if (!study.busy) scene.restartLevel();
    else scene.restartAfterGeneration = true;
  });
}

// Reaching the door is the only way a level is completed.
function reachedDoor(scene) {
  study.session.completed = true;
  scene.message.setText('Door reached!').setVisible(true);
  setLogCell(study.row, LOG.door, 'Reached');
  document.getElementById('play-status').textContent = 'Door reached!';
  onLevelCompleted();
}
