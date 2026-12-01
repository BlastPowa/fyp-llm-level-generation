/* Small level prototype. Restarts always reuse the current layout. */
const study = {run:null, config:null, busy:false, trackPlay:false};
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
function apiIssue(error) {
  const message = error?.message || String(error);
  if (/timeout|timed out|abort/i.test(message)) return 'No level returned before the connection timed out. The current level is unchanged.';
  return 'No level generated: ' + message + ' The current level is unchanged.';
}
// The five stages shown beside Generate match the Design slide: Request, Ask model, Check, Build, Play.
const STAGES = ['request','call','check','build','play'];
const STAGE_PACE_MS = 450;  // Display pacing only. Reported times are the server's real latency.
const wait = ms => new Promise(resolve => setTimeout(resolve,ms));
function stage(name,state,note='') {
  const item = document.querySelector('#stages [data-stage="' + name + '"]');
  if (!item) return;
  if (state) item.dataset.state = state; else delete item.dataset.state;
  item.querySelector('.stage-note').textContent = note;
}
function resetStages() { for (const name of STAGES) stage(name,''); }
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
async function showBuild(run) {
  stage('check','done','Passed all checks');
  await wait(STAGE_PACE_MS);
  stage('build','active','Placing platforms, lava and door…');
  startRun(run);
  stage('build','done',countText(run.layout));
  study.trackPlay = true;
  stage('play','active','Click the game, then reach the door');
}
async function loadReplays() {
  const {replays} = await api('/api/replays');
  el('replay').replaceChildren();
  for (const run of replays) {
    el('replay').add(new Option(savedDate(run.created_at) + ' · ' + modelLabel(run.model) + ' · ' + run.title,run.id));
  }
  el('replay-box').hidden = !replays.length;
}
function setBusy(busy) {
  study.busy = busy;
  for (const id of ['restart','connect','forget-key','request','preset','api-key','model','replay','replay-load']) el(id).disabled = busy;
  el('generate').disabled = busy || !study.config?.configured;
  el('generate').textContent = busy ? 'Generating…' : 'Generate with ' + (study.config?.provider === 'openai' ? 'GPT' : 'Claude');
}
function startRun(run) {
  study.run = run;
  if (game.scene.isActive('Gameplay')) scene().scene.restart();
  else game.scene.start('Gameplay');
  el('play-status').textContent = run.id === 'baseline'
    ? 'Hand-written practice level — move to start the lava countdown.'
    : run.layout.title + ' — try reaching the door.';
}
function describeLayout(layout) {
  const platforms = layout.platforms.map((p,i) => 'Platform ' + (i+1) + ': centre (' + p.x + ', ' + p.y + '), size ' + p.width + ' × ' + p.height + '.');
  const lava = layout.lava.map((p,i) => 'Lava pit ' + (i+1) + ': centre x=' + p.x + ', width ' + p.width + '.');
  const flood = layout.rising_lava;
  const floodNote = flood?.enabled
    ? 'Full-floor rising lava: ' + flood.speed + ' px/s after ' + flood.delay + ' seconds of play; maximum rise ' + flood.max_height + ' px.'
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
    this.trickSeed = crypto.getRandomValues(new Uint32Array(1))[0];
    this.trickRandom = new Phaser.Math.RandomDataGenerator([String(this.trickSeed)]);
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
      this.floodLabel = this.add.text(934,24,'Move to start the lava countdown',{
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
    this.playNoted = false;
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
    const rise = Math.min(this.flood.max_height,Math.max(0,seconds-this.flood.delay)*this.flood.speed);
    this.lavaTop = study.config.rules.world.ground_y-rise;
    if (this.floodStarted) {
      this.floodLabel.setText(seconds < this.flood.delay
        ? 'Lava rises in ' + Math.ceil(this.flood.delay-seconds) + 's'
        : rise < this.flood.max_height ? 'The lava is rising — keep climbing!' : 'Lava at its highest level');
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
      for (let attempt=0; attempt<8; attempt++) {
        const direction = this.trickRandom.frac()<.5 ? -1 : 1;
        const x = Phaser.Math.Clamp(platform.x+direction*this.trickRandom.between(56,90),
          160+platform.width/2,800-platform.width/2);
        const y = Phaser.Math.Clamp(platform.y+this.trickRandom.between(-12,12),
          110+platform.height/2,460-platform.height/2);
        if (Math.abs(x-platform.x)<30) continue;
        const overlaps = [...this.namedObjects.values()].some(other =>
          other !== platform && other.name.startsWith('platform-') &&
          Math.abs(x-other.x)<(platform.width+other.width)/2 &&
          Math.abs(y-other.y)<(platform.height+other.height)/2);
        if (overlaps) continue;
        this.trickMoves++;
        this.tweens.add({targets:platform,x,y,duration:this.trickRandom.between(160,280),
          delay:this.trickRandom.between(0,80),ease:'Cubic.Out',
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
      this.time.delayedCall(550,() => {
        // A delayed death must never restart a scene during a pending generation.
        if (!study.busy) this.restartLevel();
        else this.restartAfterGeneration = true;
      });
    } else {
      this.message.setText('Door reached!').setVisible(true);
      if (study.trackPlay) stage('play','done','Door reached');
      el('play-status').textContent = 'Door reached! Restart to try the same level again.';
    }
  }
  restartLevel() {
    if (study.busy) return;
    this.scene.restart();
    el('play-status').textContent = 'Same level — try again.';
  }
  update(time,delta) {
    if (!this.player || this.ended || this.paused || study.busy) return;
    const left = this.keys.A.isDown || this.keys.LEFT.isDown;
    const right = this.keys.D.isDown || this.keys.RIGHT.isDown;
    const jump = Phaser.Input.Keyboard.JustDown(this.keys.SPACE) ||
      Phaser.Input.Keyboard.JustDown(this.keys.W) || Phaser.Input.Keyboard.JustDown(this.keys.UP);
    if (left !== right || jump) {
      this.floodStarted = true;
      if (study.trackPlay && !this.playNoted) {
        this.playNoted = true;
        stage('play','active','Playing…');
      }
    }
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

el('generation-form').addEventListener('submit',async event => {
  event.preventDefault();
  if (study.busy || !study.config?.configured) return;
  const prompt = el('request').value.trim();
  const model = el('model').value;
  const limitations = unsupportedChanges(prompt);
  setBusy(true);
  scene()?.pausePlay();
  resetStages();
  study.trackPlay = false;
  stage('request','done',modelLabel(model) + ', ' + el('preset').value);
  stage('call','active','Waiting for ' + study.config.provider_name + '…');
  const started = performance.now();
  const ticker = setInterval(() => stage('call','active','Waiting for ' + study.config.provider_name + '… ' +
    ((performance.now()-started)/1000).toFixed(1) + ' s'),100);
  el('note-prompt').textContent = prompt;
  el('note-result').textContent = 'Waiting for ' + study.config.provider_name + '…';
  el('note-status').textContent = '';
  tell('Generating a level with ' + el('model').selectedOptions[0].textContent + '… ' + limitations);
  try {
    const run = await api('/api/generate',{prompt,difficulty:el('preset').value,model});
    clearInterval(ticker);
    const modelNote = 'Model: ' + run.requested_model + '\n';
    if (run.status === 'api_error') stage('call','failed','No level returned');
    else {
      stage('call','done','Reply in ' + ((run.latency_ms ?? 0)/1000).toFixed(1) + ' s');
      await wait(STAGE_PACE_MS);
    }
    if (run.status === 'invalid_output') {
      stage('check','failed','Rejected: ' + (run.validation_errors || []).join(' '));
    }
    if (run.status === 'valid') {
      await showBuild(run);
      loadReplays().catch(() => {});
      el('note-result').textContent = modelNote + describeLayout(run.layout) + (limitations ? '\n' + limitations : '');
      tell('Level generated. Click the game to play. ' + limitations);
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
    clearInterval(ticker);
    stage('call','failed','No level returned');
    const message = apiIssue(error);
    tell(message,true);
    el('note-result').textContent = message;
  } finally {
    setBusy(false);
    if (scene()?.restartAfterGeneration) scene().restartLevel();
    else scene()?.resumePlay();
  }
});
el('restart').addEventListener('click',() => scene()?.restartLevel());
el('replay-load').addEventListener('click',async () => {
  if (study.busy || !el('replay').value) return;
  setBusy(true);
  scene()?.pausePlay();
  resetStages();
  study.trackPlay = false;
  try {
    const {run,check_errors} = await api('/api/replay/' + encodeURIComponent(el('replay').value));
    const when = savedDate(run.created_at);
    stage('request','done','Saved request from ' + when + ' (' + run.difficulty + ')');
    stage('call','skipped','Replay: saved ' + modelLabel(run.returned_model || run.requested_model) + ' reply, no new API call');
    await wait(STAGE_PACE_MS);
    el('note-prompt').textContent = run.prompt;
    if (check_errors.length) {
      stage('check','failed','Rejected: ' + check_errors.join(' '));
      tell('The saved level no longer passes the checks. The current level is unchanged.',true);
      return;
    }
    await showBuild(run);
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
el('request').addEventListener('input',() => {
  // Keep the difficulty sent to the model in line with the typed request when it names exactly one level.
  const named = new Set((el('request').value.match(/\b(easy|medium|hard)\b/gi) || []).map(word => word.toLowerCase()));
  if (named.size === 1) el('preset').value = [...named][0];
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
