// Kawah Kart — a volcanic night-market kart grand prix.
// 8 karts, 3 laps, item crates, drift boosts, boost pads and oil slicks on a
// lantern-lit circuit around a lava crater. Three.js renders; all physics,
// AI, race logic, HUD and particles below are hand-rolled for this game.
//
// Controls: W/A/S/D or arrows drive, mouse steers (click uses the item),
// SHIFT drifts, SPACE/E uses the item, P/ESC pauses, R restarts.
// Screenshot staging: ?shot=grid|race|item|finish&seed=1 poses a frozen,
// deterministic scene (used for the entry screenshots, harmless in play).
import * as THREE from 'three';
import {
  TRACK_HALF, SAMPLES, buildCentreline, buildTrack, buildScenery,
  makeItemCrate, makeBoostPad, makeKart,
} from './world.js';
import { KartAudio } from './audio.js';

const LAPS = 3;
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');
const SEED = Number(params.get('seed') || 1);

// Deterministic RNG so staged shots (and AI flavour) repeat exactly.
function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = mulberry32(SEED * 7919 + 13);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const ordinal = (n) => n + (['th', 'st', 'nd', 'rd'][n] || 'th');
const fmtTime = (t) => {
  if (!isFinite(t)) return '—';
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
};

// ---------------------------------------------------------------- renderer
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.32;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x070b0a);
scene.fog = new THREE.FogExp2(0x0d1512, 0.0026);
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.1, 900);

// Sky dome: ink zenith, deep-teal horizon, a breath of amber over the market.
const sky = new THREE.Mesh(new THREE.SphereGeometry(430, 24, 14), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `varying vec3 vP;
    void main(){
      float h = clamp(normalize(vP).y, 0.0, 1.0);
      vec3 col = mix(vec3(0.16,0.24,0.20), vec3(0.03,0.05,0.06), pow(h, 0.55));
      col += vec3(0.30,0.13,0.03) * pow(1.0 - h, 6.0);
      gl_FragColor = vec4(col, 1.0);
    }`,
}));
scene.add(sky);

scene.add(new THREE.HemisphereLight(0xa8cdbd, 0x2a2118, 1.3));
const moonlight = new THREE.DirectionalLight(0xe8f0dc, 2.1);
moonlight.position.set(-70, 110, -50);
moonlight.castShadow = true;
moonlight.shadow.mapSize.set(1024, 1024);
moonlight.shadow.camera.left = -150; moonlight.shadow.camera.right = 150;
moonlight.shadow.camera.top = 150; moonlight.shadow.camera.bottom = -150;
moonlight.shadow.camera.far = 320;
scene.add(moonlight);

// ------------------------------------------------------------------- world
const { samples } = buildCentreline();
buildTrack(scene, samples);
buildScenery(scene, samples, rng);
const lamps = scene.userData.gantry.userData.lamps;
const sampleAt = (i) => samples[((Math.round(i) % SAMPLES) + SAMPLES) % SAMPLES];

// Item crates in rows of three, boost pads staggered between them.
const crates = [];
for (const frac of [0.16, 0.40, 0.64, 0.87]) {
  for (const lane of [-4.2, 0, 4.2]) {
    const s = sampleAt(frac * SAMPLES);
    const mesh = makeItemCrate();
    mesh.position.set(s.p.x + s.nor.x * lane, s.p.y + 1.25, s.p.z + s.nor.z * lane);
    scene.add(mesh);
    crates.push({ mesh, baseY: mesh.position.y, active: true, respawn: 0, phase: rng() * 6 });
  }
}
const pads = [];
for (const [frac, lane] of [[0.06, -3], [0.28, 3], [0.52, -3], [0.76, 3], [0.95, 0]]) {
  const s = sampleAt(frac * SAMPLES);
  const mesh = makeBoostPad();
  mesh.position.set(s.p.x + s.nor.x * lane, s.p.y + 0.09, s.p.z + s.nor.z * lane);
  mesh.rotation.z = -s.heading;
  scene.add(mesh);
  pads.push({ mesh, cooldown: new Map() });
}

// Oil slicks dropped by racers: dark glossy discs that spin whoever hits one.
const slicks = [];
const slickGeo = new THREE.CircleGeometry(1.55, 20);
const slickMat = new THREE.MeshStandardMaterial({
  color: 0x0c0f14, roughness: 0.08, metalness: 0.55,
  emissive: 0x1a2b3a, emissiveIntensity: 0.5 });
