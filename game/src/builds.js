// builds.js — 6 种建造物工厂（营火 / 庇护所 / 提灯柱 / 苇围栏 / 晾架 / 信标）+ 建造虚影
// ---------------------------------------------------------------------------
// 从零推导：GDD §3（建造物 6 种 + 配方 + 光半径）与 §7.4 锁定值；
// GAME-ART-CONSTRUCTION 卡 1（庇护所 lean-to）、卡 2（苇围栏编织篱）、
// 卡 6（信标塔五段）、卡 11（营火石圈+柴架）、卡 12（晾架）、卡 13（提灯七件）；
// LOOK-LOCK §2 色板、§4 关键尺寸。构造通法：剪影先行、细节三层、连接逻辑。
//
// 本轮重写的直接原因（制作人亲眼验图 + 三轮纹理对照实证）：
// 庇护所在黄昏/夜晚读作「条纹平板」——条纹随屋面斜度走、换三轮油布纹理
// 纹丝不动，证实条纹来自几何（密排细木条/立柱），不是纹理。本版把庇护所
// 的骨架拆成少数粗壮构件（叉柱+脊杆+斜椽，间距拉开），屋面改成整幅带逐跨
// 下垂的油布，木条一律藏在布下，只露骨架端头与开口侧。
//
// 颜色只取 palette.js（V-06）；定性抖动全部走传入的 rng（种子固定，
// ?shot= 帧可复现）；其余文件只读导出接口，不读实现。
import * as THREE from '../vendor/three.module.min.js';
import { PALETTE } from './palette.js';
import { FENCE_HP } from './config.js';
import { heightAt } from './terrain.js';

// ---------------------------------------------------------------------------
// RNG 与颜色工具
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function rngFn(rng) {
  return typeof rng === 'function' ? rng : mulberry32(1103);
}
// palette 色按系数提亮（>1）/压暗（<1），不自造色相。
function shade(hex, f) {
  const c = new THREE.Color(hex);
  c.multiplyScalar(f);
  return c;
}
function tint(hex, f) {
  const c = new THREE.Color(hex);
  c.lerp(new THREE.Color(0xffffff), f);
  return c;
}
// 顶点色：基色 ±4% 明度抖动（VISUAL-CRAFT §4.1：平涂=程序员美术）。
function paint(geom, hex, rng, amt = 0.04) {
  const base = new THREE.Color(hex);
  const n = geom.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const f = 1 + (rng() * 2 - 1) * amt;
    col[i * 3] = Math.min(1, base.r * f);
    col[i * 3 + 1] = Math.min(1, base.g * f);
    col[i * 3 + 2] = Math.min(1, base.b * f);
  }
  geom.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geom;
}

// ---------------------------------------------------------------------------
// 几何工具
function xf(geom, px = 0, py = 0, pz = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(px, py, pz),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(sx, sy, sz),
  );
  geom.applyMatrix4(m);
  return geom;
}
// 两点之间的圆柱杆（骨架件通用：椽、柱、撑、绳）。
function strut(ax, ay, az, bx, by, bz, r, seg = 6) {
  const a = new THREE.Vector3(ax, ay, az);
  const b = new THREE.Vector3(bx, by, bz);
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const g = new THREE.CylinderGeometry(r, r, len, seg);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0), dir.normalize()));
  const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
  g.translate(mid.x, mid.y, mid.z);
  return g;
}
// 水滴形（火焰/灯芯）：lathe 轮廓，下圆上尖。
function teardrop(r, h, seg = 10) {
  const pts = [
    new THREE.Vector2(0.001, 0),
    new THREE.Vector2(r * 0.55, h * 0.12),
    new THREE.Vector2(r, h * 0.35),
    new THREE.Vector2(r * 0.75, h * 0.62),
    new THREE.Vector2(r * 0.35, h * 0.85),
    new THREE.Vector2(0.001, h),
  ];
  return new THREE.LatheGeometry(pts, seg);
}
// 合并：全部件先 toNonIndexed，再按属性集拼接。要求同一批件属性集一致
//（mapped 批：position/normal/uv；colored 批：再加 color）。
function mergeGeoms(list) {
  const parts = list.filter(Boolean).map((g) => (g.index ? g.toNonIndexed() : g));
  if (parts.length === 0) return null;
  if (parts.length === 1) return parts[0];
  const names = Object.keys(parts[0].attributes);
  for (const g of parts) {
    for (const n of names) {
      if (!g.getAttribute(n)) throw new Error('mergeGeoms: attribute mismatch ' + n);
    }
  }
  const out = new THREE.BufferGeometry();
  for (const n of names) {
    const itemSize = parts[0].getAttribute(n).itemSize;
    let total = 0;
    for (const g of parts) total += g.getAttribute(n).count;
    const arr = new Float32Array(total * itemSize);
    let o = 0;
    for (const g of parts) {
      const a = g.getAttribute(n).array;
      arr.set(a, o);
      o += a.length;
    }
    out.setAttribute(n, new THREE.BufferAttribute(arr, itemSize));
  }
  return out;
}
function mesh(geom, mat, shadow = true) {
  const m = new THREE.Mesh(geom, mat);
  m.castShadow = shadow;
  m.receiveShadow = shadow;
  return m;
}

// ---------------------------------------------------------------------------
// 材质（每 createBuilds 一套，全部取色自 palette.js + textures.js 画师）
function makeMaterials(textures) {
  return {
    wood: new THREE.MeshStandardMaterial({ map: textures.wood, roughness: 0.85 }),
    bark: new THREE.MeshStandardMaterial({ map: textures.bark, roughness: 0.9 }),
    cloth: new THREE.MeshStandardMaterial({ map: textures.oilcloth, roughness: 0.6, side: THREE.DoubleSide }),
    clothPatch: new THREE.MeshStandardMaterial({ map: textures.oilcloth, color: shade(PALETTE.oilcloth, 0.7), roughness: 0.65, side: THREE.DoubleSide }),
    rope: new THREE.MeshStandardMaterial({ map: textures.rope, roughness: 0.9 }),
    stone: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true }),
    brass: new THREE.MeshStandardMaterial({ color: PALETTE.brass, metalness: 0.7, roughness: 0.35 }),
    iron: new THREE.MeshStandardMaterial({ color: shade(PALETTE.stalkerHide, 0.9), metalness: 0.4, roughness: 0.6 }),
    kelp: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide }),
    glass: new THREE.MeshStandardMaterial({ color: PALETTE.lampWarm, transparent: true, opacity: 0.45, emissive: PALETTE.lampWarm, emissiveIntensity: 0.6, roughness: 0.15 }),
    glow: new THREE.MeshBasicMaterial({ color: PALETTE.lampWarm }),
    glowCore: new THREE.MeshStandardMaterial({ color: PALETTE.lampWarm, emissive: PALETTE.lampWarm, emissiveIntensity: 0.5, roughness: 0.4 }), // 信标灯芯专用：main.js:316 的 emissiveIntensity 脉冲只对它生效；门光/提灯芯仍用 mats.glow，不动外观
    flameOuter: new THREE.MeshBasicMaterial({ color: shade(PALETTE.rustLining, 1.15), transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide }),
    flameMid: new THREE.MeshBasicMaterial({ color: PALETTE.lampWarm, transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide }),
    flameCore: new THREE.MeshBasicMaterial({ color: tint(PALETTE.lampWarm, 0.7), transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide }),
    ember: new THREE.MeshBasicMaterial({ color: shade(PALETTE.rustLining, 0.55) }),
    smoke: new THREE.MeshBasicMaterial({ color: shade(PALETTE.rock, 1.15), transparent: true, opacity: 0.2, depthWrite: false }),
    scorch: new THREE.MeshStandardMaterial({ color: shade(PALETTE.rockDark, 0.55), roughness: 1 }),
    beam: new THREE.MeshBasicMaterial({ color: tint(PALETTE.lampWarm, 0.55), transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
    ghost: new THREE.MeshBasicMaterial({ color: PALETTE.glowcap, transparent: true, opacity: 0.35, depthWrite: false }),
  };
}

