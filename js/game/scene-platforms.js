// Brick platforms in the Gameplay scene: still ones, moving ones and ones that react to the player.

// A brick block with a teal cap, centred on x and y.
function addBrick(scene, name, x, y, width, height, still) {
  const block = scene.add.tileSprite(x, y, width, height, 'brick').setTint(0x526c7a).setName(name);
  scene.physics.add.existing(block, still);
  if (!still) block.body.setAllowGravity(false).setImmovable(true);
  block.cap = scene.add.rectangle(x, y - height / 2 + 2, width, 4, 0x73d2b4);
  scene.namedObjects.set(name, block);
  return block;
}

// The ground, ledges and still platforms.
function addSolid(scene, name, x, y, width, height) {
  const block = addBrick(scene, name, x, y, width, height, true);
  scene.solids.add(block);
  return block;
}

// A platform that moves back and forth by itself (see updateMovers).
function addMover(scene, name, box) {
  const axis = box.move.axis;
  const distance = box.move.distance;
  const trackWidth = box.width + (axis === 'x' ? 2 * distance : 0);
  const trackHeight = box.height + (axis === 'y' ? 2 * distance : 0);
  const track = scene.add.rectangle(box.x, box.y, trackWidth, trackHeight)
    .setStrokeStyle(2, 0x2f6f73, 0.45)
    .setFillStyle(0x73d2b4, 0.12);
  const block = addBrick(scene, name, box.x, box.y, box.width, box.height, false);
  block.track = track;
  block.move = {...box.move, home: axis === 'x' ? box.x : box.y, direction: 1};
  scene.movers.push(block);
  return block;
}

// A still platform that reacts to the player (see updateReactors).
function addReactor(scene, name, box) {
  const block = addBrick(scene, name, box.x, box.y, box.width, box.height, false);
  block.react = {type: box.react, home: box.x, state: 'waiting', at: 0};
  scene.reactors.push(block);
  return block;
}

// Moving and reacting platforms, updated every frame while playing.
function moveCap(block) {
  block.cap.setPosition(block.x, block.y - block.height / 2 + 2);
}

// Each moving platform goes back and forth between home - distance and home + distance at a steady speed.
function updateMovers(scene) {
  for (const block of scene.movers) {
    const move = block.move;
    const at = move.axis === 'x' ? block.x : block.y;
    if (at >= move.home + move.distance) move.direction = -1;
    if (at <= move.home - move.distance) move.direction = 1;
    if (move.axis === 'x') block.body.setVelocity(move.direction * move.speed, 0);
    else block.body.setVelocity(0, move.direction * move.speed);
    moveCap(block);
  }
}

function updateReactors(scene, time) {
  const rules = study.config.rules.reacting_platforms;
  for (const block of scene.reactors) {
    if (block.react.type === 'fall') updateFalling(scene, block, time, rules);
    else updateDodging(scene, block, rules);
    moveCap(block);
  }
}

// A falling platform shakes once the player lands on it, drops after fall_delay_ms and is gone once off screen.
function updateFalling(scene, block, time, rules) {
  const react = block.react;
  const player = scene.player.body;
  const standing = player.touching.down || player.blocked.down;
  const onIt = standing && Math.abs(player.bottom - (block.y - block.height / 2)) < 4 &&
    player.right > block.x - block.width / 2 && player.left < block.x + block.width / 2;
  if (react.state === 'waiting' && onIt) {
    react.state = 'shaking';
    react.at = time;
    block.setTint(0x8a5a4a);
  }
  if (react.state === 'shaking') {
    const jiggle = Math.floor(time / 40) % 2 ? 2 : -2;
    block.x = react.home + jiggle;
    if (time - react.at >= rules.fall_delay_ms) {
      react.state = 'falling';
      block.x = react.home;
      block.body.setAllowGravity(true);
    }
  }
  if (react.state === 'falling' && block.y > 620) {
    react.state = 'gone';
    block.body.enable = false;
    block.setVisible(false);
    block.cap.setVisible(false);
  }
}

// A dodging platform slides dodge_distance px to one side, once, when the player is in the air close to it, and stays there.
function updateDodging(scene, block, rules) {
  const react = block.react;
  const player = scene.player.body;
  const direction = react.type === 'dodge_right' ? 1 : -1;
  if (react.state === 'waiting') {
    const inAir = !(player.touching.down || player.blocked.down);
    const gap = Math.max(block.x - block.width / 2 - player.right, player.left - (block.x + block.width / 2), 0);
    const nearTop = player.bottom < block.y - block.height / 2 + 30;
    if (inAir && gap < rules.dodge_trigger && nearTop) {
      react.state = 'sliding';
      block.body.setVelocityX(direction * 360);
    }
  } else if (react.state === 'sliding' && Math.abs(block.x - react.home) >= rules.dodge_distance) {
    react.state = 'done';
    block.body.setVelocityX(0);
    block.x = react.home + direction * rules.dodge_distance;
  }
}