function dropSlick(owner) {
  const back = new THREE.Vector3(Math.sin(owner.heading), 0, Math.cos(owner.heading));
  const mesh = new THREE.Mesh(slickGeo, slickMat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.copy(owner.pos).addScaledVector(back, -3.4);
  mesh.position.y = owner.pos.y + 0.08;
  scene.add(mesh);
  slicks.push({ mesh, owner, life: 26, born: raceTime });
}

// ------------------------------------------------------------------ racers
const ROSTER = [
  { name: 'YOU',   body: 0x00c853, accent: 0xf4efe2, helmet: 0xffb340, skill: 0 },
  { name: 'SINTA', body: 0xd63a1e, accent: 0x2b2b2b, helmet: 0xf4efe2, skill: 30.4 },
  { name: 'BIMO',  body: 0x274b73, accent: 0xffb340, helmet: 0xd63a1e, skill: 29.8 },
  { name: 'LARAS', body: 0x8c2f56, accent: 0xf4efe2, helmet: 0x2ee6c8, skill: 30.1 },
  { name: 'DIMAS', body: 0xd98a1f, accent: 0x274b73, helmet: 0x14161a, skill: 29.2 },
  { name: 'PUTRI', body: 0x0f7a5c, accent: 0xff7a4d, helmet: 0xf4efe2, skill: 29.6 },
  { name: 'RAKA',  body: 0xe8e0cc, accent: 0xc23a20, helmet: 0x274b73, skill: 28.8 },
  { name: 'NIA',   body: 0x5b3a8c, accent: 0x00e676, helmet: 0xffb340, skill: 29.4 },
];
// Grid order: the player starts 4th, close enough to smell the front row.
const GRID_ORDER = [1, 2, 3, 0, 4, 5, 6, 7];

const racers = ROSTER.map((spec, i) => {
  const mesh = makeKart(spec);
  scene.add(mesh);
  return {
    ...spec, index: i, isPlayer: i === 0, mesh,
    pos: new THREE.Vector3(), heading: 0, speed: 0, steerVis: 0,
    idx: 0, s: 0, lap: 1, finished: false, finishTime: Infinity,
    item: null, itemDelay: 0, boostT: 0, shieldT: 0, spinT: 0,
    driftT: 0, drifting: false, lane: (rng() - 0.5) * 6, phase: rng() * 9,
    wheelSpin: 0, aiBoostCd: 0,
  };
});
const player = racers[0];

function placeOnTrack(r, sFloat, lane) {
  const s = sampleAt(sFloat);
  r.pos.set(s.p.x + s.nor.x * lane, s.p.y, s.p.z + s.nor.z * lane);
  r.heading = s.heading;
  r.idx = ((Math.round(sFloat) % SAMPLES) + SAMPLES) % SAMPLES;
  r.s = sFloat;
  syncMesh(r, 0);
}
function syncMesh(r, dt) {
  r.mesh.position.copy(r.pos);
  const driftYaw = r.drifting ? r.steerVis * 0.42 : 0;
  const spinYaw = r.spinT > 0 ? (1.15 - r.spinT) * 9 : 0;
  r.mesh.rotation.set(0, r.heading + driftYaw + spinYaw, r.steerVis * -0.05);
  r.wheelSpin += (r.speed * dt) / 0.42;
  for (const w of r.mesh.userData.wheels) w.rotation.x = r.wheelSpin;
  for (const p of r.mesh.userData.frontPivots) p.rotation.y = r.steerVis * 0.45;
  r.mesh.userData.shield.visible = r.shieldT > 0;
  if (r.shieldT > 0) {
    const pulse = 1 + Math.sin(performance.now() * 0.008) * 0.05;
    r.mesh.userData.shield.scale.setScalar(pulse);
  }
}

// ---------------------------------------------------------------- particles
const P_MAX = 900;
const pPos = new Float32Array(P_MAX * 3), pCol = new Float32Array(P_MAX * 3);
const particles = Array.from({ length: P_MAX }, () => ({ life: 0, vel: new THREE.Vector3(), grav: 0 }));
let pCursor = 0;
const pGeo = new THREE.BufferGeometry();
pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
const points = new THREE.Points(pGeo, new THREE.PointsMaterial({
  size: 0.34, vertexColors: true, transparent: true, opacity: 0.95, depthWrite: false }));
points.frustumCulled = false;
scene.add(points);
const tmpColor = new THREE.Color();
function spawnParticles(origin, colorHex, count, speed, up, life, grav = -6) {
  tmpColor.set(colorHex);
  for (let i = 0; i < count; i++) {
    const p = particles[pCursor], j = pCursor * 3;
    pCursor = (pCursor + 1) % P_MAX;
    p.life = life * (0.55 + rng() * 0.8); p.grav = grav;
    pPos[j] = origin.x; pPos[j + 1] = origin.y; pPos[j + 2] = origin.z;
    const a = rng() * Math.PI * 2, r = rng() * speed;
    p.vel.set(Math.cos(a) * r, up * (0.4 + rng()), Math.sin(a) * r);
    const jitter = 0.8 + rng() * 0.45;
    pCol[j] = tmpColor.r * jitter; pCol[j + 1] = tmpColor.g * jitter; pCol[j + 2] = tmpColor.b * jitter;
  }
}
function updateParticles(dt) {
  for (let i = 0; i < P_MAX; i++) {
    const p = particles[i];
    if (p.life <= 0) { pPos[i * 3 + 1] = -50; continue; }
    p.life -= dt;
    p.vel.y += p.grav * dt;
    pPos[i * 3] += p.vel.x * dt;
    pPos[i * 3 + 1] += p.vel.y * dt;
    pPos[i * 3 + 2] += p.vel.z * dt;
  }
  pGeo.attributes.position.needsUpdate = true;
  pGeo.attributes.color.needsUpdate = true;
}

// ---------------------------------------------------------------- race state
let state = 'menu'; // menu | countdown | racing | paused | finished | shot
let raceTime = 0, countdownT = 0, lastCount = 4, finishShownAt = -1;
let lapStart = 0, bestLap = Infinity, shake = 0, toastUntil = 0;
const audio = new KartAudio();

const $ = (id) => document.getElementById(id);
const els = {
  lap: $('lap-now'), time: $('race-time'), best: $('best-lap'),
  pos: $('pos-now'), gap: $('pos-gap'), speed: $('speed-n'), speedBar: $('speed-bar'),
  item: $('item-name'), itemSlot: $('item-slot'), toast: $('toast'),
  bannerBig: $('banner-big'), bannerSub: $('banner-sub'),
  menu: $('menu'), pause: $('pause'), results: $('results'),
  resultsTitle: $('results-title'), resultsBody: $('results-body'),
  minimap: $('minimap').getContext('2d'),
};
function banner(big, sub = '') { els.bannerBig.textContent = big; els.bannerSub.textContent = sub; }
function toast(msg) { els.toast.textContent = msg; els.toast.style.opacity = 1; toastUntil = performance.now() + 2100; }

function resetRace() {
  raceTime = 0; lapStart = 0; bestLap = Infinity; finishShownAt = -1;
  for (const slick of slicks) scene.remove(slick.mesh);
  slicks.length = 0;
  for (const crate of crates) { crate.active = true; crate.mesh.visible = true; }
  GRID_ORDER.forEach((racerIdx, slot) => {
    const r = racers[racerIdx];
    const back = 10 + Math.floor(slot / 2) * 9 + (slot % 2) * 2.5;
    Object.assign(r, {
      speed: 0, lap: 1, finished: false, finishTime: Infinity, item: null,
      boostT: 0, shieldT: 0, spinT: 0, driftT: 0, drifting: false, steerVis: 0,
    });
    placeOnTrack(r, -back, slot % 2 ? 3.4 : -3.4);
  });
  setLamps(0);
  updateHud(true);
}
function setLamps(lit, green = false) {
  lamps.forEach((lamp, i) => {
    const on = i < lit;
    lamp.material.emissive.set(on ? (green ? 0x00e676 : 0xff2a1a) : 0x000000);
    lamp.material.color.set(on ? (green ? 0x0d5c34 : 0x6e130b) : 0x30150e);
  });
}
function startCountdown() {
  resetRace();
  state = 'countdown'; countdownT = 3.9; lastCount = 4;
  els.menu.style.display = 'none'; els.results.style.display = 'none';
  els.pause.style.display = 'none';
  banner('', 'KAWAH CIRCUIT · 3 LAPS');
}

// -------------------------------------------------------------------- input
const keys = new Set();
let mouseSteer = 0, mouseSeenAt = -1e9;
addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys.add(e.code);
  if (e.code === 'Space' || e.code === 'KeyE') useItem(player);
  if (e.code === 'KeyR' && state !== 'menu' && state !== 'shot') { audio.start(); startCountdown(); }
  if ((e.code === 'KeyP' || e.code === 'Escape') && (state === 'racing' || state === 'paused')) togglePause();
  if (e.code === 'Enter' && state === 'menu') { audio.start(); startCountdown(); }
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('mousemove', (e) => {
  const rel = (e.clientX / innerWidth - 0.5) * 2;
  mouseSteer = Math.abs(rel) < 0.09 ? 0 : clamp(-rel * 1.25, -1, 1); // + = steer left
  mouseSeenAt = performance.now();
});
canvas.addEventListener('mousedown', () => { if (state === 'racing') useItem(player); });
$('start-btn').addEventListener('click', () => { audio.start(); startCountdown(); });
$('resume-btn').addEventListener('click', togglePause);
$('again-btn').addEventListener('click', () => { audio.start(); startCountdown(); });
function togglePause() {
  if (state === 'racing') { state = 'paused'; els.pause.style.display = 'flex'; audio.engine(0, false); }
  else if (state === 'paused') { state = 'racing'; els.pause.style.display = 'none'; }
}

// -------------------------------------------------------------------- items
const ITEMS = {
  boost:  { label: 'SAMBAL BOOST', color: 0xff5a26 },
  shield: { label: 'TEMPURUNG SHIELD', color: 0x2ee6c8 },
  slick:  { label: 'TUMPAHAN OLI', color: 0x9fd8ff },
};
function drawItem(r) {
  // Racers behind get spicier draws; the leader mostly gets defence.
  const pos = standings().indexOf(r) + 1;
  const roll = rng();
  r.item = roll < (pos <= 2 ? 0.28 : 0.48) ? 'boost'
    : roll < 0.74 ? 'shield' : 'slick';
  r.itemDelay = 1.2 + rng() * 3.2;
  spawnParticles(r.pos.clone().setY(r.pos.y + 1.6), 0xffb340, 22, 3.2, 3.4, 0.7);
  if (r.isPlayer) { audio.pickup(); toast(`ITEM: ${ITEMS[r.item].label}`); }
}
function useItem(r) {
  if (!r.item || state !== 'racing' || r.finished) return;
  const kind = r.item; r.item = null;
  if (kind === 'boost') {
    r.boostT = 2.3;
    if (r.isPlayer) { audio.boost(); toast('SAMBAL BOOST!'); }
  } else if (kind === 'shield') {
    r.shieldT = 9;
    spawnParticles(r.pos.clone().setY(r.pos.y + 1.2), 0x2ee6c8, 26, 2.6, 2.2, 0.8);
    if (r.isPlayer) { audio.shieldUp(); toast('TEMPURUNG SHIELD UP'); }
  } else {
    dropSlick(r);
    if (r.isPlayer) { audio.dropSlick(); toast('OLI DROPPED'); }
  }
  if (r.isPlayer) updateHud();
}
function hitSlick(r) {
  if (r.shieldT > 0) {
    r.shieldT = 0;
    spawnParticles(r.pos.clone().setY(r.pos.y + 1.2), 0x2ee6c8, 30, 4, 3, 0.8);
    if (r.isPlayer) toast('SHIELD ATE THE SLICK');
    return;
  }
  r.spinT = 1.15; r.speed *= 0.32; r.drifting = false; r.driftT = 0;
  spawnParticles(r.pos.clone().setY(r.pos.y + 0.8), 0x9fd8ff, 24, 3.6, 3, 0.8);
  if (r.isPlayer) { audio.spin(); shake = 0.55; toast('SPUN ON OLI!'); }
}

// ------------------------------------------------------------- track sense
// Nearest centreline sample in a window around the last known index, plus
// the lateral offset. Progress `s` unwraps index deltas so laps just count.
function senseTrack(r) {
  let best = r.idx, bestD = Infinity;
  for (let k = -70; k <= 70; k++) {
    const i = ((r.idx + k) % SAMPLES + SAMPLES) % SAMPLES;
    const p = samples[i].p;
    const d = (p.x - r.pos.x) ** 2 + (p.z - r.pos.z) ** 2;
    if (d < bestD) { bestD = d; best = i; }
  }
  let delta = best - r.idx;
  if (delta > SAMPLES / 2) delta -= SAMPLES;
  if (delta < -SAMPLES / 2) delta += SAMPLES;
  r.s += delta; r.idx = best;
  const s = samples[best];
  const lat = (r.pos.x - s.p.x) * s.nor.x + (r.pos.z - s.p.z) * s.nor.z;
  return { sample: s, lat };
}

// ------------------------------------------------------------------ driving
const MAX_SPEED = 34, BOOST_SPEED = 47;
function driveKart(r, input, dt) {
  const { sample, lat } = senseTrack(r);
  const boosting = r.boostT > 0;
  if (r.boostT > 0) r.boostT -= dt;
  if (r.shieldT > 0) r.shieldT -= dt;
  if (r.spinT > 0) r.spinT -= dt;

  const offRoad = Math.abs(lat) > TRACK_HALF + 0.4;
  let top = boosting ? BOOST_SPEED : MAX_SPEED;
  if (!r.isPlayer) top = Math.min(top, r.skill + (boosting ? 13 : 0));
  if (offRoad) top = Math.min(top, 15);

  if (r.spinT > 0) {
    r.speed = Math.max(0, r.speed - 26 * dt);
  } else if (input.throttle > 0) {
    const accel = boosting ? 30 : 19;
    r.speed += accel * input.throttle * dt * (1 - Math.max(0, r.speed) / (top * 1.25));
  } else if (input.throttle < 0) {
    r.speed += (r.speed > 1 ? -34 : -13) * dt; // brake, then reverse
    r.speed = Math.max(r.speed, -10);
  } else {
    r.speed -= r.speed * 0.55 * dt; // engine braking / drag
  }
  r.speed = clamp(r.speed, -10, top + (boosting ? 2 : 0));
  if (offRoad && r.speed > 15) r.speed = Math.max(15, r.speed - 20 * dt);

  // Steering: authority grows with speed, drift sharpens it and charges boost.
  const speedFac = clamp(Math.abs(r.speed) / 13, 0, 1);
  const wantDrift = input.drift && Math.abs(input.steer) > 0.25 && r.speed > 17 && r.spinT <= 0;
  if (wantDrift) {
    if (!r.drifting) { r.drifting = true; r.driftT = 0; }
    r.driftT += dt;
    const rear = r.pos.clone().add(new THREE.Vector3(
      Math.sin(r.heading), 0.25, Math.cos(r.heading)).multiplyScalar(-1.5));
    spawnParticles(rear, r.driftT > 0.85 ? 0x2ee6c8 : 0xffb340, 3, 1.6, 1.4, 0.45);
  } else if (r.drifting) {
    r.drifting = false;
    if (r.driftT > 0.5) { // release the drift, cash the boost
      r.boostT = Math.max(r.boostT, r.driftT > 1.1 ? 1.25 : 0.7);
      if (r.isPlayer) { audio.boost(); toast('DRIFT BOOST'); }
    }
    r.driftT = 0;
  }
  const steerRate = (r.drifting ? 2.55 : 1.85) * speedFac * (r.speed < 0 ? -1 : 1);
  if (r.spinT <= 0) r.heading += input.steer * steerRate * dt;
  r.steerVis += (input.steer - r.steerVis) * Math.min(1, dt * 9);

  const fwd = new THREE.Vector3(Math.sin(r.heading), 0, Math.cos(r.heading));
  r.pos.addScaledVector(fwd, r.speed * dt);

  // Barrier walls: clamp lateral position, scrub speed, thud for the player.
  const after = senseTrack(r);
  const wall = TRACK_HALF + 1.55;
  if (Math.abs(after.lat) > wall) {
    const excess = Math.abs(after.lat) - wall;
    r.pos.addScaledVector(after.sample.nor, -Math.sign(after.lat) * excess);
    if (Math.abs(r.speed) > 12) {
      spawnParticles(r.pos.clone().setY(r.pos.y + 0.7), 0xf4efe2, 12, 2.6, 2.4, 0.5);
      if (r.isPlayer) { audio.thud(); shake = Math.max(shake, 0.4); }
    }
    r.speed *= 0.62;
    // Nudge the nose back toward the racing direction so walls never trap.
    r.heading += wrapAngle(after.sample.heading - r.heading) * 0.35;
  }
  r.pos.y += (after.sample.p.y - r.pos.y) * Math.min(1, dt * 7);

  // Boost exhaust flames.
  if (boosting && r.speed > 8) {
    const tail = r.pos.clone().addScaledVector(fwd, -1.9); tail.y += 0.55;
    spawnParticles(tail, rng() > 0.4 ? 0xff5a26 : 0xffb340, 4, 0.7, 0.4, 0.34, 1.5);
  }
  syncMesh(r, dt);
}

function playerInput() {
  const left = keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0;
  const right = keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0;
  let steer = left - right;
  if (steer === 0 && performance.now() - mouseSeenAt < 2600) steer = mouseSteer;
  return {
    steer,
    throttle: (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0)
      - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0),
    drift: keys.has('ShiftLeft') || keys.has('ShiftRight'),
  };
}

