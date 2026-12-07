// A side view of a level on a plain canvas (results, comparison, rejected replies), drawn with the game's sprites.

// The game's pictures, coloured as in the Phaser scene.
const SPRITES = {};

// Tints a picture the same way Phaser does in the game.
function tinted(img, colour) {
  const canvas = createElement('canvas', {width: img.width, height: img.height});
  const g = canvas.getContext('2d');
  g.drawImage(img, 0, 0);
  g.globalCompositeOperation = 'multiply';
  g.fillStyle = colour;
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.globalCompositeOperation = 'destination-in';
  g.drawImage(img, 0, 0);
  return canvas;
}

// Loads one picture and keeps a tinted copy.
function loadSprite(name, colour) {
  return new Promise(done => {
    const img = new Image();
    img.onload = () => { SPRITES[name] = tinted(img, colour); done(); };
    img.onerror = done;
    img.src = 'assets/' + name + '.png';
  });
}

const spritesReady = Promise.all([loadSprite('player', '#4ca9bf'), loadSprite('brick', '#526c7a'), loadSprite('door', '#ffd89d')]).then(() => {
  if (SPRITES.player) SPRITES.hero = SPRITES.player.toDataURL();
  if (ui.screen === 'menu' || ui.screen === 'hub') renderScreen(ui.screen);
});

// Drawing the level.
function fillCircle(g, x, y, radius) { g.beginPath(); g.arc(x, y, radius, 0, Math.PI * 2); g.fill(); }

// A brick block with the teal cap, like addBrick() in scene-platforms.js (x and y are the centre).
function drawBricks(g, x, y, width, height) {
  g.save();
  g.translate(x - width / 2, y - height / 2);
  g.fillStyle = g.createPattern(SPRITES.brick, 'repeat');
  g.fillRect(0, 0, width, height);
  g.fillStyle = '#73d2b4';
  g.fillRect(0, 0, width, 4);
  g.restore();
}

// Sky, hills and clouds, as paintBackground() in scene-build.js.
function drawBackground(g) {
  g.fillStyle = '#ddecdf'; g.fillRect(0, 0, 960, 540);
  g.fillStyle = '#c9dfd1'; fillCircle(g, 130, 390, 160); fillCircle(g, 470, 430, 230); fillCircle(g, 820, 390, 190);
  g.fillStyle = '#eaf3e6'; g.fillRect(110, 105, 150, 24); g.fillRect(615, 135, 170, 24);
  g.fillStyle = '#aacbbc'; g.fillRect(0, 425, 960, 35);
}

// A moving platform shows its whole path as a faint track, as in the game.
function drawTrack(g, p) {
  const width = p.width + (p.move.axis === 'x' ? 2 * p.move.distance : 0);
  const height = p.height + (p.move.axis === 'y' ? 2 * p.move.distance : 0);
  g.fillStyle = 'rgba(115,210,180,.12)';
  g.fillRect(p.x - width / 2, p.y - height / 2, width, height);
  g.strokeStyle = 'rgba(47,111,115,.45)';
  g.lineWidth = 2;
  g.strokeRect(p.x - width / 2, p.y - height / 2, width, height);
}

// A lava pool, as paintPool() in scene-build.js.
function drawPool(g, x, width) {
  const left = x - width / 2;
  g.fillStyle = 'rgba(255,179,92,.25)'; g.fillRect(left, 436, width, 18);
  g.fillStyle = '#2e3f48'; g.fillRect(left - 3, 458, width + 6, 42);
  g.fillStyle = '#ce452e'; g.fillRect(left, 454, width, 42);
  g.fillStyle = '#f16c45'; g.fillRect(left, 454, width, 14);
  g.fillStyle = '#ffb35c'; fillCircle(g, x - width / 4, 474, 3); fillCircle(g, x + width / 5, 482, 4); fillCircle(g, x, 490, 2);
  g.strokeStyle = '#ffd875';
  g.lineWidth = 3;
  g.beginPath();
  for (let dx = 0; dx <= width; dx += 8) g.lineTo(left + dx, 454 + Math.sin(dx / 6) * 1.5);
  g.stroke();
}

// How high the rising lava can climb, see-through so the platforms still show.
function drawHighestLava(g, layout, ground) {
  const top = ground - layout.rising_lava.max_height;
  g.fillStyle = 'rgba(206,69,46,.28)'; g.fillRect(0, top, 960, 540 - top);
  g.fillStyle = '#ffd875'; g.fillRect(0, top - 2, 960, 4);
  g.fillStyle = '#883c27';
  g.textAlign = 'right';
  g.fillText('highest the lava rises', 940, top - 10);
}

// marks: the platforms to outline in red (see drawMarks), or null.
function drawLayout(canvas, layout, marks = null) {
  const rules = study.config ? study.config.rules : null;
  if (!rules || !layout) return;
  if (!SPRITES.brick) {
    spritesReady.then(() => {
      if (SPRITES.brick) drawLayout(canvas, layout, marks);
    });
    return;
  }
  const g = canvas.getContext('2d');
  const ground = rules.world.ground_y;
  drawBackground(g);
  drawBricks(g, 480, 500, 960, 80);
  for (const p of layout.platforms) {
    if (isMoving(p)) drawTrack(g, p);
    drawBricks(g, p.x, p.y, p.width, p.height);
  }
  for (const pit of layout.lava) drawPool(g, pit.x, pit.width);
  const door = {...rules.exit, y: doorHeight(layout, rules)};
  if (door.y + door.height / 2 < ground) drawBricks(g, door.x, door.y + door.height / 2 + 8, 128, 16);
  const flood = hasRisingLava(layout);
  const ledge = rules.rising_lava.start_ledge;
  if (flood) drawBricks(g, ledge.x, ledge.top + 8, ledge.width, 16);
  g.fillStyle = 'rgba(137,211,188,.35)';
  g.fillRect(door.x - door.width / 2 - 6, door.y - door.height / 2 - 6, door.width + 12, door.height + 12);
  g.imageSmoothingEnabled = false;
  if (SPRITES.door) g.drawImage(SPRITES.door, door.x - door.width / 2, door.y - door.height / 2, door.width, door.height);
  const floor = flood ? ledge.top : ground;
  if (SPRITES.player) g.drawImage(SPRITES.player, rules.player.spawn_x - 16, floor - 48, 32, 48);
  g.fillStyle = '#345b63';
  g.font = '16px Arial';
  g.textAlign = 'center';
  g.fillText('EXIT', door.x, door.y - 58);
  if (flood) drawHighestLava(g, layout, ground);
  g.fillStyle = '#345b63';
  g.font = '22px Arial';
  g.textAlign = 'left';
  g.fillText(layout.title, 26, 40);
  if (marks) drawMarks(g, layout, marks);
}
