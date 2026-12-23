// Kawah Kart world building: the circuit ribbon, kerbs, barriers, the volcano,
// night-market stalls, lantern strings, item crates, boost pads and kart models.
// Everything is procedural geometry + canvas textures. No external assets.
import * as THREE from 'three';

export const TRACK_HALF = 7.5;      // asphalt half-width, world units
export const SAMPLES = 480;         // centreline samples around the loop

// A hand-shaped loop: fast north straight, lantern hairpin east, market esses
// south, volcano sweeper west. Points are (x, z); y is added as gentle camber.
const CONTROL = [
  [0, -98], [42, -92], [74, -66], [88, -26], [72, 10], [84, 46],
  [58, 80], [16, 94], [-30, 86], [-66, 62], [-56, 24], [-86, -6],
  [-80, -50], [-44, -84],
];

export function buildCentreline() {
  const pts = CONTROL.map(([x, z], i) =>
    new THREE.Vector3(x, Math.sin(i * 1.7) * 1.1, z));
  const curve = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.55);
  const samples = [];
  for (let i = 0; i < SAMPLES; i++) {
    const t = i / SAMPLES;
    const p = curve.getPointAt(t);
    const tan = curve.getTangentAt(t); tan.y = 0; tan.normalize();
    const nor = new THREE.Vector3(-tan.z, 0, tan.x); // left-hand normal
    samples.push({ p, tan, nor, heading: Math.atan2(tan.x, tan.z) });
  }
  return { curve, samples };
}

// Canvas texture helper: draw once, reuse everywhere.
function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { tex.wrapS = tex.wrapT = THREE.RepeatWrapping; }
  tex.anisotropy = 4;
  return tex;
}

// Ribbon of quads between two lateral offsets along the centreline.
function ribbon(samples, inner, outer, y, material, uvScale = 1) {
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= SAMPLES; i++) {
    const s = samples[i % SAMPLES];
    for (const lat of [inner, outer]) {
      pos.push(s.p.x + s.nor.x * lat, s.p.y + y, s.p.z + s.nor.z * lat);
      uv.push((lat - inner) / (outer - inner), i * 0.55 * uvScale);
    }
    if (i < SAMPLES) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, material);
  mesh.receiveShadow = true;
  return mesh;
}