// AI: chase a lookahead point on the centreline with a personal lane,
// brake for curvature, rubber-band gently, dodge slicks, spend items.
function aiInput(r, dt) {
  const look = Math.round(9 + Math.abs(r.speed) * 0.62);
  let lane = r.lane + Math.sin(raceTime * 0.32 + r.phase) * 1.7;
  for (const slick of slicks) {
    const d = slick.mesh.position.distanceTo(r.pos);
    if (d < 13 && slick.owner !== r) {
      const s = samples[r.idx];
      const slickLat = (slick.mesh.position.x - s.p.x) * s.nor.x
        + (slick.mesh.position.z - s.p.z) * s.nor.z;
      if (Math.abs(slickLat - lane) < 3.4) lane = slickLat > 0 ? slickLat - 4.6 : slickLat + 4.6;
    }
  }
  const target = sampleAt(r.idx + look);
  const tp = target.p.clone().addScaledVector(target.nor, clamp(lane, -5.4, 5.4));
  const want = Math.atan2(tp.x - r.pos.x, tp.z - r.pos.z);
  const diff = wrapAngle(want - r.heading);
  const ahead = sampleAt(r.idx + 30);
  const curve = Math.abs(wrapAngle(ahead.heading - samples[r.idx].heading));
  let top = r.skill - curve * 15;
  const gapToPlayer = player.s - r.s; // gentle rubber-banding keeps packs honest
  if (gapToPlayer > 55) top += 1.7;
  if (gapToPlayer < -55) top -= 1.3;
  if (r.finished) top = Math.min(top, 17);

  if (r.item && raceTime > 2) {
    r.itemDelay -= dt;
    const someoneBehind = racers.some((o) => o !== r && r.s - o.s > 0 && r.s - o.s < 22);
    if (r.itemDelay <= 0 && (r.item !== 'slick' || someoneBehind)) useItem(r);
  }
  return {
    steer: clamp(diff * 2.1, -1, 1),
    throttle: r.speed < top ? 1 : (r.speed > top + 3.5 ? -0.7 : 0.25),
    drift: Math.abs(diff) > 0.62 && r.speed > 21,
  };
}

