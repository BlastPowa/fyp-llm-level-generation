/* Reach the door: the Phaser scene, level requests, the review, the rating and saved-level replay.
   Screen navigation, progress and comparison live in screens.js. */
// pending: the level and log row to bring back if a new level is rejected.
// feedback: the last rejection reason, for "Generate again"; lastFeedback: what the last request sent, for "Try again".
const study = {config:null, run:null, row:null, session:null, busy:false, reviewing:false,
  pending:null, feedback:'', lastFeedback:'', builtRun:null};
// Session log columns that change while a level is reviewed, played and rated.
const LOG = {review:5, deaths:6, door:7, rating:8};
const REACT_TEXT = {fall:'falls soon after you land', dodge_left:'slides left when you jump near it', dodge_right:'slides right when you jump near it'};
const REACT_MARK = {fall:' ↓', dodge_left:' ←', dodge_right:' →'};
const REASONS = {door_unreachable:'door unreachable', too_easy:'too easy', too_hard:'too hard',
  missing_requested:'something asked for is missing', other:'other'};

const el = id => document.getElementById(id);
let toldAt = 0;
function tell(text,error=false) {
  toldAt = Date.now();
  el('status').textContent = text;
  el('status').dataset.error = String(error);
}
async function api(path,body) {
  const response = await fetch(path,{
    method:body ? 'POST' : 'GET', headers:body ? {'Content-Type':'application/json'} : {},
    body:body ? JSON.stringify(body) : undefined, signal:AbortSignal.timeout(45000)
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'The local server could not complete the request.');
  return result;
}
function sendFeedback(body,runId=study.run.id) {
  return api('/api/feedback',{run_id:runId,...body});
}
const plural = (n,word) => n + ' ' + word + (n === 1 ? '' : 's');
const checked = name => document.querySelector('input[name="' + name + '"]:checked')?.value;
const difficulty = () => checked('difficulty') || 'medium';
const selectedModel = () => checked('model') || study.config?.model;
const modelLabel = id => (study.config?.models || []).find(model => model.id === id)?.label || id;
const runModel = run => modelLabel(run.returned_model || run.requested_model);
// The company behind a model, and whether its key is saved.
function providerOf(model) {
  const id = (study.config?.models || []).find(choice => choice.id === model)?.provider;
  return (study.config?.providers || []).find(provider => provider.id === id);
}
const modelReady = () => !!providerOf(selectedModel())?.configured;
// Play only runs on the gameplay screen, after the player has pressed Start, with nothing else in the way.
function canPlay() {
  return ui.screen === 'play' && !ui.paused && !study.busy && !study.reviewing && !document.hidden;
}
function savedDate(iso) {
  const date = new Date(iso);
  return isNaN(date) ? iso : date.toLocaleDateString('en-IE',{day:'numeric',month:'short',year:'numeric'});
}
// ---------- describing a request and a layout in words ----------
const isMoving = box => Boolean(box.move) && box.move.axis !== 'none';
const isReacting = box => Boolean(box.react) && box.react !== 'none';
const movingCount = layout => layout.platforms.filter(isMoving).length;
const reactCount = layout => layout.platforms.filter(isReacting).length;

// The user's choices on the request form.
function choices() {
  const number = id => el(id).value === '' ? null : Number(el(id).value);
  return {platforms:number('platforms'), lava:number('lava-count'), rising_lava:el('rising').checked,
    moving_platforms:el('moving').checked, reacting_platforms:el('reacting').checked, door:el('door').value, notes:el('request').value.trim()};
}
// The request sent to the model, written from those choices.
function buildPrompt(c,level) {
  const parts = [];
  if (c.platforms !== null) parts.push(plural(c.platforms,'platform'));
  if (c.lava !== null) parts.push(c.lava === 0 ? 'no lava pits' : plural(c.lava,'lava pit'));
  return 'Create ' + (level === 'easy' ? 'an ' : 'a ') + level + ' level' + (parts.length ? ' with ' + parts.join(' and ') : '') + '.' +
    (c.rising_lava ? ' Add full-floor rising lava that starts when the player moves.' : ' No rising lava.') +
    (c.moving_platforms ? ' Make some platforms move on their own.' : ' Keep every platform still.') +
    (c.reacting_platforms ? ' Make some platforms react as the player comes near: some fall soon after landing, some slide away as the player jumps to them.' : ' No platforms that react.') +
    (c.door === 'high' ? ' Put the door high up on a ledge.' : ' Keep the door at its normal height.') +
    (c.notes ? ' Extra notes: ' + c.notes : '');
}
function asked(c) {
  return [c.platforms === null ? 'any platforms' : plural(c.platforms,'platform'),
    c.lava === null ? 'any lava pits' : plural(c.lava,'lava pit'),
    c.rising_lava ? 'rising lava' : 'no rising lava', c.moving_platforms ? 'moving platforms' : 'no moving platforms',
    ...(c.reacting_platforms ? ['reacting platforms'] : []), c.door === 'high' ? 'high door' : 'normal door'].join(', ');
}
function returned(layout) {
  return [plural(layout.platforms.length,'platform'), plural(layout.lava.length,'lava pit'),
    layout.rising_lava?.enabled ? 'rising lava' : 'no rising lava',
    movingCount(layout) ? plural(movingCount(layout),'moving platform') : 'no moving platforms',
    ...(reactCount(layout) ? [plural(reactCount(layout),'reacting platform')] : []),
    layout.exit_y < 412 ? 'high door' : 'normal door'].join(', ');
}
// The short version for the session log.
function countText(layout) {
  return plural(layout.platforms.length,'platform') + ', ' + plural(layout.lava.length,'lava pit') +
    (layout.rising_lava?.enabled ? ', rising lava' : '') + (movingCount(layout) ? ', ' + plural(movingCount(layout),'moving platform') : '');
}
// The long version for the quick note.
function describeLayout(layout) {
  const platforms = layout.platforms.map((p,i) => 'Platform ' + (i+1) + ': centre (' + p.x + ', ' + p.y + '), size ' + p.width + ' × ' + p.height +
    (isMoving(p) ? ', moves ' + (p.move.axis === 'x' ? 'side to side' : 'up and down') + ' ' + p.move.distance + ' px each way at ' + p.move.speed + ' px/s' : '') +
    (REACT_TEXT[p.react] ? ', ' + REACT_TEXT[p.react] : '') + '.');
  const lava = layout.lava.map((p,i) => 'Lava pit ' + (i+1) + ': centre x=' + p.x + ', width ' + p.width + '.');
  const flood = layout.rising_lava;
  const floodNote = flood?.enabled
    ? 'Full-floor rising lava: ' + flood.speed + ' px/s from the first move; maximum rise ' + flood.max_height + ' px.'
    : 'No rising floor lava.';
  return layout.title + '\n' + layout.platforms.length + ' platforms; ' + layout.lava.length + ' short lava pits.\n' +
    [...platforms,...lava].join('\n') + '\n' + floodNote + '\nDoor centre y=' + (layout.exit_y ?? 412) + '.\n' +
    '\nPlayability still needs checking.';
}
function unsupportedChanges(prompt) {
  const changes = [];
  if (/enem(y|ies)/i.test(prompt)) changes.push('enemies');
  if (/puzzle|lever|switch|button|\bkeys?\b|unlock|gate/i.test(prompt)) changes.push('puzzles (switches, keys or gates)');
  return changes.length ? 'Not supported yet: ' + changes.join(' and ') + '.' : '';
}
function replyText(run) {
  const usage = run.usage || {};
  return (run.latency_ms != null ? (run.latency_ms/1000).toFixed(1) + ' s' : '–') +
    (usage.input_tokens != null ? ', ' + usage.input_tokens + ' in / ' + usage.output_tokens + ' out tokens' : '');
}
function apiIssue(error) {
  const message = error?.message || String(error);
  if (/timeout|timed out|abort/i.test(message)) return 'No level returned before the connection timed out. Your previous level is unchanged.';
  return 'No level generated: ' + message + ' Your previous level is unchanged.';
}
// ---------- form, session log and play counters ----------
// Rising lava needs a raised door, otherwise the lava would cover it, and pits under it would do nothing.
function lockDoorAndLava() {
  el('door').disabled = study.busy || el('rising').checked;
  el('lava-count').disabled = study.busy || el('rising').checked;
}
function syncForm() {
  if (el('rising').checked) { el('door').value = 'high'; el('lava-count').value = '0'; }
  lockDoorAndLava();
}
function setBusy(busy) {
  study.busy = busy;
  for (const input of document.querySelectorAll('.key-form input,.key-form button')) input.disabled = busy;
  for (const id of ['restart','request','platforms','lava-count',
    'rising','moving','reacting','accept','reject','reject-confirm','regenerate','retry-generation','rating-save','surprise',
    'results-replay']) el(id).disabled = busy;
  for (const input of document.querySelectorAll('input[name="difficulty"],input[name="model"]')) input.disabled = busy;
  lockDoorAndLava();
  el('generate').disabled = busy || !modelReady();
  el('generate').textContent = busy ? 'Generating…' : 'Generate level';
}
// Each generation or replay adds one row to the session log on the results screen.
// The review, lava deaths, door and rating columns keep updating while that level is on screen.
function logRun(run,result) {
  const loaded = run.status === 'valid';
  const row = el('results').tBodies[0].insertRow(0);
  const time = new Date().toLocaleTimeString('en-IE',{hour:'2-digit',minute:'2-digit'});
  // Columns: time, model, result, reply, level, review, lava deaths, door, rating.
  for (const text of [time, runModel(run), result, replyText(run), loaded ? countText(run.layout) : '–',
    '–', loaded ? '0' : '–', loaded ? 'Not yet' : '–', '–']) row.insertCell().textContent = text;
  el('results-empty')?.remove();
  study.row = loaded ? row : null;
}
function updateHud() {
  const s = study.session;
  if (!s) return;
  el('hud-deaths').textContent = s.deaths;
  el('hud-restarts').textContent = s.restarts;
  el('hud-time').textContent = s.started ? s.seconds.toFixed(1) + ' s' : 'not started';
}
// Shows a level with fresh counters: counted only while playing, never invented.
function startRun(run) {
  study.run = run;
  study.session = {runId:run.id, deaths:0, restarts:0, seconds:0, started:false, completed:false};
  updateHud();
  if (game.scene.isActive('Gameplay') || game.scene.isPaused('Gameplay')) scene().scene.restart();
  else game.scene.start('Gameplay');
  el('play-status').textContent = run.id === 'baseline'
    ? (run.layout.rising_lava?.enabled ? 'Hand-written practice level. The lava rises as soon as you move.'
      : 'Hand-written practice level. Some platforms fall or slide away as you get close.')
    : run.layout.title + '. Try reaching the door.';
}
// ---------- the game scene. Restarts always rebuild the same layout. ----------
class Gameplay extends Phaser.Scene {
  constructor() { super('Gameplay'); }
  preload() {
    for (const name of ['player','brick','door']) this.load.image(name,'assets/' + name + '.png');
  }
  create() {
    const rules = study.config.rules, layout = study.run.layout;
    this.ended = false;
    this.paused = false;
    this.restartAfterGeneration = false;
    this.moved = false;
    this.lastGround = -Infinity;
    this.flood = layout.rising_lava;
    this.floodElapsed = 0;
    this.floodStarted = false;
    this.lavaTop = rules.world.ground_y;
    this.physics.resume();
    this.physics.world.setBounds(0,0,rules.world.width,rules.world.height);
    this.physics.world.gravity.y = rules.player.gravity;
    this.paintBackground();
    this.namedObjects = new Map();
    this.solids = this.physics.add.staticGroup();
    this.hazards = this.physics.add.staticGroup();
    this.movers = [];
    this.reactors = [];
    // Each piece of the reply and the objects drawn for it, so the preview can show the level being built.
    this.pieces = [];
    this.addSolid('ground',480,500,960,80);
    layout.platforms.forEach((box,i) => this.addPlatform(box,i+1));
    layout.lava.forEach((strip,i) => this.addLavaPool(strip,i+1));
    const ledge = rules.rising_lava.start_ledge;
    const startLedge = this.flood?.enabled && this.addSolid('start-ledge',ledge.x,ledge.top+8,ledge.width,16);
    this.addDoor(rules,layout);
    // The 48 px sprite stands on the ground, or on the start ledge when the lava rises.
    const floor = startLedge ? ledge.top : rules.world.ground_y;
    this.player = this.physics.add.sprite(rules.player.spawn_x,floor-24,'player').setTint(0x4ca9bf).setDepth(5);
    this.player.setName('player').setCollideWorldBounds(true);
    this.player.body.setSize(rules.player.width,rules.player.height).setOffset(5,4);
    this.namedObjects.set('player',this.player);
    if (startLedge) {
      this.floodGraphics = this.add.graphics().setDepth(3);
      this.floodLabel = this.add.text(934,24,'The lava rises as soon as you move',{
        fontFamily:'Arial',fontSize:'14px',color:'#883c27',backgroundColor:'#fff1da',padding:{x:8,y:5}
      }).setOrigin(1,0).setDepth(6);
      this.paintFlood();
      this.pieces.push({text:'Rising lava', x:480, y:rules.world.ground_y-8, objects:[this.floodGraphics,startLedge,startLedge.cap]});
    }
    this.pieces.push({text:'Player start', x:this.player.x, y:this.player.y+62, objects:[this.player]});
    this.addControls();
    // A level that loads on a hidden screen, or before Start is pressed, stays frozen.
    if (!canPlay()) this.pausePlay();
    // A newly returned level is built up piece by piece on the preview, once.
    if (ui.screen === 'preview' && study.reviewing && study.builtRun !== study.run.id) this.buildLevel();
  }
  addPlatform(box,n) {
    const name = 'platform-' + n, moving = isMoving(box), reacting = !moving && isReacting(box);
    const block = moving ? this.addMover(name,box) : reacting ? this.addReactor(name,box) : this.addSolid(name,box.x,box.y,box.width,box.height);
    let how = '', mark = '', raise = 0;
    if (moving) {
      const sideways = box.move.axis === 'x';
      how = sideways ? ' (moves side to side)' : ' (moves up and down)';
      mark = sideways ? ' ↔' : ' ↕';
      raise = sideways ? 0 : box.move.distance;  // label above the top of its path
    } else if (reacting) {
      how = ' (' + REACT_TEXT[box.react] + ')';
      mark = REACT_MARK[box.react];
    }
    this.pieces.push({text:'Platform ' + n + how, tag:'Platform ' + n + mark, x:box.x, y:box.y-box.height/2-raise-6,
      objects:moving ? [block.track,block,block.cap] : [block,block.cap]});
  }
  addLavaPool(strip,n) {
    // Only a 14 px band at the top of the pool is deadly.
    const lava = this.add.rectangle(strip.x,453,strip.width,14,0xf16c45,0);
    this.physics.add.existing(lava,true);
    lava.setName('lava-' + n);
    this.namedObjects.set(lava.name,lava);
    this.hazards.add(lava);
    const pool = this.paintPool(strip.x,strip.width);
    this.pieces.push({text:'Lava pool ' + n, x:strip.x, y:530, objects:[lava,pool]});
  }
  addDoor(rules,layout) {
    const door = {...rules.exit, y:layout.exit_y ?? rules.exit.y};
    const raised = door.y+door.height/2 < rules.world.ground_y;
    const parts = [];
    if (raised) {
      const ledge = this.addSolid('exit-ledge',door.x,door.y+door.height/2+8,128,16);
      parts.push(ledge,ledge.cap);
    }
    parts.push(this.add.rectangle(door.x,door.y,door.width+12,door.height+12,0x89d3bc).setAlpha(.35));
    this.exit = this.add.image(door.x,door.y,'door').setDisplaySize(door.width,door.height).setTint(0xffd89d).setDepth(4);
    this.physics.add.existing(this.exit,true);
    this.exit.body.setSize(door.width,door.height);
    this.exit.setName('door');
    this.namedObjects.set('door',this.exit);
    parts.push(this.exit,this.add.text(door.x,door.y-62,'EXIT',{fontFamily:'Arial',fontSize:'12px',color:'#345b63'}).setOrigin(.5));
    this.pieces.push({text:raised ? 'Door (high ledge)' : 'Door', tag:'Door', x:door.x, y:door.y-72, objects:parts});
  }
  addControls() {
    this.physics.add.collider(this.player,this.solids);
    this.physics.add.collider(this.player,this.movers);
    this.physics.add.collider(this.player,this.reactors);
    this.physics.add.overlap(this.player,this.hazards,() => this.endLevel('death'));
    // The door overlap is the only completion signal.
    this.physics.add.overlap(this.player,this.exit,() => this.endLevel('completed'));
    this.keys = this.input.keyboard.addKeys('A,D,W,SPACE,LEFT,RIGHT,UP,R');
    this.input.keyboard.addCapture(['SPACE','UP','LEFT','RIGHT']);
    this.message = this.add.text(480,190,'',{
      fontFamily:'Arial',fontSize:'26px',color:'#183b43',backgroundColor:'#f7f4df',padding:{x:18,y:12}
    }).setOrigin(.5).setDepth(8).setVisible(false);
    this.handleRestart = event => {
      if (!event.repeat && canPlay()) this.restartLevel(true);
    };
    this.input.keyboard.on('keydown-R',this.handleRestart);
    this.events.once('shutdown',() => this.input.keyboard.off('keydown-R',this.handleRestart));
  }
  // A brick block with a teal cap. A block that is not still gets a body that ignores gravity and cannot be pushed,
  // so it carries the player standing on it.
  addBrick(name,x,y,width,height,still) {
    const object = this.add.tileSprite(x,y,width,height,'brick').setTint(0x526c7a).setName(name);
    this.physics.add.existing(object,still);
    if (!still) object.body.setAllowGravity(false).setImmovable(true);
    object.cap = this.add.rectangle(x,y-height/2+2,width,4,0x73d2b4);
    this.namedObjects.set(name,object);
    return object;
  }
  addSolid(name,x,y,width,height) {
    const object = this.addBrick(name,x,y,width,height,true);
    this.solids.add(object);
    return object;
  }
  addMover(name,box) {
    const {axis,distance} = box.move;
    // A faint track shows the whole path, in the preview and while playing.
    const track = this.add.rectangle(box.x,box.y,box.width+(axis === 'x' ? 2*distance : 0),box.height+(axis === 'y' ? 2*distance : 0))
      .setStrokeStyle(2,0x2f6f73,.45).setFillStyle(0x73d2b4,.12);
    const object = this.addBrick(name,box.x,box.y,box.width,box.height,false);
    object.track = track;
    object.move = {...box.move, home:axis === 'x' ? box.x : box.y, direction:1};
    this.movers.push(object);
    return object;
  }
  // A still platform that reacts to the player. It looks like any other platform, as in a trap level.
  addReactor(name,box) {
    const object = this.addBrick(name,box.x,box.y,box.width,box.height,false);
    object.react = {type:box.react, home:box.x, state:'waiting', at:0};
    this.reactors.push(object);
    return object;
  }
  // A pool cut into the ground: dark pit edge, deep red lava, bright top and a yellow surface line.
  paintPool(x,width) {
    const left = x-width/2, g = this.add.graphics();
    g.fillStyle(0xffb35c,.25); g.fillRect(left,436,width,18);
    g.fillStyle(0x2e3f48); g.fillRect(left-3,458,width+6,42);
    g.fillStyle(0xce452e); g.fillRect(left,454,width,42);
    g.fillStyle(0xf16c45); g.fillRect(left,454,width,14);
    g.fillStyle(0xffb35c);
    g.fillCircle(x-width/4,474,3); g.fillCircle(x+width/5,482,4); g.fillCircle(x,490,2);
    g.lineStyle(3,0xffd875); g.beginPath();
    for (let dx=0; dx<=width; dx+=8) g.lineTo(left+dx,454+Math.sin(dx/6)*1.5);
    g.strokePath();
    return g;
  }
  paintBackground() {
    this.cameras.main.setBackgroundColor('#ddecdf');
    const g = this.add.graphics();
    g.fillStyle(0xc9dfd1); g.fillCircle(130,390,160); g.fillCircle(470,430,230); g.fillCircle(820,390,190);
    g.fillStyle(0xeaf3e6); g.fillRoundedRect(110,105,150,24,12); g.fillRoundedRect(615,135,170,24,12);
    g.fillStyle(0xaacbbc); g.fillRect(0,425,960,35);
    this.add.text(26,24,study.run.layout.title,{fontFamily:'Arial',fontSize:'15px',color:'#345b63'});
  }
  paintFlood() {
    const g = this.floodGraphics;
    const width = study.config.rules.world.width;
    const bottom = study.config.rules.world.height;
    g.clear();
    g.fillStyle(0xce452e,1);
    g.fillRect(0,this.lavaTop,width,bottom-this.lavaTop);
    g.fillStyle(0xf67d32,1);
    g.fillRect(0,this.lavaTop,width,Math.min(22,bottom-this.lavaTop));
    g.lineStyle(4,0xffd875,1);
    g.beginPath();
    for (let x=0; x<=width; x+=16) {
      const y = this.lavaTop+Math.sin(x/30+this.floodElapsed/350)*2;
      if (!x) g.moveTo(x,y); else g.lineTo(x,y);
    }
    g.strokePath();
  }
  // Shows a new level appearing one piece at a time on the preview, each with a label.
  buildLevel() {
    study.builtRun = study.run.id;
    this.floodLabel?.setVisible(false);
    el('build-log').replaceChildren();
    this.labels = [];
    for (const piece of this.pieces) for (const object of piece.objects) { object.fullAlpha = object.alpha; object.setAlpha(0); }
    this.pieces.forEach((piece,i) => this.time.delayedCall(400+i*380,() => {
      for (const object of piece.objects) object.setAlpha(object.fullAlpha);
      const label = this.add.text(piece.x,piece.y,piece.tag || piece.text,{
        fontFamily:'Arial',fontSize:'19px',color:'#203e48',backgroundColor:'#fff8df',padding:{x:6,y:3}
      }).setOrigin(.5,1).setDepth(7);
      label.setX(Phaser.Math.Clamp(piece.x,label.width/2+4,956-label.width/2));
      this.labels.push(label);
      el('build-log').append(Object.assign(document.createElement('li'),{textContent:piece.text}));
      el('build-box').hidden = false;
    }));
  }
  // Skips the rest of the build-up and removes its labels before play.
  finishBuild() {
    if (!this.labels) return;
    this.time.removeAllEvents();
    for (const label of this.labels) label.destroy();
    this.labels = null;
    this.floodLabel?.setVisible(true);
    for (const piece of this.pieces) for (const object of piece.objects) object.setAlpha(object.fullAlpha);
  }
  updateFlood(delta) {
    if (!this.flood?.enabled) return;
    if (this.floodStarted) this.floodElapsed += Math.min(delta,50);
    // No countdown: the lava climbs from the player's first move.
    const rise = Math.min(this.flood.max_height,this.floodElapsed/1000*this.flood.speed);
    this.lavaTop = study.config.rules.world.ground_y-rise;
    if (this.floodStarted) {
      this.floodLabel.setText(rise < this.flood.max_height ? 'The lava is rising — get to the door!' : 'Lava at its highest level');
    }
    this.paintFlood();
    // Any part of the player at or below the lava surface dies.
    const body = this.player.body;
    if (body.bottom >= this.lavaTop && body.top < study.config.rules.world.height &&
        body.right > 0 && body.left < study.config.rules.world.width) this.endLevel('death');
  }
  // Back and forth between home-distance and home+distance at a steady speed.
  updateMovers() {
    for (const m of this.movers) {
      const {axis,distance,speed,home} = m.move;
      const at = axis === 'x' ? m.x : m.y;
      if (at >= home+distance) m.move.direction = -1;
      if (at <= home-distance) m.move.direction = 1;
      if (axis === 'x') m.body.setVelocity(m.move.direction*speed,0);
      else m.body.setVelocity(0,m.move.direction*speed);
      m.cap.setPosition(m.x,m.y-m.height/2+2);
    }
  }
  updateReactors(time) {
    const rules = study.config.rules.reacting_platforms;
    for (const m of this.reactors) {
      if (m.react.type === 'fall') this.updateFalling(m,time,rules);
      else this.updateDodging(m,rules);
      m.cap.setPosition(m.x,m.y-m.height/2+2);
    }
  }
  // Shakes once the player lands on it, drops after fall_delay_ms and is gone once off screen.
  updateFalling(m,time,rules) {
    const r = m.react, p = this.player.body;
    const onIt = (p.touching.down || p.blocked.down) && Math.abs(p.bottom-(m.y-m.height/2)) < 4 &&
      p.right > m.x-m.width/2 && p.left < m.x+m.width/2;
    if (r.state === 'waiting' && onIt) { r.state = 'shaking'; r.at = time; m.setTint(0x8a5a4a); }
    if (r.state === 'shaking') {
      m.x = r.home + (Math.floor(time/40) % 2 ? 2 : -2);
      if (time-r.at >= rules.fall_delay_ms) { r.state = 'falling'; m.x = r.home; m.body.setAllowGravity(true); }
    }
    if (r.state === 'falling' && m.y > 620) { r.state = 'gone'; m.body.enable = false; m.setVisible(false); m.cap.setVisible(false); }
  }
  // Once, when the player is in the air close to it, slides dodge_distance px to one side and stays there.
  updateDodging(m,rules) {
    const r = m.react, p = this.player.body, direction = r.type === 'dodge_right' ? 1 : -1;
    if (r.state === 'waiting') {
      const inAir = !(p.touching.down || p.blocked.down);
      const gap = Math.max(m.x-m.width/2-p.right, p.left-(m.x+m.width/2), 0);
      if (inAir && gap < rules.dodge_trigger && p.bottom < m.y-m.height/2+30) {
        r.state = 'sliding';
        m.body.setVelocityX(direction*360);
      }
    } else if (r.state === 'sliding' && Math.abs(m.x-r.home) >= rules.dodge_distance) {
      r.state = 'done';
      m.body.setVelocityX(0);
      m.x = r.home + direction*rules.dodge_distance;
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
    this.finishBuild();
    this.paused = false;
    if (!this.ended) { this.physics.resume(); this.tweens.resumeAll(); }
  }
  endLevel(outcome) {
    if (this.ended || study.busy || this.paused) return;
    this.ended = true;
    this.player.setVelocity(0,0);
    this.physics.pause();
    this.tweens.pauseAll();
    if (outcome === 'death') {
      study.session.deaths++;
      updateHud();
      this.message.setText('Lava — try again').setVisible(true);
      el('play-status').textContent = 'You touched the lava. Restarting the same level.';
      if (study.row) study.row.cells[LOG.deaths].textContent = String(Number(study.row.cells[LOG.deaths].textContent) + 1);
      this.time.delayedCall(550,() => {
        // A delayed death must never restart a scene during a pending generation.
        if (!study.busy) this.restartLevel();
        else this.restartAfterGeneration = true;
      });
    } else {
      study.session.completed = true;
      this.message.setText('Door reached!').setVisible(true);
      if (study.row) study.row.cells[LOG.door].textContent = 'Reached';
      el('play-status').textContent = 'Door reached!';
      onLevelCompleted();
    }
  }
  restartLevel(manual=false) {
    if (study.busy) return;
    if (manual && study.session) { study.session.restarts++; updateHud(); }
    this.scene.restart();
    el('play-status').textContent = 'Same level — try again.';
  }
  update(time,delta) {
    if (!this.player || this.ended || this.paused || !canPlay()) return;
    const left = this.keys.A.isDown || this.keys.LEFT.isDown;
    const right = this.keys.D.isDown || this.keys.RIGHT.isDown;
    const jump = Phaser.Input.Keyboard.JustDown(this.keys.SPACE) ||
      Phaser.Input.Keyboard.JustDown(this.keys.W) || Phaser.Input.Keyboard.JustDown(this.keys.UP);
    if (left !== right || jump) {
      this.floodStarted = true;
      if (!this.moved) { this.moved = true; study.session.started = true; }
    }
    // Play time runs from the first move and only while the game is actually being played.
    if (this.moved) {
      study.session.seconds += Math.min(delta,100)/1000;
      this.hudTick = (this.hudTick || 0) + delta;
      if (this.hudTick > 100) { this.hudTick = 0; updateHud(); }
    }
    this.player.setVelocityX(left === right ? 0 : (left ? -1 : 1)*study.config.rules.player.speed);
    if (left !== right) this.player.setFlipX(left);
    // Standing on a moving platform only counts as touching it, not blocked, so both count as ground.
    // A short grace time lets the player jump off a platform that is moving down and briefly drops away.
    const body = this.player.body;
    if (body.blocked.down || body.touching.down) this.lastGround = time;
    if (jump && time-this.lastGround < 100) {
      this.player.setVelocityY(study.config.rules.player.jump_velocity);
      this.lastGround = -Infinity;
    }
    this.updateFlood(delta);
    if (!this.ended) { this.updateMovers(); this.updateReactors(time); }
  }
}
const game = new Phaser.Game({
  type:Phaser.AUTO,parent:'game',width:960,height:540,pixelArt:true,
  physics:{default:'arcade',arcade:{gravity:{y:1100}}},
  scale:{mode:Phaser.Scale.FIT,autoCenter:Phaser.Scale.CENTER_BOTH},scene:[],autoFocus:false
});
function scene() { return game.scene.getScene('Gameplay'); }
// ---------- asking the model for a level ----------
async function generateLevel(feedback='') {
  if (study.busy || study.reviewing || !modelReady()) return;
  const picked = choices();
  const level = difficulty();
  const base = buildPrompt(picked,level);
  // The request can end in the user's own notes, which may have no full stop.
  const prompt = feedback ? base + (/[.!?]$/.test(base) ? '' : '.') + ' Feedback on the last attempt: ' + feedback : base;
  const model = selectedModel();
  const limitations = unsupportedChanges(prompt);
  study.lastFeedback = feedback;
  setBusy(true);
  scene()?.pausePlay();
  if (scene()?.message && !scene().ended) scene().message.setText('Waiting for ' + modelLabel(model) + '…').setVisible(true);
  setPreview('loading',{model,difficulty:level});
  el('note-prompt').textContent = prompt;
  el('note-result').textContent = 'Waiting for ' + modelLabel(model) + '…';
  el('note-status').textContent = '';
  tell('Generating a level with ' + modelLabel(model) + '… ' + limitations);
  try {
    const run = await api('/api/generate',{prompt,difficulty:level,model,choices:picked});
    const modelNote = 'Model: ' + run.requested_model + '\n';
    const limitNote = limitations ? '\n' + limitations : '';
    if (run.status === 'valid') {
      study.pending = {previous:study.run, previousRow:study.row};
      startRun(run);
      logRun(run,'Passed checks');
      el('note-result').textContent = modelNote + describeLayout(run.layout) + limitNote;
      startReview(run,picked);
      tell('Level generated. Check it, then accept or reject it. ' + limitations);
    } else {
      const errors = (run.validation_errors || []).join(' ');
      logRun(run,run.status === 'api_error' ? 'API error' : 'Rejected: ' + errors);
      const message = run.status === 'api_error'
        ? apiIssue(run.error || 'The API did not return a level.')
        : modelLabel(model) + ' returned a layout that could not be loaded. ' + errors + ' Your previous level is unchanged.';
      tell(message,true);
      setPreview(run.status === 'api_error' ? 'error' : 'invalid',{run,model,difficulty:level,message});
      // A rejected layout is described if it has the shape to describe, but it is never loaded.
      const shown = run.original_layout && Array.isArray(run.original_layout.platforms) && Array.isArray(run.original_layout.lava);
      el('note-result').textContent = modelNote + message +
        (shown ? '\nReturned layout (not loaded):\n' + describeLayout(run.original_layout) : '') + limitNote;
    }
  } catch (error) {
    logRun({requested_model:model,status:'api_error'},'No reply');
    const message = apiIssue(error);
    tell(message,true);
    setPreview('error',{model,difficulty:level,message});
    el('note-result').textContent = message;
  } finally {
    setBusy(false);
    if (scene()?.message && !scene().ended) scene().message.setVisible(false);
    if (scene()?.restartAfterGeneration) scene().restartLevel();
    else scene()?.resumePlay();
    syncForm();
  }
}
// ---------- review: every returned level is accepted or rejected before it can be played ----------
function startReview(run,picked) {
  study.reviewing = true;
  study.row.cells[LOG.review].textContent = 'Waiting';
  el('review-summary').textContent = 'You asked for: ' + asked(picked) + '. The model returned “' + run.layout.title + '”: ' +
    returned(run.layout) + '.';
  el('reject-box').hidden = true;
  setPreview('review',{run,model:run.requested_model,difficulty:run.difficulty});
}
el('accept').addEventListener('click',async () => {
  if (!study.reviewing) return;
  study.row.cells[LOG.review].textContent = 'Accepted';
  study.reviewing = false;
  onAccepted(study.run);
  setPreview('accepted',{run:study.run,model:study.run.requested_model,difficulty:study.run.difficulty});
  try { await sendFeedback({kind:'review',decision:'accepted'}); }
  catch (error) { tell('Accepted, but the review could not be saved: ' + error.message,true); }
});
el('reject').addEventListener('click',() => { el('reject-box').hidden = false; el('reject-reason').focus(); });
el('reject-confirm').addEventListener('click',async () => {
  if (!study.reviewing) return;
  const reason = el('reject-reason').value, comment = el('reject-comment').value.trim();
  const rejected = study.run;
  study.row.cells[LOG.review].textContent = 'Rejected: ' + REASONS[reason];
  try { await sendFeedback({kind:'review',decision:'rejected',reason,comment},rejected.id); }
  catch (error) { tell('Rejected, but the review could not be saved: ' + error.message,true); }
  // The previous level comes back, with its own log row.
  study.reviewing = false;
  startRun(study.pending.previous);
  study.row = study.pending.previousRow;
  study.feedback = 'it was rejected as ' + REASONS[reason] + (comment ? ' (' + comment + ')' : '') + '.';
  el('reject-comment').value = '';
  setPreview('rejected',{run:rejected,model:rejected.requested_model,difficulty:rejected.difficulty,reason:REASONS[reason]});
  tell('Level rejected. Your previous level is back.');
});
el('regenerate').addEventListener('click',() => generateLevel(study.feedback));
el('retry-generation').addEventListener('click',() => generateLevel(study.lastFeedback));
// ---------- rating, after playing ----------
function resetRating() {
  for (const input of el('rating-box').querySelectorAll('input')) {
    if (input.type === 'radio') input.checked = false; else input.value = '';
  }
  el('rating-status').textContent = '';
  el('rating-save').hidden = false;
}
el('rating-save').addEventListener('click',async () => {
  const rated = checked('rate-difficulty'), matched = checked('rate-matched'), fair = checked('rate-fair');
  if (!rated || !matched || !fair) {
    el('rating-status').textContent = 'Answer all three questions first.';
    return;
  }
  const row = study.row, session = study.session;
  const body = {kind:'rating',difficulty:Number(rated),matched,fair,
    completed:Boolean(session?.completed), deaths:session?.deaths || 0,
    comment:el('rating-comment').value.trim()};
  try {
    await sendFeedback(body);
    if (row) row.cells[LOG.rating].textContent = rated + '/5, matched: ' + matched + ', fair: ' + fair;
    el('rating-status').textContent = 'Rating saved. Thank you.';
    el('rating-save').hidden = true;
  } catch (error) {
    el('rating-status').textContent = 'The rating could not be saved: ' + error.message;
  }
});
el('rising').addEventListener('change',syncForm);
syncForm();
// ---------- saved levels: loaded from disk, checked again with today's rules, never repaired. No API call. ----------
async function loadSaved(id) {
  if (study.busy || study.reviewing || !id) return false;
  setBusy(true);
  scene()?.pausePlay();
  try {
    const {run,check_errors} = await api('/api/replay/' + encodeURIComponent(id));
    const when = savedDate(run.created_at);
    el('note-prompt').textContent = run.prompt;
    if (check_errors.length) {
      logRun({...run,status:'invalid_output'},'Saved reply rejected: ' + check_errors.join(' '));
      tell('The saved level no longer passes the checks. Your current level is unchanged.',true);
      return false;
    }
    startRun(run);
    logRun(run,'Saved reply from ' + when + ' (no API call)');
    el('play-status').textContent = 'Saved level from ' + when + ': ' + run.layout.title + '. No API call made.';
    el('note-result').textContent = 'Replay of a saved reply from ' + when + '. No new API call.\nModel: ' +
      (run.returned_model || run.requested_model) + '\n' + describeLayout(run.layout);
    tell('Saved level loaded from ' + when + '. No API call made.');
    return true;
  } catch (error) {
    tell('The saved level could not be loaded: ' + error.message + ' Your current level is unchanged.',true);
    return false;
  } finally {
    setBusy(false);
  }
}
// ---------- API keys: one small form per company, so Claude, OpenAI and Gemini keys are kept apart ----------
function renderKeys(config) {
  el('key-rows').replaceChildren();
  for (const provider of config.providers || []) {
    const form = Object.assign(document.createElement('form'),{className:'key-form'});
    form.dataset.provider = provider.id;
    const label = Object.assign(document.createElement('label'),{htmlFor:'key-' + provider.id, textContent:provider.name});
    const input = Object.assign(document.createElement('input'),{id:'key-' + provider.id, type:'password',
      autocomplete:'off', spellcheck:false, placeholder:provider.key_hint});
    const save = Object.assign(document.createElement('button'),{type:'submit', className:'primary', textContent:'Save key'});
    const forget = Object.assign(document.createElement('button'),{type:'button', textContent:'Forget'});
    const status = Object.assign(document.createElement('p'),{className:'note', id:'key-status-' + provider.id});
    form.append(label,input,save,forget,status);
    form.addEventListener('submit',event => { event.preventDefault(); saveKey(provider.id,input.value); });
    forget.addEventListener('click',() => forgetKey(provider.id));
    el('key-rows').append(form);
  }
}
// Updates the key status lines and greys out models whose company has no key.
function showConnection() {
  for (const provider of study.config.providers || []) {
    const status = el('key-status-' + provider.id);
    if (status) status.textContent = provider.storage_error || (!provider.configured ? 'No key saved.'
      : provider.key_saved ? 'Key saved encrypted on this PC.' : 'Key set for this session.');
  }
  for (const label of document.querySelectorAll('#model-choices label')) {
    const ready = !!providerOf(label.dataset.model)?.configured;
    label.classList.toggle('model-off',!ready);
    label.querySelector('.model-key').textContent = ready ? '' : ' (no key yet)';
  }
  const provider = providerOf(selectedModel());
  el('not-configured-text').textContent = 'No ' + (provider?.name || '') + ' API key saved, so this model cannot make levels.';
  el('not-configured').hidden = modelReady();
  el('generate').disabled = study.busy || !modelReady();
}
async function saveKey(provider,key) {
  if (study.busy) return;
  setBusy(true);
  try {
    Object.assign(study.config,await api('/api/configure',{provider,key,model:selectedModel()}));
    if (key) el('key-' + provider).value = '';
    const name = study.config.providers.find(row => row.id === provider).name;
    tell(key ? name + ' key saved.' : 'Add a ' + name + ' key first.');
  } catch (error) {
    // Keep the error on screen: showConnection() would replace it.
    el('key-status-' + provider).textContent = error.message;
    tell(error.message,true);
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
    Object.assign(study.config,await api('/api/forget-key',{provider}));
    el('key-' + provider).value = '';
    tell('Saved key removed.');
  } catch (error) { tell(error.message,true); }
  finally { setBusy(false); showConnection(); }
}
// ---------- quick note, keyboard focus and start-up ----------
el('copy-note').addEventListener('click',async () => {
  const text = 'Request:\n' + el('note-prompt').textContent + '\n\nResult:\n' +
    el('note-result').textContent + '\n\nIssue noted:\n' + el('issue').value;
  try {
    await navigator.clipboard.writeText(text);
    el('note-status').textContent = 'Copied — ready to paste into your document.';
  } catch { el('note-status').textContent = 'Clipboard unavailable. Select and copy the note text instead.'; }
});
// Typing in any field must never move the player.
document.addEventListener('focusin',event => {
  if (!event.target.matches('input,select,textarea')) return;
  game.input.keyboard.enabled = false;
  if (ui.screen === 'play' && !ui.paused) pauseGame();
  else if (scene()?.player) scene().pausePlay();
});
document.addEventListener('focusout',() => {
  game.input.keyboard.enabled = canPlay();
});
el('game').addEventListener('pointerdown',() => {
  if (!canPlay()) return;
  document.activeElement?.blur();
  el('game').focus();
  game.input.keyboard.enabled = true;
  if (scene()?.player) scene().resumePlay();
});
game.events.once('ready',() => {
  game.scene.add('Gameplay',Gameplay,false);
  api('/api/status').then(config => {
    study.config = config;
    if (!config.rules || !config.baseline) throw new Error('Restart the local server with Start-Game.cmd.');
    renderKeys(config);
    renderModels(config);
    // ?practice=react opens the reacting-platforms practice level instead of the rising-lava one.
    const practice = new URLSearchParams(location.search).get('practice') === 'react' && config.trap_practice;
    startRun({id:'baseline',layout:practice || config.baseline});
    setBusy(false);
    showConnection();
    onConfigReady();
    tell(config.providers.some(provider => provider.configured) ? 'Ready.' : 'No API key saved yet. Add one in Settings to generate levels.');
  }).catch(error => tell(error.message,true));
});