export function buildTrack(scene, samples) {
  // Asphalt: near-black with worn centre sheen and painted edge lines.
  const asphaltTex = canvasTex(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#31363a'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) {
      ctx.fillStyle = `rgba(${140 + Math.random() * 80},${145 + Math.random() * 80},${140 + Math.random() * 70},${Math.random() * 0.16})`;
      ctx.fillRect(Math.random() * w, Math.random() * h, 2, 2);
    }
    ctx.fillStyle = 'rgba(244,239,226,.92)';
    ctx.fillRect(4, 0, 5, h); ctx.fillRect(w - 9, 0, 5, h);
    ctx.fillStyle = 'rgba(244,239,226,.30)';
    ctx.fillRect(w / 2 - 3, 12, 6, 74); // dashed centre line
  }, true);
  scene.add(ribbon(samples, -TRACK_HALF, TRACK_HALF, 0.02,
    new THREE.MeshStandardMaterial({ map: asphaltTex, roughness: 0.94 }), 1 / (TRACK_HALF * 2)));

  // Kerbs: cream / lava-red blocks, the classic rumble strip read at speed.
  const kerbTex = canvasTex(64, 128, (ctx, w, h) => {
    ctx.fillStyle = '#f4efe2'; ctx.fillRect(0, 0, w, h / 2);
    ctx.fillStyle = '#d63a1e'; ctx.fillRect(0, h / 2, w, h / 2);
  }, true);
  const kerbMat = new THREE.MeshStandardMaterial({ map: kerbTex, roughness: 0.85 });
  scene.add(ribbon(samples, TRACK_HALF, TRACK_HALF + 1.15, 0.05, kerbMat, 0.5));
  scene.add(ribbon(samples, -TRACK_HALF - 1.15, -TRACK_HALF, 0.05, kerbMat, 0.5));

  // Run-off apron of dark volcanic gravel either side.
  const gravel = new THREE.MeshStandardMaterial({ color: 0x232a24, roughness: 1 });
  scene.add(ribbon(samples, TRACK_HALF + 1.15, TRACK_HALF + 5.5, -0.04, gravel));
  scene.add(ribbon(samples, -TRACK_HALF - 5.5, -TRACK_HALF - 1.15, -0.04, gravel));

  // Start/finish chequer band across the full width at sample 0.
  const cheqTex = canvasTex(256, 64, (ctx, w, h) => {
    const s = 32;
    for (let y = 0; y < h / s; y++) for (let x = 0; x < w / s; x++) {
      ctx.fillStyle = (x + y) % 2 ? '#0a0e0c' : '#f4efe2';
      ctx.fillRect(x * s, y * s, s, s);
    }
  });
  const s0 = samples[0];
  const line = new THREE.Mesh(new THREE.PlaneGeometry(TRACK_HALF * 2, 3.4),
    new THREE.MeshStandardMaterial({ map: cheqTex, roughness: 0.8 }));
  line.rotation.x = -Math.PI / 2; line.rotation.z = -s0.heading;
  line.position.set(s0.p.x, s0.p.y + 0.07, s0.p.z);
  scene.add(line);

  // Grid slots painted behind the line, two columns, staggered.
  const slotMat = new THREE.MeshBasicMaterial({ color: 0xf4efe2, transparent: true, opacity: 0.55 });
  for (let slot = 0; slot < 8; slot++) {
    const back = Math.round(10 + Math.floor(slot / 2) * 9 + (slot % 2) * 2.5);
    const s = samples[(SAMPLES - back) % SAMPLES];
    const lat = slot % 2 ? 3.4 : -3.4;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 4.6), slotMat);
    m.rotation.x = -Math.PI / 2; m.rotation.z = -s.heading;
    m.position.set(s.p.x + s.nor.x * lat, s.p.y + 0.06, s.p.z + s.nor.z * lat);
    scene.add(m);
  }

  // Tyre-wall barriers: instanced blocks hugging both edges, alternating paint.
  const blockGeo = new THREE.BoxGeometry(2.4, 1.05, 1.1);
  const blockMat = new THREE.MeshStandardMaterial({ roughness: 0.9 });
  const step = 4, count = Math.floor(SAMPLES / step) * 2;
  const walls = new THREE.InstancedMesh(blockGeo, blockMat, count);
  const dummy = new THREE.Object3D(), col = new THREE.Color();
  let n = 0;
  for (let i = 0; i < SAMPLES; i += step) {
    const s = samples[i];
    for (const side of [1, -1]) {
      const lat = side * (TRACK_HALF + 2.1);
      dummy.position.set(s.p.x + s.nor.x * lat, s.p.y + 0.52, s.p.z + s.nor.z * lat);
      dummy.rotation.set(0, s.heading, 0);
      dummy.updateMatrix();
      walls.setMatrixAt(n, dummy.matrix);
      col.set((i / step) % 2 ? 0xe8e0cc : 0xc23a20).multiplyScalar(0.92);
      walls.setColorAt(n, col); n++;
    }
  }
  walls.castShadow = walls.receiveShadow = true;
  scene.add(walls);

  buildGantry(scene, samples[0]);
}

function buildGantry(scene, s) {
  const g = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: 0x2b332f, roughness: 0.6, metalness: 0.5 });
  for (const side of [1, -1]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.4, 9.5, 10), steel);
    post.position.set(side * (TRACK_HALF + 2.6), 4.75, 0); post.castShadow = true; g.add(post);
  }
  const bannerTex = canvasTex(1024, 128, (ctx, w, h) => {
    ctx.fillStyle = '#0a0e0c'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#00e676'; ctx.fillRect(0, h - 12, w, 12);
    ctx.font = '700 54px ui-monospace, Menlo, monospace';
    ctx.textAlign = 'center'; ctx.fillStyle = '#f4efe2';
    ctx.fillText('KAWAH KART · PASAR MALAM GP', w / 2, 84);
  });
  const bannerFace = new THREE.MeshStandardMaterial({
    map: bannerTex, emissive: 0xffffff, emissiveMap: bannerTex, emissiveIntensity: 0.55 });
  const banner = new THREE.Mesh(new THREE.BoxGeometry((TRACK_HALF + 2.6) * 2, 2.1, 0.35),
    [steel, steel, steel, steel, bannerFace, bannerFace]);
  banner.position.y = 8.6; g.add(banner);
  // Start lights: five lamps the countdown drives (exposed for main.js).
  g.userData.lamps = [];
  for (let i = 0; i < 5; i++) {
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.34, 14, 12),
      new THREE.MeshStandardMaterial({ color: 0x30150e, emissive: 0x000000 }));
    lamp.position.set((i - 2) * 1.5, 7.15, 0.35);
    g.add(lamp); g.userData.lamps.push(lamp);
  }
  g.position.copy(s.p); g.rotation.y = s.heading;
  scene.add(g);
  scene.userData.gantry = g;
}