// Kart-to-kart separation so the pack jostles instead of ghosting through.
function separateKarts() {
  for (let i = 0; i < racers.length; i++) for (let j = i + 1; j < racers.length; j++) {
    const a = racers[i], b = racers[j];
    const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
    const d2 = dx * dx + dz * dz;
    if (d2 > 5.3 || d2 < 1e-5) continue;
    const d = Math.sqrt(d2), push = (2.3 - d) / 2;
    const nx = dx / d, nz = dz / d;
    a.pos.x -= nx * push; a.pos.z -= nz * push;
    b.pos.x += nx * push; b.pos.z += nz * push;
    const slower = Math.min(a.speed, b.speed);
    a.speed = a.speed * 0.92 + slower * 0.08;
    b.speed = b.speed * 0.92 + slower * 0.08;
  }
}

// ------------------------------------------------------- pickups and hazards
function updatePickups(dt) {
  const t = performance.now() * 0.001;
  for (const crate of crates) {
    if (!crate.active) {
      crate.respawn -= dt;
      if (crate.respawn <= 0) { crate.active = true; crate.mesh.visible = true; }
      continue;
    }
    crate.mesh.rotation.y = t * 1.7 + crate.phase;
    crate.mesh.position.y = crate.baseY + Math.sin(t * 2.4 + crate.phase) * 0.22;
    for (const r of racers) {
      if (r.item || r.finished) continue;
      if (crate.mesh.position.distanceTo(r.pos) < 2.5) {
        crate.active = false; crate.mesh.visible = false; crate.respawn = 6;
        drawItem(r);
        break;
      }
    }
  }
  for (const pad of pads) {
    for (const r of racers) {
      const until = pad.cooldown.get(r) || 0;
      if (raceTime < until) continue;
      const dx = pad.mesh.position.x - r.pos.x, dz = pad.mesh.position.z - r.pos.z;
      if (dx * dx + dz * dz < 7.5) {
        pad.cooldown.set(r, raceTime + 2.5);
        r.boostT = Math.max(r.boostT, 1.35);
        spawnParticles(r.pos.clone().setY(r.pos.y + 0.6), 0x00e676, 18, 3, 2.6, 0.6);
        if (r.isPlayer) { audio.boost(); toast('BOOST PAD'); }
      }
    }
  }
  for (let i = slicks.length - 1; i >= 0; i--) {
    const slick = slicks[i];
    slick.life -= dt;
    if (slick.life <= 0) { scene.remove(slick.mesh); slicks.splice(i, 1); continue; }
    if (raceTime - slick.born < 0.9) continue; // grace for the dropper
    for (const r of racers) {
      if (r.spinT > 0) continue;
      const dx = slick.mesh.position.x - r.pos.x, dz = slick.mesh.position.z - r.pos.z;
      if (dx * dx + dz * dz < 3.4) {
        hitSlick(r);
        scene.remove(slick.mesh); slicks.splice(i, 1);
        break;
      }
    }
  }
}

