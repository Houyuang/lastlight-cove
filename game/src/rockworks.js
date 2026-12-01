// Rockworks: cliffs / boulder piles — lathe columns + vertex-colour strata.
import * as THREE from '../vendor/three.module.min.js';
import { PALETTE } from './palette.js';
import { heightAt } from './terrain.js';
import { colour } from './vegetation.js';
import { rockTexture, woodTexture } from './textures.js';

// 纹理单例（质感升级 2026-12-01）：岩面细节纹理乘顶点色/平色，木纹贴沉船构件
let _rockTex = null, _woodTex = null;
const rockTex = () => (_rockTex ??= rockTexture());
const woodTex = () => (_woodTex ??= woodTexture());

export function cliffRock(x, z, s, rng) {
  const pts = [];
  for (let i = 0; i <= 6; i++) {
    const t = i / 6;
    pts.push(new THREE.Vector2(0.2 + (1 - t) * 0.9 * (0.85 + rng() * 0.3), t * 2.6));
  }
  const geo = new THREE.LatheGeometry(pts, 7);
  colour(geo, rng() > 0.5 ? PALETTE.rock : PALETTE.rockDark);
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, map: rockTex(), roughness: 1, flatShading: true }));
  mesh.position.set(x, heightAt(x, z) - 0.2, z);
  mesh.scale.setScalar(s);
  mesh.rotation.y = rng() * Math.PI * 2;
  mesh.castShadow = true; mesh.receiveShadow = true;
  return mesh;
}
export function boulderPile(x, z, rng, n = 4) {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: PALETTE.rock, map: rockTex(), roughness: 1, flatShading: true });
  const mat2 = new THREE.MeshStandardMaterial({ color: PALETTE.rockDark, map: rockTex(), roughness: 1, flatShading: true });
  for (let i = 0; i < n; i++) {
    const r = 0.35 + rng() * 0.6;
    const b = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 0), i % 2 ? mat : mat2);
    b.position.set((rng() - 0.5) * 1.6, r * 0.55, (rng() - 0.5) * 1.6);
    b.rotation.set(rng() * 3, rng() * 3, rng() * 3);
    b.castShadow = true; b.receiveShadow = true;
    g.add(b);
  }
  g.position.set(x, heightAt(x, z), z);
  return g;
}
export function shipwreck(x, z, rng) {
  // 滩头沉船残骸：断裂船肋 + 斜船板
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x8a6a4c, map: woodTex(), roughness: 0.95 });
  const wood2 = new THREE.MeshStandardMaterial({ color: 0xb08c62, map: woodTex(), roughness: 0.95 });
  for (let i = 0; i < 6; i++) {
    const rib = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.2 + rng() * 1.2, 0.18), wood);
    rib.position.set(-2.4 + i * 0.95, 0.9, 0);
    rib.rotation.z = -0.5 + i * 0.06;
    rib.castShadow = true;
    g.add(rib);
  }
  const hull = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.25, 2.2), wood2);
  hull.position.set(0, 0.35, 0.4); hull.rotation.x = 0.25; hull.rotation.z = 0.08;
  hull.castShadow = true; hull.receiveShadow = true;
  g.add(hull);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.13, 3.4, 6), wood);
  mast.position.set(1.6, 1.6, -0.3); mast.rotation.z = 0.5; mast.castShadow = true;
  g.add(mast);
  g.position.set(x, heightAt(x, z) + 0.1, z);
  g.rotation.y = rng() * Math.PI;
  return g;
}