export function buildScenery(scene, samples, rng) {
  // Ground: one big dark disc; the island falls away to ink at the edges.
  const ground = new THREE.Mesh(new THREE.CircleGeometry(340, 48),
    new THREE.MeshStandardMaterial({ color: 0x1c241e, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.35;
  ground.receiveShadow = true; scene.add(ground);

  // The volcano at the island's heart, lava throat glowing, smoke cone above.
  const volcano = new THREE.Group();
  const rock = new THREE.Mesh(new THREE.ConeGeometry(46, 52, 9, 3),
    new THREE.MeshStandardMaterial({ color: 0x453c36, roughness: 1, flatShading: true }));
  rock.position.y = 25; rock.castShadow = true; volcano.add(rock);
  const lava = new THREE.Mesh(new THREE.CircleGeometry(11, 24),
    new THREE.MeshStandardMaterial({ color: 0xff5a26, emissive: 0xff4400, emissiveIntensity: 2.4 }));
  lava.rotation.x = -Math.PI / 2; lava.position.y = 50.4; volcano.add(lava);
  const lavaLight = new THREE.PointLight(0xff6a30, 2600, 240, 1.9);
  lavaLight.position.y = 58; volcano.add(lavaLight);
  for (let i = 0; i < 7; i++) { // lava runnels down the flanks
    const a = rng() * Math.PI * 2;
    const run = new THREE.Mesh(new THREE.BoxGeometry(1.6, 34, 0.5),
      new THREE.MeshStandardMaterial({ color: 0xff7a30, emissive: 0xff4400, emissiveIntensity: 1.5 }));
    run.position.set(Math.cos(a) * 24, 30, Math.sin(a) * 24);
    run.rotation.set(Math.sin(a) * 0.72, -a, Math.cos(a) * 0.72);
    volcano.add(run);
  }
  volcano.position.set(-6, 0, 2);
  scene.add(volcano);

  // Outer ridge hills so the horizon is never empty.
  const hillMat = new THREE.MeshStandardMaterial({ color: 0x223128, roughness: 1, flatShading: true });
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + rng() * 0.2;
    const r = 215 + rng() * 70;
    const hill = new THREE.Mesh(new THREE.ConeGeometry(38 + rng() * 42, 26 + rng() * 34, 7), hillMat);
    hill.position.set(Math.cos(a) * r, 8, Math.sin(a) * r);
    hill.rotation.y = rng() * 3; hill.scale.set(1, 0.72, 0.8 + rng() * 0.5);
    scene.add(hill);
  }

  // Stars + a low cream moon.
  const starPos = [];
  for (let i = 0; i < 900; i++) {
    const a = rng() * Math.PI * 2, e = 0.12 + rng() * 1.2, r = 420;
    starPos.push(Math.cos(a) * Math.cos(e) * r, Math.sin(e) * r, Math.sin(a) * Math.cos(e) * r);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPos, 3));
  scene.add(new THREE.Points(starGeo,
    new THREE.PointsMaterial({ color: 0xf4efe2, size: 1.6, sizeAttenuation: false, fog: false })));
  const moon = new THREE.Mesh(new THREE.CircleGeometry(17, 32),
    new THREE.MeshBasicMaterial({ color: 0xf7ecd2, fog: false }));
  moon.position.set(-260, 190, -300); moon.lookAt(0, 0, 0); scene.add(moon);

  // Lantern poles both sides of the track, warm paper globes (instanced).
  const poleGeo = new THREE.CylinderGeometry(0.09, 0.12, 5.6, 6);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x3a2c20, roughness: 0.9 });
  const globeGeo = new THREE.SphereGeometry(0.52, 12, 10);
  const globeMat = new THREE.MeshStandardMaterial({
    color: 0xffc46b, emissive: 0xff9a2e, emissiveIntensity: 2.2, roughness: 0.4 });
  const spots = [];
  for (let i = 0; i < SAMPLES; i += 16) {
    const s = samples[i];
    for (const side of [1, -1]) spots.push({ s, lat: side * (TRACK_HALF + 3.6) });
  }
  const poles = new THREE.InstancedMesh(poleGeo, poleMat, spots.length);
  const globes = new THREE.InstancedMesh(globeGeo, globeMat, spots.length);
  const dummy = new THREE.Object3D(), col = new THREE.Color();
  const tints = [0xffb340, 0xff7a4d, 0xffe29a, 0x7dffce];
  spots.forEach(({ s, lat }, i) => {
    const x = s.p.x + s.nor.x * lat, z = s.p.z + s.nor.z * lat;
    dummy.position.set(x, s.p.y + 2.8, z); dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix(); poles.setMatrixAt(i, dummy.matrix);
    dummy.position.y = s.p.y + 5.75; dummy.updateMatrix();
    globes.setMatrixAt(i, dummy.matrix);
    col.set(tints[i % tints.length]); globes.setColorAt(i, col);
  });
  scene.add(poles, globes);

  // Pasar malam stalls outside the barriers: striped awnings, crates, glow.
  const awningCols = [0xc23a20, 0x0f7a5c, 0xd98a1f, 0x274b73, 0x8c2f56];
  const awningTexCache = new Map();
  for (let i = 0; i < 26; i++) {
    const idx = Math.floor(rng() * SAMPLES);
    const s = samples[idx];
    const side = rng() > 0.5 ? 1 : -1;
    const lat = side * (TRACK_HALF + 9 + rng() * 7);
    const stall = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(4.6, 2.2, 3),
      new THREE.MeshStandardMaterial({ color: 0x4a3826, roughness: 0.95 }));
    body.position.y = 1.1; body.castShadow = true; stall.add(body);
    const awnCol = awningCols[i % awningCols.length];
    if (!awningTexCache.has(awnCol)) {
      awningTexCache.set(awnCol, canvasTex(128, 64, (ctx, w, h) => {
        ctx.fillStyle = '#f4efe2'; ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#' + new THREE.Color(awnCol).getHexString();
        for (let x = 0; x < w; x += 32) ctx.fillRect(x, 0, 16, h);
      }, true));
    }
    const awnTex = awningTexCache.get(awnCol);
    const awn = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.16, 3.9),
      new THREE.MeshStandardMaterial({ map: awnTex, roughness: 0.9 }));
    awn.position.y = 3.05; awn.rotation.x = 0.16; awn.castShadow = true; stall.add(awn);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 1.5),
      new THREE.MeshStandardMaterial({ color: 0xffc46b, emissive: 0xff9a2e, emissiveIntensity: 1.1 }));
    glow.position.set(0, 1.7, side > 0 ? -1.53 : 1.53);
    if (side > 0) glow.rotation.y = Math.PI;
    stall.add(glow);
    stall.position.set(s.p.x + s.nor.x * lat, s.p.y, s.p.z + s.nor.z * lat);
    stall.rotation.y = s.heading + (side > 0 ? Math.PI : 0);
    scene.add(stall);
  }

  // Palm-ish silhouettes scattered infield and outfield, instanced so the
  // whole grove costs two draw calls (trunks + fronds).
  const palmSpots = [];
  for (let i = 0; i < 44; i++) {
    const idx = Math.floor(rng() * SAMPLES);
    const s = samples[idx];
    const side = rng() > 0.45 ? 1 : -1;
    const lat = side * (TRACK_HALF + 7 + rng() * 26);
    const x = s.p.x + s.nor.x * lat, z = s.p.z + s.nor.z * lat;
    if (Math.hypot(x + 6, z - 2) < 52) continue; // keep the volcano clear
    palmSpots.push({ x, y: s.p.y, z, lean: (rng() - 0.5) * 0.24, spin: rng() * 6.28 });
  }
  const trunks = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.16, 0.3, 6.4, 6),
    new THREE.MeshStandardMaterial({ color: 0x4a3a28, roughness: 1 }), palmSpots.length);
  const fronds = new THREE.InstancedMesh(
    new THREE.ConeGeometry(0.5, 4.4, 4),
    new THREE.MeshStandardMaterial({ color: 0x1a6b3a, roughness: 1, flatShading: true }),
    palmSpots.length * 6);
  const palmDummy = new THREE.Object3D();
  palmSpots.forEach((spot, i) => {
    palmDummy.position.set(spot.x, spot.y + 3.2, spot.z);
    palmDummy.rotation.set(0, spot.spin, spot.lean);
    palmDummy.updateMatrix();
    trunks.setMatrixAt(i, palmDummy.matrix);
    for (let f = 0; f < 6; f++) {
      const a = (f / 6) * Math.PI * 2 + spot.spin;
      palmDummy.position.set(spot.x + Math.cos(a) * 1.7, spot.y + 6.7, spot.z + Math.sin(a) * 1.7);
      palmDummy.rotation.set(Math.sin(a) * 1.15, 0, -Math.cos(a) * 1.15);
      palmDummy.updateMatrix();
      fronds.setMatrixAt(i * 6 + f, palmDummy.matrix);
    }
  });
  scene.add(trunks, fronds);
}