// ------------------------------------------------------------ race progress
function standings() {
  return [...racers].sort((a, b) =>
    (a.finished && b.finished) ? a.finishTime - b.finishTime
    : a.finished ? -1 : b.finished ? 1 : b.s - a.s);
}
function checkProgress(r) {
  const lapNow = clamp(Math.floor(Math.max(0, r.s) / SAMPLES) + 1, 1, LAPS);
  if (lapNow > r.lap) {
    r.lap = lapNow;
    if (r.isPlayer) {
      const lapTime = raceTime - lapStart;
      if (lapTime > 8) bestLap = Math.min(bestLap, lapTime);
      lapStart = raceTime;
      audio.lap();
      banner(lapNow === LAPS ? 'FINAL LAP' : `LAP ${lapNow}`, '');
      setTimeout(() => { if (state === 'racing') banner(''); }, 1500);
    }
  }
  if (!r.finished && r.s >= LAPS * SAMPLES) {
    r.finished = true; r.finishTime = raceTime;
    if (r.isPlayer) finishRace();
  }
}
function finishRace() {
  state = 'finished'; finishShownAt = raceTime;
  const pos = standings().indexOf(player) + 1;
  banner('FINISH!', `${ordinal(pos).toUpperCase()} PLACE · ${fmtTime(raceTime)}`);
  audio.fanfare(); audio.engine(0, false);
  const cols = [0xffb340, 0x00e676, 0xff5a26, 0x2ee6c8, 0xf4efe2];
  for (let i = 0; i < 5; i++) {
    spawnParticles(player.pos.clone().setY(player.pos.y + 3 + i),
      cols[i], 46, 6.5, 6.5, 1.9, -7.5);
  }
  setTimeout(showResults, 2600);
}
function showResults() {
  if (state !== 'finished' && state !== 'shot') return;
  const order = standings();
  const pos = order.indexOf(player) + 1;
  els.resultsTitle.textContent = pos === 1 ? 'YOU WIN THE GP' : `${ordinal(pos).toUpperCase()} PLACE`;
  els.resultsBody.innerHTML = order.map((r, i) => {
    const when = r.finished ? fmtTime(r.finishTime)
      : `+${Math.max(0, Math.round((order[0].s - r.s) * 1.17))}m`;
    return `<tr class="${r.isPlayer ? 'me' : ''}"><td>${i + 1}</td><td>${r.name}</td><td>${when}</td></tr>`;
  }).join('');
  els.results.style.display = 'flex';
  banner('');
}

