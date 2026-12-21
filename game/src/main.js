// Aurora Skies: Ring Runner
// An original browser flight game: chase and cockpit views over procedural
// mountains, a river valley and a lakeside town; thread eight glowing rings,
// then put the gear down and land on the runway before the light goes.
// Keyboard and mouse, no assets, no network: everything is drawn in code.

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const W = 1280;
const H = 720;
const FOCAL = 760;
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot') || '';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const headingDeg = (rad) => ((Math.round(rad * 180 / Math.PI) % 360) + 360) % 360;

// ---------- world definition ----------
const RUNWAY = { x: 0, z: 6600, length: 980, width: 92, heading: 0 };
const RINGS = [
  { x: 0, y: 300, z: 850, r: 78 },
  { x: -260, y: 360, z: 1650, r: 74 },
  { x: 240, y: 430, z: 2450, r: 74 },
  { x: 620, y: 380, z: 3300, r: 70 },
  { x: 260, y: 470, z: 4100, r: 70 },
  { x: -380, y: 420, z: 4800, r: 68 },
  { x: -180, y: 330, z: 5500, r: 66 },
  { x: 0, y: 260, z: 6050, r: 64 },
];

function terrainHeight(x, z) {
  const ridge = Math.max(0, Math.abs(x) - 700) * 0.34;
  const hills = 46 * Math.sin(x * 0.0016 + 1.7) * Math.cos(z * 0.0013)
    + 30 * Math.sin((x + z) * 0.0028)
    + 16 * Math.cos(x * 0.006 - z * 0.004);
  const peaks = 190 * Math.max(0, Math.sin(x * 0.00055 + 0.4)) ** 3
    * Math.max(0, Math.cos(z * 0.00042 - 0.8)) ** 2;
  let h = 34 + hills + ridge + peaks;
  // Flatten the valley floor near the flight corridor and the runway.
  const corridor = clamp((Math.abs(x) - 260) / 700, 0, 1);
  h = lerp(26 + hills * 0.25, h, corridor);
  const dx = Math.abs(x - RUNWAY.x);
  const dz = Math.abs(z - RUNWAY.z);
  const flat = clamp(Math.max(dx - 240, dz - 760) / 520, 0, 1);
  h = lerp(24, h, flat);
  return h;
}

function riverCenterX(z) {
  return -620 + 260 * Math.sin(z * 0.00075 + 0.6);
}

// Deterministic scatter so every flight crosses the same valley.
function hash2(a, b) {
  let n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

const CLOUDS = Array.from({ length: 46 }, (_, i) => ({
  x: (hash2(i, 1) - 0.5) * 5200,
  y: 620 + hash2(i, 2) * 420,
  z: hash2(i, 3) * 7600 - 400,
  s: 130 + hash2(i, 4) * 260,
}));
const HOUSES = Array.from({ length: 90 }, (_, i) => {
  const side = i % 2 ? 1 : -1;
  return {
    x: side * (330 + hash2(i, 5) * 520),
    z: 5600 + hash2(i, 6) * 1900,
    w: 26 + hash2(i, 7) * 30,
    h: 18 + hash2(i, 8) * 42,
    tone: hash2(i, 9),
  };
});

// ---------- game state ----------
const plane = {};
const game = {};
function resetFlight() {
  Object.assign(plane, {
    x: 0, y: 300, z: -250, heading: 0, pitch: 0.02, roll: 0,
    speed: 64, throttle: 0.62, gear: false, vy: 0,
  });
  Object.assign(game, {
    mode: SHOT ? 'playing' : 'title',
    ring: 0, score: 0, time: 0, message: '', messageUntil: 0,
    camera: 'chase', muted: false, finished: false, crashReason: '',
    shake: 0, best: Number(localStorage.getItem('aurora-best') || 0),
  });
  applyShotPose();
}

function applyShotPose() {
  // Deterministic poses for the entry screenshots: real frames of the game.
  if (SHOT === 'cover') {
    Object.assign(plane, { x: -40, y: 315, z: 210, heading: 0.04, roll: -0.14, pitch: 0.03, speed: 68 });
    game.ring = 0; game.score = 0; game.time = 18;
  } else if (SHOT === 'rings') {
    Object.assign(plane, { x: 430, y: 405, z: 2920, heading: 0.34, roll: 0.52, pitch: 0.05, speed: 74, throttle: 0.78 });
    game.ring = 3; game.score = 3900; game.time = 57;
  } else if (SHOT === 'landing') {
    Object.assign(plane, { x: 18, y: 195, z: 5380, heading: -0.015, roll: 0.05, pitch: -0.04, speed: 52, throttle: 0.34, gear: true });
    game.ring = 8; game.score = 10400; game.time = 112;
  } else if (SHOT === 'cockpit') {
    Object.assign(plane, { x: -300, y: 390, z: 4380, heading: -0.28, roll: -0.34, pitch: 0.04, speed: 71 });
    game.ring = 5; game.score = 6500; game.time = 81;
    game.camera = 'cockpit';
  }
}

// ---------- input ----------
const keys = new Set();
const mouse = { down: false, x: 0, y: 0 };
addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (game.mode === 'title' && (e.code === 'Enter' || e.code === 'Space')) startFlight();
  else if (e.code === 'KeyP' && (game.mode === 'playing' || game.mode === 'paused')) {
    game.mode = game.mode === 'playing' ? 'paused' : 'playing';
  } else if (e.code === 'KeyR') { resetFlight(); game.mode = 'playing'; }
  else if (e.code === 'KeyC') game.camera = game.camera === 'chase' ? 'cockpit' : 'chase';
  else if (e.code === 'KeyG' || e.code === 'KeyL') {
    plane.gear = !plane.gear;
    say(plane.gear ? 'GEAR DOWN — three greens' : 'GEAR UP');
  } else if (e.code === 'KeyM') game.muted = !game.muted;
});
addEventListener('keyup', (e) => keys.delete(e.code));
canvas.addEventListener('pointerdown', (e) => {
  mouse.down = true; mouse.x = e.offsetX; mouse.y = e.offsetY;
  if (game.mode === 'title') startFlight();
});
addEventListener('pointerup', () => { mouse.down = false; });
canvas.addEventListener('pointermove', (e) => { mouse.x = e.offsetX; mouse.y = e.offsetY; });

