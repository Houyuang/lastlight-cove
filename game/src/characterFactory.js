// Character factory — keeper + three threat species.
// Injection items 1-6 are built here (swept variable-ellipse limbs, deltoid blobs,
// split torso/pelvis ellipse ratios, deformed skulls, micro-geometry faces, dome-shell hats);
// items 7-10 live in animation.js and are driven from main.js.
import * as THREE from '../vendor/three.module.min.js';
import { PALETTE } from './palette.js';
import { KEEPER_PROFILE, SPECIES } from './catalog.js';

function std(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, ...opts });
}
// Toon ramp + rim（调研 #6，诚实边界：参数来自二手研究笔记，先在主角身上小样验证再推广到物种）。
// 3 阶 ramp [0.62, 0.85, 1.0]：暗部保持彩色不当灰黑；rim 用 Fresnel 注入（强度 0.6、色取提灯暖黄/物种主题色）。
const TOON_RAMP = (() => {
  const tex = new THREE.DataTexture(new Uint8Array([158, 217, 255]), 3, 1, THREE.RedFormat);
  tex.minFilter = THREE.NearestFilter; tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
})();
function toonify(mat, rimHex, rimStrength = 0.6) {
  const m = new THREE.MeshToonMaterial({
    color: mat.color, map: mat.map ?? null, bumpMap: mat.bumpMap ?? null, bumpScale: mat.bumpScale ?? 1,
    emissive: mat.emissive, emissiveIntensity: mat.emissiveIntensity,
    transparent: mat.transparent, opacity: mat.opacity,
  });
  m.gradientMap = TOON_RAMP;
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = { value: new THREE.Color(rimHex) };
    shader.uniforms.uRimStrength = { value: rimStrength };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRimN; varying vec3 vRimV;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvRimN = normalize(normalMatrix * normal);\nvRimV = -mvPosition.xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRimN; varying vec3 vRimV; uniform vec3 uRimColor; uniform float uRimStrength;')
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
        float rimF = pow(1.0 - max(dot(normalize(vRimN), normalize(vRimV)), 0.0), 2.0);
        gl_FragColor.rgb += uRimColor * rimF * uRimStrength;`);
  };
  return m;
}
// Item 1: limb swept from >=5 keyframes of variable ellipse sections (rf != rb),
// muscle peaks at 6% (upper) / 30% (lower) of segment length. No two-radius cylinders.
export function sweptLimb(profile, mat, radial = 10) {
  const frames = profile.frames, len = profile.len;
  const rings = frames.length;
  const pos = [], idx = [], nor = [];
  for (let r = 0; r < rings; r++) {
    const [t, rf, rb] = frames[r];
    for (let s = 0; s <= radial; s++) {
      const a = (s / radial) * Math.PI * 2;
      pos.push(Math.cos(a) * rf, -t * len, Math.sin(a) * rb);
    }
  }
  for (let r = 0; r < rings - 1; r++) {
    for (let s = 0; s < radial; s++) {
      const a = r * (radial + 1) + s, b = a + radial + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  return mesh;
}
// Item 4: skull deformation — jaw taper >=25%, back taper >=30%, chin pushed forward.
export function deformedSkull(r, mat, jawTaper = 0.28, backTaper = 0.34, chinPush = 0.03) {
  const geo = new THREE.SphereGeometry(r, 20, 16);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    let nx = x, ny = y, nz = z;
    if (y < 0) { // 下颌收分
      const f = 1 - jawTaper * (-y / r);
      nx *= f; nz *= f;
    }
    if (z < 0) { // 后脑收分
      const f = 1 - backTaper * (-z / r);
      nx *= f; ny *= f * 0.9 + 0.1 * (ny / r);
    }
    if (y < -0.3 * r && z > 0) nz += chinPush; // 下巴前推
    p.setXYZ(i, nx, ny, nz);
  }
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  return mesh;
}
// Item 5: micro-geometry face (1-3 cm pieces) merged into the head group.
export function microFace(head, skinMat, opts = {}) {
  const g = new THREE.Group();
  const dark = std(0x1a1210);
  const eyeMat = std(0x2a1a10);
  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.016, 8, 6), eyeMat);
    eye.position.set(sx * 0.038, 0.012, 0.088); eye.scale.set(1, 1.3, 0.6);
    g.add(eye);
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.008, 0.012), dark);
    brow.position.set(sx * 0.038, 0.045, 0.088); brow.rotation.z = sx * -0.12;
    g.add(brow);
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.018, 6, 5), skinMat);
    ear.position.set(sx * 0.098, 0, 0); ear.scale.set(0.5, 1, 0.8);
    g.add(ear);
  }
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.035, 6), skinMat);
  nose.position.set(0, -0.012, 0.095); nose.rotation.x = Math.PI / 2 - 0.35;
  g.add(nose);
  const lip = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.008, 0.01), std(0x8a4a3a));
  lip.position.set(0, -0.055, 0.085);
  g.add(lip);
  head.add(g);
  return g;
}
// Item 6: dome-shell hat — skull-hugging shell (inflate 1.03-1.16, phi split) + brim ring.
export function keeperHat(mat, brimMat) {
  const g = new THREE.Group();
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(0.115, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), mat);
  dome.scale.set(1, 0.95, 1.08);
  dome.position.y = 0.02;
  dome.castShadow = true;
  g.add(dome);
  const brim = new THREE.Mesh(new THREE.TorusGeometry(0.125, 0.018, 8, 24), brimMat);
  brim.rotation.x = Math.PI / 2; brim.position.y = 0.015;
  brim.scale.set(1, 1, 1.15);
  brim.castShadow = true;
  g.add(brim);
  return g;
}
export function createKeeper(textures) {
  const P = KEEPER_PROFILE;
  const g = new THREE.Group();
  // 外套材质（质感升级 2026-12-01，只动材质不动几何）：专用密织油布纹理（平铺 3×2）+ 同图 bump，
  // 织纹与蜡光在正常观看距离可读，不再是平涂深色块
  const coatTex = textures.oilclothCoat ?? textures.oilcloth;
  const coatMat = toonify(new THREE.MeshStandardMaterial({
    map: coatTex, bumpMap: coatTex, bumpScale: 0.15,
    color: 0xffffff, roughness: 0.52, metalness: 0.05,
  }), PALETTE.lampWarm, 0.6); // 调研 #6：主角先行小样（toon ramp + rim 注入）
  const skinMat = toonify(std(PALETTE.skin), PALETTE.lampWarm, 0.35);
  const darkMat = toonify(std(0x2a2018), PALETTE.lampWarm, 0.4);
  const joints = {};
  // pelvis (SZ 0.70) + torso (SZ 0.64) — item 3, separate ratios
  const pelvis = new THREE.Mesh(new THREE.SphereGeometry(0.19, 14, 10), coatMat);
  pelvis.scale.set(1, 0.82, P.pelvisSZ); pelvis.position.y = 0.98; pelvis.castShadow = true;
  g.add(pelvis);
  const torso = new THREE.Mesh(new THREE.SphereGeometry(0.21, 14, 12), coatMat);
  torso.scale.set(1, 1.25, P.torsoSZ); torso.position.y = 1.28; torso.castShadow = true;
  g.add(torso);
  joints.spine = new THREE.Group(); joints.spine.position.y = 1.28; g.add(joints.spine);
  // coat skirt — flares past the knee, spring-driven (item 10)
  const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.34, 0.62, 12, 1, true), coatMat);
  skirt.position.y = 0.72; skirt.castShadow = true;
  g.add(skirt);
  joints.skirt = skirt;
  // head: deformed skull + micro face + dome hat — items 4, 5, 6
  const neck = new THREE.Group(); neck.position.y = 1.56; g.add(neck);
  const head = deformedSkull(0.105, skinMat, P.skull.jawTaper, P.skull.backTaper, P.skull.chinPush);
  head.position.y = 0.09; neck.add(head);
  microFace(head, skinMat);
  const hat = keeperHat(toonify(std(PALETTE.hatBrown), PALETTE.lampWarm, 0.5), toonify(std(0x3a2812), PALETTE.lampWarm, 0.5));
  hat.position.y = 0.16; neck.add(hat);
  joints.head = neck;
  // arms: shoulder pivots + deltoid blobs (item 2) + swept limbs (item 1)
  joints.armL = new THREE.Group(); joints.armL.position.set(-0.24, 1.46, 0); g.add(joints.armL);
  joints.armR = new THREE.Group(); joints.armR.position.set(0.24, 1.46, 0); g.add(joints.armR);
  for (const [side, j] of [['L', joints.armL], ['R', joints.armR]]) {
    const sgn = side === 'L' ? -1 : 1;
    const delt = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), coatMat);
    delt.scale.set(...P.deltoid); delt.position.set(sgn * 0.02, 0.02, 0); delt.castShadow = true;
    j.add(delt);
    const upper = sweptLimb(P.limbProfiles.upperArm, coatMat);
    j.add(upper);
    const elbow = new THREE.Group(); elbow.position.y = -P.limbProfiles.upperArm.len; j.add(elbow);
    const fore = sweptLimb(P.limbProfiles.forearm, coatMat);
    elbow.add(fore);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), skinMat);
    hand.scale.set(0.8, 1.2, 0.9); hand.position.y = -P.limbProfiles.forearm.len - 0.02;
    elbow.add(hand);
    j.userData.elbow = elbow;
  }
  // legs: swept limbs, coat-coloured trousers
  joints.legL = new THREE.Group(); joints.legL.position.set(-0.11, 0.92, 0); g.add(joints.legL);
  joints.legR = new THREE.Group(); joints.legR.position.set(0.11, 0.92, 0); g.add(joints.legR);
  for (const j of [joints.legL, joints.legR]) {
    const thigh = sweptLimb(P.limbProfiles.thigh, darkMat);
    j.add(thigh);
    const knee = new THREE.Group(); knee.position.y = -P.limbProfiles.thigh.len; j.add(knee);
    const shin = sweptLimb(P.limbProfiles.shin, darkMat);
    knee.add(shin);
    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.07, 0.2), std(0x2a1c10));
    boot.position.set(0, -P.limbProfiles.shin.len - 0.065, 0.03); boot.castShadow = true; // 靴底落 0（实测修正：原 -0.02 使靴底悬空 4.5cm）
    knee.add(boot);
    j.userData.knee = knee;
  }
  // rope coil on the back (item 10 spring target #2)
  const ropeMat = new THREE.MeshStandardMaterial({ map: textures.rope, roughness: 0.9 });
  const coil = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.09 - i * 0.012, 0.022, 6, 16), ropeMat);
    ring.position.y = 0.02 + i * 0.045;
    coil.add(ring);
  }
  coil.position.set(0, 1.3, -0.16);
  coil.rotation.x = 0.2;
  g.add(coil);
  joints.coil = coil;
  // lantern in the RIGHT hand (silhouette anchor): brass + glass + warm core
  const lantern = new THREE.Group();
  const cage = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.16, 8, 1, true),
    new THREE.MeshStandardMaterial({ map: textures.brass, metalness: 0.7, roughness: 0.35 }));
  lantern.add(cage);
  const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, 0.12, 8),
    new THREE.MeshStandardMaterial({ color: PALETTE.lampWarm, emissive: PALETTE.lampWarm, emissiveIntensity: 1.6, transparent: true, opacity: 0.85 }));
  lantern.add(glass);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.05, 8), std(PALETTE.brass, { metalness: 0.7, roughness: 0.35 }));
  cap.position.y = 0.1; lantern.add(cap);
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.008, 6, 12, Math.PI), std(PALETTE.brass, { metalness: 0.7 }));
  handle.position.y = 0.13; lantern.add(handle);
  lantern.position.set(0.09, -0.34, 0.05); // 提灯外移出外套下摆轮廓（实测修正：原 (0,-0.34,0.02) 藏在裙摆剪影里，定妆卡正视看不见提灯）
  joints.armR.userData.elbow.add(lantern);
  joints.lantern = lantern;
  // 轮廓光（质感升级 2026-12-01，只加光不动几何）：暖色点光固定在守灯人前上方（提灯一侧），
  // 给帽檐顶/肩线/外套前缘一道火光感的轮廓边，与提灯点光（keeperLight）分工。
  // 注：初版放在身后 (0,1.78,-0.55) 离头太近把后脑打成白片，已改前上方并降强度。
  const rim = new THREE.PointLight(0xffa860, 1.8, 5, 2);
  rim.position.set(0.35, 2.05, 0.85);
  g.add(rim);
  joints.rim = rim;
  // axe in the LEFT hand
  const axe = new THREE.Group();
  const haft = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.62, 6), std(0x6a4a28));
  haft.castShadow = true; axe.add(haft);
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.02), std(0xb8bcc2, { metalness: 0.8, roughness: 0.3 }));
  blade.position.set(0.08, 0.26, 0); blade.castShadow = true; axe.add(blade);
  axe.position.set(0, -0.32, 0.05);
  joints.armL.userData.elbow.add(axe);
  joints.axe = axe;
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return { group: g, joints };
}
// ---- Threats: three species, three different profile tables, no recoloured clones ----
export function createCrab() {
  const S = SPECIES.crab;
  const g = new THREE.Group();
  const shellMat = toonify(std(PALETTE.crabShell, { roughness: 0.7 }), PALETTE.lampWarm, 0.6);
  const shell = new THREE.Mesh(new THREE.SphereGeometry(0.55, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), shellMat);
  shell.scale.set(1, S.shell.squash, 0.85);
  shell.position.y = 0.08; shell.castShadow = true;
  g.add(shell);
  // rim teeth ring
  const toothMat = std(0x2a2440);
  for (let i = 0; i < S.shell.rimTeeth; i++) {
    const a = (i / S.shell.rimTeeth) * Math.PI * 2;
    const t = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.09, 4), toothMat);
    t.position.set(Math.cos(a) * 0.55, 0.12, Math.sin(a) * 0.47);
    t.rotation.z = -Math.cos(a) * 0.9; t.rotation.x = Math.sin(a) * 0.9;
    g.add(t);
  }
  // eye stalks + glowing eyes (near: stalks; far: the eye pair alone reads)
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0xffe08a, emissive: 0xffc46b, emissiveIntensity: 2.2 });
  const joints = { eyes: [] };
  for (const sx of [-1, 1]) {
    const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.22, 6), shellMat);
    stalk.position.set(sx * 0.16, 0.32, 0.32); stalk.rotation.x = -0.25;
    g.add(stalk);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), eyeMat);
    eye.position.set(sx * 0.16, 0.44, 0.38);
    g.add(eye);
    joints.eyes.push(eye);
  }
  // 6 legs + 2 claws (capsule segments)
  const legMat = toonify(std(0x3a3050), PALETTE.lampWarm, 0.5);
  joints.legs = [];
  for (let i = 0; i < 6; i++) {
    const side = i < 3 ? -1 : 1, k = i % 3;
    const leg = new THREE.Group();
    leg.position.set(side * 0.4, 0.14, -0.25 + k * 0.25);
    const seg = new THREE.Mesh(new THREE.CapsuleGeometry(0.035, 0.3, 3, 6), legMat);
    seg.rotation.z = side * 1.1; seg.position.set(side * 0.16, 0, 0);
    seg.castShadow = true;
    leg.add(seg);
    g.add(leg);
    joints.legs.push(leg);
  }
  joints.claws = [];
  for (const sx of [-1, 1]) {
    const claw = new THREE.Group();
    claw.position.set(sx * 0.55, 0.14, 0.35);
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.04, 0.28, 3, 6), legMat);
    arm.rotation.z = sx * 1.2; arm.position.set(sx * 0.15, 0, 0);
    claw.add(arm);
    const pincer = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.18, 6), toothMat);
    pincer.rotation.z = sx * -1.4; pincer.position.set(sx * 0.32, -0.05, 0);
    claw.add(pincer);
    g.add(claw);
    joints.claws.push(claw);
  }
  return { group: g, joints, species: 'crab' };
}
export function createStalker() {
  const S = SPECIES.stalker;
  const g = new THREE.Group();
  const hideMat = toonify(std(PALETTE.stalkerHide, { roughness: 0.9 }), 0x7fd8ff, 0.6);
  const darkMat = toonify(std(0x1a1820), 0x7fd8ff, 0.5);
  const joints = {};
  const pelvis = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 10), hideMat);
  pelvis.scale.set(1, 0.8, S.pelvisSZ); pelvis.position.y = 1.38; pelvis.castShadow = true;
  g.add(pelvis);
  const torso = new THREE.Mesh(new THREE.SphereGeometry(0.19, 12, 10), hideMat);
  torso.scale.set(1, 1.5, S.torsoSZ); torso.position.y = 1.74; torso.castShadow = true;
  g.add(torso);
  // spine spines
  for (let i = 0; i < 4; i++) {
    const sp = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.14, 4), darkMat);
    sp.position.set(0, 1.54 + i * 0.14, -0.13); sp.rotation.x = -0.6;
    g.add(sp);
  }
  const neck = new THREE.Group(); neck.position.y = 2.06; neck.rotation.x = 0.45; g.add(neck);
  const head = deformedSkull(0.11, hideMat, S.skull.jawTaper, S.skull.backTaper, S.skull.chinPush);
  head.scale.set(0.9, 1.25, 1.05); head.position.y = 0.1; neck.add(head);
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x9fe8ff, emissive: 0x7fd8ff, emissiveIntensity: 2.5 });
  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 6), eyeMat);
    eye.position.set(sx * 0.04, 0.12, 0.1);
    neck.add(eye);
  }
  joints.head = neck;
  joints.armL = new THREE.Group(); joints.armL.position.set(-0.22, 1.96, 0); g.add(joints.armL);
  joints.armR = new THREE.Group(); joints.armR.position.set(0.22, 1.96, 0); g.add(joints.armR);
  for (const j of [joints.armL, joints.armR]) {
    const upper = sweptLimb(S.limbProfiles.upperArm, hideMat);
    j.add(upper);
    const elbow = new THREE.Group(); elbow.position.y = -S.limbProfiles.upperArm.len; j.add(elbow);
    const fore = sweptLimb(S.limbProfiles.forearm, darkMat);
    elbow.add(fore);
    // elongated capsule finger cluster
    for (let f = 0; f < 3; f++) {
      const finger = new THREE.Mesh(new THREE.CapsuleGeometry(0.012, 0.16, 3, 5), darkMat);
      finger.position.set((f - 1) * 0.035, -S.limbProfiles.forearm.len - 0.09, 0.01);
      elbow.add(finger);
    }
    j.userData.elbow = elbow;
  }
  joints.legL = new THREE.Group(); joints.legL.position.set(-0.1, 1.32, 0); g.add(joints.legL);
  joints.legR = new THREE.Group(); joints.legR.position.set(0.1, 1.32, 0); g.add(joints.legR);
  for (const j of [joints.legL, joints.legR]) {
    const thigh = sweptLimb(S.limbProfiles.thigh, hideMat);
    j.add(thigh);
    const knee = new THREE.Group(); knee.position.y = -S.limbProfiles.thigh.len; j.add(knee);
    const shin = sweptLimb(S.limbProfiles.shin, darkMat);
    knee.add(shin);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, 0.22), darkMat);
    foot.position.set(0, -S.limbProfiles.shin.len + 0.025, 0.05); // 足底落 0（实测修正：原 -0.02 使足沉入地下 16.5cm）
    knee.add(foot);
    j.userData.knee = knee;
  }
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return { group: g, joints, species: 'stalker' };
}
export function createHeron() {
  const S = SPECIES.heron;
  const g = new THREE.Group();
  const paleMat = toonify(std(PALETTE.heronPale, { roughness: 0.85 }), PALETTE.heronPale, 0.6);
  const darkMat = toonify(std(0x8a8272), PALETTE.heronPale, 0.4);
  const joints = { wings: [], neckLinks: [] };
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 10), paleMat);
  body.scale.set(1, 0.9, 1.7); body.castShadow = true;
  g.add(body);
  // S-neck: 5 capsule links in a chain (spring-driven S sway, item 10)
  let parent = g; let y = 0.18, z = 0.42;
  for (let i = 0; i < S.neck.links; i++) {
    const link = new THREE.Group();
    link.position.set(0, y, z);
    link.rotation.x = i < 2 ? -0.5 : 0.55;
    const seg = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.22, 3, 6), paleMat);
    seg.position.y = 0.14; seg.castShadow = true;
    link.add(seg);
    parent.add(link);
    parent = link; y = 0.26; z = 0.02;
    joints.neckLinks.push(link);
  }
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.5, 6), std(0xd8a03a));
  beak.rotation.x = Math.PI / 2 - 0.15;
  beak.position.set(0, 0.28, 0.12);
  parent.add(beak);
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0xffd24a, emissive: 0xffc46b, emissiveIntensity: 2 });
  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), eyeMat);
    eye.position.set(sx * 0.07, 0.05, 0.1);
    parent.add(eye);
  }
  // wings: two swept segments each, thin, vertex-colour feather serration at the edge
  for (const sx of [-1, 1]) {
    const wing = new THREE.Group();
    wing.position.set(sx * 0.2, 0.12, 0);
    const inner = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.04, 0.6), paleMat);
    inner.position.set(sx * 0.45, 0, -0.05); inner.castShadow = true;
    wing.add(inner);
    const outer = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.03, 0.45), darkMat);
    outer.position.set(sx * 1.08, 0, -0.12); outer.castShadow = true; // 翼展合 3.4m（实测修正：原 1.25 使翼展 3.75m）
    wing.add(outer);
    // feather serration: 5 small cones along the trailing edge
    for (let f = 0; f < 5; f++) {
      const fe = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.16, 4), darkMat);
      fe.rotation.x = Math.PI / 2;
      fe.position.set(sx * (0.75 + f * 0.16), 0, -0.38);
      wing.add(fe);
    }
    g.add(wing);
    joints.wings.push(wing);
  }
  // trailing legs
  for (const sx of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.025, 0.55, 3, 5), darkMat);
    leg.position.set(sx * 0.12, -0.2, -0.45); leg.rotation.x = 1.35;
    g.add(leg);
  }
  return { group: g, joints, species: 'heron' };
}
export function createGull() {
  const g = new THREE.Group();
  const mat = std(0xe8e4da);
  const body = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.5, 6), mat);
  body.rotation.x = Math.PI / 2;
  g.add(body);
  const wings = [];
  for (const sx of [-1, 1]) {
    const w = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.02, 0.22), mat);
    w.position.set(sx * 0.38, 0, 0);
    g.add(w); wings.push(w);
  }
  return { group: g, wings };
}