// ---------------------------------------------------------------------- HUD
const mapBounds = (() => {
  let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
  for (const s of samples) {
    minX = Math.min(minX, s.p.x); maxX = Math.max(maxX, s.p.x);
    minZ = Math.min(minZ, s.p.z); maxZ = Math.max(maxZ, s.p.z);
  }
  return { minX, maxX, minZ, maxZ };
})();
function drawMinimap() {
  const ctx = els.minimap, W = 168, H = 168, pad = 14;
  const sx = (W - pad * 2) / (mapBounds.maxX - mapBounds.minX);
  const sz = (H - pad * 2) / (mapBounds.maxZ - mapBounds.minZ);
  const px = (x) => pad + (x - mapBounds.minX) * sx;
  const pz = (z) => pad + (z - mapBounds.minZ) * sz;
  ctx.clearRect(0, 0, W, H);
  ctx.beginPath();
  samples.forEach((s, i) => i ? ctx.lineTo(px(s.p.x), pz(s.p.z)) : ctx.moveTo(px(s.p.x), pz(s.p.z)));
  ctx.closePath();
  ctx.strokeStyle = 'rgba(244,239,226,.85)'; ctx.lineWidth = 5; ctx.lineJoin = 'round'; ctx.stroke();
  ctx.strokeStyle = '#0a0e0c'; ctx.lineWidth = 1.4; ctx.stroke();
  const s0 = samples[0];
  ctx.fillStyle = '#ffb340';
  ctx.fillRect(px(s0.p.x) - 3, pz(s0.p.z) - 3, 6, 6);
  for (const r of racers) {
    ctx.beginPath();
    ctx.arc(px(r.pos.x), pz(r.pos.z), r.isPlayer ? 5 : 3.6, 0, 7);
    ctx.fillStyle = '#' + new THREE.Color(r.body).getHexString();
    ctx.fill();
    if (r.isPlayer) { ctx.strokeStyle = '#f4efe2'; ctx.lineWidth = 2; ctx.stroke(); }
  }
}
function updateHud(force = false) {
  const order = standings();
  const pos = order.indexOf(player) + 1;
  els.lap.textContent = player.lap;
  els.pos.textContent = pos;
  els.time.textContent = fmtTime(raceTime);
  els.best.textContent = bestLap === Infinity ? 'BEST —' : `BEST ${fmtTime(bestLap)}`;
  if (state === 'countdown' || state === 'menu') els.gap.textContent = 'ON THE GRID';
  else if (pos === 1) els.gap.textContent = 'LEADING THE GP';
  else {
    const ahead = order[pos - 2];
    els.gap.textContent = `${Math.max(1, Math.round((ahead.s - player.s) * 1.17))}m BEHIND ${ahead.name}`;
  }
  const kmh = Math.round(Math.abs(player.speed) * 3.6);
  els.speed.textContent = kmh;
  els.speedBar.style.width = `${clamp(kmh / 170 * 100, 0, 100)}%`;
  els.speedBar.style.background = player.boostT > 0 ? 'var(--lava)' : 'var(--signal)';
  els.item.textContent = player.item ? ITEMS[player.item].label : '— empty —';
  els.itemSlot.classList.toggle('full', Boolean(player.item));
  drawMinimap();
}