function say(text) {
  game.message = text;
  game.messageUntil = game.time + 3.2;
}

// ---------- audio (synthesised, starts on first interaction) ----------
let audio = null;
function ensureAudio() {
  if (audio || game.muted) return;
  try {
    const ac = new AudioContext();
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = 'sawtooth';
    osc.frequency.value = 72;
    gain.gain.value = 0.0;
    const filter = ac.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = 420;
    osc.connect(filter).connect(gain).connect(ac.destination);
    osc.start();
    audio = { ac, osc, gain };
  } catch { audio = null; }
}
function chime(freq = 880) {
  if (!audio || game.muted) return;
  const { ac } = audio;
  const o = ac.createOscillator();
  const g = ac.createGain();
  o.type = 'sine'; o.frequency.value = freq;
  g.gain.setValueAtTime(0.12, ac.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.55);
  o.connect(g).connect(ac.destination);
  o.start(); o.stop(ac.currentTime + 0.6);
}

function startFlight() {
  ensureAudio();
  game.mode = 'playing';
  say('Thread ring 1 — follow the amber guide');
}

// ---------- simulation ----------
function stepFlight(dt) {
  if (game.mode !== 'playing' && game.mode !== 'title') return;
  const demo = game.mode === 'title';
  game.time += dt;

  let rollInput = 0;
  let pitchInput = 0;
  if (!demo) {
    if (keys.has('ArrowLeft') || keys.has('KeyA')) rollInput -= 1;
    if (keys.has('ArrowRight') || keys.has('KeyD')) rollInput += 1;
    if (keys.has('ArrowUp') || keys.has('KeyW')) pitchInput += 1;
    if (keys.has('ArrowDown') || keys.has('KeyS')) pitchInput -= 1;
    if (mouse.down) {
      rollInput += clamp((mouse.x / canvas.clientWidth - 0.5) * 2.4, -1, 1);
      pitchInput += clamp((0.5 - mouse.y / canvas.clientHeight) * 2.2, -1, 1);
    }
    if (keys.has('ShiftLeft') || keys.has('ShiftRight') || keys.has('Equal')) plane.throttle += dt * 0.45;
    if (keys.has('ControlLeft') || keys.has('Minus')) plane.throttle -= dt * 0.45;
    plane.throttle = clamp(plane.throttle, 0, 1);
  } else {
    // Gentle autopilot behind the title screen.
    const target = RINGS[Math.min(game.ring, RINGS.length - 1)];
    const want = Math.atan2(target.x - plane.x, target.z - plane.z);
    rollInput = clamp(wrapAngle(want - plane.heading) * 1.6, -0.7, 0.7);
    pitchInput = clamp((target.y - plane.y) * 0.01, -0.5, 0.5);
    if (plane.z > 5800) resetFlight();
  }

  const targetRoll = clamp(rollInput, -1, 1) * 1.05;
  plane.roll += (targetRoll - plane.roll) * Math.min(1, dt * 3.4);
  plane.heading += Math.sin(plane.roll) * dt * (46 / Math.max(plane.speed, 30));
  const targetPitch = clamp(pitchInput, -1, 1) * 0.42;
  plane.pitch += (targetPitch - plane.pitch) * Math.min(1, dt * 2.6);

  const drag = plane.gear ? 7 : 0;
  const accel = plane.throttle * 26 - 9 - Math.sin(plane.pitch) * 30 - drag * 0.35;
  plane.speed = clamp(plane.speed + accel * dt, 24, 118);
  plane.vy = Math.sin(plane.pitch) * plane.speed - Math.max(0, 40 - plane.speed) * 0.55;
  plane.x += Math.sin(plane.heading) * plane.speed * dt;
  plane.z += Math.cos(plane.heading) * plane.speed * dt;
  plane.y += plane.vy * dt;
  plane.y = Math.min(plane.y, 1500);
  game.shake = Math.max(0, game.shake - dt * 2.2);
  if (plane.speed < 38 && !demo) game.shake = Math.max(game.shake, 0.35);

  if (audio) {
    audio.osc.frequency.value = 52 + plane.throttle * 66 + plane.speed * 0.22;
    audio.gain.gain.value = game.muted ? 0 : 0.018 + plane.throttle * 0.03;
  }
  if (demo) { checkRings(true); return; }

  checkRings(false);
  checkGround();
}

function checkRings(demo) {
  const ring = RINGS[game.ring];
  if (!ring) return;
  const d = Math.hypot(plane.x - ring.x, plane.y - ring.y, plane.z - ring.z);
  if (d < ring.r * 0.92) {
    game.ring += 1;
    if (!demo) {
      game.score += 1200 + Math.round(plane.speed * 4);
      chime(760 + game.ring * 70);
      say(game.ring >= RINGS.length
        ? 'All rings clear — gear down (G) and land on the runway'
        : `Ring ${game.ring} clear! Next ring ahead`);
    }
  }
}

function checkGround() {
  const ground = terrainHeight(plane.x, plane.z);
  const onRunway = Math.abs(plane.x - RUNWAY.x) < RUNWAY.width / 2
    && Math.abs(plane.z - RUNWAY.z) < RUNWAY.length / 2;
  if (plane.y > ground + 7) return;
  if (onRunway && game.ring >= RINGS.length && plane.gear
      && plane.speed < 78 && plane.vy > -9 && Math.abs(wrapAngle(plane.heading)) < 0.35) {
    plane.y = ground + 7;
    const timeBonus = Math.max(0, 2400 - Math.round(game.time) * 12);
    const smoothBonus = plane.vy > -3.5 ? 1500 : 700;
    game.score += 3000 + timeBonus + smoothBonus;
    game.mode = 'finished';
    game.finished = true;
    if (game.score > game.best) {
      game.best = game.score;
      localStorage.setItem('aurora-best', String(game.best));
    }
    chime(1180);
  } else if (onRunway && plane.gear && plane.speed < 78 && plane.vy > -9) {
    game.crashReason = game.ring < RINGS.length
      ? 'You landed early — the rings still wait.'
      : 'Rough arrival. Line up, slow down, gear down.';
    game.mode = 'crashed';
  } else {
    game.crashReason = plane.gear
      ? 'Terrain strike. Watch the radio altimeter.'
      : 'Terrain strike — and the gear was still up.';
    game.mode = 'crashed';
    game.shake = 1;
  }
}

