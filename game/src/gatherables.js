// Gatherables — resource point factories + harvest feedback hooks.
// Each node: { kind, res, yield, mesh, pos, remaining, highlight }.
import * as THREE from '../vendor/three.module.min.js';
import { PALETTE } from './palette.js';
import { heightAt } from './terrain.js';
import { createRandom } from './random.js';

function std(color, o = {}) { return new THREE.MeshStandardMaterial({ color, roughness: 0.9, ...o }); }

// Rock geometry, pass 3: detail-3 icosahedron displaced by LAYERED trig
// noise on the unit direction (position-pure, so duplicated verts share
// the displacement — no cracks): a low octave shapes the boulder, a mid
// octave cuts real stone relief into the surface, a fine octave is grain.
// Pass 2 welded everything into fully smooth normals and the rocks read
// as rubber eggs — round silhouette, no crease, uniform tint. So normals
// are now built with a crease split: corners at one position whose face
// normals agree within ~27° share an area-weighted averaged normal
// (smooth), wider disagreements split the vertex and keep a true shading
// edge. Tint: the baked base AO and fine position-hash grain stay, plus
// low-frequency stone mottling that swings the multiplier between the
// palette rockDark ratio (damped) and a pale warm ratio (sand over rock,
// damped) — darker and lichened patches, all derived from PALETTE.
const CREASE_COS = Math.cos(0.47); // ≈27°
function rockGeo(r, seed) {
  const geo = new THREE.IcosahedronGeometry(r, 3);
  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const cRock = new THREE.Color(PALETTE.rock), cDark = new THREE.Color(PALETTE.rockDark), cSand = new THREE.Color(PALETTE.sand);
  const darkT = [1 + (cDark.r / cRock.r - 1) * 0.55, 1 + (cDark.g / cRock.g - 1) * 0.55, 1 + (cDark.b / cRock.b - 1) * 0.55];
  const paleT = [1 + (cSand.r / cRock.r - 1) * 0.28, 1 + (cSand.g / cRock.g - 1) * 0.28, 1 + (cSand.b / cRock.b - 1) * 0.28];
  for (let i = 0; i < pos.count; i++) {
    let px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
    const dx = px / r, dy = py / r, dz = pz / r;
    const lo = Math.sin(dx * 2.3 + seed * 1.3) * 0.30
      + Math.sin(dy * 2.9 - dz * 1.9 + seed * 0.7) * 0.26
      + Math.sin(dz * 2.5 + dx * 1.6 - seed) * 0.24;
    const mid = Math.sin(dx * 6.4 + dy * 3.4 + seed * 2.1) * 0.34
      + Math.sin(dy * 7.3 - dz * 4.9 + seed * 1.1) * 0.30
      + Math.sin(dz * 8.1 + dx * 4.2 - seed * 0.4) * 0.26;
    const fine = Math.sin((dx - dy) * 11.7 + seed * 2.9) * 0.16
      + Math.sin(dx * 15.1 + dy * 12.7 - dz * 13.3 + seed * 3.7) * 0.10;
    const k = 1 + lo * 0.13 + mid * 0.145 + fine * 0.03;
    px *= k; py *= k; pz *= k;
    pos.setXYZ(i, px, py, pz);
    // Tint is a pure function of position, so duplicated verts agree and
    // the crease build below keeps colour seamless across splits.
    const mp = Math.sin(dx * 2.6 + seed * 3.3) * 0.5
      + Math.sin(dy * 3.4 - dz * 2.2 + seed * 1.9) * 0.35
      + Math.sin(dz * 2.9 + dx * 1.8 - seed * 0.8) * 0.3;
    const t = Math.max(0, Math.min(1, 0.5 + mp * 0.55));
    const fh = Math.sin(px * 127.1 + py * 311.7 + pz * 74.7 + seed * 11.3) * 43758.5453;
    const ft = 0.95 + (fh - Math.floor(fh)) * 0.1;
    const h01 = Math.max(0, Math.min(1, (py / r) * 0.5 + 0.5));
    const ao = 0.44 + 0.56 * Math.pow(h01, 1.25);
    for (let c = 0; c < 3; c++) col[i * 3 + c] = ao * ft * (darkT[c] + (paleT[c] - darkT[c]) * t);
  }
  // Crease-split normal build over the displaced soup: group corners by
  // position; a corner joins the first cluster whose summed face normal
  // it agrees with (cos >= CREASE_COS), else opens a new cluster. Each
  // cluster emits one vertex carrying the cluster's averaged normal.
  const pa = geo.attributes.position.array;
  const groups = new Map();
  const verts = [], cols = [], norms = [], idx = new Uint32Array(pos.count);
  for (let f = 0; f < pos.count; f += 3) {
    const ax = pa[f * 3], ay = pa[f * 3 + 1], az = pa[f * 3 + 2];
    const bx = pa[(f + 1) * 3], by = pa[(f + 1) * 3 + 1], bz = pa[(f + 1) * 3 + 2];
    const cx = pa[(f + 2) * 3], cy = pa[(f + 2) * 3 + 1], cz = pa[(f + 2) * 3 + 2];
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl; ny /= nl; nz /= nl;
    const area = nl * 0.5;
    for (let c = 0; c < 3; c++) {
      const vi = f + c;
      const key = pa[vi * 3].toFixed(4) + ',' + pa[vi * 3 + 1].toFixed(4) + ',' + pa[vi * 3 + 2].toFixed(4);
      let g = groups.get(key);
      if (!g) { g = []; groups.set(key, g); }
      let cl = null;
      for (const cand of g) {
        const il = Math.hypot(cand.nx, cand.ny, cand.nz) || 1;
        if ((cand.nx * nx + cand.ny * ny + cand.nz * nz) / il >= CREASE_COS) { cl = cand; break; }
      }
      if (!cl) {
        cl = { nx: 0, ny: 0, nz: 0, id: verts.length / 3 };
        g.push(cl);
        verts.push(pa[vi * 3], pa[vi * 3 + 1], pa[vi * 3 + 2]);
        cols.push(col[vi * 3], col[vi * 3 + 1], col[vi * 3 + 2]);
        norms.push(0, 0, 0);
      }
      cl.nx += nx * area; cl.ny += ny * area; cl.nz += nz * area;
      norms[cl.id * 3] = cl.nx; norms[cl.id * 3 + 1] = cl.ny; norms[cl.id * 3 + 2] = cl.nz;
      idx[vi] = cl.id;
    }
  }
  for (let i = 0; i < norms.length; i += 3) {
    const l = Math.hypot(norms[i], norms[i + 1], norms[i + 2]) || 1;
    norms[i] /= l; norms[i + 1] /= l; norms[i + 2] /= l;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(norms, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

// Needle cluster for the harvest pine: flattened icosahedron displaced by
// position-hash jitter (same position -> same jitter, no cracks),
// per-vertex tint — dark base, lit top, warm flecks — the same visual
// language as the forest pines in vegetation.js.
function pineClusterGeo(rng, size) {
  const geo = new THREE.IcosahedronGeometry(size, 1);
  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const cDark = new THREE.Color(PALETTE.pineDark), cMid = new THREE.Color(PALETTE.pine);
  const cWarm = new THREE.Color(PALETTE.reed), tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
    const h = Math.sin(px * 127.1 + py * 311.7 + pz * 74.7) * 43758.5453;
    const hf = h - Math.floor(h);
    const j = 1 + (hf - 0.5) * 0.38;
    pos.setXYZ(i, px * j, py * j * 0.9, pz * j);
    const t = Math.max(0, Math.min(1, (py / size) * 0.5 + 0.5));
    tmp.copy(cDark).lerp(cMid, 0.6 + 0.55 * t);
    if (rng() < 0.18) tmp.lerp(cWarm, 0.3);
    tmp.multiplyScalar(1.08 + hf * 0.12);
    col[i * 3] = tmp.r; col[i * 3 + 1] = tmp.g; col[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.scale(1, 0.62, 1);
  geo.computeVertexNormals();
  return geo;
}
export function makeNode(kind, x, z, rng) {
  const y = heightAt(x, z);
  const g = new THREE.Group();
  let res = 'wood', yld = 3, label = kind;
  if (kind === 'driftwood') {
    res = 'wood'; yld = 3;
    const m = std(PALETTE.driftwood);
    for (let i = 0; i < 3; i++) {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 1.8 + rng() * 0.8, 7), m);
      log.rotation.set(Math.PI / 2, 0, rng() * 1.2 - 0.6);
      log.position.set((rng() - 0.5) * 0.5, 0.16, (rng() - 0.5) * 0.5);
      log.castShadow = true; log.receiveShadow = true;
      g.add(log);
    }
  } else if (kind === 'pine') {
    res = 'wood'; yld = 3;
    // Trunk built like the forest pines' (detail pass 2): 11 radial
    // segments instead of a 7-sided prism, taper, a slight hash bend,
    // root flare, and a driftwood vertex-colour gradient with hash
    // jitter — no flat band, no bare-hex material. Pure position/hash
    // work: this branch's shared-stream use stays the 3 parity calls
    // below, exactly as before.
    const trunkGeo = new THREE.CylinderGeometry(0.13, 0.27, 2.2, 11, 4, false);
    {
      const tp = trunkGeo.attributes.position;
      const tc = new Float32Array(tp.count * 3);
      const cDark = new THREE.Color(PALETTE.driftwood).multiplyScalar(0.55);
      const cTop = new THREE.Color(PALETTE.driftwood).multiplyScalar(0.92);
      const tmp = new THREE.Color();
      for (let i = 0; i < tp.count; i++) {
        const vx = tp.getX(i), vy = tp.getY(i), vz = tp.getZ(i);
        const t = (vy + 1.1) / 2.2;
        const bend = Math.sin(t * Math.PI * 0.5) * 0.07;
        const flare = t < 0.16 ? 1 + (0.16 - t) * 2.2 : 1;
        tp.setXYZ(i, vx * flare + bend, vy, vz * flare);
        const hh = Math.sin(vx * 127.1 + vy * 311.7 + vz * 74.7) * 43758.5453;
        tmp.copy(cDark).lerp(cTop, t).multiplyScalar(0.9 + (hh - Math.floor(hh)) * 0.2);
        tc[i * 3] = tmp.r; tc[i * 3 + 1] = tmp.g; tc[i * 3 + 2] = tmp.b;
      }
      trunkGeo.setAttribute('color', new THREE.BufferAttribute(tc, 3));
      trunkGeo.computeVertexNormals();
    }
    const trunk = new THREE.Mesh(trunkGeo, std(PALETTE.driftwood, { vertexColors: true, roughness: 0.95 }));
    trunk.position.y = 1.1; trunk.castShadow = true; g.add(trunk);
    // Canopy of displaced needle clusters — the old three stacked
    // ConeGeometry tiers read as a geometry-set pine. Visuals run on a
    // LOCAL rng so node placement is untouched; the 3 shared-rng calls
    // below are stream parity with the old tiers' colour picks (later
    // nodes' positions are dealt from this stream).
    rng(); rng(); rng();
    const vrng = createRandom(517 + Math.floor(Math.abs(x * 13 + z * 7)));
    const cm = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.9 });
    const tiers = [[1.5, 2.2], [1.2, 3.4], [0.82, 4.5]];
    for (const [r, yy] of tiers) {
      const core = new THREE.Mesh(pineClusterGeo(vrng, r * 0.78), cm);
      core.position.y = yy; core.castShadow = true; g.add(core);
      for (let s = 0; s < 3; s++) {
        const cl = new THREE.Mesh(pineClusterGeo(vrng, r * (0.5 + vrng() * 0.18)), cm);
        const a = (s / 3) * Math.PI * 2 + vrng() * 1.3;
        cl.position.set(Math.cos(a) * r * 0.42, yy + (vrng() * 2 - 1) * 0.24, Math.sin(a) * r * 0.42);
        cl.rotation.set((vrng() - 0.5) * 0.5, vrng() * Math.PI, (vrng() - 0.5) * 0.5);
        cl.castShadow = true; g.add(cl);
      }
    }
    const tip = new THREE.Mesh(pineClusterGeo(vrng, 0.46), cm);
    tip.position.y = 5.35; tip.scale.set(0.8, 1.3, 0.8); tip.castShadow = true; g.add(tip);
  } else if (kind === 'stone') {
    res = 'stone'; yld = 2;
    // No flatShading: rockGeo ships crease-split normals (smooth within
    // ~27°, true edges past it); the shader's derivative-flat normals
    // were the round-1 facet read itself.
    const m = std(PALETTE.rock, { vertexColors: true });
    const rocks = [];
    for (let i = 0; i < 3; i++) {
      const r = 0.4 + rng() * 0.35;
      const b = new THREE.Mesh(rockGeo(r, x * 3.1 + z * 1.7 + i * 2.3), m);
      const h = Math.sin((x + i * 7.3) * 12.9 + (z - i * 3.1) * 78.2) * 43758.5453;
      const hf = h - Math.floor(h);
      b.scale.set(0.85 + hf * 0.35, 0.68 + hf * 0.3, 0.85 + (1 - hf) * 0.35);
      // Stream parity: exactly the old 3 calls per rock (radius, x, z),
      // dealt in the old order; the stacking below is derived from these
      // values + the position hash only.
      const ox = (rng() - 0.5) * 0.8, oz = (rng() - 0.5) * 0.8;
      rocks.push({ b, r, hf, ox, oz });
    }
    // Arrange as one stacked group, not three marbles in a row: the main
    // boulder grounded, the second leaning onto its shoulder (deep
    // overlap, never floating), the third wedged at the base.
    const [main, lean, wedge] = rocks;
    main.b.position.set(main.ox, main.r * main.b.scale.y * 0.55, main.oz);
    main.b.rotation.y = main.hf * Math.PI * 2;
    lean.b.position.set(
      main.ox + lean.ox * 0.4 + (lean.hf - 0.5) * 0.3,
      main.r * main.b.scale.y * 0.95 + lean.r * lean.b.scale.y * 0.3,
      main.oz + lean.oz * 0.4 + (0.5 - lean.hf) * 0.3);
    lean.b.rotation.set((lean.hf - 0.5) * 0.5, lean.hf * Math.PI * 2, (0.5 - lean.hf) * 0.4);
    wedge.b.position.set(
      main.ox + wedge.ox * 0.7 + 0.45,
      wedge.r * wedge.b.scale.y * 0.5,
      main.oz + wedge.oz * 0.7 - 0.2);
    wedge.b.rotation.y = wedge.hf * Math.PI * 2;
    for (const { b } of rocks) { b.castShadow = true; b.receiveShadow = true; g.add(b); }
  } else if (kind === 'reed') {
    res = 'fibre'; yld = 2;
    const m = std(PALETTE.reed);
    for (let i = 0; i < 9; i++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.07, 1.5 + rng() * 0.7, 0.02), m);
      blade.position.set((rng() - 0.5) * 1.2, 0.85, (rng() - 0.5) * 1.2);
      blade.rotation.z = (rng() - 0.5) * 0.25;
      blade.castShadow = true; g.add(blade);
    }
  } else if (kind === 'kelp') {
    res = 'kelp'; yld = 2;
    const m = std(PALETTE.kelp);
    for (let i = 0; i < 5; i++) {
      const s = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.08, 0.9 + rng() * 0.5), m);
      s.position.set((rng() - 0.5) * 1.4, 0.08, (rng() - 0.5) * 1.4);
      s.rotation.y = rng() * 3; s.receiveShadow = true; g.add(s);
    }
  } else if (kind === 'berry') {
    res = 'berry'; yld = 2;
    const bush = new THREE.Mesh(new THREE.IcosahedronGeometry(0.7, 0), std(0x3f6a2e));
    bush.position.y = 0.5; bush.castShadow = true; g.add(bush);
    const bm = std(PALETTE.berry, { emissive: 0x400a12, emissiveIntensity: 0.5 });
    for (let i = 0; i < 10; i++) {
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 5), bm);
      const a = rng() * Math.PI * 2;
      b.position.set(Math.cos(a) * 0.65, 0.35 + rng() * 0.5, Math.sin(a) * 0.65);
      g.add(b);
    }
  } else if (kind === 'glowcap') {
    res = 'glowcap'; yld = 1;
    const gm = new THREE.MeshStandardMaterial({ color: PALETTE.glowcap, emissive: PALETTE.glowcap, emissiveIntensity: 1.8, roughness: 0.4 });
    for (let i = 0; i < 4; i++) {
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.3, 7), gm);
      cap.position.set((rng() - 0.5) * 0.9, 0.15, (rng() - 0.5) * 0.9);
      g.add(cap);
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.18, 6), std(0xd8e8d8));
      stem.position.set(cap.position.x, 0.05, cap.position.z);
      g.add(stem);
    }
    const light = new THREE.PointLight(PALETTE.glowcap, 0.6, 4, 2);
    light.position.y = 0.4;
    g.add(light);
  }
  g.position.set(x, y, z);
  // highlight ring (resource points glow when near)
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.7, 0.85, 24),
    new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.06;
  g.add(ring);
  return { kind, res, yield: yld, label, group: g, pos: new THREE.Vector3(x, y, z), remaining: yld, ring, alive: true };
}
export function scatterNodes(rng) {
  const nodes = [];
  const put = (kind, x, z) => nodes.push(makeNode(kind, x, z, rng));
  // 西滩 driftwood + kelp
  for (let i = 0; i < 6; i++) put('driftwood', -30 + rng() * 18, -14 + rng() * 26);
  for (let i = 0; i < 5; i++) put('kelp', -38 + rng() * 20, -20 + rng() * 34);
  // 松林 pine + stone + berry
  for (let i = 0; i < 10; i++) put('pine', -28 + rng() * 34, -38 + rng() * 30);
  for (let i = 0; i < 6; i++) put('stone', -20 + rng() * 40, -30 + rng() * 44);
  for (let i = 0; i < 5; i++) put('berry', -24 + rng() * 30, -30 + rng() * 26);
  // 苇沼 reed + glowcap
  for (let i = 0; i < 8; i++) put('reed', 12 + rng() * 26, 12 + rng() * 22);
  for (let i = 0; i < 6; i++) put('glowcap', -8 + rng() * 30, 6 + rng() * 26);
  // 岬石
  for (let i = 0; i < 3; i++) put('stone', 26 + rng() * 14, -42 + rng() * 12);
  return nodes;
}
export { createRandom };
