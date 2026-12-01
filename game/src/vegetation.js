// Vegetation — pine forest, meadow grass, camp grass ring.
//
// The pine is built the way a pine is actually put together (construction
// card 3): a segmented, slightly wandering trunk; whorls of two-segment
// branches that rise then droop; leaf pads sitting on the outer two-thirds of
// each branch, never at its root; dead stubs below the lowest whorl. The
// silhouette must show >= 4 gaps between whorls — a smooth cone outline is
// the failure this builder exists to replace. One template geometry is built
// once and instanced across the forest; per-face tint and per-tree colour
// jitter keep the instances from reading as clones.
import * as THREE from '../vendor/three.module.min.js';
import { PALETTE } from './palette.js';
import { createRandom } from './random.js';
import { heightAt } from './terrain.js';

// Paint every vertex of a geometry one palette colour (shared helper —
// rockworks paints its lathe columns with this).
export function colour(geo, hex, jitter = 0, rng = null) {
  const c = new THREE.Color(hex);
  const n = geo.attributes.position.count;
  const arr = new Float32Array(n * 3);
  const rand = rng ?? Math.random;
  for (let i = 0; i < n; i++) {
    const j = jitter ? 1 + (rand() - 0.5) * 2 * jitter : 1;
    arr[i * 3] = c.r * j; arr[i * 3 + 1] = c.g * j; arr[i * 3 + 2] = c.b * j;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

// A tapered tube between two points, as a mergeable part.
function tubePart(a, b, r1, r2, radial = 6) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const geo = new THREE.CylinderGeometry(r2, r1, len, radial, 1);
  geo.translate(0, len / 2, 0);
  const quat = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0), dir.normalize());
  const matrix = new THREE.Matrix4().compose(a, quat, new THREE.Vector3(1, 1, 1));
  return { geo, matrix };
}
// Merge parts ({geo, matrix?, color?}) into one non-indexed geometry with
// position / normal / uv / color attributes.
function mergeParts(parts) {
  let total = 0;
  const ready = parts.map((p) => {
    const g = p.geo.index ? p.geo.toNonIndexed() : p.geo;
    if (p.matrix) g.applyMatrix4(p.matrix);
    total += g.attributes.position.count;
    return { g, color: new THREE.Color(p.color ?? 0xffffff) };
  });
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3);
  const uv = new Float32Array(total * 2), col = new Float32Array(total * 3);
  let o = 0;
  for (const { g, color } of ready) {
    const pa = g.attributes.position, na = g.attributes.normal, ua = g.attributes.uv;
    pos.set(pa.array, o * 3); nor.set(na.array, o * 3);
    if (ua) uv.set(ua.array, o * 2);
    for (let i = 0; i < pa.count; i++) {
      col[(o + i) * 3] = color.r; col[(o + i) * 3 + 1] = color.g; col[(o + i) * 3 + 2] = color.b;
    }
    o += pa.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}
// Per-face tint (seeded, +-amount) — one flat colour per triangle is what
// keeps a low-poly crown from reading as a plastic cone.
function tintFaces(geo, rng, amount) {
  const col = geo.attributes.color;
  for (let f = 0; f < col.count; f += 3) {
    const j = 1 + (rng() - 0.5) * 2 * amount;
    for (let k = 0; k < 3; k++) {
      col.setXYZ(f + k, col.getX(f + k) * j, col.getY(f + k) * j, col.getZ(f + k) * j);
    }
  }
  col.needsUpdate = true;
}
// Darken by height: canopy undersides sit in their own shade (0.85 at the
// bottom of the crown, full colour at the top).
function shadeByHeight(geo, y0, y1, floor) {
  const pos = geo.attributes.position, col = geo.attributes.color;
  for (let i = 0; i < pos.count; i++) {
    const u = Math.min(1, Math.max(0, (pos.getY(i) - y0) / (y1 - y0)));
    const j = floor + (1 - floor) * u;
    col.setXYZ(i, col.getX(i) * j, col.getY(i) * j, col.getZ(i) * j);
  }
  col.needsUpdate = true;
}

