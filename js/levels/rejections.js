// Why a reply was rejected, in plain words, and which platforms to mark in red.

// The checker's messages (from server/validate.py) and the plain words shown for each.
const PLAIN_REASONS = [
  [/^Platform (\d+) must contain/, n => `Platform ${n} is missing its position or size`],
  [/^Platform (\d+) move needs/, n => `Platform ${n} has an unfinished movement setting`],
  [/^Platform (\d+) react must/, n => `Platform ${n} has an unknown way of reacting`],
  [/^Platform (\d+) reacts to the player/, n => `Platform ${n} both reacts to the player and moves on its own`],
  [/^Platform (\d+) is still/, n => `Platform ${n} is still but was given a movement speed or distance`],
  [/^Platform (\d+) moves outside/, n => `Platform ${n} moves too far or too fast`],
  [/^Lava (\d+) must contain/, n => `Lava pit ${n} is missing its position or width`],
  [/^Lava (\d+) exceeds/, n => `Lava pit ${n} is too wide or goes outside the build area`],
  [/^Lava (\d+) overlaps/, n => `Lava pit ${n} overlaps another lava pit`],
  [/^Exit centre y/, () => 'The door is placed outside the allowed heights'],
  [/^Rising lava needs/, () => 'The rising lava settings are unfinished'],
  [/^Rising lava speed/, () => 'The rising lava is too fast, too slow or rises too high'],
  [/^The exit ledge must stay above/, () => 'The lava would rise over the door ledge'],
  [/^Disabled rising lava/, () => 'Rising lava is switched off but still has a speed or height'],
  [/^Expected title/, () => 'The reply is missing parts of the level'],
  [/^Title must/, () => 'The level title is missing or too long'],
  [/^(\w+) must be an array of at most (\d+)/, (name, most) => `Too many ${name === 'lava' ? 'lava pits' : name}: the most is ${most}`]
];

// One short sentence per problem, each with the platform numbers to mark in red.
function rejectionReasons(errors = [], layout = null) {
  const reasons = [];
  for (const error of errors) {
    const reason = reasonFor(error, layout);
    if (!reasons.some(r => r.text === reason.text)) reasons.push(reason);
  }
  return reasons;
}

function reasonFor(error, layout) {
  let found = error.match(/^Platform (\d+) (\([^)]*\) )?exceeds/);
  if (found) return outsideReason(Number(found[1]), layout);
  found = error.match(/^Platform (\d+) overlaps/);
  if (found) return overlapReason(Number(found[1]), layout);
  found = error.match(/^At most (\d+) platforms can (move|react)/);
  if (found) return tooManyReason(found[1], found[2], layout);
  for (const [pattern, write] of PLAIN_REASONS) {
    found = error.match(pattern);
    if (!found) continue;
    const parts = found.slice(1);
    const platforms = error.startsWith('Platform') ? [Number(parts[0])] : [];
    return {text: write(...parts), platforms};
  }
  return {text: error, platforms: []};
}

function outsideReason(n, layout) {
  const p = layout ? layout.platforms[n - 1] : null;
  if (p && study.config) return {text: outsideText(n, p), platforms: [n]};
  return {text: `Platform ${n} is the wrong size or goes outside the build area`, platforms: [n]};
}

function overlapReason(n, layout) {
  const other = layout && layout.platforms[n - 1] ? overlapPartner(layout, n) : null;
  if (!other) return {text: `Platform ${n} overlaps another platform`, platforms: [n]};
  const moving = isMoving(layout.platforms[other - 1]) || isMoving(layout.platforms[n - 1]);
  return {text: `Platforms ${other} and ${n} overlap` + (moving ? ' when they move' : ''), platforms: [other, n]};
}

// kind is 'move' or 'react'.
function tooManyReason(most, kind, layout) {
  const counts = kind === 'move' ? isMoving : isReacting;
  const numbers = [];
  if (layout) {
    layout.platforms.forEach((p, i) => {
      if (counts(p)) numbers.push(i + 1);
    });
  }
  const count = numbers.length ? numbers.length + ', but ' : '';
  const text = `Too many ${kind === 'move' ? 'moving' : 'reacting'} platforms: ` + count + `the most is ${most}`;
  return {text, platforms: numbers};
}

// Every platform number named by the reasons.
function markedPlatforms(reasons) {
  const numbers = [];
  for (const reason of reasons) numbers.push(...reason.platforms);
  return numbers;
}

// The "Why it was rejected" box on a comparison card.
function whyRejected(reasons) {
  const list = createElement('ul');
  for (const reason of reasons) list.append(createElement('li', {textContent: reason.text}));
  const box = createElement('div', {className: 'box why'});
  box.append(
    createElement('b', {textContent: 'Why it was rejected'}),
    list,
    createElement('p', {className: 'note', textContent: 'Broken replies are never repaired, so this level cannot be played.'})
  );
  return box;
}
