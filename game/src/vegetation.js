// vegetation.js — island plant life: pines, reeds, meadow grass, shrubs.
// Single responsibility: build + scatter all vegetation as instanced meshes.
// Visual contract (GDD §2 / construction card 3 / THREEJS-VISUAL-CRAFT §6):
//  - pines are BUILT, not cones: bent segmented trunk, whorled drooping
//    branches, pad-like needle clusters on the outer 2/3 of each branch,
//    notches between whorls, dead stubs below the lowest whorl.
//  - foliage must keep lit faces in dusk light: light warm-biased cluster
//    colours, per-face tint jitter, dark only on cluster undersides —
//    a mid-green mass under magenta-orange dusk light collapses to one
//    dark red-brown cluster, which is exactly the dusk-frame failure
//    this rewrite exists to fix.
//  - all colours come from PALETTE by name; no bare hex in this file.
//  - placement is seeded (the caller's rng, or a fixed seed for the
//    no-rng camp scatter) so ?shot= frames reproduce exactly.
import * as THREE from '../vendor/three.module.min.js';
import { PALETTE } from './palette.js';
import { createRandom } from './random.js';
import { heightAt } from './terrain.js';

const _v = new THREE.Vector3();
const _c = new THREE.Color();
const _c2 = new THREE.Color();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3();

const FIRE = { x: -2, z: 2 };
const BEACON = { x: 34, z: -38 };