// ---------- projection ----------
function cameraBasis() {
  const back = game.camera === 'cockpit' ? 0 : 58;
  const up = game.camera === 'cockpit' ? 3 : 17;
  return {
    x: plane.x - Math.sin(plane.heading) * back,
    y: plane.y + up,
    z: plane.z - Math.cos(plane.heading) * back,
    fx: Math.sin(plane.heading), fz: Math.cos(plane.heading),
    rx: Math.cos(plane.heading), rz: -Math.sin(plane.heading),
  };
}

function project(cam, x, y, z) {
  const dx = x - cam.x;
  const dy = y - cam.y;
  const dz = z - cam.z;
  const cz = dx * cam.fx + dz * cam.fz;
  if (cz < 9) return null;
  const cx = dx * cam.rx + dz * cam.rz;
  let sx = W / 2 + (cx / cz) * FOCAL;
  let sy = H * 0.54 - (dy / cz) * FOCAL + plane.pitch * 210;
  // Roll the world around the view centre; the HUD stays level.
  const ox = sx - W / 2;
  const oy = sy - H / 2;
  const c = Math.cos(-plane.roll * 0.82);
  const s = Math.sin(-plane.roll * 0.82);
  sx = W / 2 + ox * c - oy * s;
  sy = H / 2 + ox * s + oy * c;
  return { x: sx, y: sy, depth: cz, scale: FOCAL / cz };
}