// One pine, built once: { wood, crown } template geometries.
// Trunk: 5 stacked tapered rings whose centres wander 0.02-0.05 m a ring,
// bottom ring flared 1.35x into a root plate. Branches: 6 whorls, spacing
// closing upward (1.4 m -> 0.7 m), 3-5 branches a whorl, each branch two
// segments — out and up 15 degrees, then the tip droops 20 degrees. Leaf
// pads (flattened, vertex-jittered icosahedra) ride the outer two-thirds of
// the drooping segment only. Two or three bare stubs below the first whorl.
export function makePineGeometries(rng) {
  const wood = [], crown = [];
  const ringR = [0.21, 0.165, 0.125, 0.09, 0.062, 0.04];
  const ringY = [0, 1.15, 2.3, 3.4, 4.45, 5.4];
  const centres = [new THREE.Vector3(0, 0, 0)];
  for (let i = 0; i < 5; i++) {
    const next = new THREE.Vector3(
      centres[i].x + (rng() - 0.5) * 0.09, ringY[i + 1], centres[i].z + (rng() - 0.5) * 0.09);
    centres.push(next);
    wood.push(tubePart(
      new THREE.Vector3(centres[i].x, ringY[i], centres[i].z), next,
      ringR[i] * (i === 0 ? 1.35 : 1), ringR[i + 1], 7));
  }
  const trunkAt = (y) => {
    for (let i = 0; i < 5; i++) {
      if (y <= ringY[i + 1]) {
        const u = (y - ringY[i]) / (ringY[i + 1] - ringY[i]);
        return new THREE.Vector3().lerpVectors(centres[i], centres[i + 1], u);
      }
    }
    return centres[5].clone();
  };
  const pine = new THREE.Color(PALETTE.pine), pineDark = new THREE.Color(PALETTE.pineDark);
  const whorlY = [2.2, 3.05, 3.8, 4.45, 5.0, 5.45];
  whorlY.forEach((wy, wi) => {
    const n = 3 + Math.floor(rng() * 3);
    const baseA = rng() * Math.PI * 2;
    const reach = 1.75 * (1 - wi * 0.13);
    const start = trunkAt(wy);
    for (let b = 0; b < n; b++) {
      const a = baseA + (b / n) * Math.PI * 2 + (rng() - 0.5) * 0.45;
      const dx = Math.cos(a), dz = Math.sin(a);
      const mid = new THREE.Vector3(
        start.x + dx * reach * 0.55, wy + reach * 0.55 * 0.27, start.z + dz * reach * 0.55);
      const end = new THREE.Vector3(
        mid.x + dx * reach * 0.48, mid.y - reach * 0.48 * 0.36, mid.z + dz * reach * 0.48);
      wood.push(tubePart(start, mid, 0.028, 0.017, 5));
      wood.push(tubePart(mid, end, 0.017, 0.007, 5));
      // leaf pads on the outer two-thirds of the drooping segment
      for (const t of [0.35, 0.7, 1.0]) {
        const c = new THREE.Vector3().lerpVectors(mid, end, t);
        c.x += (rng() - 0.5) * 0.22; c.z += (rng() - 0.5) * 0.22; c.y += (rng() - 0.5) * 0.1;
        const pad = new THREE.IcosahedronGeometry(0.42 + rng() * 0.26, 0);
        const pp = pad.attributes.position;
        for (let vi = 0; vi < pp.count; vi++) {
          const j = 1 + (rng() - 0.5) * 0.24; // +-12% vertex jitter along each axis
          pp.setXYZ(vi, pp.getX(vi) * j, pp.getY(vi) * 0.5 * j, pp.getZ(vi) * j);
        }
        pad.computeVertexNormals();
        const m = new THREE.Matrix4().compose(c,
          new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rng() * Math.PI * 2, 0)),
          new THREE.Vector3(1.15, 1, 1.15));
        crown.push({ geo: pad, matrix: m, color: new THREE.Color().lerpColors(pine, pineDark, rng() * 0.7) });
      }
    }
  });
  // dead stubs below the lowest whorl — the tree's age, written on the trunk
  for (let i = 0; i < 3; i++) {
    const sy = 1.1 + rng() * 0.9, a = rng() * Math.PI * 2, s = trunkAt(sy);
    wood.push(tubePart(s,
      new THREE.Vector3(s.x + Math.cos(a) * 0.3, sy - 0.14, s.z + Math.sin(a) * 0.3),
      0.016, 0.007, 5));
  }
  const woodGeo = mergeParts(wood);
  const crownGeo = mergeParts(crown);
  tintFaces(crownGeo, createRandom(99173), 0.10);
  shadeByHeight(crownGeo, 2.0, 5.6, 0.85);
  return { wood: woodGeo, crown: crownGeo };
}

