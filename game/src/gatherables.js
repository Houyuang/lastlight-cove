// Gatherables — resource point factories + harvest feedback hooks.
// Each node: { kind, res, yield, mesh, pos, remaining, highlight }.
import * as THREE from '../vendor/three.module.min.js';
import { PALETTE } from './palette.js';
import { heightAt } from './terrain.js';
import { createRandom } from './random.js';

function std(color, o = {}) { return new THREE.MeshStandardMaterial({ color, roughness: 0.9, ...o }); }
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
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 2.2, 7), std(0x4a3626));
    trunk.position.y = 1.1; trunk.castShadow = true; g.add(trunk);
    const tiers = [[1.6, 2.0, 2.2], [1.2, 1.8, 3.6], [0.8, 1.5, 4.8]];
    for (const [r, h, yy] of tiers) {
      const c = new THREE.Mesh(new THREE.ConeGeometry(r, h, 8), std(rng() > 0.5 ? PALETTE.pine : PALETTE.pineDark));
      c.position.y = yy; c.castShadow = true; g.add(c);
    }
  } else if (kind === 'stone') {
    res = 'stone'; yld = 2;
    const m = std(PALETTE.rock, { flatShading: true });
    for (let i = 0; i < 3; i++) {
      const b = new THREE.Mesh(new THREE.IcosahedronGeometry(0.4 + rng() * 0.35, 0), m);
      b.position.set((rng() - 0.5) * 0.8, 0.25, (rng() - 0.5) * 0.8);
      b.castShadow = true; b.receiveShadow = true; g.add(b);
    }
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