// ---------------------------------------------------------------------------
// 营火（卡 11）：石圈（留添柴口）+ 灰盘炭床 + 井字锥棚柴架 + 三层焰 +
// 斜烟柱 + 烧水架 + 焦土圈 + 坐木。火有了「家具」，光池才有出处。
function buildCampfire(mats, rng) {
  const group = new THREE.Group();
  const wood = [], stone = [], iron = [];
  // 石圈 ×10：拳石围成不完整的圆，留一个添柴口朝 +z（摆位时转朝庇护所）。
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    if (Math.abs(a - Math.PI / 2) < 0.35) continue; // 添柴口
    const r = 0.1 + rng() * 0.05;
    const rock = new THREE.IcosahedronGeometry(r, 0);
    paint(rock, rng() < 0.5 ? PALETTE.rock : PALETTE.rockDark, rng, 0.06);
    xf(rock, Math.cos(a) * 0.38, r * 0.45, Math.sin(a) * 0.38,
      rng() * 0.4, rng() * Math.PI, rng() * 0.4, 1.2, 0.7, 1);
    stone.push(rock);
  }
  // 灰盘 + 炭床：6–8 块暗红炭 + 2 根半炭化柴。
  const ash = new THREE.CylinderGeometry(0.28, 0.3, 0.03, 12);
  paint(ash, shade(PALETTE.rockDark, 0.7), rng, 0.03);
  xf(ash, 0, 0.015, 0);
  stone.push(ash);
  const embers = [];
  for (let i = 0; i < 7; i++) {
    const e = new THREE.IcosahedronGeometry(0.035 + rng() * 0.02, 0);
    const a = rng() * Math.PI * 2, rr = rng() * 0.16;
    xf(e, Math.cos(a) * rr, 0.05, Math.sin(a) * rr, rng() * 3, rng() * 3, 0);
    embers.push(e);
  }
  const emberMesh = mesh(mergeGeoms(embers), mats.ember, false);
  group.add(emberMesh);
  for (const [x, z, ry] of [[-0.12, 0.05, 0.4], [0.1, -0.08, 1.2]]) {
    const log = new THREE.CylinderGeometry(0.032, 0.032, 0.42, 6);
    paint(log, shade(PALETTE.stalkerHide, 0.8), rng, 0.03);
    xf(log, x, 0.07, z, 0, ry, Math.PI / 2 - 0.12);
    stone.push(log);
  }
  // 柴架：底层小木屋井字（2 对粗柴交叠两层）+ 上层锥棚（7 根细枝 65° 互靠）。
  for (let layer = 0; layer < 2; layer++) {
    for (const ry of [0, Math.PI / 2]) {
      for (const off of [-0.05, 0.05]) {
        const lg = new THREE.CylinderGeometry(0.03, 0.03, 0.55, 6);
        xf(lg, layer === 0 ? off : 0, 0.08 + layer * 0.06, layer === 0 ? 0 : off, 0, ry, Math.PI / 2);
        wood.push(lg);
      }
    }
  }
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + rng() * 0.3;
    const tip = [Math.cos(a) * 0.05, 0.44, Math.sin(a) * 0.05];
    const foot = [Math.cos(a) * 0.19, 0.03, Math.sin(a) * 0.19];
    wood.push(strut(foot[0], foot[1], foot[2], tip[0], tip[1], tip[2], 0.01, 5));
  }
  // 火焰三层（外橙/中黄/芯近白），基座坐在柴架中心；flame 组供主循环闪烁。
  const flame = new THREE.Group();
  const fOuter = mesh(teardrop(0.26, 0.75), mats.flameOuter, false);
  const fMid = mesh(teardrop(0.18, 0.5), mats.flameMid, false);
  const fCore = mesh(teardrop(0.1, 0.28), mats.flameCore, false);
  fOuter.position.y = 0.14; fMid.position.y = 0.14; fCore.position.y = 0.14;
  flame.add(fOuter, fMid, fCore);
  group.add(flame);
  // 火光点光：暖色点光源，照亮周围地面与守灯人（GDD §7 光半径 7 m；强度基值 2.4，闪烁由 main.js:306 驱动）。
  const light = new THREE.PointLight(PALETTE.lampWarm, 2.4, 7, 2);
  light.position.set(0, 0.5, 0);
  group.add(light);
  // 烟柱：6 团渐大渐淡扁球，整柱倾斜 12°（风向）。
  const smokes = [];
  for (let i = 0; i < 6; i++) {
    const s = new THREE.SphereGeometry(0.12 + i * 0.045, 8, 6);
    xf(s, i * 0.07, 0.95 + i * 0.24, i * 0.02, 0, 0, 0, 1, 0.6, 1);
    smokes.push(s);
  }
  group.add(mesh(mergeGeoms(smokes), mats.smoke, false));
  // 烧水架：两根叉棍 + 横杆 + 小壶。
  for (const sx of [-0.45, 0.45]) {
    iron.push(strut(sx, 0, -0.1, sx * 0.82, 0.88, 0.08, 0.016, 5));
  }
  iron.push(strut(-0.5, 0.85, -0.02, 0.5, 0.85, 0.16, 0.014, 5));
  const kettle = new THREE.CylinderGeometry(0.07, 0.09, 0.12, 8);
  xf(kettle, 0, 0.74, 0.07);
  iron.push(kettle);
  const bail = new THREE.TorusGeometry(0.07, 0.006, 5, 10, Math.PI);
  xf(bail, 0, 0.8, 0.07, 0, 0, 0);
  iron.push(bail);
  // 焦土圈 + 火星溅点 + 备用柴束。
  const scorch = mesh(new THREE.CircleGeometry(1.0, 20), mats.scorch, false);
  scorch.rotation.x = -Math.PI / 2;
  scorch.position.y = 0.005;
  group.add(scorch);
  for (let i = 0; i < 3; i++) {
    const lg = new THREE.CylinderGeometry(0.035, 0.035, 0.5, 6);
    const a = 0.9 + i * 0.15;
    xf(lg, 0.62 + i * 0.02, 0.06, -0.3 + i * 0.09, 0, a, Math.PI / 2 - 0.5);
    wood.push(lg);
  }
  // 坐木 ×2（距火 1.1 m，夹角 100°）+ 扁石。
  for (const [x, z, ry] of [[-0.95, 0.55, 0.5], [0.85, 0.75, 2.2]]) {
    const lg = new THREE.CylinderGeometry(0.125, 0.125, 1.6, 8);
    xf(lg, x, 0.125, z, 0, ry, Math.PI / 2);
    wood.push(lg);
  }
  const flat = new THREE.IcosahedronGeometry(0.22, 0);
  paint(flat, PALETTE.rock, rng, 0.05);
  xf(flat, 0.3, 0.05, 1.15, 0, rng() * 3, 0, 1.4, 0.35, 1);
  stone.push(flat);
  group.add(mesh(mergeGeoms(wood), mats.wood));
  group.add(mesh(mergeGeoms(stone), mats.stone));
  group.add(mesh(mergeGeoms(iron), mats.iron));
  return { kind: 'fire', group, hp: 100, flame, light };
}

