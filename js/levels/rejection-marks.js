// The shape of a rejected reply, and the red marks drawn on its side view.

// A rejected reply is never built, but if it has the shape of a level it can still be drawn.
function drawableLayout(raw) {
  const isNumber = Number.isFinite;
  if (!raw || !Array.isArray(raw.platforms)) return null;
  for (const p of raw.platforms) {
    if (!p || !isNumber(p.x) || !isNumber(p.y) || !isNumber(p.width) || !isNumber(p.height)) return null;
  }
  let title = 'Untitled';
  if (typeof raw.title === 'string' && raw.title) title = raw.title.slice(0, 100);
  let risingLava = {enabled: false};
  if (raw.rising_lava && raw.rising_lava.enabled === true && isNumber(raw.rising_lava.max_height)) risingLava = raw.rising_lava;
  let lava = [];
  if (Array.isArray(raw.lava)) lava = raw.lava.filter(pit => pit && isNumber(pit.x) && isNumber(pit.width));
  const still = {axis: 'none', distance: 0, speed: 0};
  const platforms = raw.platforms.map(p => {
    const moves = p.move && (p.move.axis === 'x' || p.move.axis === 'y') && isNumber(p.move.distance);
    return {...p, move: moves ? p.move : still};
  });
  return {title, exit_y: isNumber(raw.exit_y) ? raw.exit_y : undefined, rising_lava: risingLava, lava, platforms};
}

// The area a platform covers, as the server works it out: itself, its whole path, or where it slides to.
function pathBox(p) {
  if (p.react === 'dodge_left' || p.react === 'dodge_right') {
    const shift = p.react === 'dodge_right' ? 24 : -24;
    return {x: p.x + shift, y: p.y, w: p.width + 48, h: p.height};
  }
  const move = p.move || {};
  return {
    x: p.x, y: p.y,
    w: p.width + (move.axis === 'x' ? 2 * move.distance : 0),
    h: p.height + (move.axis === 'y' ? 2 * move.distance : 0)
  };
}

// Why platform n is outside the rules: its size, or the edge it goes furthest past.
function outsideText(n, p) {
  const rules = study.config.rules;
  const limits = rules.limits;
  const [minWidth, maxWidth] = limits.platform_width;
  const [minHeight, maxHeight] = limits.platform_height;
  if (p.width < minWidth || p.width > maxWidth) {
    return `Platform ${n} is ${p.width} px wide; it must be ${minWidth} to ${maxWidth} px`;
  }
  if (p.height < minHeight || p.height > maxHeight) {
    return `Platform ${n} is ${p.height} px tall; it must be ${minHeight} to ${maxHeight} px`;
  }
  const box = pathBox(p);
  const edges = [
    {name: 'left', past: limits.build_left - (box.x - box.w / 2)},
    {name: 'right', past: (box.x + box.w / 2) - limits.build_right},
    {name: 'top', past: limits.platform_min_top - (box.y - box.h / 2)},
    {name: 'bottom', past: (box.y + box.h / 2) - rules.world.ground_y}
  ];
  let worst = null;
  for (const edge of edges) {
    if (edge.past > 0 && (!worst || edge.past > worst.past)) worst = edge;
  }
  if (!worst) return `Platform ${n} goes outside the build area`;
  let when = '';
  if (isMoving(p)) when = ' at the end of its path';
  else if (p.react && p.react.startsWith('dodge')) when = ' when it slides';
  return `Platform ${n} goes ${Math.round(worst.past)} px past the ${worst.name} edge of the build area${when}`;
}

// The first earlier platform that platform n runs into, as the server checks them in order.
function overlapPartner(layout, n) {
  const a = pathBox(layout.platforms[n - 1]);
  for (let i = 0; i < n - 1; i++) {
    const b = pathBox(layout.platforms[i]);
    if (Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.y - b.y) < (a.h + b.h) / 2) return i + 1;
  }
  return null;
}

// Red marks: the build area, and an outline and number on each platform at fault.
function drawBuildArea(g, rules) {
  const limits = rules.limits;
  const ground = rules.world.ground_y;
  g.setLineDash([8, 6]);
  g.strokeStyle = 'rgba(52,91,99,.7)';
  g.lineWidth = 2;
  for (const x of [limits.build_left, limits.build_right]) {
    g.beginPath();
    g.moveTo(x, limits.platform_min_top);
    g.lineTo(x, ground);
    g.stroke();
  }
  g.setLineDash([]);
  g.fillStyle = '#345b63';
  g.font = '14px Arial';
  g.textAlign = 'center';
  g.fillText('build area', (limits.build_left + limits.build_right) / 2, limits.platform_min_top - 8);
}

// marks.platforms: the numbers (from 1) of the platforms at fault.
function drawMarks(g, layout, marks) {
  g.save();
  drawBuildArea(g, study.config.rules);
  for (const n of new Set(marks.platforms)) {
    const p = layout.platforms[n - 1];
    if (p) markPlatform(g, p, n);
  }
  g.restore();
}

function markPlatform(g, p, n) {
  const box = pathBox(p);
  const width = g.canvas.width;
  g.fillStyle = 'rgba(192,57,43,.35)';
  g.fillRect(p.x - p.width / 2, p.y - p.height / 2, p.width, p.height);
  g.strokeStyle = '#c0392b';
  g.lineWidth = 3;
  g.strokeRect(box.x - box.w / 2 - 3, box.y - box.h / 2 - 3, box.w + 6, box.h + 6);
  const cx = Math.min(Math.max(box.x, 18), width - 18);
  const cy = Math.max(box.y - box.h / 2 - 16, 18);
  g.fillStyle = '#c0392b';
  fillCircle(g, cx, cy, 12);
  g.fillStyle = '#fff';
  g.font = 'bold 15px Arial';
  g.textAlign = 'center';
  g.fillText(String(n), cx, cy + 5);
  const offScreen = box.x + box.w / 2 < 0 || box.x - box.w / 2 > width;
  if (!offScreen) return;
  g.fillStyle = '#c0392b';
  g.font = 'bold 13px Arial';
  if (box.x < 0) {
    g.textAlign = 'left';
    g.fillText('◀ off screen', 4, cy + 30);
  } else {
    g.textAlign = 'right';
    g.fillText('off screen ▶', width - 4, cy + 30);
  }
}
