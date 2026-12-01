// Builds — campfire, shelter, fences, beacon, drying rack, lantern post.
//
// Each structure follows its construction card: the fence is genuinely
// woven (rods pass alternately in front of and behind every post — the
// silhouette reads as craft, not as a picket texture), the shelter is a
// lean-to whose oilcloth sags between its rafters, the beacon is five
// stacked stages. Two historical bugs are fixed here by construction:
// the beacon beam pivot sits AT lamp-room height with the beam mesh at
// local y = 0 (the old build stacked both offsets and floated the beam at
// 17.6 m), and the campfire flame is three layered teardrops with a warm
// light pool — never a flat yellow triangle.
import * as THREE from '../vendor/three.module.min.js';
import { PALETTE } from './palette.js';
import { createRandom } from './random.js';
import { heightAt } from './terrain.js';
import { blobShadowTexture } from './textures.js';

function makeMats(textures) {
  return {
    wood: new THREE.MeshStandardMaterial({ map: textures.wood, roughness: 0.95 }),
    woodDark: new THREE.MeshStandardMaterial({ map: textures.wood, color: PALETTE.driftwood, roughness: 1 }),
    bark: new THREE.MeshStandardMaterial({ map: textures.bark, roughness: 1 }),
    rope: new THREE.MeshStandardMaterial({ map: textures.rope, roughness: 1 }),
    brass: new THREE.MeshStandardMaterial({ map: textures.brass, color: 0xd8b268, roughness: 0.45, metalness: 0.55 }),
    stone: new THREE.MeshStandardMaterial({ map: textures.rock, color: PALETTE.rock, roughness: 1, flatShading: true }),
    cloth: new THREE.MeshStandardMaterial({
      map: textures.oilcloth, roughness: 0.9, side: THREE.DoubleSide,
      emissive: PALETTE.lampWarm, emissiveIntensity: 0.12 }),
    kelp: new THREE.MeshStandardMaterial({ color: PALETTE.kelp, roughness: 0.85, side: THREE.DoubleSide }),
    ghost: new THREE.MeshBasicMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0.32, depthWrite: false }),
  };
}
// A pole strung between two points (rafters, braces, guy ropes).
function pole(a, b, r1, r2, mat, radial = 7) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r2, r1, len, radial), mat);
  m.position.copy(a).addScaledVector(dir, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  m.castShadow = true;
  return m;
}
// A rope lashing: a small torus knot where two members cross.
function lashing(x, y, z, r, mat, rx = Math.PI / 2) {
  const t = new THREE.Mesh(new THREE.TorusGeometry(r, r * 0.32, 6, 12), mat);
  t.position.set(x, y, z);
  t.rotation.x = rx;
  t.castShadow = true;
  return t;
}
// A jittered rock from an icosahedron — the only faceted things on the island.
function rock(r, mat, rng) {
  const g = new THREE.IcosahedronGeometry(r, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const j = 1 + (rng() - 0.5) * 0.36;
    p.setXYZ(i, p.getX(i) * j, p.getY(i) * j * 0.75, p.getZ(i) * j);
  }
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
// Soft blob shadow disc (grounds builds the shadow map under-resolves).
export function blobDisc(radius) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2),
    new THREE.MeshBasicMaterial({ map: blobShadowTexture(), transparent: true, opacity: 0.35, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.03;
  m.renderOrder = 1;
  return m;
}

// ---------------------------------------------------------------------------
// Fence (card 2): posts every 0.4 m with uneven tops and a +-2 degree lean,
// eight rod rows woven through them — each row a tube that passes in front
// of one post and behind the next — and a top row of two tubes twisted
// against each other (phase offset PI). The ghost preview shares the exact
// geometry; only the material changes. Parts are tagged in userData so
// damage can find them: posts by idx, rods by row.
function fenceParts() {
  const rng = createRandom(777);
  const parts = [];
  const postX = [];
  for (let i = 0; i < 8; i++) postX.push(-1.4 + i * 0.4);
  postX.forEach((x, idx) => {
    const h = 1.15 + (rng() - 0.5) * 0.08;
    const g = new THREE.CylinderGeometry(0.032, 0.042, h, 7);
    g.translate(0, h / 2, 0);
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, 0, (rng() - 0.5) * 0.02),
      new THREE.Quaternion().setFromEuler(new THREE.Euler((rng() - 0.5) * 0.035, 0, (rng() - 0.5) * 0.07)),
      new THREE.Vector3(1, 1, 1));
    parts.push({ geo: g, matrix: m, mat: idx % 2 ? 'wood' : 'woodDark', tag: { part: 'post', idx } });
  });
  const rowY = [0.14, 0.26, 0.38, 0.50, 0.62, 0.74, 0.86, 0.98];
  rowY.forEach((y, row) => {
    const pts = postX.map((x, i) => new THREE.Vector3(
      x, y + Math.sin(i * 1.7 + row) * 0.008, ((i + row) % 2 === 0 ? 1 : -1) * 0.052));
    pts.unshift(new THREE.Vector3(-1.62, y, 0));
    pts.push(new THREE.Vector3(1.62, y, 0));
    const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 32, 0.0165, 5);
    parts.push({ geo: g, matrix: null, mat: row % 2 ? 'woodDark' : 'wood', tag: { part: 'rod', row } });
  });
  // twisted top pair: two tubes on opposite weave phase, slightly stacked
  for (const [dy, phase] of [[1.06, 0], [1.115, 1]]) {
    const pts = postX.map((x, i) => new THREE.Vector3(
      x, dy + Math.sin(i * 2.2 + phase * 2) * 0.006, ((i + phase) % 2 === 0 ? 1 : -1) * 0.05));
    pts.unshift(new THREE.Vector3(-1.62, dy, 0));
    pts.push(new THREE.Vector3(1.62, dy, 0));
    const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 32, 0.015, 5);
    parts.push({ geo: g, matrix: null, mat: 'wood', tag: { part: 'rod', row: 8 } });
  }
  return parts;
}
function assembleFence(mats, ghost) {
  const group = new THREE.Group();
  for (const p of fenceParts()) {
    const mesh = new THREE.Mesh(p.geo, ghost ? mats.ghost : mats[p.mat]);
    if (p.matrix) mesh.applyMatrix4(p.matrix);
    mesh.userData = p.tag;
    mesh.castShadow = !ghost;
    group.add(mesh);
  }
  return group;
}
export function buildFenceSegment(mats) { return assembleFence(mats, false); }
export function buildFenceGhost(len = 3) {
  const mats = { ghost: new THREE.MeshBasicMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0.32, depthWrite: false }) };
  const g = assembleFence(mats, true);
  g.scale.x = len / 3.24;
  return g;
}
// Damage: the whole segment sags 7 degrees, the middle post snaps, and the
// bottom two woven rows are torn out — a fence that has been gnawed at.
export function damageFence(group) {
  group.rotation.z = 0.12;
  group.position.y -= 0.05;
  for (const child of [...group.children]) {
    if (child.userData.part === 'rod' && child.userData.row < 2) {
      group.remove(child);
    } else if (child.userData.part === 'post' && child.userData.idx === 4) {
      child.rotation.z += 0.85;
      child.position.y -= 0.28;
    } else if (child.userData.part === 'post') {
      child.rotation.z += (child.userData.idx % 2 ? -0.05 : 0.06);
    }
  }
}