// ---------------------------------------------------------------------------
// 庇护所（卡 1）：单坡棚。骨架只留少数粗壮构件（叉柱+脊杆+11 根斜椽，
// 间距 0.3 m 拉开）；屋面是整幅带逐跨下垂的油布，木条全藏在布下；
// 开口朝火，左侧 1/3 半掀门帘 + 门光；绑绳/压石/拉绳补齐连接逻辑。
function buildShelter(mats, rng) {
  const group = new THREE.Group();
  const wood = [], stone = [], rope = [], iron = [];
  const RIDGE_Y = 1.7;          // 脊杆高
  const SLOPE_RUN = 1.9;        // 椽脚到脊线的水平距
  const SLOPE_LEN = 2.55;       // 椽长（几何真值：sqrt(1.9²+1.7²)）
  const SIN_A = RIDGE_Y / SLOPE_LEN;   // 0.667
  const COS_A = SLOPE_RUN / SLOPE_LEN; // 0.745
  // 叉柱 ×2：主杆（入地 0.25）+ Y 形叉头两股，间距 3.2 m。
  for (const px of [-1.6, 1.6]) {
    wood.push(strut(px, -0.25, 0, px, RIDGE_Y - 0.05, 0, 0.045, 7));
    wood.push(strut(px, RIDGE_Y - 0.28, 0, px - 0.12, RIDGE_Y + 0.02, 0, 0.025, 5));
    wood.push(strut(px, RIDGE_Y - 0.28, 0, px + 0.12, RIDGE_Y + 0.02, 0, 0.025, 5));
  }
  // 脊杆：横卧两叉头，两端各探出 0.2 m；交点绑绳两道交叉。
  wood.push(strut(-1.8, RIDGE_Y, 0, 1.8, RIDGE_Y, 0, 0.045, 7));
  for (const px of [-1.6, 1.6]) {
    for (const [rx, rz] of [[0, 0], [Math.PI / 2, 0]]) {
      const ring = new THREE.TorusGeometry(0.058, 0.012, 5, 10);
      xf(ring, px, RIDGE_Y, 0, rx, rz, 0);
      rope.push(ring);
    }
  }
  // 斜椽 ×11：脊杆斜靠到地面，间距 0.3 m ±0.05 抖动，顶端探出脊杆 0.15 m。
  // 椽子藏在布下（布面偏移 0.08，椽半径 0.02），外面只看得见布的下垂波。
  for (let i = 0; i < 11; i++) {
    const x = -1.5 + i * 0.3 + (rng() - 0.5) * 0.1;
    const r = 0.0175 + rng() * 0.0075;
    wood.push(strut(x, RIDGE_Y + 0.1, 0.13, x, -0.02, -SLOPE_RUN - 0.02, r, 6));
  }
  // 横格条 ×3（椽外侧，承托油布；同样藏在布下）。
  for (const f of [0.25, 0.5, 0.75]) {
    const y = RIDGE_Y * (1 - f) + 0.02;
    const z = -SLOPE_RUN * f;
    wood.push(strut(-1.7, y, z, 1.7, y, z, 0.01, 5));
  }
  // 油布覆面：自定义网格，沿坡面铺；每跨椽距中点下垂 0.04–0.06 m，
  // 脊顶包过 0.12 m，底沿探出椽脚 0.25 m。布面是一整幅，不是一排条。
  const spanDepth = [];
  for (let i = 0; i < 12; i++) spanDepth.push(0.04 + rng() * 0.02);
  const CW = 3.4, CL = 2.92, COLS = 24, ROWS = 10;
  const pos = [], uv = [], idx = [];
  for (let j = 0; j <= ROWS; j++) {
    const s = -0.12 + (j / ROWS) * CL; // s: 沿坡距（负值=包过脊顶）
    for (let i = 0; i <= COLS; i++) {
      const u = -CW / 2 + (i / COLS) * CW;
      let x = u, y, z;
      if (s < 0) { y = RIDGE_Y + s * 0.85; z = -s * 0.45; }
      else { y = RIDGE_Y - SIN_A * s; z = -COS_A * s; }
      // 下垂：跨中最大，脊顶与底沿收零；中段加微小波浪。
      const phase = (u + CW / 2) / 0.3;
      const span = Math.min(11, Math.floor(phase));
      const frac = phase - Math.floor(phase);
      const env = Math.sin(Math.PI * Math.min(1, Math.max(0, s / SLOPE_LEN)));
      const sag = spanDepth[span] * Math.pow(Math.sin(Math.PI * frac), 1.5) * (0.35 + 0.65 * env)
        + 0.008 * Math.sin(u * 3.1) * Math.sin(s * 2.3);
      const lift = 0.08 + (s > SLOPE_LEN - 0.1 ? 0.03 : 0); // 底沿外翻
      // 沿外法线 (0, COS_A, -SIN_A) 抬起，减下垂。
      y += COS_A * (lift - sag);
      z += -SIN_A * (lift - sag);
      pos.push(x, y, z);
      uv.push(i / COLS, j / ROWS);
    }
  }
  for (let j = 0; j < ROWS; j++) {
    for (let i = 0; i < COLS; i++) {
      const a = j * (COLS + 1) + i, b = a + 1, c = a + COLS + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const clothGeom = new THREE.BufferGeometry();
  clothGeom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  clothGeom.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  clothGeom.setIndex(idx);
  clothGeom.computeVertexNormals();
  group.add(mesh(clothGeom, mats.cloth));
  // 迎风角补丁（深一号色小平面 + 一圈缝线小段列）。
  // 迎风角补丁（深一号色小平面 + 一圈缝线小段列）。贴布面朝外法线
  // (0, COS_A, -SIN_A)：绕 x 转 Math.acos(SIN_A) - π，位置沿法线抬 0.085。
  const patch = new THREE.PlaneGeometry(0.4, 0.3);
  const patchRx = Math.acos(SIN_A) - Math.PI;
  xf(patch, 1.15, RIDGE_Y - SIN_A * 0.6 + COS_A * 0.085, -COS_A * 0.6 - SIN_A * 0.085, patchRx, 0, 0);
  group.add(mesh(patch, mats.clothPatch, false));
  for (let i = 0; i < 8; i++) {
    const st = new THREE.BoxGeometry(0.03, 0.006, 0.008);
    const t = i / 8;
    xf(st, 0.97 + t * 0.36, RIDGE_Y - SIN_A * 0.46 + COS_A * 0.09, -COS_A * 0.46 - SIN_A * 0.09, patchRx, 0, 0);
    rope.push(st);
  }
  // 压石 ×3：压住布面底沿。
  for (const px of [-1.2, 0, 1.2]) {
    const rock = new THREE.IcosahedronGeometry(0.09 + rng() * 0.03, 0);
    paint(rock, PALETTE.rockDark, rng, 0.05);
    xf(rock, px, 0.04, -SLOPE_RUN - 0.22, rng() * 3, rng() * 3, 0, 1.2, 0.6, 1);
    stone.push(rock);
  }
  // 门帘：左 1/3，0.9×1.1，上沿绑脊杆，下角向外掀 25° 并系在叉柱上。
  const curtain = new THREE.PlaneGeometry(0.9, 1.1, 1, 4);
  {
    const p = curtain.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const ly = p.getY(i);
      if (ly < -0.15) {
        const dy = ly + 0.15;
        p.setY(i, -0.15 + dy * Math.cos(0.44));
        p.setZ(i, -dy * Math.sin(0.44));
      }
    }
    curtain.computeVertexNormals();
  }
  xf(curtain, -0.9, 1.1, 0.1);
  group.add(mesh(curtain, mats.cloth));
  // 门帘上沿绑绳 + 掀角系绳。
  rope.push(strut(-1.35, 1.64, 0.1, -0.45, 1.64, 0.1, 0.008, 4));
  rope.push(strut(-0.55, 0.72, 0.28, -1.6, 1.1, 0.05, 0.006, 4));
  // 门光：开口内侧暖光平面（门帘后透出）。
  const doorLight = mesh(new THREE.PlaneGeometry(0.5, 0.7), mats.glow, false);
  doorLight.position.set(-0.9, 0.95, -0.05);
  group.add(doorLight);
  // 内部件：卧铺（扁枝床 + 细杆列）、备用布卷、石灶 + 烟管穿出布面。
  const bed = new THREE.BoxGeometry(1.9, 0.15, 0.7);
  xf(bed, 0.3, 0.1, -0.9);
  wood.push(bed);
  for (let i = 0; i < 6; i++) {
    const rod = new THREE.CylinderGeometry(0.015, 0.015, 1.9, 5);
    xf(rod, -0.5 + i * 0.16, 0.19, -0.9, 0, 0, Math.PI / 2);
    wood.push(rod);
  }
  const roll = new THREE.CylinderGeometry(0.06, 0.06, 0.8, 7);
  xf(roll, 1.45, 0.35, -0.35, 0, 0, 0.5);
  wood.push(roll);
  for (const [sx, sz] of [[0.75, -1.15], [0.95, -1.25], [0.85, -1.05]]) {
    const st = new THREE.IcosahedronGeometry(0.09, 0);
    paint(st, PALETTE.rockDark, rng, 0.05);
    xf(st, sx, 0.05, sz, 0, rng() * 3, 0, 1.2, 0.7, 1);
    stone.push(st);
  }
  iron.push(strut(0.85, 0.3, -1.2, 0.85, 1.05, -1.2, 0.035, 6)); // 烟管穿布
  // 拉绳 ×2：布面上沿两角 → 地面木桩（斜插 20°）。
  for (const sx of [-1.75, 1.75]) {
    const px = sx > 0 ? 2.6 : -2.6;
    rope.push(strut(sx, RIDGE_Y - 0.05, 0.02, (sx + px) / 2, 0.85, 0.45, 0.007, 4));
    rope.push(strut((sx + px) / 2, 0.85, 0.45, px, 0.02, 0.9, 0.007, 4));
    wood.push(strut(px, 0.32, 0.9, px + (sx > 0 ? 0.12 : -0.12), -0.03, 0.98, 0.02, 5));
  }
  // 木料堆（庇护所右侧故事组）：9 根原木金字塔垛 + 劈柴墩 + 斧 + 半柴。
  const pileX = 2.45, pileZ = -0.6;
  const pileRows = [[-0.33, -0.11, 0.11, 0.33], [-0.22, 0, 0.22], [-0.11, 0.11]];
  pileRows.forEach((row, li) => {
    row.forEach((dx) => {
      const lg = new THREE.CylinderGeometry(0.05 + rng() * 0.015, 0.05 + rng() * 0.015, 1.1, 7);
      xf(lg, pileX + dx, 0.06 + li * 0.11, pileZ, 0, 0, Math.PI / 2);
      wood.push(lg);
    });
  });
  const stump = new THREE.CylinderGeometry(0.15, 0.17, 0.35, 8);
  xf(stump, pileX, 0.175, 0.5);
  wood.push(stump);
  const axeHandle = new THREE.CylinderGeometry(0.014, 0.017, 0.7, 5);
  xf(axeHandle, pileX + 0.05, 0.55, 0.5, 0.5, 0, 0.35);
  wood.push(axeHandle);
  const axeHead = new THREE.BoxGeometry(0.03, 0.14, 0.09);
  xf(axeHead, pileX + 0.22, 0.82, 0.5, 0.5, 0, 0.35);
  iron.push(axeHead);
  for (const [hx, hz, ry] of [[pileX - 0.25, 0.62, 0.4], [pileX + 0.28, 0.58, -0.3]]) {
    const half = new THREE.CylinderGeometry(0.05, 0.05, 0.55, 6, 1, false, 0, Math.PI);
    xf(half, hx, 0.28, hz, 0.3, ry, 0);
    wood.push(half);
  }
  // 门口踩踏小径（火边方向）。
  const path = new THREE.BoxGeometry(0.7, 0.02, 1.8);
  paint(path, shade(PALETTE.wetSand, 0.8), rng, 0.05);
  xf(path, -0.9, 0.01, 1.1);
  stone.push(path);
  group.add(mesh(mergeGeoms(wood), mats.wood));
  group.add(mesh(mergeGeoms(stone), mats.stone));
  group.add(mesh(mergeGeoms(rope), mats.rope));
  group.add(mesh(mergeGeoms(iron), mats.iron));
  return { kind: 'shelter', group, hp: 100, doorLight };
}

// ---------------------------------------------------------------------------
// 提灯（卡 13）七件拼装：油壶 lathe / 燃烧器+灯芯钮 / 洋葱玻璃罩 /
// 护线 ×3 / 气管 ×2 / 顶罩 / 提环。关掉发光、缩到 40 px 仍读得出提灯剪影。
function buildLantern(mats, rng, hangY) {
  const g = new THREE.Group();
  const brass = [], glass = [], iron = [];
  // 油壶：lathe 轮廓（底 Ø0.13 微收腰 → 顶 Ø0.10，高 0.055）+ 加油盖。
  const fountPts = [
    new THREE.Vector2(0.001, 0), new THREE.Vector2(0.06, 0),
    new THREE.Vector2(0.065, 0.02), new THREE.Vector2(0.05, 0.04),
    new THREE.Vector2(0.052, 0.055), new THREE.Vector2(0.001, 0.055),
  ];
  brass.push(new THREE.LatheGeometry(fountPts, 10));
  const cap = new THREE.CylinderGeometry(0.01, 0.01, 0.015, 6);
  xf(cap, 0.055, 0.03, 0, 0, 0, Math.PI / 2);
  brass.push(cap);
  // 燃烧器 + 灯芯钮（正面身份点）。
  const burner = new THREE.CylinderGeometry(0.0275, 0.0275, 0.03, 8);
  xf(burner, 0, 0.07, 0);
  brass.push(burner);
  const knob = new THREE.CylinderGeometry(0.007, 0.007, 0.02, 6);
  xf(knob, 0.035, 0.07, 0, 0, 0, Math.PI / 2);
  brass.push(knob);
  // 玻璃罩：洋葱轮廓（下 Ø0.075 → 中膨 Ø0.095 → 上收 Ø0.06，高 0.11）。
  const globePts = [
    new THREE.Vector2(0.0375, 0), new THREE.Vector2(0.045, 0.03),
    new THREE.Vector2(0.0475, 0.055), new THREE.Vector2(0.04, 0.09),
    new THREE.Vector2(0.03, 0.11), new THREE.Vector2(0.001, 0.11),
  ];
  const globe = new THREE.LatheGeometry(globePts, 12);
  xf(globe, 0, 0.085, 0);
  glass.push(globe);
  // 灯芯焰（罩内小泪滴）+ 护线 ×3 + 气管 ×2。
  const wick = teardrop(0.012, 0.035, 8);
  xf(wick, 0, 0.085, 0);
  const wickMesh = mesh(wick, mats.glow, false);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const arc = new THREE.TorusGeometry(0.052, 0.003, 4, 12, Math.PI);
    xf(arc, 0, 0.14, 0, 0, a, 0);
    iron.push(arc);
  }
  for (const s of [-1, 1]) {
    const pts = [];
    for (let t = 0; t <= 4; t++) {
      const f = t / 4;
      pts.push(new THREE.Vector3(s * (0.055 - f * 0.028), 0.2 - f * 0.115, 0));
    }
    const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 8, 0.0055, 5);
    iron.push(tube);
  }
  // 顶罩：锥台帽 + 提环（半圆弧管，铰接在顶罩两侧）。
  const topCap = new THREE.CylinderGeometry(0.0225, 0.0425, 0.045, 8);
  xf(topCap, 0, 0.2175, 0);
  brass.push(topCap);
  const bail = new THREE.TorusGeometry(0.06, 0.003, 4, 12, Math.PI);
  xf(bail, 0, 0.24, 0, 0, 0, 0);
  iron.push(bail);
  g.add(mesh(mergeGeoms(brass), mats.brass));
  g.add(mesh(mergeGeoms(glass), mats.glass, false));
  g.add(mesh(mergeGeoms(iron), mats.iron));
  g.add(wickMesh);
  g.position.y = hangY;
  return g;
}
// 提灯柱（营地柱挂版）：立柱 + 横臂 + 钩 + 压石，灯微倾 4°。
function buildLanternPost(mats, rng) {
  const group = new THREE.Group();
  const wood = [], stone = [];
  wood.push(strut(0, 0, 0, 0, 1.6, 0, 0.025, 6));
  wood.push(strut(0, 1.55, 0, 0, 1.55, 0.35, 0.018, 5));
  const hook = new THREE.TorusGeometry(0.025, 0.006, 4, 8, Math.PI * 1.2);
  xf(hook, 0, 1.52, 0.35, 0, 0, 0.6);
  wood.push(hook);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.5;
    const rock = new THREE.IcosahedronGeometry(0.08 + rng() * 0.02, 0);
    paint(rock, PALETTE.rockDark, rng, 0.05);
    xf(rock, Math.cos(a) * 0.14, 0.03, Math.sin(a) * 0.14, 0, rng() * 3, 0, 1.2, 0.5, 1);
    stone.push(rock);
  }
  const lantern = buildLantern(mats, rng, 1.47);
  lantern.rotation.x = 0.07; // 柱挂微倾 4°
  lantern.position.set(0, 0, 0.35);
  group.add(mesh(mergeGeoms(wood), mats.wood));
  group.add(mesh(mergeGeoms(stone), mats.stone));
  group.add(lantern);
  return { kind: 'lantern', group, hp: 100, lantern };
}

