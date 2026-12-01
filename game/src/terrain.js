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
    const rockMix = THREE.MathUtils.smoothstep(sl, 0.5, 0.85) * 0.7; // 带宽收窄（0.45–0.9 → 0.5–0.85，pass 3）
    // biome cascade by height + radius, with noise dither so bands never read as flat fills
    const n = Math.sin(x * 0.55 + z * 0.71) * 0.5 + Math.sin(x * 1.3 - z * 1.1) * 0.5;
    // Detail pass 2 — break the soft wash: the cascade's band edges were
    // smooth functions of h/r, so at distance the vertex colour read as
    // one soft halo under the texture's broken patches (two scales, two
    // languages). Band thresholds now take a zero-mean position-noise
    // offset (~20 m + ~6 m octaves), so no boundary survives as a smooth
    // curve; and a ~3 m mottle — the texture layer's own transition
    // scale — rides the mix factors, nesting the two scales into one.
    const bn = Math.sin(x * 0.33 + z * 0.47) * 0.62 + Math.sin(x * 1.13 - z * 0.89) * 0.38;
    const nm = Math.sin(x * 1.9 + z * 0.6) * Math.sin(z * 2.3 - x * 1.2);
    // Detail pass 3 — finish the soft wash: pass 2 broke the band edges
    // but the mix factors still swung gently around their means, so at
    // ~20 m the vertex colour read as one soft halo under the texture's
    // broken patches. hb takes a larger threshold offset plus a ~3 m
    // term (boundaries fragment at two scales), the grass mix swings
    // wider through a narrowed smoothstep, and the rock mix swings
    // wider around the same mean — large areas resolve into mid/small
    // patch groups, the texture layer's own language. Mix means are
    // unchanged, so no band gets net lighter or darker.
    const hb = h + bn * 0.34 + nm * 0.05;
    if (hb < 0.35) tmp.copy(sand).lerp(wet, 0.4); // 湿带（提亮：0.55→0.4，封面前景不压暗）
    else if (hb < 1.1) tmp.copy(sand).lerp(grass, Math.max(0, 0.16 + 0.22 * n + 0.12 * nm)); // 前景滩面换更浅沙色带（0.25→0.15）
    else if (hb < 3.4) tmp.copy(grass).lerp(grass2, THREE.MathUtils.smoothstep(0.5 + 0.36 * n + 0.24 * nm, 0.24, 0.76));
    else tmp.copy(rock).lerp(rockDark, Math.min(0.58, Math.max(0, 0.16 + 0.34 * n + 0.20 * nm))); // 高地岩色带提亮（0.4+0.3n→0.15+0.15n）：
    // 营地前景在 h≥3.4 的岩色带上，黄昏掠射红光下岩色乘成近黑红棕（帧面最大色块 21.6%、
    // 前景亮度仅 38）；地面纹理本身已是浅色，塌陷在顶点色乘数上，只能在此提亮。
    // 实机全时段高地同步提亮，属有意的地貌提亮，非分镜特例。
    if (r + bn * 1.6 > 56) tmp.lerp(sand, 0.4);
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