// ------------------------------------------------------------------- camera
const camPos = new THREE.Vector3(0, 26, -150);
const camTarget = new THREE.Vector3();
let menuAngle = 0;
function updateCamera(dt) {
  if (state === 'shot') return; // staged shots pin their own camera
  if (state === 'menu') {
    menuAngle += dt * 0.07;
    const s = sampleAt(-26);
    camPos.set(s.p.x + Math.sin(menuAngle) * 46, 17 + Math.sin(menuAngle * 2.3) * 4,
      s.p.z + Math.cos(menuAngle) * 46);
    camera.position.lerp(camPos, Math.min(1, dt * 2));
    camTarget.copy(sampleAt(6).p).setY(4);
    camera.lookAt(camTarget);
    return;
  }
  const fwd = new THREE.Vector3(Math.sin(player.heading), 0, Math.cos(player.heading));
  const back = state === 'countdown' ? 13.5 : 11.2;
  const desired = player.pos.clone().addScaledVector(fwd, -back);
  desired.y = player.pos.y + (state === 'countdown' ? 6.4 : 5.1);
  camera.position.lerp(desired, 1 - Math.exp(-dt * (state === 'countdown' ? 2.2 : 4.6)));
  if (shake > 0) {
    shake = Math.max(0, shake - dt * 1.6);
    camera.position.x += (rng() - 0.5) * shake;
    camera.position.y += (rng() - 0.5) * shake * 0.7;
  }
  camTarget.copy(player.pos).addScaledVector(fwd, 9.5); camTarget.y += 1.5;
  camera.lookAt(camTarget);
  const targetFov = 62 + (player.boostT > 0 ? 9 : 0) + clamp(player.speed / MAX_SPEED, 0, 1) * 4;
  if (Math.abs(camera.fov - targetFov) > 0.05) {
    camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 5);
    camera.updateProjectionMatrix();
  }
}

