// Island terrain: heightfield disc + biome vertex-colour cascade (sand -> grass -> rock)
// + wet band at the waterline. One merged mesh, texture multiplied by vertex colours.
import * as THREE from '../vendor/three.module.min.js';
import { PALETTE } from './palette.js';
import { createRandom } from './random.js';

export function heightAt(x, z) {
  const r = Math.hypot(x, z);
  const base = 3.2 * Math.max(0, 1 - r / 62) + 1.4 * Math.max(0, 1 - r / 34);
  const hills = Math.sin(x * 0.09 + 1.7) * Math.cos(z * 0.11 - 0.6) * 1.1
    + Math.sin(x * 0.23 - z * 0.17) * 0.35;
  const cape = 4.2 * Math.exp(-((x - 34) ** 2 + (z + 38) ** 2) / 180); // 灯塔岬高地
  const shore = -0.9 * Math.exp(-((r - 58) ** 2) / 26); // 滩面下沉
  return base + hills * Math.max(0, 1 - r / 70) + cape + shore;
}
export function createTerrain(textures) {
  const geo = new THREE.PlaneGeometry(150, 150, 110, 110);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const sand = new THREE.Color(PALETTE.sand), grass = new THREE.Color(PALETTE.grass);
  const grass2 = new THREE.Color(PALETTE.grassBright), rock = new THREE.Color(PALETTE.rock); // 草带加色度（#9cb468→#93b655，等明度）。注：曾试 #86b03e（更深更饱和）提 gather 饱和，但黄昏地面在 4-bit 量化里并成大块（dusk 色块 11.3%→17.1%），已回退；gather 饱和改由日天空带承担
  const rockDark = new THREE.Color(PALETTE.rockDark), wet = new THREE.Color(PALETTE.wetSand); // 湿带提亮 #8a6f4a→#a8895e
  const tmp = new THREE.Color();
  // ±4% 明度抖动（调研 #4：统一色大喊 programmer art，4% 噪声读作材质；独立种子，不扰动场景 rng 流）
  const jrng = createRandom(1337);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const h = heightAt(x, z);
    pos.setY(i, h);
    const r = Math.hypot(x, z);
    // 坡度规则（调研 #4）：陡坡 → 岩石（有限差分坡度，>0.45 起按 smoothstep 混入岩石色）
    const sl = Math.max(
      Math.abs(heightAt(x + 0.75, z) - heightAt(x - 0.75, z)) / 1.5,
      Math.abs(heightAt(x, z + 0.75) - heightAt(x, z - 0.75)) / 1.5);
    const rockMix = THREE.MathUtils.smoothstep(sl, 0.45, 0.9) * 0.7;
    // biome cascade by height + radius, with noise dither so bands never read as flat fills
    const n = Math.sin(x * 0.55 + z * 0.71) * 0.5 + Math.sin(x * 1.3 - z * 1.1) * 0.5;
    if (h < 0.35) tmp.copy(sand).lerp(wet, 0.4); // 湿带（提亮：0.55→0.4，封面前景不压暗）
    else if (h < 1.1) tmp.copy(sand).lerp(grass, 0.15 + 0.15 * n); // 前景滩面换更浅沙色带（0.25→0.15）
    else if (h < 3.4) tmp.copy(grass).lerp(grass2, 0.5 + 0.3 * n);
    else tmp.copy(rock).lerp(rockDark, 0.4 + 0.3 * n);
    if (r > 56) tmp.lerp(sand, 0.4);
    if (rockMix > 0) tmp.lerp(rock, rockMix);
    const j = 0.96 + jrng() * 0.08; // ±4% 明度抖动
    colors[i * 3] = tmp.r * j; colors[i * 3 + 1] = tmp.g * j; colors[i * 3 + 2] = tmp.b * j;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({
    map: textures.ground, vertexColors: true, roughness: 0.95, metalness: 0,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}
// Beach foam ring: a flat ring mesh hugging the waterline, animated in water.js via opacity.
export function createFoamRing() {
  const geo = new THREE.RingGeometry(55, 62, 72, 1);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    color: PALETTE.foam, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0.06;
  return mesh;
}
export { createRandom };
