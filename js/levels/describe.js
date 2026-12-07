// Describing a request and a returned level in words.

const REACT_TEXT = {
  fall: 'falls soon after you land',
  dodge_left: 'slides left when you jump near it',
  dodge_right: 'slides right when you jump near it'
};

function isMoving(box) { return Boolean(box.move) && box.move.axis !== 'none'; }
function isReacting(box) { return Boolean(box.react) && box.react !== 'none'; }
function movingCount(layout) { return layout.platforms.filter(isMoving).length; }
function reactCount(layout) { return layout.platforms.filter(isReacting).length; }
function hasRisingLava(layout) { return Boolean(layout.rising_lava && layout.rising_lava.enabled); }

// The door's centre y: the level's own value, or the normal height.
function doorHeight(layout, rules) {
  return typeof layout.exit_y === 'number' ? layout.exit_y : rules.exit.y;
}

// The number typed in a field, or null if it is empty.
function numberField(id) {
  const value = document.getElementById(id).value;
  return value === '' ? null : Number(value);
}

// The user's choices on the request form.
function choices() {
  return {
    platforms: numberField('platforms'),
    lava: numberField('lava-count'),
    rising_lava: document.getElementById('rising').checked,
    moving_platforms: document.getElementById('moving').checked,
    reacting_platforms: document.getElementById('reacting').checked,
    door: document.getElementById('door').value,
    notes: document.getElementById('request').value.trim()
  };
}

// The request sent to the model, written from those choices.
function buildPrompt(c, level) {
  const parts = [];
  if (c.platforms !== null) parts.push(plural(c.platforms, 'platform'));
  if (c.lava !== null) parts.push(c.lava === 0 ? 'no lava pits' : plural(c.lava, 'lava pit'));
  let text = 'Create ' + (level === 'easy' ? 'an ' : 'a ') + level + ' level';
  if (parts.length) text += ' with ' + parts.join(' and ');
  text += '.';
  text += c.rising_lava ? ' Add full-floor rising lava that starts when the player moves.' : ' No rising lava.';
  text += c.moving_platforms ? ' Make some platforms move on their own.' : ' Keep every platform still.';
  if (c.reacting_platforms) {
    text += ' Make some platforms react as the player comes near: some fall soon after landing, some slide away as the player jumps to them.';
  } else {
    text += ' No platforms that react.';
  }
  text += c.door === 'high' ? ' Put the door high up on a ledge.' : ' Keep the door at its normal height.';
  if (c.notes) text += ' Extra notes: ' + c.notes;
  return text;
}

// What the user asked for, for the review summary.
function asked(c) {
  const parts = [];
  parts.push(c.platforms === null ? 'any platforms' : plural(c.platforms, 'platform'));
  parts.push(c.lava === null ? 'any lava pits' : plural(c.lava, 'lava pit'));
  parts.push(c.rising_lava ? 'rising lava' : 'no rising lava');
  parts.push(c.moving_platforms ? 'moving platforms' : 'no moving platforms');
  if (c.reacting_platforms) parts.push('reacting platforms');
  parts.push(c.door === 'high' ? 'high door' : 'normal door');
  return parts.join(', ');
}

// What the model returned, in the same words as asked().
function returned(layout) {
  const parts = [plural(layout.platforms.length, 'platform'), plural(layout.lava.length, 'lava pit')];
  parts.push(hasRisingLava(layout) ? 'rising lava' : 'no rising lava');
  parts.push(movingCount(layout) ? plural(movingCount(layout), 'moving platform') : 'no moving platforms');
  if (reactCount(layout)) parts.push(plural(reactCount(layout), 'reacting platform'));
  parts.push(layout.exit_y < 412 ? 'high door' : 'normal door');
  return parts.join(', ');
}

// The short version for the session log.
function countText(layout) {
  let text = plural(layout.platforms.length, 'platform') + ', ' + plural(layout.lava.length, 'lava pit');
  if (hasRisingLava(layout)) text += ', rising lava';
  if (movingCount(layout)) text += ', ' + plural(movingCount(layout), 'moving platform');
  return text;
}

function platformLine(p, n) {
  let line = 'Platform ' + n + ': centre (' + p.x + ', ' + p.y + '), size ' + p.width + ' × ' + p.height;
  if (isMoving(p)) {
    const way = p.move.axis === 'x' ? 'side to side' : 'up and down';
    line += ', moves ' + way + ' ' + p.move.distance + ' px each way at ' + p.move.speed + ' px/s';
  }
  if (REACT_TEXT[p.react]) line += ', ' + REACT_TEXT[p.react];
  return line + '.';
}

// The long version for the quick note.
function describeLayout(layout) {
  const pieces = [];
  layout.platforms.forEach((p, i) => pieces.push(platformLine(p, i + 1)));
  layout.lava.forEach((pit, i) => pieces.push('Lava pit ' + (i + 1) + ': centre x=' + pit.x + ', width ' + pit.width + '.'));
  const flood = layout.rising_lava;
  let floodNote = 'No rising floor lava.';
  if (flood && flood.enabled) {
    floodNote = 'Full-floor rising lava: ' + flood.speed + ' px/s from the first move; maximum rise ' + flood.max_height + ' px.';
  }
  return [
    layout.title,
    layout.platforms.length + ' platforms; ' + layout.lava.length + ' short lava pits.',
    pieces.join('\n'),
    floodNote,
    'Door centre y=' + (typeof layout.exit_y === 'number' ? layout.exit_y : 412) + '.',
    '',
    'Playability still needs checking.'
  ].join('\n');
}

// Things a request may ask for that the game cannot make yet.
function unsupportedChanges(prompt) {
  const changes = [];
  if (/enem(y|ies)/i.test(prompt)) changes.push('enemies');
  if (/puzzle|lever|switch|button|\bkeys?\b|unlock|gate/i.test(prompt)) changes.push('puzzles (switches, keys or gates)');
  if (!changes.length) return '';
  return 'Not supported yet: ' + changes.join(' and ') + '.';
}

// How long the reply took and how many tokens it used.
function replyText(run) {
  const usage = run.usage || {};
  let text = run.latency_ms != null ? (run.latency_ms / 1000).toFixed(1) + ' s' : '–';
  if (usage.input_tokens != null) text += ', ' + usage.input_tokens + ' in / ' + usage.output_tokens + ' out tokens';
  return text;
}