// ---------------------------------------------------------------------------
// Shelter (card 1): a lean-to. Forked front posts carry a ridge pole at
// 2.05 m; eleven rafters slope back at 52 degrees; the oilcloth is laid over
// them in a slope-aligned group and sags 0.04-0.07 m between rafters; three
// battens pin it; three stones weight its foot. Door on the +Z face with a
// half-lifted curtain and a warm door-light strip. Inside: branch bed, a
// cloth roll, a stone hearth with a smoke pipe. Guy ropes to ground stakes.
export function buildShelter(x, z, textures, rotY = 0) {
  const mats = makeMats(textures);
  const rng = createRandom(20240);
  const group = new THREE.Group();
  group.position.set(x, heightAt(x, z), z);
  group.rotation.y = rotY;
  const A = new THREE.Vector3(0, 2.05, 0.95); // ridge
  const B = new THREE.Vector3(0, 0.02, -0.65); // slope foot
  // forked front posts + short back stakes
  for (const sx of [-1, 1]) {
    group.add(pole(new THREE.Vector3(sx * 1.5, -0.1, 0.95), new THREE.Vector3(sx * 1.5, 2.02, 0.95), 0.055, 0.045, mats.bark));
    group.add(pole(new THREE.Vector3(sx * 1.5, 1.98, 0.95), new THREE.Vector3(sx * 1.38, 2.22, 0.90), 0.020, 0.012, mats.bark));
    group.add(pole(new THREE.Vector3(sx * 1.5, 1.98, 0.95), new THREE.Vector3(sx * 1.62, 2.22, 1.0), 0.020, 0.012, mats.bark));
    group.add(pole(new THREE.Vector3(sx * 1.5, -0.1, -0.62), new THREE.Vector3(sx * 1.5, 0.35, -0.62), 0.045, 0.038, mats.bark));
  }
  // ridge pole, lashed at both ends
  group.add(pole(new THREE.Vector3(-1.8, 2.05, 0.95), new THREE.Vector3(1.8, 2.05, 0.95), 0.045, 0.045, mats.wood));
  for (const sx of [-1, 1]) {
    group.add(lashing(sx * 1.5, 2.03, 0.95, 0.075, mats.rope, Math.PI / 2));
    group.children[group.children.length - 1].rotation.y = Math.PI / 2;
  }
  // slope group: local +Y runs up-slope from B, local -Z is the weather side
  const slope = new THREE.Group();
  slope.position.copy(B);
  slope.rotation.x = 0.66;
  group.add(slope);
  // rafters under the cloth
  for (let i = 0; i < 11; i++) {
    const rx = -1.5 + i * 0.3 + (rng() - 0.5) * 0.03;
    const r = 0.035 + rng() * 0.015;
    const rafter = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.8, r, 2.75, 6), mats.woodDark);
    rafter.position.set(rx, 1.32, 0.045);
    rafter.castShadow = true;
    slope.add(rafter);
  }
  // oilcloth with per-span sag (segments align with the 0.3 m rafter pitch)
  const clothGeo = new THREE.PlaneGeometry(3.4, 2.7, 22, 10);
  {
    const p = clothGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const px = p.getX(i), py = p.getY(i);
      const span = Math.pow(Math.sin((px + 1.5) / 0.3 * Math.PI), 2);
      const v = (py + 1.35) / 2.7;
      p.setZ(i, span * (0.018 + 0.012 * v) + (v < 0.06 ? (0.06 - v) * 0.8 : 0));
    }
    clothGeo.computeVertexNormals();
  }
  const cloth = new THREE.Mesh(clothGeo, mats.cloth);
  cloth.position.set(0, 1.35, 0);
  cloth.castShadow = true; cloth.receiveShadow = true;
  slope.add(cloth);
  // battens across the slope + press stones at its foot + a windward patch
  for (const by of [0.55, 1.45, 2.35]) {
    const batten = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 3.3, 6), mats.woodDark);
    batten.rotation.z = Math.PI / 2;
    batten.position.set(0, by, -0.045);
    slope.add(batten);
  }
  for (const sx of [-1.15, 0, 1.15]) {
    const st = rock(0.13, mats.stone, rng);
    st.position.set(sx, 0.10, -0.075);
    slope.add(st);
  }
  const patch = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.3),
    new THREE.MeshStandardMaterial({ map: textures.oilcloth, color: 0x9a8a76, roughness: 0.95, side: THREE.DoubleSide }));
  patch.position.set(-1.02, 1.7, -0.018);
  patch.rotation.y = Math.PI;
  slope.add(patch);
  // door: curtain on a hinge, half lifted; warm light strip in the gap
  const hinge = new THREE.Group();
  hinge.position.set(0.12, 1.92, 1.0);
  hinge.rotation.y = -0.44;
  group.add(hinge);
  const curtain = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 1.1, 6, 6), mats.cloth);
  {
    const p = curtain.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin((p.getX(i) + 0.45) / 0.9 * Math.PI) * 0.05);
    curtain.geometry.computeVertexNormals();
  }
  curtain.position.set(0.45, -0.57, 0);
  curtain.castShadow = true;
  hinge.add(curtain);
  const doorGlow = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 1.05),
    new THREE.MeshStandardMaterial({ color: 0xffc98a, emissive: 0xffa845, emissiveIntensity: 1.2 }));
  doorGlow.position.set(0.60, 0.98, 0.90);
  group.add(doorGlow);
  // interior: branch bed, cloth roll, stone hearth with smoke pipe
  for (let i = 0; i < 5; i++) {
    group.add(pole(new THREE.Vector3(-1.05 + i * 0.16, 0.07, -0.5), new THREE.Vector3(-1.05 + i * 0.16, 0.07, 0.55), 0.028, 0.028, mats.woodDark, 6));
  }
  const roll = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.5, 4, 10), mats.cloth);
  roll.rotation.z = Math.PI / 2;
  roll.position.set(-0.72, 0.16, -0.42);
  group.add(roll);
  for (let i = 0; i < 3; i++) {
    const st = rock(0.09, mats.stone, rng);
    st.position.set(0.95 + (i - 1) * 0.13, 0.06, -0.25 + (i % 2) * 0.1);
    group.add(st);
  }
  group.add(pole(new THREE.Vector3(1.0, 0.2, -0.28), new THREE.Vector3(1.0, 1.35, -0.62), 0.034, 0.030, mats.stone, 8));
  // guy ropes from the ridge ends down to stakes
  for (const sx of [-1, 1]) {
    group.add(pole(new THREE.Vector3(sx * 1.78, 2.03, 0.95), new THREE.Vector3(sx * 2.35, 0.05, 1.65), 0.009, 0.009, mats.rope, 5));
    group.add(pole(new THREE.Vector3(sx * 2.35, 0.28, 1.65), new THREE.Vector3(sx * 2.42, -0.05, 1.72), 0.022, 0.014, mats.woodDark, 6));
  }
  group.traverse((o) => { if (o.isMesh) o.receiveShadow = true; });
  return group;
}

