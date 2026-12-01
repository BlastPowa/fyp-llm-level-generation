/* Small level prototype. Restarts always reuse the current layout. */
const study = {run:null, config:null, busy:false, row:null, reviewing:false, pending:null, feedback:''};
const el = id => document.getElementById(id);
const tell = (text,error=false) => {
  el('status').textContent = text;
  el('status').dataset.error = String(error);
};
async function api(path,body) {
  const response = await fetch(path,{
    method:body ? 'POST' : 'GET', headers:body ? {'Content-Type':'application/json'} : {},
    body:body ? JSON.stringify(body) : undefined, signal:AbortSignal.timeout(45000)
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'The local server could not complete the request.');
  return result;
}
const plural = (n,word) => n + ' ' + word + (n === 1 ? '' : 's');
// The request sent to the model is built from the user's choices, so the user can see exactly what goes in.
function choices() {
  const number = id => el(id).value === '' ? null : Number(el(id).value);
  return {platforms:number('platforms'), lava:number('lava-count'), rising_lava:el('rising').checked,
    trick_platforms:el('tricks').checked, door:el('door').value, notes:el('request').value.trim()};
}
function buildPrompt(c=choices()) {
  const parts = [];
  if (c.platforms !== null) parts.push(plural(c.platforms,'platform'));
  if (c.lava !== null) parts.push(c.lava === 0 ? 'no lava pits' : plural(c.lava,'lava pit'));
  const difficulty = el('preset').value;
  return 'Create ' + (difficulty === 'easy' ? 'an ' : 'a ') + difficulty + ' level' + (parts.length ? ' with ' + parts.join(' and ') : '') + '.' +
    (c.rising_lava ? ' Add full-floor rising lava that starts when the player moves.' : ' No rising lava.') +
    (c.trick_platforms ? ' Add trick platforms that dodge before landing.' : ' No trick platforms.') +
    (c.door === 'high' ? ' Put the door high up on a ledge.' : ' Keep the door at its normal height.') +
    (c.notes ? ' Extra notes: ' + c.notes : '');
}
function syncForm() {
  // Rising lava needs a raised door, otherwise the lava would cover it.
  if (el('rising').checked) el('door').value = 'high';
  el('door').disabled = el('rising').checked || study.busy;
  el('request-preview').textContent = buildPrompt();
}
function asked(c) {
  return [c.platforms === null ? 'any platforms' : plural(c.platforms,'platform'),
    c.lava === null ? 'any lava pits' : plural(c.lava,'lava pit'),
    c.rising_lava ? 'rising lava' : 'no rising lava', c.trick_platforms ? 'trick platforms' : 'no trick platforms',
    c.door === 'high' ? 'high door' : 'normal door'].join(', ');
}
function returned(layout) {
  return [plural(layout.platforms.length,'platform'), plural(layout.lava.length,'lava pit'),
    layout.rising_lava?.enabled ? 'rising lava' : 'no rising lava', layout.trick_platforms ? 'trick platforms' : 'no trick platforms',
    layout.exit_y < 412 ? 'high door' : 'normal door'].join(', ');
}
function sendFeedback(body) {
  return api('/api/feedback',{run_id:study.run.id,...body});
}
const REASONS = {door_unreachable:'door unreachable', too_easy:'too easy', too_hard:'too hard',
  missing_requested:'something asked for is missing', other:'other'};
function apiIssue(error) {
  const message = error?.message || String(error);
  if (/timeout|timed out|abort/i.test(message)) return 'No level returned before the connection timed out. The current level is unchanged.';
  return 'No level generated: ' + message + ' The current level is unchanged.';
}
function modelLabel(id) {
  return (study.config?.models || []).find(model => model.id === id)?.label || id;
}
function savedDate(iso) {
  const date = new Date(iso);
  return isNaN(date) ? iso : date.toLocaleDateString('en-IE',{day:'numeric',month:'short',year:'numeric'});
}
function countText(layout) {
  const count = (n,word) => n + ' ' + word + (n === 1 ? '' : 's');
  return count(layout.platforms.length,'platform') + ', ' + count(layout.lava.length,'lava pit') +
    (layout.rising_lava?.enabled ? ', rising lava' : '') + (layout.trick_platforms ? ', trick platforms' : '');
}
// Each generation or replay adds one row to the results table under the game.
// Lava deaths and the door column keep updating while that level is played.
function logRun(run,result) {
  const usage = run.usage || {};
  const loaded = run.status === 'valid';
  const row = el('results').tBodies[0].insertRow(0);
  for (const text of [
    new Date().toLocaleTimeString('en-IE',{hour:'2-digit',minute:'2-digit'}),
    modelLabel(run.returned_model || run.requested_model),
    result,
    (run.latency_ms != null ? (run.latency_ms/1000).toFixed(1) + ' s' : '–') +
      (usage.input_tokens != null ? ', ' + usage.input_tokens + ' in / ' + usage.output_tokens + ' out' : ''),
    loaded ? countText(run.layout) : '–',
    '–',
    loaded ? '0' : '–',
    loaded ? 'Not yet' : '–',
    '–'
  ]) row.insertCell().textContent = text;
  el('results-empty')?.remove();
  study.row = loaded ? row : null;
}
async function loadReplays() {
  const {replays} = await api('/api/replays');
  // Keep the user's choice when the list refreshes in the background.
  const chosen = el('replay').value;
  el('replay').replaceChildren();
  for (const run of replays) {
    el('replay').add(new Option(savedDate(run.created_at) + ' · ' + modelLabel(run.model) + ' · ' + run.title,run.id));
  }
  if (replays.some(run => run.id === chosen)) el('replay').value = chosen;
  el('replay-box').hidden = !replays.length;
}
function setBusy(busy) {
  study.busy = busy;
  for (const id of ['restart','connect','forget-key','request','preset','api-key','model','replay','replay-load',
    'platforms','lava-count','rising','tricks','accept','reject','reject-confirm','regenerate','rating-save','rate-now']) el(id).disabled = busy;
  el('door').disabled = busy || el('rising').checked;
  el('generate').disabled = busy || !study.config?.configured || study.reviewing;
  el('generate').textContent = busy ? 'Generating…' : 'Generate with ' + (study.config?.provider === 'openai' ? 'GPT' : 'Claude');
}
function startRun(run) {
  study.run = run;
  el('rating-box').hidden = true;
  el('rate-now').hidden = run.id === 'baseline';
  if (game.scene.isActive('Gameplay')) scene().scene.restart();
  else game.scene.start('Gameplay');
  el('play-status').textContent = run.id === 'baseline'
    ? 'Hand-written practice level — the lava rises as soon as you move.'
    : run.layout.title + ' — try reaching the door.';
}
function describeLayout(layout) {
  const platforms = layout.platforms.map((p,i) => 'Platform ' + (i+1) + ': centre (' + p.x + ', ' + p.y + '), size ' + p.width + ' × ' + p.height + '.');
  const lava = layout.lava.map((p,i) => 'Lava pit ' + (i+1) + ': centre x=' + p.x + ', width ' + p.width + '.');
  const flood = layout.rising_lava;
  const floodNote = flood?.enabled
    ? 'Full-floor rising lava: ' + flood.speed + ' px/s from the first move; maximum rise ' + flood.max_height + ' px.'
    : 'No rising floor lava.';
  return layout.title + '\n' + layout.platforms.length + ' platforms; ' + layout.lava.length + ' short lava pits.\n' +
    [...platforms,...lava].join('\n') + '\n' + floodNote + '\nDoor centre y=' +
    (layout.exit_y ?? 412) + '.\n' +
    (layout.trick_platforms ? 'Trick platforms: hidden platforms dodge before landing; moves change each retry.' : 'Trick platforms off.') +
    '\nPlayability still needs checking.';
}
function unsupportedChanges(prompt) {
  const changes = [];
  if (/enemy|enemies/i.test(prompt)) changes.push('enemies');
  return changes.length ? 'Not supported yet: ' + changes.join(' and ') + '.' : '';
}
class Gameplay extends Phaser.Scene {
  constructor() { super('Gameplay'); }
  preload() {
    this.load.image('player','assets/player.png');
    this.load.image('brick','assets/brick.png');
    this.load.image('door','assets/door.png');
  }

  create() {
    this.ended = false;
    this.restartAfterGeneration = false;
    this.paused = false;
    this.floodElapsed = 0;
    this.floodStarted = false;
    this.flood = study.run.layout.rising_lava;
    this.lavaTop = study.config.rules.world.ground_y;
    this.physics.resume();
    const rules = study.config.rules;
    const layout = study.run.layout;
    this.physics.world.setBounds(0,0,rules.world.width,rules.world.height);
    this.physics.world.gravity.y = rules.player.gravity;
    this.paintBackground();
    this.namedObjects = new Map();
    this.solids = this.physics.add.staticGroup();
    this.hazards = this.physics.add.staticGroup();
    this.addSolid('ground',480,500,960,80);
    layout.platforms.forEach((box,i) => this.addSolid('platform-' + (i+1),box.x,box.y,box.width,box.height));
    this.trickMoves = 0;
    // Seeded from the layout: the same level always picks the same trick platforms and the same dodges,
    // so a player can learn it across retries.
    this.trickSeed = JSON.stringify(layout);
    this.trickRandom = new Phaser.Math.RandomDataGenerator([this.trickSeed]);
    this.trickPlatforms = [];
    if (layout.trick_platforms) {
      const candidates = layout.platforms.map((box,i) => this.namedObjects.get('platform-' + (i+1)));
      for (let i=candidates.length-1; i>0; i--) {
        const j = this.trickRandom.between(0,i);
        [candidates[i],candidates[j]] = [candidates[j],candidates[i]];
      }
      this.trickPlatforms = candidates.slice(0,this.trickRandom.between(1,Math.min(2,candidates.length) || 1));
    }
    layout.lava.forEach((strip,i) => {
      const lava = this.add.rectangle(strip.x,453,strip.width,14,0xf16c45).setStrokeStyle(2,0xe6a24c);
      this.physics.add.existing(lava,true);
      lava.setName('lava-' + (i+1));
      this.namedObjects.set(lava.name,lava);
      this.hazards.add(lava);
      this.add.rectangle(strip.x,448,strip.width,3,0xffd578);
    });
    const door = {...rules.exit,y:layout.exit_y ?? rules.exit.y};
    if (this.flood?.enabled) {
      const ledge = rules.rising_lava.start_ledge;
      this.addSolid('start-ledge',ledge.x,ledge.top+8,ledge.width,16);
    }
    if (door.y+door.height/2 < rules.world.ground_y) {
      this.addSolid('exit-ledge',door.x,door.y+door.height/2+8,128,16);
    }
    this.add.rectangle(door.x,door.y,door.width+12,door.height+12,0x89d3bc).setAlpha(.35);
    this.exit = this.add.image(door.x,door.y,'door').setDisplaySize(door.width,door.height).setTint(0xffd89d).setDepth(4);
    this.physics.add.existing(this.exit,true);
    this.exit.body.setSize(door.width,door.height);
    this.exit.setName('door');
    this.namedObjects.set('door',this.exit);
    this.add.text(door.x,door.y-62,'EXIT',{fontFamily:'Arial',fontSize:'12px',color:'#345b63'}).setOrigin(.5);
    this.player = this.physics.add.sprite(rules.player.spawn_x,
      rules.player.spawn_y-(this.flood?.enabled ? 34 : 0),'player').setTint(0x4ca9bf).setDepth(5);
    this.player.setName('player').setCollideWorldBounds(true);
    this.player.body.setSize(rules.player.width,rules.player.height).setOffset(5,4);
    this.namedObjects.set('player',this.player);
    if (this.flood?.enabled) {
      this.floodGraphics = this.add.graphics().setDepth(3);
      this.floodLabel = this.add.text(934,24,'The lava rises as soon as you move',{
        fontFamily:'Arial',fontSize:'14px',color:'#883c27',backgroundColor:'#fff1da',padding:{x:8,y:5}
      }).setOrigin(1,0).setDepth(6);
      this.paintFlood();
    }
    this.physics.add.collider(this.player,this.solids);
    this.physics.add.overlap(this.player,this.hazards,() => this.endLevel('death'));
    this.physics.add.overlap(this.player,this.exit,() => this.endLevel('completed'));
    this.keys = this.input.keyboard.addKeys('A,D,W,SPACE,LEFT,RIGHT,UP,R');
    this.input.keyboard.addCapture(['SPACE','UP','LEFT','RIGHT']);
    this.message = this.add.text(480,190,'',{
      fontFamily:'Arial',fontSize:'26px',color:'#183b43',backgroundColor:'#f7f4df',padding:{x:18,y:12}
    }).setOrigin(.5).setDepth(8).setVisible(false);
    this.handleRestart = event => {
      if (!event.repeat && !study.busy) this.restartLevel();
    };
    this.input.keyboard.on('keydown-R',this.handleRestart);
    this.events.once('shutdown',() => this.input.keyboard.off('keydown-R',this.handleRestart));
    if (document.activeElement?.matches('input,select,textarea')) this.pausePlay();
  }

  paintFlood() {
    const g = this.floodGraphics;
    if (!g) return;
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

  updateFlood(delta) {
    if (!this.flood?.enabled) return;
    if (this.floodStarted) this.floodElapsed += Math.min(delta,50);
    const seconds = this.floodElapsed/1000;
    // No countdown: the lava climbs from the player's first move.
    const rise = Math.min(this.flood.max_height,seconds*this.flood.speed);
    this.lavaTop = study.config.rules.world.ground_y-rise;
    if (this.floodStarted) {
      this.floodLabel.setText(rise < this.flood.max_height ? 'The lava is rising — get to the door!' : 'Lava at its highest level');
    }
    this.paintFlood();
    // Test the actual rising surface, not the old fixed strip at floor height.
    const body = this.player.body;
    if (body.bottom >= this.lavaTop && body.top < study.config.rules.world.height &&
        body.right > 0 && body.left < study.config.rules.world.width) this.endLevel('death');
  }

  addSolid(name,x,y,width,height) {
    const object = this.add.tileSprite(x,y,width,height,'brick').setTint(0x526c7a).setName(name);
    this.physics.add.existing(object,true);
    this.solids.add(object);
    this.namedObjects.set(name,object);
    object.cap = this.add.rectangle(x,y-height/2+2,width,4,0x73d2b4);
    return object;
  }

  updateTricks() {
    const body = this.player.body;
    if (body.blocked.down || body.velocity.y < -100) return;
    for (const platform of this.trickPlatforms) {
      if (platform.dodged) continue;
      const gap = platform.y-platform.height/2-body.bottom;
      if (gap<3 && Math.abs(body.velocity.y)<10) continue;
      const predictedX = body.center.x+body.velocity.x*.20;
      if (gap < 0 || gap > 80 || Math.abs(predictedX-platform.x) > platform.width/2+8) continue;
      platform.dodged = true;
      // Each platform has its own seeded sequence, so its dodge does not depend on the order platforms are reached.
      const random = new Phaser.Math.RandomDataGenerator([this.trickSeed + platform.name]);
      for (let attempt=0; attempt<8; attempt++) {
        const direction = random.frac()<.5 ? -1 : 1;
        const x = Phaser.Math.Clamp(platform.x+direction*random.between(56,90),
          160+platform.width/2,800-platform.width/2);
        const y = Phaser.Math.Clamp(platform.y+random.between(-12,12),
          110+platform.height/2,460-platform.height/2);
        if (Math.abs(x-platform.x)<30) continue;
        const overlaps = [...this.namedObjects.values()].some(other =>
          other !== platform && other.name.startsWith('platform-') &&
          Math.abs(x-other.x)<(platform.width+other.width)/2 &&
          Math.abs(y-other.y)<(platform.height+other.height)/2);
        if (overlaps) continue;
        this.trickMoves++;
        this.tweens.add({targets:platform,x,y,duration:random.between(160,280),
          delay:random.between(0,80),ease:'Cubic.Out',
          onUpdate:() => {
            platform.body.updateFromGameObject();
            platform.cap.setPosition(platform.x,platform.y-platform.height/2+2);
          }});
        break;
      }
    }
  }

  paintBackground() {
    this.cameras.main.setBackgroundColor('#ddecdf');
    const g = this.add.graphics();
    g.fillStyle(0xc9dfd1);
    g.fillCircle(130,390,160);
    g.fillCircle(470,430,230);
    g.fillCircle(820,390,190);
    g.fillStyle(0xeaf3e6);
    g.fillRoundedRect(110,105,150,24,12);
    g.fillRoundedRect(615,135,170,24,12);
    g.fillStyle(0xaacbbc);
    g.fillRect(0,425,960,35);
    this.add.text(26,24,study.run.layout.title,{fontFamily:'Arial',fontSize:'15px',color:'#345b63'});
  }


  pausePlay() {
    this.paused = true;
    this.physics.pause();
    this.tweens.pauseAll();
    this.input.keyboard.resetKeys();
  }
  resumePlay() {
    if (document.hidden || document.activeElement?.matches('input,select,textarea') || study.busy) return;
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
      this.message.setText('Lava — try again').setVisible(true);
      el('play-status').textContent = 'You touched the lava. Restarting the same level.';
      if (study.row) study.row.cells[6].textContent = String(Number(study.row.cells[6].textContent) + 1);
      this.time.delayedCall(550,() => {
        // A delayed death must never restart a scene during a pending generation.
        if (!study.busy) this.restartLevel();
        else this.restartAfterGeneration = true;
      });
    } else {
      this.message.setText('Door reached!').setVisible(true);
      if (study.row) study.row.cells[7].textContent = 'Reached';
      el('play-status').textContent = 'Door reached! Rate the level below, or restart to try it again.';
      if (study.run.id !== 'baseline') showRating();
    }
  }
  restartLevel() {
    if (study.busy) return;
    this.scene.restart();
    el('play-status').textContent = 'Same level — try again.';
  }
  update(time,delta) {
    if (!this.player || this.ended || this.paused || study.busy || study.reviewing) return;
    const left = this.keys.A.isDown || this.keys.LEFT.isDown;
    const right = this.keys.D.isDown || this.keys.RIGHT.isDown;
    const jump = Phaser.Input.Keyboard.JustDown(this.keys.SPACE) ||
      Phaser.Input.Keyboard.JustDown(this.keys.W) || Phaser.Input.Keyboard.JustDown(this.keys.UP);
    if (left !== right || jump) this.floodStarted = true;
    this.player.setVelocityX(left === right ? 0 : (left ? -1 : 1)*study.config.rules.player.speed);
    if (left !== right) this.player.setFlipX(left);
    if (jump && this.player.body.blocked.down) this.player.setVelocityY(study.config.rules.player.jump_velocity);
    this.updateFlood(delta);
    if (!this.ended) this.updateTricks();
  }
}
const game = new Phaser.Game({
  type:Phaser.AUTO,parent:'game',width:960,height:540,pixelArt:true,
  physics:{default:'arcade',arcade:{gravity:{y:1100},debug:false}},
  scale:{mode:Phaser.Scale.FIT,autoCenter:Phaser.Scale.CENTER_BOTH},scene:[],autoFocus:false
});
function scene() { return game.scene.getScene('Gameplay'); }

el('generation-form').addEventListener('submit',event => {
  event.preventDefault();
  generateLevel();
});
async function generateLevel(feedback='') {
  if (study.busy || study.reviewing || !study.config?.configured) return;
  const picked = choices();
  const prompt = buildPrompt(picked) + (feedback ? ' Feedback on the last attempt: ' + feedback : '');
  const model = el('model').value;
  el('review-box').hidden = true;
  el('regenerate').hidden = true;
  const limitations = unsupportedChanges(prompt);
  setBusy(true);
  scene()?.pausePlay();
  el('note-prompt').textContent = prompt;
  el('note-result').textContent = 'Waiting for ' + study.config.provider_name + '…';
  el('note-status').textContent = '';
  tell('Generating a level with ' + el('model').selectedOptions[0].textContent + '… ' + limitations);
  try {
    const run = await api('/api/generate',{prompt,difficulty:el('preset').value,model,choices:picked});
    const modelNote = 'Model: ' + run.requested_model + '\n';
    if (run.status === 'valid') {
      study.pending = {previous:study.run, previousRow:study.row, choices:picked};
      startRun(run);
    }
    logRun(run,run.status === 'valid' ? 'Passed checks'
      : run.status === 'api_error' ? 'API error' : 'Rejected: ' + (run.validation_errors || []).join(' '));
    if (run.status === 'valid') {
      loadReplays().catch(() => {});
      el('note-result').textContent = modelNote + describeLayout(run.layout) + (limitations ? '\n' + limitations : '');
      startReview(run,picked);
      tell('Level generated. Check it below, then accept or reject it. ' + limitations);
    } else {
      const message = run.status === 'api_error'
        ? apiIssue(run.error || 'The API did not return a level.')
        : study.config.provider_name + ' returned a layout that could not be loaded. ' + (run.validation_errors || []).join(' ') + ' The current level is unchanged.';
      tell(message,true);
      el('note-result').textContent = modelNote + message +
        (run.original_layout && Array.isArray(run.original_layout.platforms) && Array.isArray(run.original_layout.lava)
          ? '\nReturned layout (not loaded):\n' + describeLayout(run.original_layout) : '') +
        (limitations ? '\n' + limitations : '');
    }
  } catch (error) {
    logRun({requested_model:model,status:'api_error'},'No reply');
    const message = apiIssue(error);
    tell(message,true);
    el('note-result').textContent = message;
  } finally {
    setBusy(false);
    if (scene()?.restartAfterGeneration) scene().restartLevel();
    else scene()?.resumePlay();
    syncForm();
  }
}
// Step 2: the user reviews each returned level before it can be played.
function startReview(run,picked) {
  study.reviewing = true;
  study.row.cells[5].textContent = 'Waiting';
  el('review-summary').textContent = 'You asked for: ' + asked(picked) + '. The model returned: “' + run.layout.title + '”, ' +
    returned(run.layout) + '. The level is shown in the game but cannot be played until you accept it.';
  el('reject-box').hidden = true;
  el('accept').parentElement.hidden = false;
  el('regenerate').hidden = true;
  el('review-box').hidden = false;
  el('rate-now').hidden = true;
  el('generate').disabled = true;
  el('play-status').textContent = 'Review the level below before playing it.';
}
function endReview() {
  study.reviewing = false;
  el('review-box').hidden = true;
  el('generate').disabled = study.busy || !study.config?.configured;
}
el('accept').addEventListener('click',async () => {
  if (!study.reviewing) return;
  study.row.cells[5].textContent = 'Accepted';
  endReview();
  el('rate-now').hidden = false;
  el('play-status').textContent = study.run.layout.title + ' — accepted. Click the game, then try reaching the door.';
  try { await sendFeedback({kind:'review',decision:'accepted'}); }
  catch (error) { tell('Accepted, but the review could not be saved: ' + error.message,true); }
});
el('reject').addEventListener('click',() => { el('reject-box').hidden = false; el('reject-reason').focus(); });
el('reject-confirm').addEventListener('click',async () => {
  if (!study.reviewing) return;
  const reason = el('reject-reason').value, comment = el('reject-comment').value.trim();
  study.row.cells[5].textContent = 'Rejected: ' + REASONS[reason];
  try { await sendFeedback({kind:'review',decision:'rejected',reason,comment}); }
  catch (error) { tell('Rejected, but the review could not be saved: ' + error.message,true); }
  const {previous,previousRow} = study.pending;
  endReview();
  startRun(previous);
  study.row = previousRow;
  study.feedback = 'it was rejected as ' + REASONS[reason] + (comment ? ' (' + comment + ')' : '') + '.';
  el('review-box').hidden = false;
  el('accept').parentElement.hidden = true;
  el('reject-box').hidden = true;
  el('review-summary').textContent = 'Level rejected (' + REASONS[reason] + '). The previous level is back. ' +
    'You can generate again with your feedback added to the request.';
  el('regenerate').hidden = false;
  el('reject-comment').value = '';
  tell('Level rejected. The previous level is back.');
});
el('regenerate').addEventListener('click',() => generateLevel(study.feedback));
// Step 3: the user rates a level after playing it, or when they give up.
function showRating() {
  for (const input of el('rating-box').querySelectorAll('input')) {
    if (input.type === 'radio') input.checked = false; else input.value = '';
  }
  el('rating-status').textContent = '';
  el('rating-box').hidden = false;
}
el('rate-now').addEventListener('click',() => { if (!study.reviewing && study.run.id !== 'baseline') showRating(); });
el('rating-save').addEventListener('click',async () => {
  const picked = name => el('rating-box').querySelector('input[name="' + name + '"]:checked')?.value;
  const difficulty = picked('rate-difficulty'), matched = picked('rate-matched'), fair = picked('rate-fair');
  if (!difficulty || !matched || !fair) {
    el('rating-status').textContent = 'Answer all three questions first.';
    return;
  }
  const row = study.row;
  const body = {kind:'rating',difficulty:Number(difficulty),matched,fair,
    completed:row?.cells[7].textContent === 'Reached', deaths:Number(row?.cells[6].textContent) || 0,
    comment:el('rating-comment').value.trim()};
  try {
    await sendFeedback(body);
    if (row) row.cells[8].textContent = difficulty + '/5, matched: ' + matched + ', fair: ' + fair;
    el('rating-box').hidden = true;
    tell('Rating saved. Thank you.');
  } catch (error) {
    el('rating-status').textContent = 'The rating could not be saved: ' + error.message;
  }
});
for (const id of ['preset','platforms','lava-count','door','rising','tricks','request']) {
  el(id).addEventListener(id === 'request' ? 'input' : 'change',syncForm);
}
syncForm();
el('restart').addEventListener('click',() => scene()?.restartLevel());
el('replay-load').addEventListener('click',async () => {
  if (study.busy || study.reviewing || !el('replay').value) return;
  el('review-box').hidden = true;
  setBusy(true);
  scene()?.pausePlay();
  try {
    const {run,check_errors} = await api('/api/replay/' + encodeURIComponent(el('replay').value));
    const when = savedDate(run.created_at);
    el('note-prompt').textContent = run.prompt;
    if (check_errors.length) {
      logRun({...run,status:'invalid_output'},'Saved reply rejected: ' + check_errors.join(' '));
      tell('The saved level no longer passes the checks. The current level is unchanged.',true);
      return;
    }
    startRun(run);
    logRun(run,'Saved reply from ' + when + ' (no API call)');
    el('play-status').textContent = 'Replay of a saved level: ' + run.layout.title + '. Try reaching the door.';
    el('note-result').textContent = 'Replay of a saved reply from ' + when + '. No new API call.\nModel: ' +
      (run.returned_model || run.requested_model) + '\n' + describeLayout(run.layout);
    tell('Replay loaded: saved reply from ' + when + '. No API call made. Click the game to play.');
  } catch (error) {
    tell('The saved level could not be loaded: ' + error.message + ' The current level is unchanged.',true);
  } finally {
    setBusy(false);
    if (scene()?.restartAfterGeneration) scene().restartLevel();
    else scene()?.resumePlay();
  }
});
async function saveSetup(key, changingModel=false) {
  if (study.busy) return;
  setBusy(true);
  try {
    const result = await api('/api/configure',{key,model:el('model').value});
    Object.assign(study.config,result);
    if (key) el('api-key').value = '';
    el('connection-status').textContent = result.storage_error || (result.configured
      ? (result.key_saved ? 'Key saved encrypted on this PC. It will load after restarts.' : 'Key set for this session.')
      : 'Add your ' + result.provider_name + ' API key.');
    tell(result.configured
      ? (changingModel ? 'Model switched to ' + el('model').selectedOptions[0].textContent + '.' : 'Setup saved. Ready to generate.')
      : 'Open Setup and add your ' + result.provider_name + ' API key.');
  } catch (error) {
    if (changingModel) el('model').value = study.config.model;
    el('connection-status').textContent = error.message;
    tell(error.message,true);
  }
  finally { setBusy(false); }
}
el('model').addEventListener('change',() => saveSetup('',true));
el('gpt-settings').addEventListener('submit',event => {
  event.preventDefault();
  saveSetup(el('api-key').value);
});
el('forget-key').addEventListener('click',async () => {
  if (study.busy) return;
  setBusy(true);
  try {
    Object.assign(study.config,await api('/api/forget-key',{}));
    el('api-key').value = '';
    el('connection-status').textContent = 'Saved key removed.';
    tell('Add an API key in Setup to generate again.');
  } catch (error) { tell(error.message,true); }
  finally { setBusy(false); }
});
el('copy-note').addEventListener('click',async () => {
  const text = 'Request:\n' + el('note-prompt').textContent + '\n\nResult:\n' +
    el('note-result').textContent + '\n\nIssue noted:\n' + el('issue').value;
  try {
    await navigator.clipboard.writeText(text);
    el('note-status').textContent = 'Copied — ready to paste into your document.';
  } catch { el('note-status').textContent = 'Clipboard unavailable. Select and copy the note text instead.'; }
});
document.addEventListener('focusin',event => {
  const editing = event.target.matches('input,select,textarea');
  game.input.keyboard.enabled = !editing;
  if (editing && scene()?.player) scene().pausePlay();
});
document.addEventListener('focusout',() => {
  game.input.keyboard.enabled = true;
  if (scene()?.player) scene().resumePlay();
});
el('game').addEventListener('pointerdown',() => {
  document.activeElement?.blur();
  el('game').focus();
  game.input.keyboard.enabled = true;
  if (scene()?.player) scene().resumePlay();
});
window.addEventListener('blur',() => scene()?.player && scene().pausePlay());
window.addEventListener('focus',() => scene()?.player && scene().resumePlay());
document.addEventListener('visibilitychange',() => {
  if (!scene()?.player) return;
  if (document.hidden) scene().pausePlay();
  else scene().resumePlay();
});
game.events.once('ready',() => {
  game.scene.add('Gameplay',Gameplay,false);
  api('/api/status').then(config => {
    study.config = config;
    if (!config.rules || !config.baseline) throw new Error('Restart the local server with Start-Game.cmd.');
    el('model').replaceChildren();
    for (const model of config.models || []) el('model').add(new Option(model.label,model.id));
    if (![...el('model').options].some(option => option.value === config.model)) {
      el('model').add(new Option(config.model,config.model));
    }
    el('model').value = config.model;
    el('key-label').textContent = config.provider_name + ' API key';
    el('api-key').placeholder = config.provider === 'openai' ? 'sk-…' : 'sk-ant-…';
    el('connection-status').textContent = config.storage_error || (config.configured
      ? (config.key_saved ? 'Key saved encrypted on this PC. It will load after restarts.' : config.provider_name + ' key configured.')
      : 'Add your ' + config.provider_name + ' API key.');
    startRun({id:'baseline',layout:config.baseline});
    setBusy(false);
    loadReplays().catch(() => { el('replay-box').hidden = true; });
    tell(config.configured ? 'Ready to generate.' : 'Open Setup and add your ' + config.provider_name + ' API key.');
  }).catch(error => tell(error.message,true));
});
