// Vegetation: pine / reed / grass / bush builders + PCG scatter (generate -> filter ->
// transform). Pines are InstancedMesh; reeds and grass are merged geometry per patch.
import * as THREE from '../vendor/three.module.min.js';
import { PALETTE } from './palette.js';
import { createRandom } from './random.js';
import { heightAt } from './terrain.js';
import { barkTexture } from './textures.js';

// ---- 松树工厂（质感升级 2026-12-01）：树干独立挂树皮纹理；树冠四层错位叶簇 ----
// 抖动按角度连续函数（非逐顶点随机），锥面接缝不裂；几何用独立种子，不扰动场景 rng 流（森林布局不变）。
function jitterCone(geo, seed, amt = 0.10) {
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const r0 = Math.hypot(x, z);
    if (r0 < 0.01) continue;
    const a = Math.atan2(z, x);
    const k = 1 + amt * Math.sin(a * 3 + seed) + amt * 0.6 * Math.sin(a * 7 + y * 2.3 + seed * 1.7);
    pos.setX(i, x * k); pos.setZ(i, z * k);
    pos.setY(i, y + 0.05 * Math.sin(a * 5 + seed * 2.1));
  }
  return geo;
}
function canopyGeometry() {
  const jrng = createRandom(77031);
  const parts = [];
  // [半径, 高, 层心高, x 错位, z 错位]：四层交错，剪影不再是一根光锥
  const tiers = [
    [1.55, 2.0, 1.45, 0, 0],
    [1.22, 1.8, 2.75, 0.16, -0.10],
    [0.88, 1.6, 3.95, -0.13, 0.12],
    [0.50, 1.2, 5.00, 0.06, -0.05],
  ];
  const base = new THREE.Color(PALETTE.pine), dark = new THREE.Color(PALETTE.pineDark);
  tiers.forEach(([r, h, y, ox, oz], ti) => {
    const c = new THREE.ConeGeometry(r, h, 8);
    jitterCone(c, 1.3 + ti * 1.7);
    // 层内渐变：层底压暗、层尖提亮 + 逐层色相微差——体积层次靠颜色与错位，不靠平涂
    const tb = (ti % 2 ? dark.clone() : base.clone());
    tb.offsetHSL((jrng() - 0.5) * 0.03, 0, (jrng() - 0.5) * 0.03);
    const tip = tb.clone(); tip.offsetHSL(0.012, 0.05, 0.10);
    const n = c.attributes.position.count;
    const arr = new Float32Array(n * 3);
    const posA = c.attributes.position;
    const tmp = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const t = THREE.MathUtils.clamp((posA.getY(i) + h / 2) / h, 0, 1);
      tmp.copy(tb).lerp(tip, t * 0.6).multiplyScalar(0.78 + 0.30 * t);
      arr[i * 3] = tmp.r; arr[i * 3 + 1] = tmp.g; arr[i * 3 + 2] = tmp.b;
    }
    c.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    c.translate(ox, y, oz);
    parts.push(c);
  });
  const merged = mergeGeos(parts);
  // 逐面 tint + 树冠整体下暗（调研 #5）：每三角面取面心色 ±10% 抖动（独立种子），
  // 再按面心高度全冠压暗（冠底 0.85 → 冠顶 1.0），与层内渐变叠加出体积
  const frng = createRandom(99173);
  const cp = merged.attributes.position, cc = merged.attributes.color;
  for (let f = 0; f < cp.count; f += 3) {
    let r = 0, g = 0, b = 0;
    for (let k = 0; k < 3; k++) { r += cc.getX(f + k); g += cc.getY(f + k); b += cc.getZ(f + k); }
    r /= 3; g /= 3; b /= 3;
    const yc = (cp.getY(f) + cp.getY(f + 1) + cp.getY(f + 2)) / 3;
    const hd = 0.85 + 0.15 * THREE.MathUtils.clamp((yc - 0.45) / 5.15, 0, 1);
    const j = 0.9 + frng() * 0.2;
    for (let k = 0; k < 3; k++) cc.setXYZ(f + k, r * hd * j, g * hd * j, b * hd * j);
  }
  cc.needsUpdate = true;
  return merged;
}
function trunkGeometry() {
  const t = new THREE.CylinderGeometry(0.13, 0.24, 1.8, 7);
  jitterCone(t, 0.7, 0.05);
  t.translate(0, 0.9, 0);
  return t;
}
function colour(geo, hex) {
  const c = new THREE.Color(hex);
  const n = geo.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}