function poly(points, fill) {
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

// ---------- scenery ----------
function drawSky() {
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#1c2f6e');
  grad.addColorStop(0.38, '#4a6fb5');
  grad.addColorStop(0.58, '#e8906f');
  grad.addColorStop(0.72, '#f7c873');
  grad.addColorStop(1, '#3d5a43');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
  // Low sun, offset by heading so it tracks across the sky as you turn.
  const sunX = W / 2 + wrapAngle(-0.55 - plane.heading) * 620;
  const sunY = H * 0.54 + plane.pitch * 210 - 118;
  const glow = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, 260);
  glow.addColorStop(0, 'rgba(255,236,180,0.95)');
  glow.addColorStop(0.16, 'rgba(255,190,110,0.55)');
  glow.addColorStop(1, 'rgba(255,170,90,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(sunX - 280, sunY - 280, 560, 560);
  ctx.fillStyle = '#fff3c4';
  ctx.beginPath(); ctx.arc(sunX, sunY, 34, 0, Math.PI * 2); ctx.fill();
  // Early stars up high.
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  for (let i = 0; i < 70; i++) {
    const sx = (hash2(i, 21) * W + plane.heading * -140) % W;
    const sy = hash2(i, 22) * H * 0.3;
    ctx.fillRect((sx + W) % W, sy, 2, 2);
  }
}

function terrainColor(x, z, h) {
  const river = Math.abs(x - riverCenterX(z));
  if (h < 30 && river < 95) return '#2e6f9e';
  if (h > 330) return '#e8ecf2';
  if (h > 235) return '#7d8aa0';
  if (h > 150) return '#5d7a52';
  const field = (Math.floor(x / 220) + Math.floor(z / 220)) % 2 === 0;
  if (h < 55) return field ? '#7fa653' : '#93b25e';
  return field ? '#5f8f4c' : '#6f9c54';
}

function drawTerrain(cam) {
  const step = 115;
  const span = 19;
  const gx = Math.round(plane.x / step) * step;
  const gz = Math.round(plane.z / step) * step;
  const quads = [];
  for (let i = -span; i < span; i++) {
    for (let j = -6; j < span + 8; j++) {
      const x0 = gx + i * step;
      const z0 = gz + j * step;
      const corners = [
        [x0, z0], [x0 + step, z0], [x0 + step, z0 + step], [x0, z0 + step],
      ].map(([x, z]) => {
        const h = terrainHeight(x, z);
        return { p: project(cam, x, h, z), h };
      });
      if (corners.some((c) => !c.p)) continue;
      const depth = corners.reduce((s, c) => s + c.p.depth, 0) / 4;
      if (depth > 4200) continue;
      const hAvg = corners.reduce((s, c) => s + c.h, 0) / 4;
      quads.push({ pts: corners.map((c) => c.p), depth, color: terrainColor(x0 + step / 2, z0 + step / 2, hAvg), h: hAvg });
    }
  }
  quads.sort((a, b) => b.depth - a.depth);
  for (const q of quads) {
    poly(q.pts, q.color);
    // Distance haze.
    const fog = clamp((q.depth - 900) / 3300, 0, 0.72);
    if (fog > 0.02) poly(q.pts, `rgba(240,180,140,${fog.toFixed(3)})`);
  }
}

function drawRunway(cam) {
  const { x, z, length, width } = RUNWAY;
  const y = 25;
  const corners = [
    [x - width / 2, z - length / 2], [x + width / 2, z - length / 2],
    [x + width / 2, z + length / 2], [x - width / 2, z + length / 2],
  ].map(([px, pz]) => project(cam, px, y, pz));
  if (corners.some((p) => !p)) return;
  poly(corners, '#33383f');
  // Threshold bars, centreline dashes and edge lights.
  const strip = (x0, z0, x1, z1, color) => {
    const pts = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]
      .map(([px, pz]) => project(cam, px, y + 0.6, pz));
    if (!pts.some((p) => !p)) poly(pts, color);
  };
  for (let i = 0; i < 6; i++) {
    const bx = x - width / 2 + 8 + i * (width - 16) / 6;
    strip(bx, z - length / 2 + 14, bx + 7, z - length / 2 + 78, '#f4f6f8');
  }
  for (let d = -length / 2 + 130; d < length / 2 - 60; d += 92) {
    strip(x - 2.4, z + d, x + 2.4, z + d + 46, '#f4f6f8');
  }
  ctx.fillStyle = '#ffd76a';
  for (let d = -length / 2; d <= length / 2; d += 82) {
    for (const side of [-1, 1]) {
      const p = project(cam, x + side * (width / 2 + 7), y + 2, z + d);
      if (p) { ctx.beginPath(); ctx.arc(p.x, p.y, clamp(p.scale * 2.2, 1.2, 5), 0, Math.PI * 2); ctx.fill(); }
    }
  }
  // PAPI-style approach lights.
  const papi = project(cam, x - width / 2 - 26, y + 3, z - length / 2 + 190);
  if (papi) {
    const good = plane.y - groundAtPlane() > 40 && plane.y - groundAtPlane() < 190;
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = i < (good ? 2 : 3) ? '#ffffff' : '#ff4444';
      ctx.beginPath();
      ctx.arc(papi.x + i * clamp(papi.scale * 7, 4, 16), papi.y, clamp(papi.scale * 2.6, 1.6, 6), 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function groundAtPlane() {
  return terrainHeight(plane.x, plane.z);
}

function drawTownAndTrees(cam) {
  const items = [];
  for (const house of HOUSES) {
    const base = terrainHeight(house.x, house.z);
    const p = project(cam, house.x, base, house.z);
    if (!p || p.depth > 3400) continue;
    items.push({ depth: p.depth, draw: () => {
      const w = house.w * p.scale;
      const h = house.h * p.scale;
      if (w < 2) return;
      ctx.fillStyle = house.tone > 0.5 ? '#c9b8a3' : '#a8b4c4';
      ctx.fillRect(p.x - w / 2, p.y - h, w, h);
      ctx.fillStyle = house.tone > 0.5 ? '#8a4b3a' : '#5a4a6e';
      ctx.beginPath();
      ctx.moveTo(p.x - w * 0.62, p.y - h);
      ctx.lineTo(p.x, p.y - h - w * 0.34);
      ctx.lineTo(p.x + w * 0.62, p.y - h);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,214,120,0.95)';
      ctx.fillRect(p.x - w * 0.28, p.y - h * 0.62, Math.max(2, w * 0.16), Math.max(2, h * 0.2));
      ctx.fillRect(p.x + w * 0.12, p.y - h * 0.4, Math.max(2, w * 0.16), Math.max(2, h * 0.2));
    } });
  }
  for (let i = 0; i < 260; i++) {
    const tx = (hash2(i, 31) - 0.5) * 3400 + Math.round(plane.x / 900) * 900;
    const tz = hash2(i, 32) * 3400 + Math.round(plane.z / 900) * 900 - 600;
    const base = terrainHeight(tx, tz);
    if (base > 260 || Math.abs(tx) < 190) continue;
    const p = project(cam, tx, base, tz);
    if (!p || p.depth > 2600 || p.depth < 60) continue;
    items.push({ depth: p.depth, draw: () => {
      const s = clamp(p.scale * 17, 2, 30);
      ctx.fillStyle = '#2c5a34';
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - s * 1.7);
      ctx.lineTo(p.x - s * 0.55, p.y);
      ctx.lineTo(p.x + s * 0.55, p.y);
      ctx.closePath(); ctx.fill();
    } });
  }
  items.sort((a, b) => b.depth - a.depth);
  for (const item of items) item.draw();
}

function drawClouds(cam) {
  const sorted = CLOUDS
    .map((c) => ({ c, p: project(cam, c.x, c.y, c.z) }))
    .filter((e) => e.p && e.p.depth < 5200)
    .sort((a, b) => b.p.depth - a.p.depth);
  for (const { c, p } of sorted) {
    const w = c.s * p.scale;
    if (w < 14) continue;
    ctx.fillStyle = 'rgba(255,240,228,0.82)';
    for (const [ox, oy, r] of [[-0.42, 0.06, 0.34], [0, -0.1, 0.46], [0.44, 0.05, 0.36], [0.1, 0.14, 0.4]]) {
      ctx.beginPath();
      ctx.ellipse(p.x + ox * w, p.y + oy * w * 0.4, r * w, r * w * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(214,160,150,0.35)';
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + w * 0.13, w * 0.52, w * 0.13, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawRings(cam) {
  RINGS.forEach((ring, index) => {
    if (index < game.ring) return;
    const active = index === game.ring;
    const pts = [];
    for (let i = 0; i <= 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      // Rings face the approaching pilot: circle in the x/y plane.
      const p = project(cam, ring.x + Math.cos(a) * ring.r, ring.y + Math.sin(a) * ring.r, ring.z);
      if (!p) return;
      pts.push(p);
    }
    const pulse = 0.72 + 0.28 * Math.sin(game.time * 4 + index);
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.strokeStyle = active ? `rgba(255,176,32,${pulse})` : 'rgba(140,220,255,0.4)';
    ctx.lineWidth = active ? clamp(pts[0].scale * 7, 3, 13) : clamp(pts[0].scale * 4, 2, 7);
    ctx.shadowColor = active ? '#ffb020' : 'transparent';
    ctx.shadowBlur = active ? 22 : 0;
    ctx.stroke();
    ctx.shadowBlur = 0;
    if (active) {
      const c = project(cam, ring.x, ring.y + ring.r + 34, ring.z);
      if (c) {
        ctx.fillStyle = '#ffd76a';
        ctx.font = `bold ${clamp(c.scale * 30, 15, 34)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText(String(index + 1), c.x, c.y);
      }
    }
  });
}

// ---------- the aircraft ----------
function drawPlaneChase() {
  const cx = W / 2;
  const cy = H * 0.66 - plane.pitch * 60;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(plane.roll * 0.92);
  const s = 1.02;
  ctx.scale(s, s);
  // Shadow-side wing, then lit wing.
  const wing = (dir, color) => {
    ctx.beginPath();
    ctx.moveTo(dir * 8, 6);
    ctx.lineTo(dir * 138, 34);
    ctx.lineTo(dir * 146, 46);
    ctx.lineTo(dir * 20, 30);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  };
  wing(-1, '#c8433c');
  wing(1, '#e0524a');
  // Wing stripes and navigation lights.
  ctx.fillStyle = '#f7e8d8';
  ctx.fillRect(-132, 30, 26, 7);
  ctx.fillRect(106, 30, 26, 7);
  ctx.fillStyle = '#ff3b30';
  ctx.beginPath(); ctx.arc(-146, 42, 5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#30d158';
  ctx.beginPath(); ctx.arc(146, 42, 5, 0, Math.PI * 2); ctx.fill();
  // Tailplane and fin.
  ctx.beginPath();
  ctx.moveTo(-52, 58); ctx.lineTo(52, 58); ctx.lineTo(38, 70); ctx.lineTo(-38, 70);
  ctx.closePath(); ctx.fillStyle = '#c8433c'; ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-4, 34); ctx.lineTo(4, 34); ctx.lineTo(7, 66); ctx.lineTo(-7, 66);
  ctx.closePath(); ctx.fillStyle = '#a93430'; ctx.fill();
  ctx.fillStyle = '#ffd76a';
  ctx.font = 'bold 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('AS', 0, 60);
  // Fuselage.
  const body = ctx.createLinearGradient(-24, 0, 24, 0);
  body.addColorStop(0, '#d8dee8');
  body.addColorStop(0.5, '#ffffff');
  body.addColorStop(1, '#b9c4d4');
  ctx.beginPath();
  ctx.moveTo(0, -64);
  ctx.bezierCurveTo(19, -40, 24, 6, 15, 52);
  ctx.bezierCurveTo(9, 74, -9, 74, -15, 52);
  ctx.bezierCurveTo(-24, 6, -19, -40, 0, -64);
  ctx.fillStyle = body;
  ctx.fill();
  ctx.strokeStyle = 'rgba(40,50,80,0.35)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  // Cheatline.
  ctx.beginPath();
  ctx.moveTo(-17, 22); ctx.quadraticCurveTo(0, 30, 17, 22);
  ctx.lineTo(15, 34); ctx.quadraticCurveTo(0, 42, -15, 34);
  ctx.closePath(); ctx.fillStyle = '#e0524a'; ctx.fill();
  // Canopy with a lit instrument glow inside.
  const canopy = ctx.createLinearGradient(0, -52, 0, 8);
  canopy.addColorStop(0, '#9fd8f2');
  canopy.addColorStop(0.55, '#2c5a86');
  canopy.addColorStop(1, '#173a5e');
  ctx.beginPath();
  ctx.moveTo(0, -54);
  ctx.bezierCurveTo(13, -34, 14, -6, 8, 10);
  ctx.bezierCurveTo(3, 17, -3, 17, -8, 10);
  ctx.bezierCurveTo(-14, -6, -13, -34, 0, -54);
  ctx.fillStyle = canopy;
  ctx.fill();
  ctx.fillStyle = 'rgba(255,214,120,0.9)';
  ctx.beginPath(); ctx.arc(0, 2, 3.4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.beginPath();
  ctx.ellipse(-5, -34, 3.2, 11, 0.35, 0, Math.PI * 2);
  ctx.fill();
  // Propeller blur at the nose.
  ctx.save();
  ctx.translate(0, -66);
  ctx.fillStyle = 'rgba(30,34,44,0.20)';
  ctx.beginPath(); ctx.ellipse(0, 0, 52, 9, 0, 0, Math.PI * 2); ctx.fill();
  ctx.rotate(Math.sin(game.time * 42) * 0.16);
  ctx.fillStyle = 'rgba(24,28,38,0.4)';
  ctx.fillRect(-54, -2.4, 108, 4.8);
  ctx.restore();
  ctx.fillStyle = '#39445a';
  ctx.beginPath(); ctx.arc(0, -66, 6, 0, Math.PI * 2); ctx.fill();
  // Landing gear.
  if (plane.gear) {
    ctx.strokeStyle = '#2b3242';
    ctx.lineWidth = 4;
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(dir * 13, 38); ctx.lineTo(dir * 24, 62);
      ctx.stroke();
      ctx.fillStyle = '#171c26';
      ctx.beginPath(); ctx.arc(dir * 26, 67, 9, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#8b96a8';
      ctx.beginPath(); ctx.arc(dir * 26, 67, 3.6, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.restore();
}

function drawCockpitFrame() {
  // Dashboard, glareshield, yoke and lit gauges over the same world view.
  ctx.fillStyle = '#141a26';
  ctx.beginPath();
  ctx.moveTo(0, H);
  ctx.lineTo(0, H * 0.78);
  ctx.quadraticCurveTo(W * 0.5, H * 0.66, W, H * 0.78);
  ctx.lineTo(W, H);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#232d40';
  ctx.beginPath();
  ctx.moveTo(0, H * 0.8);
  ctx.quadraticCurveTo(W * 0.5, H * 0.685, W, H * 0.8);
  ctx.lineTo(W, H * 0.835);
  ctx.quadraticCurveTo(W * 0.5, H * 0.72, 0, H * 0.835);
  ctx.closePath();
  ctx.fill();
  // Windshield posts.
  ctx.strokeStyle = '#141a26';
  ctx.lineWidth = 26;
  ctx.beginPath(); ctx.moveTo(60, 0); ctx.lineTo(210, H * 0.74); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(W - 60, 0); ctx.lineTo(W - 210, H * 0.74); ctx.stroke();
  drawGauge(W * 0.36, H * 0.885, 62, 'horizon');
  drawGauge(W * 0.5, H * 0.885, 62, 'altimeter');
  drawGauge(W * 0.64, H * 0.885, 62, 'speed');
  // Yoke that follows roll and pitch.
  ctx.save();
  ctx.translate(W / 2, H * 1.02);
  ctx.rotate(plane.roll * 0.8);
  ctx.translate(0, -plane.pitch * 46);
  ctx.strokeStyle = '#0d1119';
  ctx.lineWidth = 17;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-118, -64); ctx.quadraticCurveTo(0, -18, 118, -64);
  ctx.stroke();
  ctx.lineWidth = 13;
  ctx.beginPath(); ctx.moveTo(0, -26); ctx.lineTo(0, 30); ctx.stroke();
  ctx.restore();
}

function drawGauge(cx, cy, r, kind) {
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = '#0b0f18'; ctx.fill();
  ctx.lineWidth = 5; ctx.strokeStyle = '#46536b'; ctx.stroke();
  ctx.clip();
  if (kind === 'horizon') {
    ctx.translate(cx, cy);
    ctx.rotate(-plane.roll);
    ctx.translate(0, plane.pitch * r * 1.5);
    ctx.fillStyle = '#3f7fbf'; ctx.fillRect(-r, -r * 1.6, r * 2, r * 1.6);
    ctx.fillStyle = '#8a5a34'; ctx.fillRect(-r, 0, r * 2, r * 1.6);
    ctx.fillStyle = '#fff'; ctx.fillRect(-r, -1.5, r * 2, 3);
  } else {
    const value = kind === 'altimeter' ? plane.y : plane.speed * 1.944;
    const max = kind === 'altimeter' ? 1600 : 240;
    ctx.strokeStyle = '#cfe3ff';
    ctx.lineWidth = 2;
    for (let i = 0; i <= 10; i++) {
      const a = Math.PI * 0.75 + (i / 10) * Math.PI * 1.5;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r * 0.78, cy + Math.sin(a) * r * 0.78);
      ctx.lineTo(cx + Math.cos(a) * r * 0.92, cy + Math.sin(a) * r * 0.92);
      ctx.stroke();
    }
    const a = Math.PI * 0.75 + clamp(value / max, 0, 1) * Math.PI * 1.5;
    ctx.strokeStyle = '#ffd76a';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a) * r * 0.82, cy + Math.sin(a) * r * 0.82);
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    if (r > 42) ctx.fillText(kind === 'altimeter' ? 'ALT m' : 'KNOTS', cx, cy + r * 0.62);
    ctx.font = 'bold 19px system-ui, sans-serif';
    ctx.fillText(String(Math.round(value)), cx, cy + r * (r > 42 ? 0.36 : 0.52));
  }
  ctx.restore();
  if (kind === 'horizon') {
    ctx.strokeStyle = '#ffd76a';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx - 34, cy); ctx.lineTo(cx - 10, cy); ctx.lineTo(cx, cy + 8);
    ctx.lineTo(cx + 10, cy); ctx.lineTo(cx + 34, cy);
    ctx.stroke();
  }
}

// ---------- HUD ----------
function panel(x, y, w, h, alpha = 0.52) {
  ctx.fillStyle = `rgba(8,14,28,${alpha})`;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 12);
  ctx.fill();
  ctx.strokeStyle = 'rgba(160,210,255,0.35)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
}

function drawCompassTape() {
  const w = 470;
  const x = W / 2 - w / 2;
  panel(x, 18, w, 52);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x, 18, w, 52, 12); ctx.clip();
  const deg = headingDeg(plane.heading);
  ctx.textAlign = 'center';
  for (let v = Math.floor((deg - 60) / 5) * 5; v <= deg + 60; v += 5) {
    const value = ((v % 360) + 360) % 360;
    const px = W / 2 + (v - deg) * 3.6;
    const major = value % 30 === 0;
    ctx.fillStyle = major ? '#ffffff' : 'rgba(190,220,255,0.65)';
    ctx.fillRect(px - 1, 52, 2, major ? 14 : 8);
    if (major) {
      const label = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[value] || String(value / 10).padStart(2, '0');
      ctx.font = 'bold 17px system-ui, sans-serif';
      ctx.fillText(label, px, 46);
    }
  }
  ctx.restore();
  ctx.fillStyle = '#ffd76a';
  ctx.beginPath();
  ctx.moveTo(W / 2 - 9, 14); ctx.lineTo(W / 2 + 9, 14); ctx.lineTo(W / 2, 28);
  ctx.closePath(); ctx.fill();
  ctx.font = 'bold 20px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`HDG ${String(deg).padStart(3, '0')}°`, W / 2, 96);
}

function drawTape(side, label, value, unit, step, warn) {
  const x = side === 'left' ? 26 : W - 126;
  const y = 170;
  const h = 330;
  panel(x, y, 100, h);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x, y, 100, h, 12); ctx.clip();
  ctx.textAlign = 'center';
  const mid = y + h / 2;
  for (let i = -6; i <= 6; i++) {
    const v = Math.round(value / step) * step + i * step;
    if (v < 0) continue;
    const py = mid - (v - value) * (h / (step * 12));
    ctx.fillStyle = 'rgba(200,228,255,0.8)';
    ctx.fillRect(side === 'left' ? x + 72 : x + 8, py - 1, 18, 2);
    ctx.font = '15px system-ui, sans-serif';
    ctx.fillText(String(v), x + 50, py + 5);
  }
  ctx.restore();
  ctx.fillStyle = warn ? '#ff5a4e' : '#ffd76a';
  ctx.beginPath();
  ctx.roundRect(x + 8, mid - 24, 84, 48, 8);
  ctx.fill();
  ctx.fillStyle = '#101828';
  ctx.font = 'bold 24px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(String(Math.round(value)), x + 50, mid + 8);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 15px system-ui, sans-serif';
  ctx.fillText(`${label} ${unit}`, x + 50, y - 12);
}

function drawGuideArrow(cam) {
  const target = game.ring < RINGS.length
    ? RINGS[game.ring]
    : { x: RUNWAY.x, y: 120, z: RUNWAY.z - RUNWAY.length / 2 };
  const p = project(cam, target.x, target.y, target.z);
  const dist = Math.round(Math.hypot(plane.x - target.x, plane.z - target.z));
  ctx.textAlign = 'center';
  if (p && p.x > 60 && p.x < W - 60 && p.y > 90 && p.y < H - 130) {
    ctx.strokeStyle = 'rgba(255,215,106,0.9)';
    ctx.lineWidth = 2.4;
    const r = 20 + 4 * Math.sin(game.time * 5);
    ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#ffd76a';
    ctx.font = 'bold 16px system-ui, sans-serif';
    ctx.fillText(`${dist} m`, p.x, p.y - r - 10);
  } else {
    const want = Math.atan2(target.x - plane.x, target.z - plane.z);
    const rel = wrapAngle(want - plane.heading);
    const ax = W / 2 + clamp(rel, -1.2, 1.2) * 330;
    ctx.save();
    ctx.translate(ax, 132);
    ctx.rotate(clamp(rel, -1.4, 1.4));
    ctx.fillStyle = '#ffd76a';
    ctx.beginPath();
    ctx.moveTo(0, -24); ctx.lineTo(15, 14); ctx.lineTo(0, 5); ctx.lineTo(-15, 14);
    ctx.closePath(); ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#ffd76a';
    ctx.font = 'bold 16px system-ui, sans-serif';
    ctx.fillText(`${game.ring < RINGS.length ? 'RING ' + (game.ring + 1) : 'RUNWAY'} · ${dist} m`, ax, 176);
  }
}

function drawMinimap() {
  const x = W - 196;
  const y = 18;
  const w = 170;
  const h = 132;
  panel(x, y, w, h, 0.58);
  const mapX = (wx) => x + w / 2 + wx * 0.045;
  const mapY = (wz) => y + h - 12 - (wz + 400) * 0.0145;
  ctx.strokeStyle = 'rgba(90,170,230,0.8)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  for (let z = -300; z <= 7200; z += 300) {
    const px = mapX(riverCenterX(z));
    const py = mapY(z);
    if (z === -300) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.stroke();
  ctx.fillStyle = '#e8ecf2';
  ctx.fillRect(mapX(RUNWAY.x) - 3, mapY(RUNWAY.z + RUNWAY.length / 2), 6, RUNWAY.length * 0.0145);
  RINGS.forEach((ring, i) => {
    ctx.fillStyle = i < game.ring ? '#30d158' : i === game.ring ? '#ffb020' : 'rgba(160,220,255,0.75)';
    ctx.beginPath(); ctx.arc(mapX(ring.x), mapY(ring.z), i === game.ring ? 6 : 4, 0, Math.PI * 2); ctx.fill();
  });
  ctx.save();
  ctx.translate(mapX(plane.x), mapY(plane.z));
  ctx.rotate(plane.heading);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(0, -10); ctx.lineTo(7, 8); ctx.lineTo(0, 4); ctx.lineTo(-7, 8);
  ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.fillStyle = '#cfe3ff';
  ctx.font = 'bold 12px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('VALLEY CHART', x + 10, y + 18);
}

function drawHud(cam) {
  drawCompassTape();
  drawMinimap();
  drawTape('left', 'SPEED', plane.speed * 1.944, 'kt', 20, plane.speed < 40);
  drawTape('right', 'ALT', plane.y, 'm', 100, plane.y - groundAtPlane() < 70);
  drawGuideArrow(cam);

  // Mission strip.
  panel(26, 18, 330, 92, 0.58);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffd76a';
  ctx.font = 'bold 19px system-ui, sans-serif';
  ctx.fillText(game.ring < RINGS.length
    ? `RING ${game.ring + 1} OF ${RINGS.length}`
    : 'LAND ON THE RUNWAY', 44, 48);
  ctx.fillStyle = '#ffffff';
  ctx.font = '16px system-ui, sans-serif';
  const mins = Math.floor(game.time / 60);
  const secs = String(Math.floor(game.time % 60)).padStart(2, '0');
  ctx.fillText(`Score ${game.score.toLocaleString()}   Time ${mins}:${secs}`, 44, 76);
  for (let i = 0; i < RINGS.length; i++) {
    ctx.fillStyle = i < game.ring ? '#30d158' : i === game.ring ? '#ffb020' : 'rgba(255,255,255,0.28)';
    ctx.beginPath(); ctx.arc(52 + i * 34, 96, 9, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#101828';
    ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(String(i + 1), 52 + i * 34, 100);
    ctx.textAlign = 'left';
  }

  // Bottom instrument strip (chase view) with the three lit readouts.
  if (game.camera === 'chase') {
    panel(W / 2 - 330, H - 92, 660, 74, 0.62);
    drawGauge(W / 2 - 238, H - 55, 31, 'horizon');
    drawGauge(W / 2 - 128, H - 55, 31, 'altimeter');
    drawGauge(W / 2 - 18, H - 55, 31, 'speed');
    ctx.textAlign = 'left';
    ctx.fillStyle = '#cfe3ff';
    ctx.font = 'bold 14px system-ui, sans-serif';
    ctx.fillText('THROTTLE', W / 2 + 52, H - 72);
    ctx.fillStyle = 'rgba(255,255,255,0.2)';
    ctx.beginPath(); ctx.roundRect(W / 2 + 52, H - 62, 170, 16, 8); ctx.fill();
    ctx.fillStyle = '#ffb020';
    ctx.beginPath(); ctx.roundRect(W / 2 + 52, H - 62, 170 * plane.throttle, 16, 8); ctx.fill();
    ctx.fillStyle = plane.gear ? '#30d158' : 'rgba(255,255,255,0.55)';
    ctx.font = 'bold 16px system-ui, sans-serif';
    ctx.fillText(plane.gear ? '●●● GEAR DOWN' : '○○○ GEAR UP (G)', W / 2 + 52, H - 28);
    ctx.fillStyle = '#ffffff';
    ctx.font = '15px system-ui, sans-serif';
    ctx.fillText(`VS ${plane.vy >= 0 ? '+' : ''}${plane.vy.toFixed(1)} m/s`, W / 2 + 232, H - 28);
  }

  const agl = plane.y - groundAtPlane();
  if (plane.speed < 40 && game.mode === 'playing') {
    ctx.fillStyle = '#ff5a4e';
    ctx.font = 'bold 30px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('⚠ STALL — nose down, add power', W / 2, 150);
  } else if (agl < 75 && game.mode === 'playing' && game.ring < RINGS.length) {
    ctx.fillStyle = '#ffb020';
    ctx.font = 'bold 26px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`⚠ TERRAIN — ${Math.max(0, Math.round(agl))} m above ground`, W / 2, 150);
  }
  if (game.message && game.time < game.messageUntil && game.mode === 'playing') {
    ctx.fillStyle = 'rgba(8,14,28,0.62)';
    const tw = ctx.measureText(game.message).width;
    ctx.beginPath(); ctx.roundRect(W / 2 - tw / 2 - 26, H - 148, tw + 52, 40, 20); ctx.fill();
    ctx.fillStyle = '#ffe9b0';
    ctx.font = 'bold 19px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(game.message, W / 2, H - 122);
  }
  ctx.fillStyle = 'rgba(255,255,255,0.78)';
  ctx.font = '14px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('←→ roll · ↑↓ pitch · Shift/Ctrl throttle · G gear · C camera · P pause', 26, H - 18);
}

// ---------- overlays ----------
function drawTitle() {
  ctx.fillStyle = 'rgba(8,12,30,0.34)';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = 18;
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 84px system-ui, sans-serif';
  ctx.fillText('AURORA SKIES', W / 2, 178);
  ctx.fillStyle = '#ffd76a';
  ctx.font = '700 34px system-ui, sans-serif';
  ctx.fillText('R I N G   R U N N E R', W / 2, 228);
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#eaf3ff';
  ctx.font = '21px system-ui, sans-serif';
  ctx.fillText('Thread eight glowing rings over the sunset valley,', W / 2, 286);
  ctx.fillText('then gear down and land on the lakeside runway.', W / 2, 316);
  panel(W / 2 - 300, 356, 600, 132, 0.66);
  ctx.font = '19px system-ui, sans-serif';
  ctx.fillStyle = '#ffffff';
  const lines = [
    'Arrow keys / WASD — roll and pitch      Mouse hold — steer',
    'Shift / Ctrl — throttle      G — landing gear      C — cockpit',
    'Watch speed, altitude and heading on the lit instruments.',
  ];
  lines.forEach((line, i) => ctx.fillText(line, W / 2, 396 + i * 34));
  const pulse = 0.75 + 0.25 * Math.sin(performance.now() / 280);
  ctx.fillStyle = `rgba(255,183,32,${pulse})`;
  ctx.beginPath(); ctx.roundRect(W / 2 - 170, 522, 340, 62, 31); ctx.fill();
  ctx.fillStyle = '#231600';
  ctx.font = 'bold 26px system-ui, sans-serif';
  ctx.fillText('▶  TAKE OFF', W / 2, 563);
  if (game.best > 0) {
    ctx.fillStyle = '#cfe3ff';
    ctx.font = '17px system-ui, sans-serif';
    ctx.fillText(`Best score ${game.best.toLocaleString()}`, W / 2, 622);
  }
}

function drawEndScreen() {
  ctx.fillStyle = 'rgba(8,12,30,0.55)';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  if (game.mode === 'finished') {
    ctx.fillStyle = '#7dff9a';
    ctx.font = '900 72px system-ui, sans-serif';
    ctx.fillText('✈  LANDED!', W / 2, 240);
    ctx.fillStyle = '#ffffff';
    ctx.font = '26px system-ui, sans-serif';
    ctx.fillText('Every ring threaded and a clean arrival on the runway.', W / 2, 300);
  } else {
    ctx.fillStyle = '#ff7a6e';
    ctx.font = '900 72px system-ui, sans-serif';
    ctx.fillText('FLIGHT OVER', W / 2, 240);
    ctx.fillStyle = '#ffffff';
    ctx.font = '25px system-ui, sans-serif';
    ctx.fillText(game.crashReason, W / 2, 300);
  }
  ctx.font = '30px system-ui, sans-serif';
  ctx.fillStyle = '#ffd76a';
  ctx.fillText(`Score ${game.score.toLocaleString()}   ·   Rings ${game.ring}/${RINGS.length}`, W / 2, 372);
  ctx.fillStyle = '#cfe3ff';
  ctx.font = '21px system-ui, sans-serif';
  ctx.fillText('Press R to fly again', W / 2, 438);
}

function drawPaused() {
  ctx.fillStyle = 'rgba(8,12,30,0.5)';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 64px system-ui, sans-serif';
  ctx.fillText('PAUSED', W / 2, H / 2 - 10);
  ctx.font = '22px system-ui, sans-serif';
  ctx.fillText('Press P to resume · R to restart', W / 2, H / 2 + 44);
}

// ---------- frame ----------
function drawFrame() {
  ctx.save();
  if (game.shake > 0) {
    ctx.translate((Math.random() - 0.5) * game.shake * 14, (Math.random() - 0.5) * game.shake * 10);
  }
  const cam = cameraBasis();
  drawSky();
  drawTerrain(cam);
  drawRunway(cam);
  drawTownAndTrees(cam);
  drawRings(cam);
  drawClouds(cam);
  if (game.camera === 'chase') drawPlaneChase();
  else drawCockpitFrame();
  ctx.restore();
  drawHud(cam);
  if (game.mode === 'title') drawTitle();
  else if (game.mode === 'paused') drawPaused();
  else if (game.mode === 'finished' || game.mode === 'crashed') drawEndScreen();
}

resetFlight();
if (SHOT) {
  // One settled frame for screenshots, exactly as the game renders it.
  drawFrame();
} else {
  let last = performance.now();
  const loop = (now) => {
    const dt = clamp((now - last) / 1000, 0, 0.05);
    last = now;
    stepFlight(dt);
    drawFrame();
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