// Plant the forest: one instanced pair (trunks / crowns) over the north
// woods and the island's green band, clear of the camp, the cape, the sea —
// and clear of the four shot cameras and the cover view corridor, so no
// tree ever stands between a submission camera and its subject.
const CAM_CLEAR = [
  { x: -15.7, z: 2.1, r: 6.5 }, // cover camera
  { x: -31.5, z: -6.5, r: 5 }, // gather camera
  { x: -11, z: 6, r: 5 }, // dusk camera
  { x: -8, z: 10, r: 4.5 }, // night camera
];
function nearSegment(x, z, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const u = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(x - (ax + dx * u), z - (az + dz * u));
}
export function plantForest(scene, rng, textures) {
  const { wood, crown } = makePineGeometries(createRandom(5150));
  const spots = [];
  let guard = 0;
  while (spots.length < 46 && guard++ < 900) {
    const x = -36 + rng() * 66, z = -46 + rng() * 58;
    if (Math.hypot(x + 2, z - 2) < 11) continue; // camp clearing
    if (Math.hypot(x - 34, z + 38) < 7) continue; // beacon cape
    if (heightAt(x, z) < 0.7) continue; // not in the sea
    if (CAM_CLEAR.some((c) => Math.hypot(x - c.x, z - c.z) < c.r)) continue;
    if (nearSegment(x, z, -15.7, 2.1, -2, -6) < 5) continue; // cover corridor
    if (spots.some((s) => Math.hypot(s.x - x, s.z - z) < 3.4)) continue;
    spots.push({ x, z, s: 0.8 + rng() * 0.5, rot: rng() * Math.PI * 2 });
  }
  const woodIM = new THREE.InstancedMesh(wood,
    new THREE.MeshStandardMaterial({ map: textures.bark, roughness: 1 }), spots.length);
  const crownIM = new THREE.InstancedMesh(crown,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true }), spots.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const v = new THREE.Vector3(), sc = new THREE.Vector3();
  const jr = createRandom(777001);
  spots.forEach((s, i) => {
    e.set(0, s.rot, 0); q.setFromEuler(e);
    v.set(s.x, heightAt(s.x, s.z) - 0.15, s.z);
    sc.set(s.s, s.s * (0.92 + jr() * 0.16), s.s);
    m.compose(v, q, sc);
    woodIM.setMatrixAt(i, m); crownIM.setMatrixAt(i, m);
    const t = 0.85 + jr() * 0.23; // per-tree brightness / warmth jitter
    crownIM.setColorAt(i, new THREE.Color(t, t * (0.97 + jr() * 0.06), t));
  });
  woodIM.castShadow = true; crownIM.castShadow = true;
  scene.add(woodIM, crownIM);
  return spots;
}

// Camp grass ring: 250 short, thin, deep-green blades within 30 m of the
// camp, biased to the south-west quadrant the dusk camera looks across, only
// where the ground is high camp plateau. Fixed seed: the ring is set
// dressing, not worldgen.
export function scatterCampGrass(scene) {
  const rng = createRandom(92041);
  const blade = new THREE.ConeGeometry(0.05, 0.4, 5);
  blade.translate(0, 0.2, 0);
  const mat = new THREE.MeshStandardMaterial({ color: PALETTE.grassDeep, roughness: 1 });
  const spots = [];
  let guard = 0;
  while (spots.length < 250 && guard++ < 4000) {
    const a = rng() * Math.PI * 2, r = 3 + rng() * 27;
    const x = -2 + Math.cos(a) * r, z = 2 + Math.sin(a) * r;
    if (rng() > 0.4 && !(x < -2 && z > 2)) continue; // 60% toward the SW quadrant
    if (heightAt(x, z) < 4.6) continue;
    spots.push({ x, z });
  }
  const im = new THREE.InstancedMesh(blade, mat, spots.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const v = new THREE.Vector3(), sc = new THREE.Vector3();
  spots.forEach((s, i) => {
    e.set((rng() - 0.5) * 0.3, rng() * Math.PI * 2, (rng() - 0.5) * 0.3); q.setFromEuler(e);
    const k = 0.7 + rng() * 0.5;
    v.set(s.x, heightAt(s.x, s.z), s.z); sc.set(k, k, k);
    m.compose(v, q, sc);
    im.setMatrixAt(i, m);
  });
  scene.add(im);
  return im;
}

// Meadow grass: a light scatter over the island's green band so open ground
// is never a flat colour field.
export function scatterMeadow(scene, rng) {
  const blade = new THREE.ConeGeometry(0.06, 0.5, 5);
  blade.translate(0, 0.25, 0);
  const mat = new THREE.MeshStandardMaterial({ color: PALETTE.grassBlade, roughness: 1 });
  const spots = [];
  let guard = 0;
  while (spots.length < 700 && guard++ < 6000) {
    const x = -52 + rng() * 104, z = -52 + rng() * 104;
    const h = heightAt(x, z);
    if (h < 1.2 || h > 4.6) continue;
    if (Math.hypot(x + 2, z - 2) < 4) continue;
    spots.push({ x, z });
  }
  const im = new THREE.InstancedMesh(blade, mat, spots.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const v = new THREE.Vector3(), sc = new THREE.Vector3();
  spots.forEach((s, i) => {
    e.set((rng() - 0.5) * 0.35, rng() * Math.PI * 2, (rng() - 0.5) * 0.35); q.setFromEuler(e);
    const k = 0.8 + rng() * 0.7;
    v.set(s.x, heightAt(s.x, s.z), s.z); sc.set(k, k, k);
    m.compose(v, q, sc);
    im.setMatrixAt(i, m);
  });
  scene.add(im);
  return im;
}