// Item crates: glowing amber cubes with a painted "?" on every face.
export function makeItemCrate() {
  const tex = canvasTex(128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#ffb340'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#0a0e0c'; ctx.lineWidth = 10; ctx.strokeRect(7, 7, w - 14, h - 14);
    ctx.font = '700 84px ui-monospace, Menlo, monospace';
    ctx.textAlign = 'center'; ctx.fillStyle = '#0a0e0c';
    ctx.fillText('?', w / 2, 96);
  });
  const crate = new THREE.Mesh(new THREE.BoxGeometry(1.7, 1.7, 1.7),
    new THREE.MeshStandardMaterial({ map: tex, emissive: 0xff9a2e, emissiveMap: tex, emissiveIntensity: 0.85, roughness: 0.35 }));
  crate.castShadow = true;
  return crate;
}

// Boost pad: chevrons pointing up-track on a signal-green plate.
export function makeBoostPad() {
  const tex = canvasTex(128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#06281a'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#00e676';
    for (let i = 0; i < 3; i++) {
      const y = 18 + i * 38;
      ctx.beginPath();
      ctx.moveTo(14, y + 26); ctx.lineTo(w / 2, y); ctx.lineTo(w - 14, y + 26);
      ctx.lineTo(w - 14, y + 40); ctx.lineTo(w / 2, y + 14); ctx.lineTo(14, y + 40);
      ctx.closePath(); ctx.fill();
    }
  });
  const pad = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 5.2),
    new THREE.MeshStandardMaterial({ map: tex, emissive: 0x00e676, emissiveMap: tex, emissiveIntensity: 0.75, roughness: 0.5 }));
  pad.rotation.x = -Math.PI / 2;
  return pad;
}