function hash01(i) {
  const s = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

let _vegMat = null;
function vegetationMaterial() {
  if (!_vegMat) {
    _vegMat = new THREE.MeshStandardMaterial({
      vertexColors: true, flatShading: true, roughness: 0.9, metalness: 0,
    });
  }
  return _vegMat;
}

// Fill the geometry's colour attribute from one palette colour, with an
// optional per-vertex lightness jitter. Deterministic with rng, or with a
// fixed index hash when rng is null (rockworks.js calls colour(geo, hex)).
export function colour(geo, hex, jitter = 0, rng = null) {
  const count = geo.attributes.position.count;
  const arr = new Float32Array(count * 3);
  const base = new THREE.Color(hex);
  for (let i = 0; i < count; i++) {
    const j = jitter === 0 ? 0 : ((rng ? rng() : hash01(i)) * 2 - 1) * jitter;
    _c.copy(base).multiplyScalar(1 + j);
    arr[i * 3] = _c.r; arr[i * 3 + 1] = _c.g; arr[i * 3 + 2] = _c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

function nonIndexed(geo) {
  return geo.index ? geo.toNonIndexed() : geo;
}

// Tint each face of a geometry. pick(faceIndex, cx, cy, cz) returns a
// THREE.Color for that face (centroid coords are the geometry's local
// coords, AFTER any place/scale already applied). Faces share one tint
// per triple, so flat-shaded faces read as single colour chips.
function tintFaces(geo, pick) {
  const g = nonIndexed(geo);
  const pos = g.attributes.position;
  const count = pos.count;
  const arr = new Float32Array(count * 3);
  for (let f = 0; f < count; f += 3) {
    let cx = 0, cy = 0, cz = 0;
    for (let k = 0; k < 3; k++) {
      cx += pos.getX(f + k); cy += pos.getY(f + k); cz += pos.getZ(f + k);
    }
    cx /= 3; cy /= 3; cz /= 3;
    const col = pick(f / 3, cx, cy, cz);
    for (let k = 0; k < 3; k++) {
      arr[(f + k) * 3] = col.r; arr[(f + k) * 3 + 1] = col.g; arr[(f + k) * 3 + 2] = col.b;
    }
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

function mergeGeos(list) {
  let total = 0;
  const parts = [];
  for (const g of list) {
    const ng = nonIndexed(g);
    parts.push(ng);
    total += ng.attributes.position.count;
  }
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  let o = 0;
  for (const g of parts) {
    const n = g.attributes.position.count;
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    const carr = g.attributes.color ? g.attributes.color.array : null;
    if (carr) col.set(carr, o * 3);
    else col.fill(1, o * 3, (o + n) * 3);
    o += n;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}

function place(geo, px, py, pz, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  _e.set(rx, ry, rz);
  _q.setFromEuler(_e);
  _v.set(px, py, pz);
  _s.set(sx, sy, sz);
  _m.compose(_v, _q, _s);
  geo.applyMatrix4(_m);
  return geo;
}

function tubeBetween(a, b, r0, r1, radial = 5) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const g = new THREE.CylinderGeometry(r1, r0, len, radial, 1, false);
  const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
  const q = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  g.applyQuaternion(q);
  g.translate(mid.x, mid.y, mid.z);
  return g;
}

// --- pine parts (construction card 3) ---

function makeTrunk(rng, height, rBottom) {
  const rTop = rBottom * 0.2;
  // Detail pass 2: the old trunk was a 6-sided prism (radialSegments 6)
  // tinted in alternating per-ring bands — a hexagonal teaching model
  // with stripes. Now: 12 radial segments, 8 height rings, a smooth
  // 3-point bend, root flare with angular root bumps, and per-face tint
  // from a vertical gradient + index hash (no stripes anywhere).
  // Shared-rng parity with the old build is contractual (every scatter
  // position downstream is dealt from this stream): the bend walk still
  // consumes its 12 calls, and the tint's old 72 calls (1 per face x 72
  // faces of the 6x5 cylinder) are drained untouched at the end.
  const g = new THREE.CylinderGeometry(rTop, rBottom, height, 12, 8, false);
  // bend: 6 control points (t = 0, .2, ..., 1) random-walked, then
  // smoothstep-interpolated per vertex — a continuous lean-and-curve,
  // not the old per-ring snapping.
  const ctrl = [];
  let ox = 0, oz = 0;
  for (let r = 0; r <= 5; r++) {
    ox += (rng() * 2 - 1) * 0.05;
    oz += (rng() * 2 - 1) * 0.05;
    ctrl.push([ox, oz]);
  }
  const phase = hash01(Math.floor(height * 61 + rBottom * 389)) * Math.PI * 2;
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x0 = pos.getX(i), y = pos.getY(i), z0 = pos.getZ(i);
    const t = Math.max(0, Math.min(1, (y + height / 2) / height));
    const seg = Math.min(4, Math.floor(t * 5));
    const ft = t * 5 - seg;
    const sm = ft * ft * (3 - 2 * ft);
    const bx = ctrl[seg][0] + (ctrl[seg + 1][0] - ctrl[seg][0]) * sm;
    const bz = ctrl[seg][1] + (ctrl[seg + 1][1] - ctrl[seg][1]) * sm;
    // root flare + three root bumps fading out by t = 0.15
    let flare = t < 0.12 ? 1 + (0.12 - t) * 3.4 : 1;
    if (t < 0.15 && (x0 !== 0 || z0 !== 0)) {
      flare *= 1 + 0.17 * Math.cos(3 * Math.atan2(z0, x0) + phase) * (1 - t / 0.15);
    }
    pos.setXYZ(i, x0 * flare + bx, y, z0 * flare + bz);
  }
  g.computeVertexNormals();
  const dark = new THREE.Color(PALETTE.driftwood).multiplyScalar(0.58);
  const mid = new THREE.Color(PALETTE.driftwood);
  const lit = new THREE.Color(PALETTE.driftwood).lerp(new THREE.Color(PALETTE.hatBrown), 0.45);
  const tinted = tintFaces(g, (f, cx, cy) => {
    const t = Math.max(0, Math.min(1, (cy + height / 2) / height));
    if (t < 0.55) _c.copy(dark).lerp(mid, t / 0.55);
    else _c.copy(mid).lerp(lit, (t - 0.55) / 0.45);
    // per-face hash jitter + occasional deep bark patch: variation lives
    // on the faces themselves, never in horizontal bands.
    _c.multiplyScalar(0.9 + hash01(f * 3 + 1) * 0.2);
    if (hash01(f * 7 + 2) < 0.16) _c.multiplyScalar(0.78);
    return _c;
  });
  for (let i = 0; i < 72; i++) rng(); // parity drain (see header comment)
  return tinted;
}

// One needle cluster: flattened icosahedron, per-face radial jitter,
// per-face tint with bright tops / dark undersides (hand-baked AO).
// `warm` clusters lean olive-straw so dusk light has something warm to hit.
function makeCluster(rng, size, warm) {
  const g = new THREE.IcosahedronGeometry(size, 0);
  const pos = g.attributes.position;
  for (let f = 0; f < pos.count; f += 3) {
    const j = 1 + (rng() * 2 - 1) * 0.16;
    for (let k = 0; k < 3; k++) {
      pos.setXYZ(f + k, pos.getX(f + k) * j, pos.getY(f + k) * j, pos.getZ(f + k) * j);
    }
  }
  // Per-vertex radial jitter from a position hash (duplicated verts share a
  // position, so they share the jitter — no cracks; and no rng is consumed,
  // so the caller's scatter stream is untouched). This is what breaks the
  // regular polyhedron read: every cluster outline is lumpy, not geometric.
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
    const h = Math.sin(px * 127.1 + py * 311.7 + pz * 74.7) * 43758.5453;
    const j = 1 + ((h - Math.floor(h)) - 0.5) * 0.36;
    pos.setXYZ(i, px * j, py * j * 0.92, pz * j);
  }
  g.computeVertexNormals();
  g.scale(1, 0.55, 1);
  const warmBase = new THREE.Color(PALETTE.pine).lerp(new THREE.Color(PALETTE.reed), 0.38);
  const bases = [PALETTE.pine, PALETTE.pine, PALETTE.pineDark, PALETTE.grassDeep];
  return tintFaces(g, (f, cx, cy) => {
    let base;
    if (warm && rng() < 0.4) base = warmBase;
    else base = bases[Math.floor(rng() * bases.length)];
    _c.set(base);
    // height shading inside the cluster: top faces lit, underside pressed.
    const h = Math.max(0, Math.min(1, (cy / size) * 0.5 + 0.5));
    _c.multiplyScalar((0.78 + 0.4 * h) * (1 + (rng() * 2 - 1) * 0.08));
    return _c;
  });
}

function makeBranch(rng, origin, yaw, len, rBase) {
  const up = 0.26; // first segment rises ~15 deg
  const dir1 = new THREE.Vector3(
    Math.cos(yaw) * Math.cos(up), Math.sin(up), Math.sin(yaw) * Math.cos(up));
  const p1 = origin.clone().addScaledVector(dir1, len * 0.55);
  const dn = -0.35; // second segment droops ~20 deg
  const dir2 = new THREE.Vector3(
    Math.cos(yaw) * Math.cos(dn), Math.sin(dn), Math.sin(yaw) * Math.cos(dn));
  const p2 = p1.clone().addScaledVector(dir2, len * 0.45);
  const seg1 = tintFaces(nonIndexed(tubeBetween(origin, p1, rBase, rBase * 0.6, 5)),
    () => _c.set(PALETTE.driftwood).multiplyScalar(0.8));
  const seg2 = tintFaces(nonIndexed(tubeBetween(p1, p2, rBase * 0.6, 0.012, 5)),
    () => _c.set(PALETTE.driftwood).multiplyScalar(0.72));
  return { seg1, seg2, mid: p1, tip: p2 };
}

function makeStub(rng, origin, yaw) {
  const dir = new THREE.Vector3(Math.cos(yaw), -0.5, Math.sin(yaw)).normalize();
  const tip = origin.clone().addScaledVector(dir, 0.3);
  return tintFaces(nonIndexed(tubeBetween(origin, tip, 0.03, 0.012, 4)),
    () => _c.set(PALETTE.driftwood).multiplyScalar(0.7));
}

function buildPine(rng, opts) {
  const { height, whorls, girth, lean, gap0, gapMin, clusterScale } = opts;
  const parts = [makeTrunk(rng, height, girth)];
  const whorlY0 = height * 0.28;
  const topY = height * 0.92;
  const ys = [];
  let y = whorlY0;
  let gap = gap0;
  while (y < topY && ys.length < whorls) {
    ys.push(y);
    y += gap;
    gap = Math.max(gapMin, gap * 0.82);
  }
  const rotBase = rng() * Math.PI * 2;
  // De-coning kit (local rng + index hash only — the shared rng stream, and
  // therefore every scatter position downstream, is untouched): branch-base
  // clusters fill the inner silhouette, gap sprigs break the clean notch
  // between whorls, a leader cluster caps the top, and every cluster is
  // placed tilted + anisotropically scaled so whorl layers never line up
  // into a regular cone outline.
  const srng = createRandom(4000 + Math.floor(height * 37));
  let ci = 0;
  ys.forEach((wy, wi) => {
    const t = wi / Math.max(1, ys.length - 1);
    const n = 3 + (rng() < 0.6 ? 1 : 0) + (wi < 2 ? 1 : 0);
    const branchLen = (2.3 - 1.4 * t) * (0.9 + rng() * 0.2);
    const rot = rotBase + wi * 0.9 + rng() * 0.5;
    for (let b = 0; b < n; b++) {
      const yaw = rot + (b / n) * Math.PI * 2;
      const sunBoost = lean !== 0 && Math.cos(yaw - lean) > 0.4 ? 1.35 : 0.85;
      const len = branchLen * sunBoost;
      const origin = new THREE.Vector3(0, wy, 0);
      const br = makeBranch(rng, origin, yaw, len, 0.045);
      parts.push(br.seg1, br.seg2);
      const cSize = (0.65 + 0.45 * (1 - t)) * clusterScale * (0.9 + rng() * 0.25)
        * (0.85 + hash01(ci * 7 + 1) * 0.35);
      const c0 = makeCluster(srng, cSize * 0.55, srng() < 0.3);
      place(c0, br.mid.x * 0.3, wy + (br.mid.y - wy) * 0.3 + cSize * 0.1, br.mid.z * 0.3,
        (hash01(ci * 7 + 2) - 0.5) * 0.6, srng() * Math.PI, (hash01(ci * 7 + 3) - 0.5) * 0.6,
        1.1, 0.85, 1.1);
      parts.push(c0);
      const c1 = makeCluster(rng, cSize, rng() < 0.3);
      place(c1, br.mid.x, br.mid.y + cSize * 0.25, br.mid.z,
        (hash01(ci * 7 + 4) - 0.5) * 0.55, rng() * Math.PI, (hash01(ci * 7 + 5) - 0.5) * 0.55,
        0.85 + hash01(ci * 7 + 6) * 0.45, 1, 0.85 + hash01(ci * 7 + 7) * 0.45);
      parts.push(c1);
      const c2 = makeCluster(rng, cSize * 0.85, rng() < 0.3);
      place(c2, br.tip.x, br.tip.y + cSize * 0.2, br.tip.z,
        (hash01(ci * 7 + 5) - 0.5) * 0.55, rng() * Math.PI, (hash01(ci * 7 + 4) - 0.5) * 0.55,
        0.85 + hash01(ci * 7 + 7) * 0.45, 1, 0.85 + hash01(ci * 7 + 6) * 0.45);
      parts.push(c2);
      ci++;
    }
  });
  for (let gi = 0; gi + 1 < ys.length; gi++) {
    const gy = (ys[gi] + ys[gi + 1]) / 2;
    for (let s = 0; s < 2; s++) {
      const a = srng() * Math.PI * 2;
      const sc = makeCluster(srng, 0.34 * clusterScale * (0.8 + srng() * 0.4), srng() < 0.3);
      place(sc, Math.cos(a) * 0.34, gy, Math.sin(a) * 0.34,
        (srng() - 0.5) * 0.6, srng() * Math.PI, (srng() - 0.5) * 0.6, 1.15, 0.8, 1.15);
      parts.push(sc);
    }
  }
  const leader = makeCluster(srng, 0.6 * clusterScale, srng() < 0.3);
  place(leader, 0, height * 0.95, 0, 0.2, srng() * Math.PI, -0.15, 1.0, 1.05, 1.0);
  parts.push(leader);
  for (let s = 0; s < 3; s++) {
    parts.push(makeStub(rng, new THREE.Vector3(0, 1.2 + s * 0.35, 0), rng() * Math.PI * 2));
  }
  return mergeGeos(parts);
}

// Three variants off one builder. Returns the merged geometry per variant;
// plantForest instances each. (Internal contract — only this file consumes it.)
export function makePineGeometries(rng) {
  const adult = buildPine(rng, {
    height: 7.5 + rng() * 1.5, whorls: 6, girth: 0.21, lean: 0,
    gap0: 1.4, gapMin: 0.7, clusterScale: 1,
  });
  const young = buildPine(rng, {
    height: 3.0 + rng() * 0.5, whorls: 4, girth: 0.11, lean: 0,
    gap0: 0.7, gapMin: 0.45, clusterScale: 1.15,
  });
  const edge = buildPine(rng, {
    height: 6.5 + rng() * 1.5, whorls: 5, girth: 0.19, lean: Math.PI,
    gap0: 1.3, gapMin: 0.65, clusterScale: 1,
  });
  return { adult, young, edge };
}

// --- reeds ---

function makeReedTuft(rng) {
  const parts = [];
  const blades = 7 + Math.floor(rng() * 5);
  for (let i = 0; i < blades; i++) {
    const a = rng() * Math.PI * 2;
    const rr = rng() * 0.16;
    const h = 1.2 + rng() * 0.8;
    const lean = 0.05 + rng() * 0.12;
    const base = new THREE.Vector3(Math.cos(a) * rr, 0, Math.sin(a) * rr);
    const tip = base.clone().add(new THREE.Vector3(Math.cos(a) * lean * h, h, Math.sin(a) * lean * h));
    const blade = tubeBetween(base, tip, 0.012, 0.004, 4);
    parts.push(tintFaces(blade, (f, cx, cy) => {
      const t = Math.max(0, Math.min(1, cy / h));
      _c.set(PALETTE.reedDark).lerp(_c2.set(PALETTE.reed), t);
      if (t > 0.85) _c.lerp(_c2.set(PALETTE.sand), (t - 0.85) / 0.15 * 0.4);
      _c.multiplyScalar(1 + (rng() * 2 - 1) * 0.06);
      return _c;
    }));
    if (rng() < 0.5) {
      const head = new THREE.IcosahedronGeometry(0.035, 0);
      head.scale(1, 2.2, 1);
      place(head, tip.x, tip.y + 0.05, tip.z);
      parts.push(tintFaces(head, () => _c.set(PALETTE.reedDark).multiplyScalar(0.9)));
    }
  }
  return mergeGeos(parts);
}

// --- shrubs + grass ---

function makeShrub(rng, berries) {
  const parts = [];
  for (let i = 0; i < 3; i++) {
    const s = new THREE.IcosahedronGeometry(0.5 + rng() * 0.25, 0);
    s.scale(1, 0.55, 1);
    place(s, (rng() * 2 - 1) * 0.3, 0.25, (rng() * 2 - 1) * 0.3, 0, rng() * Math.PI, 0);
    parts.push(tintFaces(s, (f, cx, cy) => {
      _c.set(rng() < 0.5 ? PALETTE.grassDeep : PALETTE.grass);
      const h = Math.max(0, Math.min(1, (cy + 0.3) / 0.6));
      _c.multiplyScalar((0.6 + 0.5 * h) * (1 + (rng() * 2 - 1) * 0.08));
      return _c;
    }));
  }
  if (berries) {
    for (let i = 0; i < 9; i++) {
      const b = new THREE.SphereGeometry(0.035, 6, 4);
      const a = rng() * Math.PI * 2;
      const rr = 0.25 + rng() * 0.3;
      place(b, Math.cos(a) * rr, 0.35 + rng() * 0.3, Math.sin(a) * rr);
      parts.push(tintFaces(b, () => _c.set(PALETTE.berry)));
    }
  }
  return mergeGeos(parts);
}

function makeBladeGeo() {
  // One TUFT of 7 blades, not a single spike: single cones read as dark
  // nails stuck in the ground. Blades are short, wide and bent, leaning
  // out in hashed directions with pale tips so the tuft catches light.
  // Detail pass 2: 5 -> 7 blades with staggered heights (one tall centre
  // blade, six ring blades at hashed heights) — at 2 m the eye should
  // meet a tuft, not a countable fan of identical blades.
  // Variation comes from hash01 only — no rng — so scatter counts and the
  // caller's rng stream are exactly as before.
  const parts = [];
  for (let b = 0; b < 7; b++) {
    const h1 = hash01(b * 3 + 11), h2 = hash01(b * 3 + 12), h3 = hash01(b * 3 + 13);
    const g = new THREE.ConeGeometry(0.06, 0.42, 4);
    g.scale(1, 1, 0.5);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (y > 0.08) pos.setX(i, pos.getX(i) + (y - 0.08) * 0.4);
    }
    g.computeVertexNormals();
    const count = pos.count;
    const arr = new Float32Array(count * 3);
    const shadeMul = 1.04 + h3 * 0.15;
    for (let i = 0; i < count; i++) {
      const t = Math.max(0, Math.min(1, (pos.getY(i) + 0.21) / 0.42));
      _c.set(PALETTE.grassDeep).lerp(_c2.set(PALETTE.grassBright), t);
      if (t > 0.7) _c.lerp(_c2.set(PALETTE.sand), (t - 0.7) / 0.3 * 0.35);
      _c.multiplyScalar(shadeMul);
      arr[i * 3] = _c.r; arr[i * 3 + 1] = _c.g; arr[i * 3 + 2] = _c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    const centre = b === 0;
    const a = centre ? h1 * 1.1 : ((b - 1) / 6) * Math.PI * 2 + h1 * 0.6;
    const tilt = centre ? 0.07 : 0.2 + h2 * 0.34;
    const hScale = centre ? 1.18 : 0.62 + h3 * 0.5;
    place(g, Math.cos(a) * 0.06, 0, Math.sin(a) * 0.06,
      Math.sin(a) * tilt, h1 * Math.PI * 2, -Math.cos(a) * tilt,
      0.85 + h2 * 0.4, (0.8 + h3 * 0.55) * hScale, 0.85 + h1 * 0.4);
    parts.push(g);
  }
  return mergeGeos(parts);
}

function instanced(geo, mat, transforms, tints, opts = {}) {
  if (!transforms.length) return null;
  const mesh = new THREE.InstancedMesh(geo, mat, transforms.length);
  transforms.forEach((tr, i) => {
    _e.set(tr.rx || 0, tr.ry || 0, tr.rz || 0);
    _q.setFromEuler(_e);
    _v.set(tr.x, tr.y, tr.z);
    _s.set(tr.sx || 1, tr.sy || 1, tr.sz || 1);
    _m.compose(_v, _q, _s);
    mesh.setMatrixAt(i, _m);
    if (tints) mesh.setColorAt(i, tints[i]);
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.frustumCulled = false;
  mesh.castShadow = !!opts.castShadow;
  mesh.receiveShadow = !!opts.receiveShadow;
  return mesh;
}

function nearClearing(x, z, cx, cz, r) {
  return Math.hypot(x - cx, z - cz) < r;
}

// --- public scatterers (contract kept: names + signatures unchanged) ---

export function plantForest(scene, rng, textures) {
  const geos = makePineGeometries(rng);
  const mat = vegetationMaterial();
  const variants = [
    { geo: geos.adult, list: [] },
    { geo: geos.young, list: [] },
    { geo: geos.edge, list: [] },
  ];
  // Clump centres, forest weighted to the west (gather shot: forest edge
  // meets the west beach). Trees clump in groups, never uniform scatter.
  const centers = [];
  for (let i = 0; i < 14; i++) {
    const a = rng() * Math.PI * 2;
    const r = 16 + rng() * 34;
    let x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (rng() < 0.7) x = -Math.abs(x);
    centers.push([x, z]);
  }
  const trees = [];
  let guard = 0;
  while (trees.length < 110 && guard++ < 3000) {
    let x, z;
    if (rng() < 0.62) {
      const c = centers[Math.floor(rng() * centers.length)];
      x = c[0] + (rng() * 2 - 1) * 7;
      z = c[1] + (rng() * 2 - 1) * 7;
    } else {
      const a = rng() * Math.PI * 2;
      const r = 14 + rng() * 40;
      x = Math.cos(a) * r; z = Math.sin(a) * r;
    }
    const rr = Math.hypot(x, z);
    if (rr > 54 || rr < 12) continue;
    if (nearClearing(x, z, FIRE.x, FIRE.z, 14)) continue;
    if (nearClearing(x, z, BEACON.x, BEACON.z, 9)) continue;
    trees.push([x, z]);
  }
  for (const [x, z] of trees) {
    const v = rng();
    const vi = v < 0.55 ? 0 : v < 0.8 ? 1 : 2;
    const y = heightAt(x, z);
    const s = vi === 1 ? 0.8 + rng() * 0.3 : 0.85 + rng() * 0.45;
    variants[vi].list.push({
      x, y: y - 0.05, z, ry: rng() * Math.PI * 2,
      sx: s, sy: s * (0.95 + rng() * 0.1), sz: s,
    });
  }
  for (const v of variants) {
    if (!v.list.length) continue;
    const tints = v.list.map(() => {
      const warm = rng() < 0.45;
      const t = new THREE.Color(PALETTE.foam);
      t.lerp(_c2.set(warm ? PALETTE.sand : PALETTE.grassDeep), rng() * 0.22);
      t.multiplyScalar(0.94 + rng() * 0.12);
      return t;
    });
    const mesh = instanced(v.geo, mat, v.list, tints, { castShadow: false, receiveShadow: true });
    if (mesh) scene.add(mesh);
  }
  // Reed beds: marsh east of camp (dusk shot: reed edge on the right),
  // plus two beds on the south shore.
  const reedTuft = makeReedTuft(rng);
  const bedCenters = [[16, 6], [24, -6], [30, 12], [12, 20], [38, 2], [22, 26], [-38, 18], [-30, -28]];
  const reedSpots = [];
  for (const [bx, bz] of bedCenters) {
    const n = 6 + Math.floor(rng() * 4);
    for (let i = 0; i < n; i++) {
      const x = bx + (rng() * 2 - 1) * 3;
      const z = bz + (rng() * 2 - 1) * 3;
      if (Math.hypot(x, z) > 56) continue;
      reedSpots.push({
        x, y: heightAt(x, z) - 0.02, z, ry: rng() * Math.PI * 2,
        sx: 0.8 + rng() * 0.5, sy: 0.9 + rng() * 0.4, sz: 0.8 + rng() * 0.5,
      });
    }
  }
  const reedMesh = instanced(reedTuft, mat, reedSpots, null, { receiveShadow: true });
  if (reedMesh) scene.add(reedMesh);
  // Berry shrubs along the forest edge.
  const shrubGeo = makeShrub(rng, false);
  const berryGeo = makeShrub(rng, true);
  const shrubSpots = [];
  const berrySpots = [];
  for (let i = 0; i < 36; i++) {
    const a = rng() * Math.PI * 2;
    const r = 10 + rng() * 40;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (nearClearing(x, z, FIRE.x, FIRE.z, 12)) continue;
    if (nearClearing(x, z, BEACON.x, BEACON.z, 7)) continue;
    const spot = {
      x, y: heightAt(x, z) - 0.02, z, ry: rng() * Math.PI * 2,
      sx: 0.8 + rng() * 0.5, sy: 0.8 + rng() * 0.4, sz: 0.8 + rng() * 0.5,
    };
    if (i < 12) berrySpots.push(spot);
    else shrubSpots.push(spot);
  }
  const shrubMesh = instanced(shrubGeo, mat, shrubSpots, null, { receiveShadow: true });
  if (shrubMesh) scene.add(shrubMesh);
  const berryMesh = instanced(berryGeo, mat, berrySpots, null, { receiveShadow: true });
  if (berryMesh) scene.add(berryMesh);
  // `textures` is accepted for interface compatibility: bark is carried by
  // vertex-colour ring bands (construction card 3: bark texture is tertiary),
  // so no CanvasTexture is needed on the merged tree geometry.
  void textures;
}

export function scatterMeadow(scene, rng) {
  const mat = vegetationMaterial();
  const blade = makeBladeGeo();
  const spots = [];
  let guard = 0;
  while (spots.length < 1600 && guard++ < 20000) {
    const a = rng() * Math.PI * 2;
    const r = 5 + Math.sqrt(rng()) * 50;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (nearClearing(x, z, FIRE.x, FIRE.z, 10)) continue;
    if (nearClearing(x, z, BEACON.x, BEACON.z, 6)) continue;
    spots.push({
      x, y: heightAt(x, z) + 0.18, z,
      ry: rng() * Math.PI * 2, rx: (rng() * 2 - 1) * 0.18, rz: (rng() * 2 - 1) * 0.18,
      sx: 0.7 + rng() * 0.7, sy: 0.7 + rng() * 0.7, sz: 0.7 + rng() * 0.7,
    });
  }
  const tints = spots.map(() => {
    const t = new THREE.Color(PALETTE.foam);
    t.lerp(_c2.set(rng() < 0.5 ? PALETTE.sand : PALETTE.grassDeep), rng() * 0.2);
    return t;
  });
  const mesh = instanced(blade, mat, spots, tints, {});
  if (mesh) scene.add(mesh);
  // Detail pass 2 — near-view density: the uniform meadow scatter leaves
  // the camera's home ground (camp apron, the gather-pine clearing) at
  // the same thin density as the far shore, so close-ups count blades.
  // This pass runs on its OWN local stream (the textures.js mulberry
  // precedent): the shared stream above is untouched, node placement
  // downstream deals exactly as before.
  const lrng = createRandom(2027);
  const dense = [];
  const zones = [
    { x: FIRE.x, z: FIRE.z, rIn: 10, rOut: 17, n: 240 },   // camp apron beyond the camp-grass ring
    { x: -24.8, z: -12.3, rIn: 1.6, rOut: 9.5, n: 170 },    // gather-pine clearing (gather cam home)
  ];
  for (const zn of zones) {
    for (let i = 0; i < zn.n; i++) {
      const a = lrng() * Math.PI * 2;
      const r = zn.rIn + Math.sqrt(lrng()) * (zn.rOut - zn.rIn);
      const x = zn.x + Math.cos(a) * r, z = zn.z + Math.sin(a) * r;
      if (Math.hypot(x, z) > 54) continue;
      if (nearClearing(x, z, BEACON.x, BEACON.z, 6)) continue;
      dense.push({
        x, y: heightAt(x, z) + 0.18, z,
        ry: lrng() * Math.PI * 2, rx: (lrng() * 2 - 1) * 0.18, rz: (lrng() * 2 - 1) * 0.18,
        sx: 0.65 + lrng() * 0.6, sy: 0.65 + lrng() * 0.6, sz: 0.65 + lrng() * 0.6,
      });
    }
  }
  const denseTints = dense.map(() => {
    const t = new THREE.Color(PALETTE.foam);
    t.lerp(_c2.set(lrng() < 0.5 ? PALETTE.sand : PALETTE.grassDeep), lrng() * 0.2);
    return t;
  });
  const denseMesh = instanced(blade, mat, dense, denseTints, {});
  if (denseMesh) scene.add(denseMesh);
}

export function scatterCampGrass(scene) {
  const rng = createRandom(1103);
  const mat = vegetationMaterial();
  const blade = makeBladeGeo();
  const spots = [];
  for (let i = 0; i < 260; i++) {
    const a = rng() * Math.PI * 2;
    const r = 3.5 + rng() * 9.5;
    const x = FIRE.x + Math.cos(a) * r;
    const z = FIRE.z + Math.sin(a) * r;
    if (Math.hypot(x, z) > 54) continue;
    spots.push({
      x, y: heightAt(x, z) + 0.18, z,
      ry: rng() * Math.PI * 2, rx: (rng() * 2 - 1) * 0.15, rz: (rng() * 2 - 1) * 0.15,
      sx: 0.6 + rng() * 0.4, sy: 0.55 + rng() * 0.4, sz: 0.6 + rng() * 0.4,
    });
  }
  // Detail pass 2: a denser inner apron (2.2-8 m) of slightly smaller
  // tufts — the camp is where every camera lives, and at the old density
  // the foreground tufts were individually countable. Same local stream:
  // the original ring's positions are dealt first, exactly as before
  // (only its tint draws shift later in this private stream).
  for (let i = 0; i < 240; i++) {
    const a = rng() * Math.PI * 2;
    const r = 2.2 + Math.sqrt(rng()) * 5.8;
    const x = FIRE.x + Math.cos(a) * r;
    const z = FIRE.z + Math.sin(a) * r;
    if (Math.hypot(x, z) > 54) continue;
    spots.push({
      x, y: heightAt(x, z) + 0.18, z,
      ry: rng() * Math.PI * 2, rx: (rng() * 2 - 1) * 0.15, rz: (rng() * 2 - 1) * 0.15,
      sx: 0.5 + rng() * 0.35, sy: 0.5 + rng() * 0.35, sz: 0.5 + rng() * 0.35,
    });
  }
  const tints = spots.map(() => {
    const t = new THREE.Color(PALETTE.foam);
    t.lerp(_c2.set(PALETTE.sand), rng() * 0.15);
    return t;
  });
  const mesh = instanced(blade, mat, spots, tints, {});
  if (mesh) scene.add(mesh);
}
