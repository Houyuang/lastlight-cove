// Builds — 6 constructible structures (GDD §3), each its own factory.
import * as THREE from '../vendor/three.module.min.js';
import { PALETTE } from './palette.js';
import { heightAt } from './terrain.js';
import { createRandom } from './random.js';

function std(color, o = {}) { return new THREE.MeshStandardMaterial({ color, roughness: 0.9, ...o }); }
// 落地物 blob 接地盘（调研 #11）：径向渐变圆盘，透明度约 0.35，落地物与地面之间不再悬空
function blobDisc(textures, radius) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2),
    new THREE.MeshBasicMaterial({ map: textures.blob, transparent: true, opacity: 0.35, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.05;
  m.renderOrder = 1;
  return m;
}
export function buildFire(x, z, textures) {
  const g = new THREE.Group();
  const stoneMat = new THREE.MeshStandardMaterial({ map: textures.stone, roughness: 1 });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const s = new THREE.Mesh(new THREE.IcosahedronGeometry(0.16 + (i % 2) * 0.05, 0), stoneMat);
    s.position.set(Math.cos(a) * 0.55, 0.08, Math.sin(a) * 0.55);
    s.castShadow = true; s.receiveShadow = true;
    g.add(s);
  }
  const woodMat = new THREE.MeshStandardMaterial({ map: textures.wood, roughness: 0.9 });
  for (let i = 0; i < 5; i++) {
    const log = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.9, 6), woodMat);
    const a = (i / 5) * Math.PI * 2;
    log.position.set(Math.cos(a) * 0.12, 0.3, Math.sin(a) * 0.12);
    log.rotation.set(Math.sin(a) * 0.7, 0, Math.cos(a) * 0.7);
    log.castShadow = true;
    g.add(log);
  }
  // flame: layered cones, emissive, flicker-driven in main.js
  const flameMat = new THREE.MeshStandardMaterial({ color: 0xff8a2a, emissive: 0xff6a00, emissiveIntensity: 2.4, transparent: true, opacity: 0.92 });
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.9, 8), flameMat);
  flame.position.y = 0.75; g.add(flame);
  const flame2 = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.55, 8),
    new THREE.MeshStandardMaterial({ color: 0xffd24a, emissive: 0xffb400, emissiveIntensity: 3 }));
  flame2.position.y = 0.7; g.add(flame2);
  const light = new THREE.PointLight(0xff8a2a, 0, 16, 1.6);
  light.position.y = 0.9; light.castShadow = true;
  light.shadow.mapSize.set(512, 512);
  g.add(light);
  g.add(blobDisc(textures, 1.4)); // 营火接地盘
  g.position.set(x, heightAt(x, z), z);
  return { group: g, flame, flame2, light, kind: 'fire' };
}
export function buildShelter(x, z, textures, rotY = 0.4) {
  const g = new THREE.Group();
  const woodMat = new THREE.MeshStandardMaterial({ map: textures.wood, roughness: 0.9 });
  const clothMat = new THREE.MeshStandardMaterial({ map: textures.oilcloth, roughness: 0.6 });
  const stoneMat = new THREE.MeshStandardMaterial({ map: textures.stone, roughness: 1 });
  // --- 骨架：叉柱 + 脊杆（构造卡 1） ---
  // 卡写叉柱高 1.25 m 与椽 2.6 m @ 52°（垂高 2.05 m）互斥——取脊高 2.05 m、柱高随之；
  // 52° 是坡面与水平夹角，坡面组绕 x 的旋转角 = 90° − 52° = 38°。
  const ridgeY = 2.05, ridgeZ = 0.85, slopeLen = 2.6;
  const slopeA = THREE.MathUtils.degToRad(38);
  for (const sx of [-1.6, 1.6]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, ridgeY, 6), woodMat);
    post.position.set(sx, ridgeY / 2 - 0.25, ridgeZ); // 柱脚入地 0.25 m
    post.castShadow = true; g.add(post);
    // 叉头：两根短杆在 yz 面张成 Y 形（35°），托住脊杆
    for (const fx of [0.6, -0.6]) {
      const fork = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.25, 6), woodMat);
      fork.position.set(sx, ridgeY - 0.05, ridgeZ);
      fork.rotation.x = fx;
      fork.castShadow = true; g.add(fork);
    }
    // 绑绳：脊杆与叉头交点，两道交叉 torus
    for (const rx of [0.5, -0.5]) {
      const tie = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.012, 6, 10), woodMat);
      tie.position.set(sx, ridgeY, ridgeZ);
      tie.rotation.y = Math.PI / 2; tie.rotation.x = rx;
      g.add(tie);
    }
  }
  const ridge = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 3.6, 6), woodMat);
  ridge.rotation.z = Math.PI / 2; ridge.position.set(0, ridgeY, ridgeZ); ridge.castShadow = true;
  g.add(ridge);
  // --- 斜椽 + 横格条（坡面组：原点=脊杆，绕 x 转 38°） ---
  const slope = new THREE.Group();
  slope.position.set(0, ridgeY, ridgeZ);
  slope.rotation.x = slopeA;
  g.add(slope);
  for (let i = 0; i < 11; i++) {
    const rx = -1.5 + i * 0.3 + (i % 2 ? 0.03 : -0.03);
    const r = 0.035 + (i % 3) * 0.007;
    const rafter = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.15, slopeLen + 0.15, 6), woodMat);
    rafter.position.set(rx, -(slopeLen + 0.15) / 2 + 0.15, 0); // 顶端探出脊杆 0.15 m
    rafter.castShadow = true;
    slope.add(rafter);
  }
  for (const dy of [-0.5, -1.3, -2.1]) {
    const batten = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 3.4, 5), woodMat);
    batten.rotation.z = Math.PI / 2; batten.position.set(0, dy, -0.06);
    slope.add(batten);
  }
  // --- 油布覆面：每跨椽距中点下垂 0.04–0.07 m，下沿探出椽脚 ---
  const clothGeo = new THREE.PlaneGeometry(3.4, 2.75, 8, 5);
  clothGeo.rotateY(Math.PI); // 法线朝外（坡面组 -Z）
  {
    const pos = clothGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i);
      const f = (((px + 1.7) / 0.3) % 1 + 1) % 1;
      pos.setZ(i, 0.02 + 0.05 * Math.sin(Math.PI * f)); // 下垂：跨中向内沉 0.05（法线外为 -Z，+Z 为向内）
    }
    clothGeo.computeVertexNormals();
  }
  const cloth = new THREE.Mesh(clothGeo, clothMat);
  cloth.position.set(0, -1.35, -0.06);
  cloth.castShadow = true; cloth.receiveShadow = true;
  slope.add(cloth);
  // 布面提亮：屋顶朝东北、背对黄昏低日与营火，顶面只剩冷阴影、实测读作深蓝平板；
  // 给布面一个极淡的暖色自发光（0.12，火光反弹的合理亮度），不改纹理与形状，只把阴影托出黑板区
  clothMat.emissive = new THREE.Color(PALETTE.lampWarm);
  clothMat.emissiveIntensity = 0.12;
  // 补丁（迎风角，深一号色）
  const patchGeo = new THREE.PlaneGeometry(0.4, 0.3);
  patchGeo.rotateY(Math.PI);
  const patch = new THREE.Mesh(patchGeo,
    new THREE.MeshStandardMaterial({ map: textures.oilcloth, roughness: 0.6, color: PALETTE.rockDark }));
  patch.position.set(1.15, -0.85, -0.1);
  slope.add(patch);
  // 压石 ×3（布面下沿）
  for (const px of [-1.2, 0, 1.2]) {
    const st = new THREE.Mesh(new THREE.IcosahedronGeometry(0.12, 0), stoneMat);
    st.position.set(px, -2.68, -0.08); st.castShadow = true;
    slope.add(st);
  }
  // --- 开口与门帘：正面朝火侧不设覆面；左侧 1/3 门帘半掀 25° 系在叉柱上 ---
  const curtainGeo = new THREE.PlaneGeometry(0.9, 1.1);
  curtainGeo.translate(0, -0.55, 0); // 上沿为旋转支点
  const curtain = new THREE.Mesh(curtainGeo, clothMat);
  curtain.position.set(-0.9, ridgeY, ridgeZ + 0.05);
  curtain.rotation.x = -0.44; // 下角向外掀起 25°
  curtain.castShadow = true;
  g.add(curtain);
  // 门光：开口内侧暖光（旧门缝板收窄后移入开口内）
  const doorGlow = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 1.1),
    new THREE.MeshStandardMaterial({ color: 0xffc46b, emissive: 0xff9a3c, emissiveIntensity: 1.2 }));
  doorGlow.position.set(0.4, 0.7, 0.55);
  g.add(doorGlow);
  // --- 内部件：卧铺 + 布卷 + 石灶烟管（烟管穿出布面） ---
  const bed = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.15, 0.7), woodMat);
  bed.position.set(-0.2, 0.12, -0.2); bed.castShadow = true; g.add(bed);
  for (let i = 0; i < 5; i++) {
    const slat = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.9, 5), woodMat);
    slat.rotation.z = Math.PI / 2; slat.position.set(-0.2, 0.22, -0.45 + i * 0.13);
    g.add(slat);
  }
  const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.8, 8), clothMat);
  roll.position.set(1.2, 0.45, 0.65); roll.rotation.z = 0.3; roll.castShadow = true; g.add(roll);
  for (const sx of [-0.12, 0.12, 0]) {
    const st = new THREE.Mesh(new THREE.IcosahedronGeometry(0.09, 0), stoneMat);
    st.position.set(0.75 + sx, 0.06, 0.15); g.add(st);
  }
  const chimney = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.7, 6), stoneMat);
  chimney.position.set(0.8, 1.35, 0.2); g.add(chimney);
  // --- 地锚与拉绳：布面上沿两角 → 地面木桩 ---
  const strut = (a, b, r, mat) => {
    const d = new THREE.Vector3().subVectors(b, a);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, d.length(), 5), mat);
    m.position.copy(a).addScaledVector(d, 0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
    m.castShadow = true;
    return m;
  };
  for (const sx of [-1.7, 1.7]) {
    g.add(strut(new THREE.Vector3(sx, ridgeY - 0.05, ridgeZ), new THREE.Vector3(sx * 1.35, 0.05, ridgeZ + 0.75), 0.012, woodMat));
    const peg = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.35, 5), woodMat);
    peg.position.set(sx * 1.35, 0.12, ridgeZ + 0.75); peg.rotation.x = 0.35;
    g.add(peg);
  }
  g.add(blobDisc(textures, 2.2)); // 庇护所接地盘
  g.position.set(x, heightAt(x, z), z);
  g.rotation.y = rotY;
  return { group: g, kind: 'shelter' };
}
export function buildLanternPost(x, z, textures) {
  const g = new THREE.Group();
  const woodMat = new THREE.MeshStandardMaterial({ map: textures.wood, roughness: 0.9 });
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 2.4, 6), woodMat);
  post.position.y = 1.2; post.castShadow = true;
  g.add(post);
  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.7, 6), woodMat);
  arm.rotation.z = Math.PI / 2; arm.position.set(0.3, 2.3, 0);
  g.add(arm);
  const cage = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.3, 8),
    new THREE.MeshStandardMaterial({ color: PALETTE.lampWarm, emissive: PALETTE.lampWarm, emissiveIntensity: 2 }));
  cage.position.set(0.6, 2.1, 0);
  g.add(cage);
  const light = new THREE.PointLight(0xffc46b, 0, 10, 1.8);
  light.position.set(0.6, 2.1, 0);
  g.add(light);
  g.add(blobDisc(textures, 0.8)); // 提灯柱接地盘
  g.position.set(x, heightAt(x, z), z);
  return { group: g, light, kind: 'lantern' };
}
// ---- Wattle fence (构造卡 2)：真编织几何，实体与虚影共用同一套件 ----
// 每段：竖桩（间距 0.4 m、桩顶参差 ±0.04、交替倾斜 ±2°）+ 8 行编杆（TubeGeometry，
// CatmullRom 路径在每根竖桩处交替穿到桩前/桩后，偏移=桩半径+杆半径≈0.045 m）；
// 顶行两根相位差 π 的正弦管绞合收口。实体与虚影共用 fenceParts() 的几何，只换材质。
// 段长默认 3.0 m（与 FENCE_SPOTS 布局一致；卡写 2.0 m 为构造模数，布局已按 3.0 排定，不动）。
function fenceParts(len = 3.0) {
  const rng = createRandom(4242);
  const parts = []; // { geo, kind: 'post'|'rod', row?, postX? }
  const nPosts = Math.max(2, Math.round(len / 0.4) + 1);
  const postXs = [];
  for (let i = 0; i < nPosts; i++) postXs.push(-len / 2 + (i * len) / (nPosts - 1));
  postXs.forEach((x, i) => {
    const end = i === 0 || i === nPosts - 1;
    const h = 1.1 + (rng() - 0.5) * 0.08;
    const geo = new THREE.CylinderGeometry(end ? 0.075 : 0.055, end ? 0.09 : 0.07, h, 6);
    geo.translate(0, h / 2, 0); // 桩底落到原点
    geo.rotateZ((i % 2 ? 1 : -1) * 0.035); // 交替倾斜 ±2°（绕桩底转）
    geo.translate(x, 0, 0);
    parts.push({ geo, kind: 'post', postX: x });
  });
  for (let r = 0; r < 8; r++) {
    const y = 0.12 + r * 0.12;
    const phase = r % 2 ? 1 : -1;
    const pts = [new THREE.Vector3(-len / 2 - 0.06, y + (rng() - 0.5) * 0.02, phase * 0.045)];
    postXs.forEach((x, i) => {
      pts.push(new THREE.Vector3(x, y + (rng() - 0.5) * 0.015, (i % 2 ? -phase : phase) * 0.045));
    });
    pts.push(new THREE.Vector3(len / 2 + 0.06, y + (rng() - 0.5) * 0.02, -phase * 0.045));
    const curve = new THREE.CatmullRomCurve3(pts);
    const radius = r % 4 === 3 ? 0.03 : 0.018; // 每 4 行一根粗杆
    parts.push({ geo: new THREE.TubeGeometry(curve, Math.max(24, Math.round(len * 24)), radius, 5, false), kind: 'rod', row: r });
  }
  // 顶行绞合：两条相位差 π 的正弦管并行，绕端桩收口
  for (const sgn of [1, -1]) {
    const pts = [];
    const n = 24;
    for (let i = 0; i <= n; i++) {
      const x = -len / 2 + (i / n) * len;
      pts.push(new THREE.Vector3(x, 1.0 + 0.015 * Math.sin((i / n) * Math.PI * 6), 0.03 * Math.sin((i / n) * Math.PI * 6) * sgn));
    }
    parts.push({ geo: new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 72, 0.014, 4, false), kind: 'rod', row: 8 });
  }
  return parts;
}
function assembleFence(parts, postMat, rodMat) {
  const g = new THREE.Group();
  const meshes = [];
  for (const p of parts) {
    const m = new THREE.Mesh(p.geo, p.kind === 'post' ? postMat : rodMat);
    m.castShadow = true;
    m.userData.kind = p.kind; m.userData.row = p.row; m.userData.postX = p.postX;
    g.add(m); meshes.push(m);
  }
  g.userData.meshes = meshes;
  return g;
}
// 夜图「被啃歪的围栏段」（卡 2 破损变体）：整段倾斜 7°、下部 3 行缺 2 根编杆、1 根竖桩中折
export function damageFence(g) {
  g.rotation.z = 0.12;
  const meshes = g.userData.meshes;
  for (const m of meshes) {
    if (m.userData.kind === 'rod' && (m.userData.row === 0 || m.userData.row === 2)) m.visible = false;
  }
  const posts = meshes.filter((m) => m.userData.kind === 'post');
  const victim = posts[Math.floor(posts.length / 2)];
  if (victim) {
    victim.visible = false;
    const x = victim.userData.postX;
    const stub = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.07, 0.55, 6), victim.material);
    stub.position.set(x, 0.275, 0); stub.castShadow = true; g.add(stub);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.055, 0.6, 6), victim.material);
    top.position.set(x + 0.12, 0.85, 0.05); top.rotation.z = -0.26; top.castShadow = true; g.add(top);
  }
}
export function buildFence(x, z, rotY, textures, opts = {}) {
  const parts = fenceParts(opts.len ?? 3.0);
  const woodMat = new THREE.MeshStandardMaterial({ map: textures.wood, roughness: 0.9 });
  const reedMat = new THREE.MeshStandardMaterial({ map: textures.reed, roughness: 0.9 });
  const g = assembleFence(parts, woodMat, reedMat);
  g.add(blobDisc(textures, 1.6)); // 围栏接地盘
  g.position.set(x, heightAt(x, z), z);
  g.rotation.y = rotY;
  if (opts.damaged) damageFence(g);
  return { group: g, kind: 'fence', hp: 60 };
}
// 建造虚影：与实体同一套编织几何，只换半透明发光材质（卡 2：虚影里必须看见桩与编杆）
export function buildFenceGhost(len = 3.0) {
  const parts = fenceParts(len);
  const gm = ghostMaterial();
  return assembleFence(parts, gm, gm);
}
export function buildRack(x, z, textures) {
  const g = new THREE.Group();
  const woodMat = new THREE.MeshStandardMaterial({ map: textures.wood, roughness: 0.9 });
  for (const sx of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 1.8, 6), woodMat);
    post.position.set(sx * 1.1, 0.9, 0); post.castShadow = true;
    g.add(post);
  }
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.4, 6), woodMat);
  bar.rotation.z = Math.PI / 2; bar.position.y = 1.7;
  g.add(bar);
  const kelpMat = std(PALETTE.kelp);
  for (let i = 0; i < 4; i++) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.7, 0.03), kelpMat);
    strip.position.set(-0.8 + i * 0.55, 1.3, 0);
    strip.rotation.z = (i % 2 ? 1 : -1) * 0.06;
    g.add(strip);
  }
  g.add(blobDisc(textures, 1.2)); // 晾架接地盘
  g.position.set(x, heightAt(x, z), z);
  return { group: g, kind: 'rack' };
}
export function buildBeacon(x, z, textures) {
  const g = new THREE.Group();
  const stoneMat = new THREE.MeshStandardMaterial({ map: textures.stone, roughness: 1 });
  const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.7, 7.5, 10), stoneMat);
  tower.position.y = 3.75; tower.castShadow = true; tower.receiveShadow = true;
  g.add(tower);
  const bandMat = std(PALETTE.rustLining);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(1.28, 1.28, 0.5, 10), bandMat);
  band.position.y = 5.2;
  g.add(band);
  const room = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 1.3, 8),
    new THREE.MeshStandardMaterial({ color: 0xffe8a0, emissive: 0xffd24a, emissiveIntensity: 0.4, transparent: true, opacity: 0.9 }));
  room.position.y = 8.1;
  g.add(room);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(1.2, 0.9, 8), std(0x3a2a1a));
  roof.position.y = 9.2; roof.castShadow = true;
  g.add(roof);
  // rotating beam: volumetric cone + spot light, driven in main.js
  const beamMat = new THREE.MeshBasicMaterial({ color: 0xffe8a0, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
  const beam = new THREE.Mesh(new THREE.ConeGeometry(2.2, 16, 12, 1, true), beamMat);
  beam.position.set(0, 8.1, 0);
  beam.rotation.z = Math.PI / 2;
  beam.geometry.translate(0, 8, 0);
  const beamPivot = new THREE.Group();
  beamPivot.position.y = 8.1;
  beamPivot.add(beam);
  g.add(beamPivot);
  const light = new THREE.PointLight(0xffe8a0, 0, 34, 1.4);
  light.position.y = 8.1;
  g.add(light);
  g.add(blobDisc(textures, 2.5)); // 信标塔接地盘
  g.position.set(x, heightAt(x, z), z);
  return { group: g, beamPivot, light, room, kind: 'beacon' };
}
// Ghost preview for the build menu (semi-transparent).
export function ghostMaterial() {
  return new THREE.MeshBasicMaterial({ color: 0x7fe8c8, transparent: true, opacity: 0.35, depthWrite: false });
}