// One kart + driver. Colours come from the racer roster in main.js.
export function makeKart({ body, accent, helmet }) {
  const kart = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color: body, roughness: 0.32, metalness: 0.25 });
  const trim = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.45 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x14161a, roughness: 0.85 });

  const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.42, 2.9), paint);
  chassis.position.y = 0.46; chassis.castShadow = true; kart.add(chassis);
  const nose = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.34, 1.0), trim);
  nose.position.set(0, 0.4, 1.78); nose.rotation.x = 0.18; nose.castShadow = true; kart.add(nose);
  const pods = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.5, 1.15), paint);
  pods.position.set(0, 0.5, -0.25); pods.castShadow = true; kart.add(pods);
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.95, 0.28), dark);
  seat.position.set(0, 0.95, -0.95); seat.rotation.x = -0.16; kart.add(seat);
  const wing = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.1, 0.55), trim);
  wing.position.set(0, 1.22, -1.55); wing.rotation.x = 0.22; wing.castShadow = true; kart.add(wing);
  for (const sx of [-0.6, 0.6]) {
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.62, 0.12), dark);
    strut.position.set(sx, 0.9, -1.5); kart.add(strut);
    const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.55, 10),
      new THREE.MeshStandardMaterial({ color: 0x9aa0a4, roughness: 0.35, metalness: 0.8 }));
    exhaust.rotation.x = Math.PI / 2 - 0.18;
    exhaust.position.set(sx * 0.55, 0.52, -1.62); kart.add(exhaust);
  }
  // Number roundel on the nose.
  const plate = new THREE.Mesh(new THREE.CircleGeometry(0.34, 20),
    new THREE.MeshBasicMaterial({ color: 0xf4efe2 }));
  plate.position.set(0, 0.62, 2.29); plate.rotation.x = -0.18; kart.add(plate);

  // Driver: suit torso, helmet with visor, arms to the wheel.
  const suit = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.42, 0.85, 12), trim);
  suit.position.set(0, 1.08, -0.62); suit.rotation.x = 0.14; suit.castShadow = true; kart.add(suit);
  const helm = new THREE.Mesh(new THREE.SphereGeometry(0.4, 18, 14),
    new THREE.MeshStandardMaterial({ color: helmet, roughness: 0.22, metalness: 0.15 }));
  helm.position.set(0, 1.78, -0.56); helm.castShadow = true; kart.add(helm);
  const visor = new THREE.Mesh(new THREE.SphereGeometry(0.41, 18, 10, -0.7, 1.4, 1.15, 0.62),
    new THREE.MeshStandardMaterial({ color: 0x0c1418, roughness: 0.12, metalness: 0.6 }));
  visor.position.copy(helm.position); visor.rotation.y = Math.PI / 2 + Math.PI; kart.add(visor);
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.06, 8, 20), dark);
  wheel.position.set(0, 1.06, 0.28); wheel.rotation.x = -0.5; kart.add(wheel);
  for (const sx of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.95, 8), trim);
    arm.position.set(sx * 0.34, 1.18, -0.18);
    arm.rotation.set(1.15, 0, sx * 0.42); kart.add(arm);
  }

  // Wheels spin (and fronts steer) from main.js via userData.
  const tyreGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.36, 18);
  const hubGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.38, 12);
  const hubMat = new THREE.MeshStandardMaterial({ color: 0xf4efe2, roughness: 0.4 });
  kart.userData.wheels = [];
  kart.userData.frontPivots = [];
  for (const [sx, sz, front] of [[-1, 1.12, 1], [1, 1.12, 1], [-1, -1.12, 0], [1, -1.12, 0]]) {
    const pivot = new THREE.Group();
    pivot.position.set(sx * 0.92, 0.42, sz);
    const tyre = new THREE.Mesh(tyreGeo, dark);
    tyre.rotation.z = Math.PI / 2; tyre.castShadow = true;
    const hub = new THREE.Mesh(hubGeo, hubMat);
    hub.rotation.z = Math.PI / 2;
    const spin = new THREE.Group(); spin.add(tyre, hub);
    pivot.add(spin); kart.add(pivot);
    kart.userData.wheels.push(spin);
    if (front) kart.userData.frontPivots.push(pivot);
  }

  // Headlight glow cone + shield bubble, toggled by main.js.
  const beam = new THREE.Mesh(new THREE.ConeGeometry(1.7, 7, 18, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xffe2a8, transparent: true, opacity: 0.045,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  beam.rotation.x = Math.PI / 2 + 0.06; beam.position.set(0, 0.55, 5.4);
  kart.add(beam);
  const shield = new THREE.Mesh(new THREE.SphereGeometry(1.95, 22, 16),
    new THREE.MeshBasicMaterial({ color: 0x2ee6c8, transparent: true, opacity: 0.20,
      blending: THREE.AdditiveBlending, depthWrite: false }));
  shield.position.y = 0.95; shield.visible = false;
  kart.add(shield);
  kart.userData.shield = shield;
  return kart;
}