function mergeGeos(geos) {
  // minimal merge: assumes non-indexed or indexed consistent; convert to non-indexed
  let total = 0;
  const list = geos.map((g) => g.toNonIndexed());
  for (const g of list) total += g.attributes.position.count;
  const pos = new Float32Array(total * 3), col = new Float32Array(total * 3), nor = new Float32Array(total * 3);
  let o = 0;
  for (const g of list) {
    const n = g.attributes.position.count;
    pos.set(g.attributes.position.array, o * 3);
    col.set(g.attributes.color.array, o * 3);
    g.computeVertexNormals();
    nor.set(g.attributes.normal.array, o * 3);
    o += n;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return out;
}
export function scatterPines(scene, rng, count = 75) {
  const canopy = new THREE.InstancedMesh(
    canopyGeometry(),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, flatShading: true }),
    count);
  const trunks = new THREE.InstancedMesh(
    trunkGeometry(),
    new THREE.MeshStandardMaterial({ map: barkTexture(), roughness: 0.95 }),
    count);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  let placed = 0, guard = 0;
  while (placed < count && guard++ < count * 20) {
    const a = rng() * Math.PI * 2, r = 12 + rng() * 40;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    // forest band: north-west quadrant + around the cape; keep camp and beach clear
    if (x > -6 && z > -6 && Math.hypot(x + 2, z - 2) < 16) continue;
    if (Math.hypot(x + 24, z + 12) < 9) continue; // 采集定妆点留空
    if (Math.hypot(x + 14, z + 3.5) < 8) continue; // 封面主角位留空
    if (Math.hypot(x - 34, z + 38) < 9) continue;
    const h = heightAt(x, z);
    if (h < 1.0) continue;
    const sc = 0.8 + rng() * 0.9;
    p.set(x, h - 0.1, z);
    q.setFromAxisAngle(up, rng() * Math.PI * 2);
    s.set(sc, sc * (0.9 + rng() * 0.4), sc);
    m.compose(p, q, s);
    canopy.setMatrixAt(placed, m);
    trunks.setMatrixAt(placed, m);
    placed++;
  }
  canopy.count = placed; trunks.count = placed;
  // 逐棵色相/明度微差（独立种子，不扰动场景 rng 流）
  const crng = createRandom(4157);
  const col = new THREE.Color();
  for (let i = 0; i < placed; i++) {
    // 近白乘子（0.85–1.08）：只做逐棵冷暖/明暗微差，不整体压暗
    col.setRGB(0.90 + crng() * 0.16, 0.94 + crng() * 0.13, 0.84 + crng() * 0.18);
    canopy.setColorAt(i, col);
  }
  if (canopy.instanceColor) canopy.instanceColor.needsUpdate = true;
  canopy.castShadow = true; canopy.receiveShadow = true;
  trunks.castShadow = true;
  scene.add(canopy); scene.add(trunks);
  return canopy;
}
export function scatterReeds(scene, rng, count = 220) {
  // reed blades: thin tapered boxes, instanced, clustered in the marsh (south-east)
  const geo = new THREE.BoxGeometry(0.06, 1.6, 0.02);
  geo.translate(0, 0.8, 0);
  colour(geo, PALETTE.reed);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  let placed = 0;
  for (let i = 0; i < count; i++) {
    const cx = 18 + (rng() - 0.5) * 26, cz = 16 + (rng() - 0.5) * 22; // 苇沼
    const x = cx + (rng() - 0.5) * 6, z = cz + (rng() - 0.5) * 6;
    const h = heightAt(x, z);
    if (h < 0.4 || h > 2.6) continue;
    p.set(x, h, z);
    q.setFromAxisAngle(up, rng() * Math.PI);
    const sc = 0.7 + rng() * 0.9;
    s.set(sc, sc, sc);
    m.compose(p, q, s);
    mesh.setMatrixAt(placed++, m);
  }
  mesh.count = placed;
  mesh.castShadow = true;
  scene.add(mesh);
  return mesh;
}
export function scatterGrass(scene, rng, count = 500) {
  const geo = new THREE.ConeGeometry(0.09, 0.55, 4);
  geo.translate(0, 0.27, 0);
  colour(geo, PALETTE.grassBlade);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  let placed = 0, guard = 0;
  while (placed < count && guard++ < count * 8) {
    const a = rng() * Math.PI * 2, r = 4 + rng() * 52;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const h = heightAt(x, z);
    if (h < 0.5 || h > 3.6) continue;
    p.set(x, h, z);
    q.setFromAxisAngle(up, rng() * Math.PI * 2);
    const sc = 0.8 + rng() * 1.3;
    s.set(sc, sc, sc);
    m.compose(p, q, s);
    mesh.setMatrixAt(placed++, m);
  }
  mesh.count = placed;
  scene.add(mesh);
  return mesh;
}
export function scatterCampGrass(scene, count = 250) {
  // 营地 30 米圈草簇（调研 #12）：治黄昏图「下半帧空地」；独立种子，不扰动场景 rng 流。
  // 60% 偏向黄昏机位（eye (-11,5,5) 看 (-3,-2)）的前景象限：营地中心 (-2,2) 的西南侧。
  // 草形：细短锥（r0.05/h0.4，缩放 0.7–1.2 → 0.28–0.48m）+ 深绿 grassDeep——
  // 旧版沿用通用草（r0.09/h0.55、缩放至 2.1 倍）在黄昏暖光下读作黄色尖锥（r3 实测），已改。
  const crng = createRandom(92041);
  const geo = new THREE.ConeGeometry(0.05, 0.4, 4);
  geo.translate(0, 0.2, 0);
  colour(geo, PALETTE.grassDeep);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  let placed = 0, guard = 0;
  while (placed < count && guard++ < count * 8) {
    let x, z;
    if (crng() < 0.6) { // 黄昏机位前景象限：营地西南 15 米扇区
      x = -2 - crng() * 15; z = 2 + crng() * 15;
    } else { // 其余 40%：营地中心 30 米圈内均匀
      const a = crng() * Math.PI * 2, r = crng() * 30;
      x = -2 + Math.cos(a) * r; z = 2 + Math.sin(a) * r;
    }
    const h = heightAt(x, z);
    if (h < 0.5 || h > 5.5) continue; // 营地在约 4.3m 高地上：上限 5.5（旧 3.6 把营地草全滤掉了，r2 前景裸地即因此）
    p.set(x, h, z);
    q.setFromAxisAngle(up, crng() * Math.PI * 2);
    const sc = 0.7 + crng() * 0.5;
    s.set(sc, sc, sc);
    m.compose(p, q, s);
    mesh.setMatrixAt(placed++, m);
  }
  mesh.count = placed;
  scene.add(mesh);
  return mesh;
}
export function berryBush(x, z, rng) {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: PALETTE.grassDeep, roughness: 0.95 });
  for (let i = 0; i < 3; i++) {
    const b = new THREE.Mesh(new THREE.IcosahedronGeometry(0.55 + rng() * 0.25, 0), mat);
    b.position.set((rng() - 0.5) * 0.7, 0.45, (rng() - 0.5) * 0.7);
    b.castShadow = true;
    g.add(b);
  }
  const berryMat = new THREE.MeshStandardMaterial({ color: PALETTE.berry, roughness: 0.4, emissive: 0x400a12, emissiveIntensity: 0.4 });
  for (let i = 0; i < 9; i++) {
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 5), berryMat);
    const a = rng() * Math.PI * 2;
    b.position.set(Math.cos(a) * 0.55, 0.35 + rng() * 0.5, Math.sin(a) * 0.55);
    g.add(b);
  }
  g.position.set(x, heightAt(x, z), z);
  return g;
}
export { mergeGeos, colour };