// ---------------------------------------------------------------------------
// 苇围栏（卡 2）：编织篱——竖桩之间横编柔枝。虚影用同一套几何换透明材质。
// 每段长 2.0 m、高 1.1 m；竖桩 ×6、编杆 ×8 行、顶行双杆绞合收口。
function fenceStakes(length, rng) {
  const n = Math.round(length / 0.4) + 1;
  const xs = [];
  for (let i = 0; i < n; i++) xs.push(-length / 2 + (i / (n - 1)) * length);
  return xs;
}
// 一行编杆：CatmullRom 路径，在每根竖桩处交替偏移到桩前/桩后。
// 点列按 x 升序：[x0, 其间竖桩…, x1]，交替取前后侧，行端探出端桩 0.06。
function weaveTube(xs, y, radius, rng, x0, x1) {
  const pts = [];
  const allX = [x0, ...xs.filter((x) => x > x0 && x < x1), x1];
  allX.forEach((x, i) => {
    const side = i % 2 === 0 ? 1 : -1;
    pts.push(new THREE.Vector3(x, y + (rng() - 0.5) * 0.008, side * 0.045));
  });
  const curve = new THREE.CatmullRomCurve3(pts);
  return new THREE.TubeGeometry(curve, Math.max(8, pts.length * 6), radius, 5);
}
function buildFenceGeometry(length, rng, ghostMat) {
  const group = new THREE.Group();
  const xs = fenceStakes(length, rng);
  const isGhost = !!ghostMat;
  const wood = [], rope = [];
  const halfRows = [];   // 下部两行各分两半（damageFence 藏一半留缺口）
  let postUpper = null;  // 第 3 根桩的上半截（damageFence 折断用）
  // 竖桩：桩顶参差 ±0.04，倾斜交替 ±2°；端桩加粗。
  xs.forEach((x, i) => {
    const end = i === 0 || i === xs.length - 1;
    const r = end ? 0.0375 : 0.0275;
    const h = 1.1 + (rng() - 0.5) * 0.08;
    const tilt = (i % 2 === 0 ? 1 : -1) * 0.035;
    if (!isGhost && i === 2) {
      // 可折断桩：下截 0.5 m 直立 + 上截铰接在断点。
      wood.push(strut(x, 0, 0, x + Math.sin(tilt) * 0.5, 0.5, 0, r, 6));
      const up = strut(0, 0, 0, Math.sin(tilt) * 0.55, 0.55, 0, r * 0.95, 6);
      postUpper = mesh(up, null, false); // 材质随后挂
      postUpper.position.set(x + Math.sin(tilt) * 0.5, 0.5, 0);
      postUpper.userData.breakable = true;
    } else {
      wood.push(strut(x - Math.sin(tilt) * h / 2, 0, 0, x + Math.sin(tilt) * h / 2, h, 0, r, 6));
    }
  });
  // 编杆 ×8 行，行距 0.12；每 4 行换一根粗杆；行端探出端桩 0.06。
  const rowGeoms = [];
  for (let row = 0; row < 8; row++) {
    const y = 0.1 + row * 0.12;
    const r = row % 4 === 3 ? 0.015 : 0.009;
    rowGeoms.push({ row, y, r });
  }
  const mergedRows = [];
  rowGeoms.forEach(({ row, y, r }) => {
    if (!isGhost && (row === 1 || row === 2)) {
      // 下部两行分两半，damage 时藏一半。
      const mid = 0.1;
      const left = weaveTube(xs, y, r, rng, -length / 2 - 0.06, mid);
      const right = weaveTube(xs, y, r, rng, -mid, length / 2 + 0.06);
      halfRows.push({ row, side: 'L', geom: left }, { row, side: 'R', geom: right });
    } else {
      mergedRows.push(weaveTube(xs, y, r, rng, -length / 2 - 0.06, length / 2 + 0.06));
    }
  });
  // 顶行双杆绞合（两条相位差 π 的正弦管并行）。
  for (const ph of [0, Math.PI]) {
    const pts = [];
    for (let t = 0; t <= 12; t++) {
      const x = -length / 2 + (t / 12) * length;
      pts.push(new THREE.Vector3(x, 1.02 + 0.012 * Math.sin(x * 9 + ph), 0.02 * Math.sin(x * 6 + ph)));
    }
    rope.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.006, 4));
  }
  return { group, wood, rope, mergedRows, halfRows, postUpper };
}
function buildFenceSegment(mats, rng, length = 2.0) {
  const { group, wood, rope, mergedRows, halfRows, postUpper } =
    buildFenceGeometry(length, rng, false);
  group.add(mesh(mergeGeoms(wood), mats.wood));
  group.add(mesh(mergeGeoms(mergedRows), mats.wood));
  group.add(mesh(mergeGeoms(rope), mats.rope));
  const halfMeshes = [];
  for (const h of halfRows) {
    const m = mesh(h.geom, mats.wood);
    m.userData.halfRow = h.row + h.side;
    group.add(m);
    halfMeshes.push(m);
  }
  if (postUpper) {
    postUpper.material = mats.wood;
    postUpper.castShadow = true;
    postUpper.receiveShadow = true;
    group.add(postUpper);
  }
  group.userData.halfRows = halfMeshes;
  group.userData.postUpper = postUpper;
  group.userData.fence = true;
  return { kind: 'fence', group, hp: FENCE_HP, damaged: false };
}
// 建造虚影：同一套编织几何，换半透明自发光材质——虚影里看得见桩与编杆。
export function buildFenceGhost(length) {
  const rng = mulberry32(1103);
  const { group, wood, rope, mergedRows } = buildFenceGeometry(length, rng, true);
  // 虚影改暖色 + 降不透明度：薄荷青 0.35 在黄昏暗场里亮得像调试叠加层，改灯暖黄 0.2。
  const ghostMat = new THREE.MeshBasicMaterial({
    color: PALETTE.lampWarm, transparent: true, opacity: 0.2, depthWrite: false,
  });
  const all = [...wood, ...mergedRows, ...rope];
  const g = mergeGeoms(all);
  if (g) group.add(mesh(g, ghostMat, false));
  group.userData.ghost = true;
  return group;
}
// 破损变体（夜图「被啃歪的围栏段」）：整段倾斜 7°、下部两行各缺半根、
// 一根竖桩从中断开（上截错位 15°）。
export function damageFence(group) {
  if (!group || group.userData.damaged) return;
  group.userData.damaged = true;
  group.rotation.z += 0.12;
  const halves = group.userData.halfRows || [];
  for (const m of halves) {
    if (m.userData.halfRow === '1R' || m.userData.halfRow === '2L') m.visible = false;
  }
  const up = group.userData.postUpper;
  if (up) up.rotation.z = 0.26;
}