// ---------------------------------------------------------------------------
// Campfire (card 11): a ten-stone ring with a fuel mouth left open, an ash
// pan and ember bed, a crossed log frame with a teepee core — and the flame
// itself: three lathe teardrops (outer / mid / core) with wobbled vertices,
// additive, flickered per frame by the game loop. A warm point light pools
// on the ground around it; embers and smoke come from the particle system.
function flameLayer(r, h, color, opacity, seed) {
  const rng = createRandom(seed);
  const profile = [[0.03, 0], [0.78, 0.16], [1.0, 0.36], [0.66, 0.64], [0.30, 0.86], [0.03, 1.0]]
    .map((p) => new THREE.Vector2(p[0] * r, p[1] * h));
  const g = new THREE.LatheGeometry(profile, 10);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), u = y / h;
    const w = Math.sin(y * 9 + seed) * 0.018 * u + (rng() - 0.5) * 0.008;
    p.setX(i, p.getX(i) + w); p.setZ(i, p.getZ(i) + Math.cos(y * 7 + seed * 2) * 0.015 * u);
  }
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({
    color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  m.renderOrder = 5;
  return m;
}
export function buildCampfire(mats) {
  const rng = createRandom(60606);
  const group = new THREE.Group();
  const charDisc = new THREE.Mesh(new THREE.CircleGeometry(0.95, 20),
    new THREE.MeshStandardMaterial({ color: 0x2a2019, roughness: 1 }));
  charDisc.rotation.x = -Math.PI / 2; charDisc.position.y = 0.015;
  group.add(charDisc);
  const ash = new THREE.Mesh(new THREE.CircleGeometry(0.5, 16),
    new THREE.MeshStandardMaterial({ color: 0x8a8378, roughness: 1 }));
  ash.rotation.x = -Math.PI / 2; ash.position.y = 0.03;
  group.add(ash);
  // ember bed: dark coals breathing dull red
  const coalMat = new THREE.MeshStandardMaterial({ color: 0x1f1610, emissive: 0xff3800, emissiveIntensity: 0.35, roughness: 1 });
  for (let i = 0; i < 6; i++) {
    const coal = rock(0.055 + rng() * 0.03, coalMat, rng);
    const a = rng() * Math.PI * 2;
    coal.position.set(Math.cos(a) * 0.16, 0.05, Math.sin(a) * 0.16);
    group.add(coal);
  }
  // stone ring, mouth left open toward +Z for feeding fuel
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + 0.31;
    if (Math.abs(Math.atan2(Math.sin(a - Math.PI / 2), Math.cos(a - Math.PI / 2))) < 0.34) continue;
    const st = rock(0.10 + rng() * 0.045, mats.stone, rng);
    st.position.set(Math.cos(a) * 0.56, 0.05, Math.sin(a) * 0.56);
    st.rotation.y = rng() * Math.PI;
    group.add(st);
  }
  // crossed log frame + teepee core
  const log = (x, y, z, rz, rx) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.78, 8), mats.bark);
    m.position.set(x, y, z); m.rotation.set(rx, 0, rz);
    m.castShadow = true;
    group.add(m);
  };
  log(0, 0.09, -0.10, Math.PI / 2, 0); log(0, 0.09, 0.12, Math.PI / 2, 0);
  log(-0.10, 0.17, 0, 0, Math.PI / 2); log(0.12, 0.17, 0, 0, Math.PI / 2);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    group.add(pole(new THREE.Vector3(Math.cos(a) * 0.20, 0.06, Math.sin(a) * 0.20),
      new THREE.Vector3(0, 0.44, 0), 0.026, 0.014, mats.bark, 6));
  }
  // the flame: three layered teardrops
  const flame = new THREE.Group();
  flame.position.y = 0.10;
  flame.add(flameLayer(0.17, 0.58, 0xff7a26, 0.50, 11));
  const mid = flameLayer(0.115, 0.44, 0xffa63e, 0.70, 23); mid.position.y = 0.03; flame.add(mid);
  const core = flameLayer(0.062, 0.30, 0xffe9a8, 0.95, 37); core.position.y = 0.05; flame.add(core);
  group.add(flame);
  // warm light pool
  const light = new THREE.PointLight(0xff8a40, 2.4, 15, 1.7);
  light.position.y = 0.75;
  light.castShadow = true;
  light.shadow.mapSize.set(1024, 1024);
  light.shadow.bias = -0.004;
  light.shadow.camera.near = 0.2; light.shadow.camera.far = 16;
  group.add(light);
  return { group, flame, light };
}
// ---------------------------------------------------------------------------
// Beacon (card 6): rubble stone base, three braced timber tiers, a ladder, a
// railed gallery, a latticed lamp room with reflector, conical cap, finial,
// lightning rod and flag, three guy ropes. THE BEAM: the pivot group sits
// at lamp-room height (8.55 m local) and the beam mesh hangs off it at
// local y = 0, apex at the pivot, opening toward +X. One offset, not two.
export function buildBeacon(mats) {
  const rng = createRandom(8181);
  const group = new THREE.Group();
  // stone base: tapered lathe with three seam rings and a rubble skirt
  const baseProfile = [[0.02, 0], [1.68, 0.02], [1.58, 0.7], [1.38, 1.4], [1.30, 2.2], [1.05, 2.28]]
    .map((p) => new THREE.Vector2(p[0], p[1]));
  const base = new THREE.Mesh(new THREE.LatheGeometry(baseProfile, 18), mats.stone);
  base.castShadow = true; base.receiveShadow = true;
  group.add(base);
  for (const [sy, sr] of [[0.7, 1.60], [1.4, 1.40], [2.05, 1.31]]) {
    const seam = new THREE.Mesh(new THREE.TorusGeometry(sr, 0.022, 5, 24), mats.woodDark);
    seam.rotation.x = Math.PI / 2; seam.position.y = sy;
    group.add(seam);
  }
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + rng() * 0.4;
    const st = rock(0.16 + rng() * 0.14, mats.stone, rng);
    st.position.set(Math.cos(a) * 1.95, 0.05, Math.sin(a) * 1.95);
    group.add(st);
  }
  // three timber tiers: corner posts, X braces, rails; width steps down
  const tiers = [[2.2, 1.1], [1.9, 0.95], [1.6, 0.8]];
  let ty = 2.2;
  for (const [w, half] of tiers) {
    for (const [cx, cz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      group.add(pole(new THREE.Vector3(cx * half, ty, cz * half), new THREE.Vector3(cx * half * 0.94, ty + 1.9, cz * half * 0.94), 0.055, 0.048, mats.wood));
    }
    for (let f = 0; f < 4; f++) {
      const a = (f / 4) * Math.PI * 2;
      const dx = Math.sin(a), dz = Math.cos(a), px = -dz, pz = dx;
      group.add(pole(new THREE.Vector3(dx * half + px * half * 0.85, ty + 0.12, dz * half + pz * half * 0.85),
        new THREE.Vector3(dx * half - px * half * 0.85, ty + 1.78, dz * half - pz * half * 0.85), 0.026, 0.026, mats.woodDark, 6));
      group.add(pole(new THREE.Vector3(dx * half - px * half * 0.85, ty + 0.12, dz * half - pz * half * 0.85),
        new THREE.Vector3(dx * half + px * half * 0.85, ty + 1.78, dz * half + pz * half * 0.85), 0.026, 0.026, mats.woodDark, 6));
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, w * 0.94, 6), mats.wood);
      rail.position.set(dx * half, ty + 1.82, dz * half);
      rail.rotation.z = Math.PI / 2; rail.rotation.y = -a;
      group.add(rail);
    }
    ty += 1.9;
  }
  // ladder up the south face
  for (const lx of [-0.28, 0.28]) {
    group.add(pole(new THREE.Vector3(lx, 0.1, 1.30), new THREE.Vector3(lx, 7.9, 1.02), 0.028, 0.028, mats.wood, 6));
  }
  for (let i = 0; i < 12; i++) {
    const ly = 0.6 + i * 0.62;
    const rung = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.56, 6), mats.woodDark);
    rung.rotation.z = Math.PI / 2;
    rung.position.set(0, ly, 1.30 - (ly / 7.9) * 0.28);
    group.add(rung);
  }
  // gallery: deck overhanging 0.5 m, railed
  const deck = new THREE.Mesh(new THREE.CylinderGeometry(1.84, 1.84, 0.10, 4), mats.wood);
  deck.rotation.y = Math.PI / 4;
  deck.position.y = 7.95;
  deck.castShadow = true;
  group.add(deck);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const px = Math.cos(a) * 1.24, pz = Math.sin(a) * 1.24;
    group.add(pole(new THREE.Vector3(px, 8.0, pz), new THREE.Vector3(px, 8.62, pz), 0.020, 0.020, mats.wood, 6));
  }
  for (const ry of [8.32, 8.60]) {
    const railRing = new THREE.Mesh(new THREE.TorusGeometry(1.24, 0.018, 5, 8), mats.woodDark);
    railRing.rotation.x = Math.PI / 2; railRing.rotation.y = Math.PI / 8;
    railRing.position.y = ry;
    railRing.scale.set(1, 1, 1);
    group.add(railRing);
  }
  // lamp room: corner posts, glowing core, reflector plate behind it
  for (const [cx, cz] of [[-0.42, -0.42], [0.42, -0.42], [0.42, 0.42], [-0.42, 0.42]]) {
    group.add(pole(new THREE.Vector3(cx, 8.0, cz), new THREE.Vector3(cx, 9.15, cz), 0.030, 0.030, mats.wood, 6));
  }
  const coreMat = new THREE.MeshStandardMaterial({
    color: 0xffd9a0, emissive: 0xffa845, emissiveIntensity: 2.4, transparent: true, opacity: 0.92, roughness: 0.3 });
  const coreMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.68, 14), coreMat);
  coreMesh.position.y = 8.55;
  group.add(coreMesh);
  const reflector = new THREE.Mesh(
    new THREE.CylinderGeometry(0.46, 0.46, 0.78, 12, 1, true, Math.PI * 0.72, Math.PI * 0.56),
    new THREE.MeshStandardMaterial({ color: 0xd8c9a8, metalness: 0.85, roughness: 0.35, side: THREE.DoubleSide }));
  reflector.position.y = 8.55;
  group.add(reflector);
  const lampLight = new THREE.PointLight(0xffb060, 1.6, 19, 1.6);
  lampLight.position.y = 8.55;
  group.add(lampLight);
  // conical cap, finial ball, lightning rod, flag
  const cap = new THREE.Mesh(new THREE.ConeGeometry(1.02, 0.82, 8), mats.woodDark);
  cap.position.y = 9.55; cap.castShadow = true;
  group.add(cap);
  const finial = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8), mats.brass);
  finial.position.y = 10.02;
  group.add(finial);
  group.add(pole(new THREE.Vector3(0, 9.9, 0), new THREE.Vector3(0, 10.65, 0), 0.008, 0.003, mats.brass, 5));
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.22),
    new THREE.MeshStandardMaterial({ color: PALETTE.rustLining, side: THREE.DoubleSide, roughness: 0.9 }));
  flag.position.set(0.19, 10.42, 0);
  group.add(flag);
  // three guy ropes to ground anchors
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.5;
    group.add(pole(new THREE.Vector3(Math.cos(a) * 1.1, 7.9, Math.sin(a) * 1.1),
      new THREE.Vector3(Math.cos(a) * 3.4, 0.05, Math.sin(a) * 3.4), 0.010, 0.010, mats.rope, 5));
  }
  // THE BEAM — pivot at lamp height, mesh at local y = 0, apex at the pivot
  const beamPivot = new THREE.Group();
  beamPivot.position.set(0, 8.55, 0);
  group.add(beamPivot);
  const beamGeo = new THREE.ConeGeometry(1.7, 15, 20, 1, true);
  beamGeo.translate(0, -7.5, 0);
  beamGeo.rotateZ(Math.PI / 2);
  const beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({
    color: 0xffc98a, transparent: true, opacity: 0.16,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
  beam.position.y = 0;
  beam.renderOrder = 6;
  beamPivot.add(beam);
  group.traverse((o) => { if (o.isMesh) o.receiveShadow = true; });
  return { group, beamPivot, light: lampLight, core: coreMesh };
}

// ---------------------------------------------------------------------------
// Drying rack (card 12): two A-frame ends lashed at the crossing, two levels
// of poles, kelp strips hanging with a sine-wave hem, and a darker wet drip
// band on the ground beneath.
export function buildRack(mats) {
  const rng = createRandom(31337);
  const group = new THREE.Group();
  for (const ex of [-1.15, 1.15]) {
    group.add(pole(new THREE.Vector3(ex, 0, -0.42), new THREE.Vector3(ex, 1.32, 0.30), 0.032, 0.026, mats.wood));
    group.add(pole(new THREE.Vector3(ex, 0, 0.42), new THREE.Vector3(ex, 1.32, -0.30), 0.032, 0.026, mats.wood));
    group.add(lashing(ex, 1.06, 0, 0.055, mats.rope, 0));
  }
  for (const [py, pz] of [[1.24, 0], [0.86, 0.02]]) {
    group.add(pole(new THREE.Vector3(-1.45, py, pz), new THREE.Vector3(1.45, py, pz), 0.026, 0.026, mats.wood));
  }
  // kelp strips on the top pole, wavy hems, varied lengths
  for (let i = 0; i < 9; i++) {
    const kx = -1.25 + i * 0.31 + (rng() - 0.5) * 0.06;
    const len = 0.45 + rng() * 0.28;
    const g = new THREE.PlaneGeometry(0.17, len, 1, 6);
    const p = g.attributes.position;
    for (let vi = 0; vi < p.count; vi++) {
      const v = (p.getY(vi) + len / 2) / len; // 0 bottom, 1 top
      p.setX(vi, p.getX(vi) + Math.sin(v * 5 + i) * 0.012);
      p.setZ(vi, Math.sin(v * 3.2 + i * 2) * 0.03 * (1 - v));
    }
    g.computeVertexNormals();
    const strip = new THREE.Mesh(g, mats.kelp);
    strip.position.set(kx, 1.24 - len / 2, (rng() - 0.5) * 0.03);
    strip.rotation.y = (rng() - 0.5) * 0.3;
    strip.castShadow = true;
    group.add(strip);
  }
  const drip = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 0.7),
    new THREE.MeshStandardMaterial({ color: 0x3d4a33, roughness: 1 }));
  drip.rotation.x = -Math.PI / 2; drip.position.y = 0.012;
  group.add(drip);
  return group;
}
// Lantern post: a leaning post, cross arm, and a small hanging lantern with
// its own warm light — the camp's second light source.
export function buildLanternPost(mats) {
  const group = new THREE.Group();
  group.add(pole(new THREE.Vector3(0, -0.1, 0), new THREE.Vector3(0.06, 1.62, 0), 0.045, 0.036, mats.bark));
  group.add(pole(new THREE.Vector3(0.05, 1.56, 0), new THREE.Vector3(0.52, 1.66, 0), 0.024, 0.020, mats.wood));
  group.add(lashing(0.05, 1.58, 0, 0.05, mats.rope, 0));
  const lampG = new THREE.Group();
  lampG.position.set(0.50, 1.38, 0);
  group.add(lampG);
  const potProfile = [[0.02, 0], [0.055, 0.01], [0.038, 0.045], [0.020, 0.06]].map((p) => new THREE.Vector2(p[0], p[1]));
  lampG.add(new THREE.Mesh(new THREE.LatheGeometry(potProfile, 12), mats.brass));
  const glow = new THREE.Mesh(new THREE.SphereGeometry(0.030, 10, 8),
    new THREE.MeshStandardMaterial({ color: 0xffe0b0, emissive: 0xffa845, emissiveIntensity: 2.0 }));
  glow.position.y = 0.085;
  lampG.add(glow);
  const capTop = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.034, 0.03, 10), mats.brass);
  capTop.position.y = 0.135;
  lampG.add(capTop);
  group.add(pole(new THREE.Vector3(0.50, 1.64, 0), new THREE.Vector3(0.50, 1.52, 0), 0.006, 0.006, mats.brass, 5));
  const light = new THREE.PointLight(0xffa860, 1.3, 9.5, 1.7);
  light.position.set(0.50, 1.45, 0);
  group.add(light);
  return { group, light, glow };
}
// ---------------------------------------------------------------------------
// The builds manager. Default spots (GDD layout): fire (-2, 2), shelter
// (-7, -2), rack (2.5, -1.5), lantern post between shelter and fire, fences
// closing the camp's south side, beacon on the cape (34, -38).
// ensure(kinds) builds whatever is missing — kinds may repeat for fences.
const FENCE_SPOTS = [
  { x: -6, z: 7, rot: 0.20 }, { x: 0, z: 8.5, rot: -0.15 },
  { x: -11.5, z: 5.4, rot: 0.65 }, { x: 5.4, z: 7.6, rot: -0.55 },
];
const DISC_R = { fire: 1.4, shelter: 2.2, rack: 1.2, beacon: 2.5, lantern: 0.8, fence: 1.6 };
export function createBuilds(scene, textures, rng) {
  const mats = makeMats(textures);
  const list = [];
  const byKind = {};
  let fenceCount = 0;
  function register(build) {
    list.push(build);
    if (!byKind[build.kind]) byKind[build.kind] = build;
    const disc = blobDisc(DISC_R[build.kind] ?? 1.2);
    if (build.kind === 'fence') disc.scale.set(1.5, 1, 0.62);
    build.group.add(disc);
    scene.add(build.group);
    return build;
  }
  function place(group, x, z, rotY = 0) {
    group.position.set(x, heightAt(x, z), z);
    group.rotation.y = rotY;
    return group;
  }
  function ensure(kinds) {
    for (const kind of kinds) {
      if (kind === 'fence') {
        const spot = FENCE_SPOTS[Math.min(fenceCount, FENCE_SPOTS.length - 1)];
        fenceCount++;
        const g = place(buildFenceSegment(mats), spot.x, spot.z, spot.rot);
        register({ kind, group: g, hp: 60, pos: g.position });
      } else if (byKind[kind]) {
        continue; // singletons build once
      } else if (kind === 'fire') {
        const f = buildCampfire(mats);
        place(f.group, -2, 2);
        register({ kind, group: f.group, flame: f.flame, light: f.light, pos: f.group.position });
      } else if (kind === 'shelter') {
        const g = buildShelter(-7, -2, textures, 0.5);
        register({ kind, group: g, pos: g.position });
      } else if (kind === 'rack') {
        const g = place(buildRack(mats), 2.5, -1.5, -0.4);
        register({ kind, group: g, pos: g.position });
      } else if (kind === 'lantern') {
        const l = buildLanternPost(mats);
        place(l.group, -4.5, 0.2, 0.9);
        register({ kind, group: l.group, light: l.light, pos: l.group.position });
      } else if (kind === 'beacon') {
        const b = buildBeacon(mats);
        place(b.group, 34, -38, -0.7);
        register({ kind, group: b.group, beamPivot: b.beamPivot, light: b.light, core: b.core, pos: b.group.position });
      }
    }
    return api;
  }
  const api = { ensure, byKind, list, mats };
  return api;
}
