// Builds the level objects of the Gameplay scene from the level layout.

// Arrows added to a platform's label on the preview.
const REACT_MARK = {fall: ' ↓', dodge_left: ' ←', dodge_right: ' →'};

// Everything in the level, in drawing order: background, ground, platforms, lava pools, ledges, door, player.
function buildLevelObjects(scene) {
  const rules = study.config.rules;
  const layout = study.run.layout;
  scene.physics.resume();
  scene.physics.world.setBounds(0, 0, rules.world.width, rules.world.height);
  scene.physics.world.gravity.y = rules.player.gravity;
  paintBackground(scene);
  scene.namedObjects = new Map();
  scene.solids = scene.physics.add.staticGroup();
  scene.hazards = scene.physics.add.staticGroup();
  scene.movers = [];
  scene.reactors = [];
  scene.pieces = [];
  addSolid(scene, 'ground', 480, 500, 960, 80);
  layout.platforms.forEach((box, i) => addPlatform(scene, box, i + 1));
  layout.lava.forEach((strip, i) => addLavaPool(scene, strip, i + 1));
  let startLedge = null;
  if (scene.flood && scene.flood.enabled) {
    const ledge = rules.rising_lava.start_ledge;
    startLedge = addSolid(scene, 'start-ledge', ledge.x, ledge.top + 8, ledge.width, 16);
  }
  addDoor(scene, rules, layout);
  addPlayer(scene, rules, startLedge);
  if (startLedge) addRisingLava(scene, startLedge);
  scene.pieces.push({text: 'Player start', x: scene.player.x, y: scene.player.y + 62, objects: [scene.player]});
}

function addPlatform(scene, box, n) {
  const name = 'platform-' + n;
  let text = 'Platform ' + n;
  let tag = 'Platform ' + n;
  let raise = 0;
  let objects;
  if (isMoving(box)) {
    const block = addMover(scene, name, box);
    const sideways = box.move.axis === 'x';
    text += sideways ? ' (moves side to side)' : ' (moves up and down)';
    tag += sideways ? ' ↔' : ' ↕';
    if (!sideways) raise = box.move.distance;
    objects = [block.track, block, block.cap];
  } else if (isReacting(box)) {
    const block = addReactor(scene, name, box);
    text += ' (' + REACT_TEXT[box.react] + ')';
    tag += REACT_MARK[box.react];
    objects = [block, block.cap];
  } else {
    const block = addSolid(scene, name, box.x, box.y, box.width, box.height);
    objects = [block, block.cap];
  }
  scene.pieces.push({text, tag, x: box.x, y: box.y - box.height / 2 - raise - 6, objects});
}

function addLavaPool(scene, strip, n) {
  const lava = scene.add.rectangle(strip.x, 453, strip.width, 14, 0xf16c45, 0);
  scene.physics.add.existing(lava, true);
  lava.setName('lava-' + n);
  scene.namedObjects.set(lava.name, lava);
  scene.hazards.add(lava);
  const pool = paintPool(scene, strip.x, strip.width);
  scene.pieces.push({text: 'Lava pool ' + n, x: strip.x, y: 530, objects: [lava, pool]});
}

// The door, on a ledge when the level puts it high up.
function addDoor(scene, rules, layout) {
  const door = {...rules.exit, y: doorHeight(layout, rules)};
  const raised = door.y + door.height / 2 < rules.world.ground_y;
  const parts = [];
  if (raised) {
    const ledge = addSolid(scene, 'exit-ledge', door.x, door.y + door.height / 2 + 8, 128, 16);
    parts.push(ledge, ledge.cap);
  }
  parts.push(scene.add.rectangle(door.x, door.y, door.width + 12, door.height + 12, 0x89d3bc).setAlpha(0.35));
  scene.exit = scene.add.image(door.x, door.y, 'door').setDisplaySize(door.width, door.height).setTint(0xffd89d).setDepth(4);
  scene.physics.add.existing(scene.exit, true);
  scene.exit.body.setSize(door.width, door.height);
  scene.exit.setName('door');
  scene.namedObjects.set('door', scene.exit);
  const label = scene.add.text(door.x, door.y - 62, 'EXIT', {fontFamily: 'Arial', fontSize: '12px', color: '#345b63'}).setOrigin(0.5);
  parts.push(scene.exit, label);
  scene.pieces.push({text: raised ? 'Door (high ledge)' : 'Door', tag: 'Door', x: door.x, y: door.y - 72, objects: parts});
}

// The 48 px sprite stands on the ground, or on the start ledge when the lava rises.
function addPlayer(scene, rules, startLedge) {
  const floor = startLedge ? rules.rising_lava.start_ledge.top : rules.world.ground_y;
  scene.player = scene.physics.add.sprite(rules.player.spawn_x, floor - 24, 'player').setTint(0x4ca9bf).setDepth(5);
  scene.player.setName('player').setCollideWorldBounds(true);
  scene.player.body.setSize(rules.player.width, rules.player.height).setOffset(5, 4);
  scene.namedObjects.set('player', scene.player);
}

// Sky, hills, clouds and the level title.
function paintBackground(scene) {
  scene.cameras.main.setBackgroundColor('#ddecdf');
  const g = scene.add.graphics();
  g.fillStyle(0xc9dfd1);
  g.fillCircle(130, 390, 160); g.fillCircle(470, 430, 230); g.fillCircle(820, 390, 190);
  g.fillStyle(0xeaf3e6);
  g.fillRoundedRect(110, 105, 150, 24, 12); g.fillRoundedRect(615, 135, 170, 24, 12);
  g.fillStyle(0xaacbbc);
  g.fillRect(0, 425, 960, 35);
  scene.add.text(26, 24, study.run.layout.title, {fontFamily: 'Arial', fontSize: '15px', color: '#345b63'});
}

// A pool cut into the ground: dark pit edge, deep red lava, bright top and a wavy yellow surface line.
function paintPool(scene, x, width) {
  const left = x - width / 2;
  const g = scene.add.graphics();
  g.fillStyle(0xffb35c, 0.25); g.fillRect(left, 436, width, 18);
  g.fillStyle(0x2e3f48); g.fillRect(left - 3, 458, width + 6, 42);
  g.fillStyle(0xce452e); g.fillRect(left, 454, width, 42);
  g.fillStyle(0xf16c45); g.fillRect(left, 454, width, 14);
  g.fillStyle(0xffb35c);
  g.fillCircle(x - width / 4, 474, 3); g.fillCircle(x + width / 5, 482, 4); g.fillCircle(x, 490, 2);
  g.lineStyle(3, 0xffd875);
  g.beginPath();
  for (let dx = 0; dx <= width; dx += 8) g.lineTo(left + dx, 454 + Math.sin(dx / 6) * 1.5);
  g.strokePath();
  return g;
}