// ---------------------------------------------------------------------------
// 晾架（卡 12）：两个 A 形端架 + 双层横杆 + 波浪垂挂的海藻条（搭挂、
// 两半下垂、长短参差）+ 架下滴水带。侧面看，海藻下沿的参差线是曲线的。
function buildDryingRack(mats, rng) {
  const group = new THREE.Group();
  const wood = [], rope = [], kelp = [];
  // A 形端架 ×2（x=±0.9）：两腿在 y-z 面张开、顶端会合；交叉点绑绳；
  // 每端一根斜撑杆到地面。
  for (const ex of [-0.9, 0.9]) {
    wood.push(strut(ex, 0, -0.32, ex, 1.5, 0, 0.02, 5));
    wood.push(strut(ex, 0, 0.32, ex, 1.5, 0, 0.02, 5));
    const lash = new THREE.TorusGeometry(0.03, 0.008, 4, 8);
    xf(lash, ex, 1.15, 0, 0, 0, 0);
    rope.push(lash);
    wood.push(strut(ex, 1.0, 0, ex, 0, 0.5, 0.018, 5));
  }
  // 横杆 ×2（上下两层，绑在两端 A 架的交叉点与下 0.35 m 处）。
  wood.push(strut(-0.95, 1.15, 0, 0.95, 1.15, 0, 0.015, 5));
  wood.push(strut(-0.95, 0.8, 0, 0.95, 0.8, 0, 0.015, 5));
  // 海藻条 ×10：中点搭在杆上、两半自然下垂；波浪 + 下端卷曲；
  // 深绿（湿）→ 黄绿（将干）的渐变写在顶点色上。
  const kelpWet = new THREE.Color(PALETTE.kelp);
  const kelpDry = new THREE.Color(PALETTE.reed);
  for (let i = 0; i < 10; i++) {
    const barY = i < 5 ? 1.15 : 0.8;
    const x = -0.8 + i * 0.17 + (rng() - 0.5) * 0.05;
    const w = 0.09 + rng() * 0.05;
    const len = 0.5 + rng() * 0.35;
    const dry = rng();
    const g = new THREE.PlaneGeometry(w, len, 1, 6);
    const p = g.getAttribute('position');
    const col = new Float32Array(p.count * 3);
    for (let v = 0; v < p.count; v++) {
      const ly = p.getY(v); // +len/2 顶 → -len/2 底
      const f = 0.5 - ly / len; // 0 顶 → 1 底
      // 搭挂折角：以中点为折线，两半各向外垂 20°。
      const fold = ly >= 0 ? 1 : -1;
      const dz = Math.abs(ly) * Math.sin(0.35);
      p.setZ(v, dz * fold * 0.4 + 0.03 * Math.sin(ly * 9 + i));
      // 下端 1/4 卷曲。
      if (f > 0.75) p.setZ(v, p.getZ(v) + (f - 0.75) * 0.12);
      // 颜色：顶湿深 → 底干浅。
      const c = kelpWet.clone().lerp(kelpDry, dry * f);
      const jf = 1 + (rng() - 0.5) * 0.08;
      col[v * 3] = Math.min(1, c.r * jf);
      col[v * 3 + 1] = Math.min(1, c.g * jf);
      col[v * 3 + 2] = Math.min(1, c.b * jf);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeVertexNormals();
    xf(g, x, barY - len / 2 + 0.02, 0);
    kelp.push(g);
  }
  // 滴水带 + 掉落的海藻 ×2。
  const drip = new THREE.PlaneGeometry(1.8, 0.25);
  paint(drip, shade(PALETTE.wetSand, 0.6), rng, 0.03);
  xf(drip, 0, 0.006, 0, -Math.PI / 2, 0, 0);
  kelp.push(drip);
  for (const [fx, fz, ry] of [[0.5, 0.4, 0.7], [-0.6, -0.35, 2.1]]) {
    const f = new THREE.PlaneGeometry(0.12, 0.6, 1, 4);
    const p = f.getAttribute('position');
    for (let v = 0; v < p.count; v++) {
      p.setZ(v, 0.05 * Math.sin(p.getY(v) * 8));
    }
    paint(f, shade(PALETTE.kelp, 0.85), rng, 0.04);
    f.computeVertexNormals();
    xf(f, fx, 0.01, fz, -Math.PI / 2, 0, ry);
    kelp.push(f);
  }
  group.add(mesh(mergeGeoms(wood), mats.wood));
  group.add(mesh(mergeGeoms(rope), mats.rope));
  group.add(mesh(mergeGeoms(kelp), mats.kelp));
  return { kind: 'rack', group, hp: 100 };
}

// ---------------------------------------------------------------------------
// 信标塔（卡 6）：石基—木骨三层—回廊—灯室—锥顶，五段叠建；
// 每段轮廓有进出（尤其回廊探出的一圈）。关掉发光、纯剪影仍认得出灯塔。
function buildBeacon(mats, rng) {
  const group = new THREE.Group();
  const wood = [], stone = [], brass = [], iron = [], glass = [];
  // 石基座：8 段收分圆柱 + 3 条石缝环 + 基脚乱石裙 + 门 + 门口小提灯。
  const base = new THREE.CylinderGeometry(1.3, 1.7, 2.2, 8);
  paint(base, PALETTE.rock, rng, 0.05);
  xf(base, 0, 1.1, 0);
  stone.push(base);
  for (const [y, r] of [[0.6, 1.58], [1.2, 1.47], [1.8, 1.36]]) {
    const ring = new THREE.TorusGeometry(r, 0.02, 4, 16);
    paint(ring, PALETTE.rockDark, rng, 0.03);
    xf(ring, 0, y, 0, Math.PI / 2, 0, 0);
    stone.push(ring);
  }
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + rng() * 0.4;
    const rock = new THREE.IcosahedronGeometry(0.16 + rng() * 0.1, 0);
    paint(rock, rng() < 0.5 ? PALETTE.rock : PALETTE.rockDark, rng, 0.06);
    xf(rock, Math.cos(a) * 1.95, 0.06, Math.sin(a) * 1.95, rng() * 3, rng() * 3, 0, 1.3, 0.55, 1);
    stone.push(rock);
  }
  const door = new THREE.BoxGeometry(0.5, 0.85, 0.06);
  paint(door, shade(PALETTE.driftwood, 0.7), rng, 0.03);
  xf(door, 0, 0.45, 1.62);
  stone.push(door);
  const doorLamp = new THREE.CylinderGeometry(0.05, 0.06, 0.14, 6);
  xf(doorLamp, 0.45, 0.9, 1.55);
  brass.push(doorLamp);
  // 木骨塔身 ×3 层：角柱 + X 形斜撑 + 层间横梁环；逐层内收。
  const layerW = [2.2, 1.9, 1.6];
  const layerY = [2.2, 4.1, 6.0];
  for (let L = 0; L < 3; L++) {
    const w = layerW[L], y0 = layerY[L], h = 1.9;
    for (const [cx, cz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const post = new THREE.BoxGeometry(0.14, h, 0.14);
      xf(post, cx * w / 2, y0 + h / 2, cz * w / 2);
      wood.push(post);
    }
    // X 撑：每面两根对角杆（面 x=±w/2 跨 z，面 z=±w/2 跨 x）。
    for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (nx !== 0) {
        wood.push(strut(nx * w / 2, y0, -w / 2, nx * w / 2, y0 + h, w / 2, 0.035, 5));
        wood.push(strut(nx * w / 2, y0, w / 2, nx * w / 2, y0 + h, -w / 2, 0.035, 5));
      } else {
        wood.push(strut(-w / 2, y0, nz * w / 2, w / 2, y0 + h, nz * w / 2, 0.035, 5));
        wood.push(strut(w / 2, y0, nz * w / 2, -w / 2, y0 + h, nz * w / 2, 0.035, 5));
      }
    }
    // 层间横梁环：顶部四根横梁。
    for (const [bx, bz, ry] of [[0, -w / 2, 0], [0, w / 2, 0], [-w / 2, 0, Math.PI / 2], [w / 2, 0, Math.PI / 2]]) {
      const beam = new THREE.BoxGeometry(w + 0.1, 0.1, 0.1);
      xf(beam, bx, y0 + h, bz, 0, ry, 0);
      wood.push(beam);
    }
  }
  // 爬梯：一侧两根竖杆 + 每 0.35 m 一根横档，直通回廊。
  wood.push(strut(1.25, 2.2, 0.3, 1.25, 7.9, 0.3, 0.025, 5));
  wood.push(strut(1.25, 2.2, -0.3, 1.25, 7.9, -0.3, 0.025, 5));
  for (let y = 2.55; y < 7.9; y += 0.35) {
    wood.push(strut(1.25, y, -0.3, 1.25, y, 0.3, 0.015, 4));
  }
  // 回廊：方形台板探出 0.5 m + 斜托 + 栏杆（每边 4 柱 + 上下两道横杆）。
  const deck = new THREE.BoxGeometry(2.6, 0.12, 2.6);
  xf(deck, 0, 7.96, 0);
  wood.push(deck);
  for (const [cx, cz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const br = new THREE.BoxGeometry(0.08, 0.6, 0.08);
    xf(br, cx * 1.05, 7.7, cz * 1.05, cx * 0.6, 0, cz * 0.6);
    wood.push(br);
  }
  for (let s = 0; s < 4; s++) {
    const a = s * Math.PI / 2;
    for (let i = 0; i < 4; i++) {
      const t = -0.9 + i * 0.6;
      const px = Math.cos(a) * 1.25 - Math.sin(a) * t;
      const pz = Math.sin(a) * 1.25 + Math.cos(a) * t;
      iron.push(strut(px, 8.02, pz, px, 8.87, pz, 0.015, 4));
    }
    for (const ry of [8.15, 8.85]) {
      const rail = new THREE.BoxGeometry(2.5, 0.03, 0.03);
      const px = Math.cos(a) * 1.25, pz = Math.sin(a) * 1.25;
      xf(rail, px, ry, pz, 0, -a, 0);
      iron.push(rail);
    }
  }
  // 灯室：角柱 + 玻璃面 + 斜格栅条 + 灯芯（座 + 亮球 + 弧形反光板）。
  for (const [cx, cz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const post = new THREE.BoxGeometry(0.08, 1.0, 0.08);
    xf(post, cx * 0.45, 8.52, cz * 0.45);
    wood.push(post);
  }
  for (let s = 0; s < 4; s++) {
    const a = s * Math.PI / 2;
    const px = Math.cos(a) * 0.46, pz = Math.sin(a) * 0.46;
    const pane = new THREE.PlaneGeometry(0.82, 0.9);
    xf(pane, px, 8.52, pz, 0, -a + Math.PI / 2, 0);
    glass.push(pane);
    iron.push(strut(px - Math.sin(a) * 0.4, 8.1, pz + Math.cos(a) * 0.4,
      px + Math.sin(a) * 0.4, 8.94, pz - Math.cos(a) * 0.4, 0.01, 4));
    iron.push(strut(px + Math.sin(a) * 0.4, 8.1, pz - Math.cos(a) * 0.4,
      px - Math.sin(a) * 0.4, 8.94, pz + Math.cos(a) * 0.4, 0.01, 4));
  }
  const lampBase = new THREE.CylinderGeometry(0.15, 0.18, 0.15, 8);
  xf(lampBase, 0, 8.1, 0);
  brass.push(lampBase);
  const lampCore = mesh(new THREE.SphereGeometry(0.18, 10, 8), mats.glowCore, false);
  lampCore.position.set(0, 8.45, 0);
  const reflector = new THREE.CylinderGeometry(0.24, 0.24, 0.5, 10, 1, true, 0, Math.PI);
  xf(reflector, 0, 8.45, 0, 0, Math.PI, 0);
  brass.push(reflector);
  // 塔顶盖：四棱锥顶 + 顶球 + 避雷针 + 小风向旗。
  const coneTop = new THREE.ConeGeometry(0.75, 0.7, 4);
  xf(coneTop, 0, 9.37, 0, 0, Math.PI / 4, 0);
  wood.push(coneTop);
  const topBall = new THREE.SphereGeometry(0.09, 8, 6);
  xf(topBall, 0, 9.75, 0);
  brass.push(topBall);
  iron.push(strut(0, 9.75, 0, 0, 10.25, 0, 0.012, 4));
  const flag = new THREE.PlaneGeometry(0.22, 0.12);
  xf(flag, 0.12, 10.15, 0, 0, 0, 0);
  iron.push(flag);
  // 拉索 ×3：回廊层向三个方向斜拉到地面石锚（两段折线，悬链微垂）。
  for (const a of [0.5, 2.6, 4.7]) {
    const ax = Math.cos(a) * 4.0, az = Math.sin(a) * 4.0;
    const sx = Math.cos(a) * 1.3, sz = Math.sin(a) * 1.3;
    const mx = (sx + ax) / 2, mz = (sz + az) / 2;
    iron.push(strut(sx, 7.9, sz, mx, 3.9, mz, 0.008, 4));
    iron.push(strut(mx, 3.9, mz, ax, 0.05, az, 0.008, 4));
    const anchor = new THREE.IcosahedronGeometry(0.14, 0);
    paint(anchor, PALETTE.rockDark, rng, 0.05);
    xf(anchor, ax, 0.05, az, 0, rng() * 3, 0, 1.3, 0.6, 1);
    stone.push(anchor);
  }
  // 光柱：beamPivot 只抬一次（灯室高 8.55 m），光束子件从 pivot 向上延展；
  // 光束锥倾斜 24°，主循环转 beamPivot.rotation.y 时光柱扫过天空。
  const BEAM_H = 8.55;
  const beamPivot = new THREE.Group();
  beamPivot.position.set(0, BEAM_H, 0);
  beamPivot.visible = false; // 主循环按 sim.beaconLit 开关
  const beamCone = new THREE.ConeGeometry(1.6, 30, 12, 1, true);
  beamCone.rotateX(Math.PI); // 尖朝下（pivot 处）、口朝上
  const beamMesh = mesh(beamCone, mats.beam, false);
  beamMesh.position.y = 15; // 锥体中心：光柱从 pivot 延展到 +30 m
  beamMesh.rotation.z = 0.42; // 倾斜 24°，旋转时扫空
  beamPivot.add(beamMesh);
  group.add(mesh(mergeGeoms(wood), mats.wood));
  group.add(mesh(mergeGeoms(stone), mats.stone));
  group.add(mesh(mergeGeoms(brass), mats.brass));
  group.add(mesh(mergeGeoms(iron), mats.iron));
  group.add(mesh(mergeGeoms(glass), mats.glass, false));
  group.add(lampCore);
  group.add(beamPivot);
  return { kind: 'beacon', group, hp: 100, beamPivot, lampCore, core: lampCore };
}

// ---------------------------------------------------------------------------
// 默认营地摆位（与 shots.js 的定妆摆位一致：火 (-5,-8)、庇护所 (-3,-10)
// 朝火、晾架 (0,-10)、提灯柱在两者之间、围栏沿营地前沿、信标在灯塔岬）。
// ensure() 不带位置时落在此处；主循环/shot-director 随后可再挪位置。
function placeDefault(entry, kind, fenceIndex) {
  const g = entry.group;
  let x = 0, z = 0, ry = 0;
  if (kind === 'fire') { x = -5; z = -8; ry = 2.36; }
  else if (kind === 'shelter') { x = -3; z = -10; ry = -0.95; }
  else if (kind === 'rack') { x = 0; z = -10; ry = 0.1; }
  else if (kind === 'lantern') { x = -4; z = -9; ry = 0; }
  else if (kind === 'fence') {
    x = -6.8 + fenceIndex * 2.4;
    z = -5.2 + (fenceIndex % 2) * 0.5;
    ry = 0.35 - fenceIndex * 0.2;
  } else if (kind === 'beacon') { x = 10; z = -38; ry = 0; }
  g.position.set(x, heightAt(x, z), z);
  g.rotation.y = ry;
}

// ---------------------------------------------------------------------------
// 工厂入口。main.js / shots.js 的契约：
//   createBuilds(scene, textures, rng) -> { list, byKind, ensure }
//   entry = { kind, group, hp, ... }；fence 另有 hp = FENCE_HP；
//   beacon entry 另有 beamPivot（children[0] = 光束锥）与 lampCore；
//   fire entry 另有 flame（三层焰组，供主循环闪烁）；
//   shelter entry 另有 doorLight；lantern entry 另有 lantern（提灯组）。
//   ensure([kind…])：缺失的补建（fence 每次新建一段），加进 scene。
export function createBuilds(scene, textures, rng) {
  const r = rngFn(rng);
  const mats = makeMaterials(textures);
  const list = [];
  const byKind = {};
  let fenceCount = 0;
  function makeBuild(kind) {
    if (kind === 'fire') return buildCampfire(mats, r);
    if (kind === 'shelter') return buildShelter(mats, r);
    if (kind === 'rack') return buildDryingRack(mats, r);
    if (kind === 'lantern') return buildLanternPost(mats, r);
    if (kind === 'beacon') return buildBeacon(mats, r);
    if (kind === 'fence') return buildFenceSegment(mats, r, 2.0);
    throw new Error('createBuilds: unknown kind ' + kind);
  }
  function ensure(kinds) {
    const made = [];
    for (const kind of kinds) {
      if (kind !== 'fence' && byKind[kind]) continue;
      const entry = makeBuild(kind);
      const fi = kind === 'fence' ? fenceCount++ : 0;
      placeDefault(entry, kind, fi);
      scene.add(entry.group);
      list.push(entry);
      if (kind !== 'fence' || !byKind.fence) byKind[kind] = entry;
      made.push(entry);
    }
    return made;
  }
  return { list, byKind, ensure };
}