// ------------------------------------------------------- staged screenshots
// ?shot=grid|race|item|finish poses the real game state deterministically:
// real karts, real HUD, real track — just frozen at a photogenic instant.
function stageShot(kind) {
  resetRace();
  state = 'shot';
  els.menu.style.display = 'none';
  const fwdOf = (r) => new THREE.Vector3(Math.sin(r.heading), 0, Math.cos(r.heading));

  if (kind === 'grid') {
    banner('3', 'KAWAH CIRCUIT · 3 LAPS · 8 KARTS');
    setLamps(3);
    const s = sampleAt(-58);
    camera.position.set(s.p.x + s.nor.x * -6.5, s.p.y + 9, s.p.z + s.nor.z * -6.5);
    const t = sampleAt(4).p; camera.lookAt(t.x, t.y + 2.2, t.z);
  } else if (kind === 'race') {
    const base = SAMPLES + Math.round(SAMPLES * 0.30); // lap 2, east hairpin
    const slots = [[1, 15, -2.6], [3, 7, 3.1], [0, 0, -0.6], [2, -9, 2.8],
      [5, -17, -3.2], [4, -34, 1.4], [6, -27, 0.8], [7, -38, -2.2]];
    for (const [i, ds, lane] of slots) {
      const r = racers[i];
      placeOnTrack(r, base + ds, lane);
      r.speed = 29; r.lap = 2; r.steerVis = 0.55; r.drifting = i === 0; r.driftT = 0.9;
      syncMesh(r, 0.4);
    }
    raceTime = 84.6; lapStart = 43.2; bestLap = 41.4;
    player.item = 'shield';
    const rear = player.pos.clone().addScaledVector(fwdOf(player), -1.6); rear.y += 0.3;
    spawnParticles(rear, 0xffb340, 42, 2.2, 1.8, 0.8);
    spawnParticles(rear, 0x2ee6c8, 18, 1.6, 1.4, 0.9);
    const cam = player.pos.clone().addScaledVector(fwdOf(player), -12.5);
    const side = new THREE.Vector3(fwdOf(player).z, 0, -fwdOf(player).x);
    cam.addScaledVector(side, 3.4); cam.y = player.pos.y + 5.4;
    camera.position.copy(cam);
    const t = player.pos.clone().addScaledVector(fwdOf(player), 13); t.y += 1.2;
    camera.lookAt(t);
    banner('', '');
  } else if (kind === 'item') {
    const base = Math.round(SAMPLES * 0.40) - 17; // rolling into the crate row
    placeOnTrack(player, base, -0.8);
    player.speed = 26; player.lap = 2; player.item = 'boost'; player.shieldT = 6;
    player.steerVis = -0.4; player.drifting = true; player.driftT = 0.7;
    syncMesh(player, 0.4);
    const others = [[1, 26, 2.6], [3, 12, -3.4], [2, -11, 3.0], [5, -20, -2.4],
      [4, 40, -1.2], [6, -31, 1.6], [7, -44, -3.0]];
    for (const [i, ds, lane] of others) {
      placeOnTrack(racers[i], base + ds, lane);
      racers[i].speed = 27; racers[i].lap = 2; syncMesh(racers[i], 0.4);
    }
    // A dropped slick waits just past the crates, shield bubble up.
    const slickOwner = racers[3];
    const ss = sampleAt(base + 24);
    const mesh = new THREE.Mesh(slickGeo, slickMat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(ss.p.x + ss.nor.x * 3.6, ss.p.y + 0.08, ss.p.z + ss.nor.z * 3.6);
    scene.add(mesh);
    slicks.push({ mesh, owner: slickOwner, life: 26, born: -9 });
    raceTime = 96.3; lapStart = 55.0; bestLap = 41.4;
    const rear = player.pos.clone().addScaledVector(fwdOf(player), -1.6); rear.y += 0.3;
    spawnParticles(rear, 0xffb340, 36, 2.0, 1.7, 0.8);
    spawnParticles(player.pos.clone().setY(player.pos.y + 1.6), 0x2ee6c8, 20, 2.4, 2.0, 0.9);
    const cam = player.pos.clone().addScaledVector(fwdOf(player), -11);
    cam.y = player.pos.y + 4.6;
    camera.position.copy(cam);
    const t = player.pos.clone().addScaledVector(fwdOf(player), 15); t.y += 1.0;
    camera.lookAt(t);
    toast('ITEM: SAMBAL BOOST');
    banner('', '');
  } else if (kind === 'finish') {
    placeOnTrack(player, LAPS * SAMPLES + 9, -1.2);
    player.speed = 31; player.lap = LAPS; player.finished = true;
    raceTime = 126.4; player.finishTime = raceTime; bestLap = 40.9;
    syncMesh(player, 0.4);
    const others = [[1, -19, 2.8], [3, -31, -3.0], [2, -44, 1.2], [5, -58, -2.0],
      [4, -72, 3.2], [6, -88, -1.4], [7, -104, 2.2]];
    for (const [i, ds, lane] of others) {
      placeOnTrack(racers[i], LAPS * SAMPLES + ds, lane);
      racers[i].speed = 28; racers[i].lap = LAPS; syncMesh(racers[i], 0.4);
    }
    setLamps(5, true);
    banner('FINISH!', '1ST PLACE · LAP 3/3 · 2:06.4');
    const cols = [0xffb340, 0x00e676, 0xff5a26, 0x2ee6c8, 0xf4efe2];
    cols.forEach((c, i) => spawnParticles(
      player.pos.clone().setY(player.pos.y + 3.4 + i * 0.9), c, 52, 6.8, 5.4, 2.2, -6.5));
    const s = sampleAt(24);
    camera.position.set(s.p.x + s.nor.x * 19.5, s.p.y + 9.5, s.p.z + s.nor.z * 19.5);
    const look = sampleAt(-5).p;
    camera.lookAt(look.x, look.y + 1.4, look.z);
  }
  updateHud(true);
  // A few warm-up particle steps so sparks/confetti hang in the air.
  for (let i = 0; i < 14; i++) updateParticles(1 / 30);
}

// ---------------------------------------------------------------- main loop
const clock = new THREE.Clock();
let hudTick = 0;
function frame() {
  requestAnimationFrame(frame);
  const rawDt = clock.getDelta();
  const dt = Math.min(rawDt, 0.1); // physics substeps below keep this stable
  const t = performance.now() * 0.001;

  if (state === 'countdown') {
    countdownT -= Math.min(rawDt, 0.25); // countdown runs on wall time
    const count = Math.ceil(countdownT - 0.9);
    if (count !== lastCount && count >= 1 && count <= 3) {
      lastCount = count;
      banner(String(count), 'KAWAH CIRCUIT · 3 LAPS');
      setLamps(4 - count);
      audio.countBeep(false);
    }
    if (countdownT <= 0.9 && lastCount !== 0) {
      lastCount = 0; state = 'racing'; raceTime = 0; lapStart = 0;
      banner('GO!', ''); setLamps(5, true); audio.countBeep(true);
      setTimeout(() => { if (state === 'racing') banner(''); setLamps(0); }, 1100);
    }
    // Drivers rev on the grid: tiny shake, wheels still.
    for (const r of racers) {
      r.mesh.position.y = r.pos.y + Math.abs(Math.sin(t * 31 + r.phase)) * 0.03;
    }
  }

  if (state === 'racing' || state === 'finished') {
    raceTime += dt;
    const steps = dt > 0.04 ? 2 : 1, sub = dt / steps;
    for (let i = 0; i < steps; i++) {
      driveKart(player, state === 'finished'
        ? { steer: 0, throttle: player.speed > 6 ? 0 : 0.4, drift: false }
        : playerInput(), sub);
      for (const r of racers) if (!r.isPlayer) driveKart(r, aiInput(r, sub), sub);
      separateKarts();
    }
    updatePickups(dt);
    for (const r of racers) checkProgress(r);
    audio.engine(clamp(Math.abs(player.speed) / BOOST_SPEED, 0, 1), player.boostT > 0);
  }

  if (state === 'shot') {
    for (const crate of crates) {
      if (crate.active) {
        crate.mesh.rotation.y = t * 1.7 + crate.phase;
        crate.mesh.position.y = crate.baseY + Math.sin(t * 2.4 + crate.phase) * 0.22;
      }
    }
    if (player.shieldT > 0) syncMesh(player, 0);
  }

  updateParticles(dt);
  if (state !== 'shot' && performance.now() > toastUntil) els.toast.style.opacity = 0;
  updateCamera(dt);
  hudTick += dt;
  if (hudTick > 0.08 && state !== 'menu') { hudTick = 0; updateHud(); }
  renderer.render(scene, camera);
  if (!window.__kartReady) window.__kartReady = true;
}

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// Boot: menu orbit, or a staged screenshot pose when ?shot= is present.
resetRace();
if (SHOT) stageShot(SHOT);
else { banner('', ''); updateHud(true); }
frame();

// Test hooks: lets an automated driver verify the race without pixel-guessing.
window.__kart = {
  state: () => ({
    state, raceTime, lap: player.lap, position: standings().indexOf(player) + 1,
    speed: player.speed, s: player.s, item: player.item,
    finished: player.finished, racers: racers.length,
    aiBestS: Math.max(...racers.filter((r) => !r.isPlayer).map((r) => r.s)),
  }),
  start: () => { audio.start(); startCountdown(); },
  giveItem: (kind = 'boost') => { player.item = kind; updateHud(); },
  useItem: () => useItem(player),
  skipToFinish: () => { placeOnTrack(player, LAPS * SAMPLES - 14, 0); player.speed = 30; },
};
