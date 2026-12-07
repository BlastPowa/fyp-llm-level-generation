// Each frame of play in the Gameplay scene: the player's controls and movement, and the rising lava.

function addControls(scene) {
  scene.physics.add.collider(scene.player, scene.solids);
  scene.physics.add.collider(scene.player, scene.movers);
  scene.physics.add.collider(scene.player, scene.reactors);
  scene.physics.add.overlap(scene.player, scene.hazards, () => scene.endLevel('death'));
  scene.physics.add.overlap(scene.player, scene.exit, () => scene.endLevel('completed'));
  scene.keys = scene.input.keyboard.addKeys('A,D,W,SPACE,LEFT,RIGHT,UP,R');
  scene.input.keyboard.addCapture(['SPACE', 'UP', 'LEFT', 'RIGHT']);
  scene.message = scene.add.text(480, 190, '', {
    fontFamily: 'Arial', fontSize: '26px', color: '#183b43', backgroundColor: '#f7f4df', padding: {x: 18, y: 12}
  }).setOrigin(0.5).setDepth(8).setVisible(false);
  const restartOnR = event => {
    if (!event.repeat && canPlay()) scene.restartLevel(true);
  };
  scene.input.keyboard.on('keydown-R', restartOnR);
  scene.events.once('shutdown', () => scene.input.keyboard.off('keydown-R', restartOnR));
}

// Called every frame while playing.
function movePlayer(scene, time, delta) {
  const keys = scene.keys;
  const rules = study.config.rules.player;
  const justDown = Phaser.Input.Keyboard.JustDown;
  const left = keys.A.isDown || keys.LEFT.isDown;
  const right = keys.D.isDown || keys.RIGHT.isDown;
  const jump = justDown(keys.SPACE) || justDown(keys.W) || justDown(keys.UP);

  if (left !== right || jump) {
    scene.floodStarted = true;
    if (!scene.moved) {
      scene.moved = true;
      study.session.started = true;
    }
  }
  if (scene.moved) {
    study.session.seconds += Math.min(delta, 100) / 1000;
    scene.hudTick += delta;
    if (scene.hudTick > 100) {
      scene.hudTick = 0;
      updateHud();
    }
  }

  let speed = 0;
  if (left && !right) speed = -rules.speed;
  if (right && !left) speed = rules.speed;
  scene.player.setVelocityX(speed);
  if (left !== right) scene.player.setFlipX(left);

  const body = scene.player.body;
  if (body.blocked.down || body.touching.down) scene.lastGround = time;
  if (jump && time - scene.lastGround < 100) {
    scene.player.setVelocityY(rules.jump_velocity);
    scene.lastGround = -Infinity;
  }
}

// Full-floor rising lava: no countdown, it climbs from the first move.
function addRisingLava(scene, startLedge) {
  scene.floodGraphics = scene.add.graphics().setDepth(3);
  scene.floodLabel = scene.add.text(934, 24, 'The lava rises as soon as you move', {
    fontFamily: 'Arial', fontSize: '14px', color: '#883c27', backgroundColor: '#fff1da', padding: {x: 8, y: 5}
  }).setOrigin(1, 0).setDepth(6);
  paintFlood(scene);
  scene.pieces.push({
    text: 'Rising lava', x: 480, y: study.config.rules.world.ground_y - 8,
    objects: [scene.floodGraphics, startLedge, startLedge.cap]
  });
}

// The lava from scene.lavaTop down to the bottom of the world, with a wavy yellow surface.
function paintFlood(scene) {
  const g = scene.floodGraphics;
  const width = study.config.rules.world.width;
  const bottom = study.config.rules.world.height;
  const top = scene.lavaTop;
  g.clear();
  g.fillStyle(0xce452e, 1);
  g.fillRect(0, top, width, bottom - top);
  g.fillStyle(0xf67d32, 1);
  g.fillRect(0, top, width, Math.min(22, bottom - top));
  g.lineStyle(4, 0xffd875, 1);
  g.beginPath();
  for (let x = 0; x <= width; x += 16) {
    const y = top + Math.sin(x / 30 + scene.floodElapsed / 350) * 2;
    if (x === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.strokePath();
}

// Called every frame while playing: raise the lava and check whether it has reached the player.
function updateRisingLava(scene, delta) {
  const flood = scene.flood;
  if (!flood || !flood.enabled) return;
  const world = study.config.rules.world;
  if (scene.floodStarted) scene.floodElapsed += Math.min(delta, 50);
  const rise = Math.min(flood.max_height, scene.floodElapsed / 1000 * flood.speed);
  scene.lavaTop = world.ground_y - rise;
  if (scene.floodStarted) {
    if (rise < flood.max_height) scene.floodLabel.setText('The lava is rising — get to the door!');
    else scene.floodLabel.setText('Lava at its highest level');
  }
  paintFlood(scene);
  const body = scene.player.body;
  const inLava = body.bottom >= scene.lavaTop && body.top < world.height && body.right > 0 && body.left < world.width;
  if (inLava) scene.endLevel('death');
}
