// LASTLIGHT COVE — boot, loop, lighting, interaction, shot mode.
// Fixed 1/60 s steps; one grade coefficient drives sky, fog, lights and post together.
import * as THREE from '../vendor/three.module.min.js';
import { STEP, DAY_SECONDS, COSTS, BUILD_NAMES, FUEL_PER_WOOD, LIGHT_RADIUS, PLAYER_SPEED, PLAYER_RUN, THREAT, RELIGHT_SECONDS } from './config.js';
import { gradeAt, phaseName, PALETTE } from './palette.js';
import { createRandom } from './random.js';
import { makeTextures } from './textures.js';
import { createSky, applyGradeToSky, sunDirection, moonDirection } from './sky.js';
import { createTerrain, createFoamRing, heightAt } from './terrain.js';
import { createWater } from './water.js';
import { scatterPines, scatterReeds, scatterGrass, scatterCampGrass, berryBush } from './vegetation.js';
import { cliffRock, boulderPile, shipwreck } from './rockworks.js';
import { createKeeper, createCrab, createStalker, createHeron, createGull } from './characterFactory.js';
import { buildFire, buildShelter, buildLanternPost, buildFence, buildRack, buildBeacon } from './builds.js';
import { scatterNodes, makeNode } from './gatherables.js';
import { createSim, stepSim, isNight, isDusk, canAfford, pay, addItem, eat, addFuel, scoreTotal, setMessage } from './sim.js';
import { createThreatDirector, stepThreats, spawnWave } from './threats.js';
import { createParticleSystem, EMITTERS } from './particles.js';
import { createAudio } from './audio.js';
import { createHUD } from './hud.js';
import { createInput } from './input.js';
import { createCamera, updateCamera } from './camera.js';
import { createPost } from './post.js';
import { damp, dampAngle, phaseGait, attackEnvelope, hitEnvelope, makeSpring, headStabilise } from './animation.js';
import { stageShot } from './shots.js';

const params = new URLSearchParams(window.location.search);
const shotName = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : 1103;
const rng = createRandom(seed);
const shotMode = !!shotName;

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.82; // 注：本管线场景渲进 RT，此值不作用于成图（2026-12-01 实测 1.82↔1.87 像素级无差）；真曝光杆是 post.setExposure（见 post 创建处）

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 900);
const textures = makeTextures();
const sky = createSky();
scene.add(sky.mesh);
const water = createWater();
scene.add(water.mesh);
scene.add(createTerrain(textures));
const foam = createFoamRing();
scene.add(foam);
scatterPines(scene, rng, 90);
scatterReeds(scene, rng, 220);
scatterGrass(scene, rng, 500);
scatterCampGrass(scene); // 营地 30 米圈草簇（调研 #12），独立种子
for (const [x, z] of [[-34, -20], [-6, -34], [8, -26], [30, -6], [-38, 14]]) scene.add(cliffRock(x, z, 0.9 + rng() * 0.7, rng));
for (const [x, z] of [[-18, 14], [20, -14], [6, 28], [-40, -4]]) scene.add(boulderPile(x, z, rng));
scene.add(shipwreck(-38, 6, rng));
scene.add(berryBush(-20, -14, rng));
scene.add(berryBush(4, -24, rng));
const nodes = scatterNodes(rng);
for (const n of nodes) scene.add(n.group);

// ---- lights ----
const sun = new THREE.DirectionalLight(0xfff2d0, 3);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
// 阴影加强（质感升级 2026-12-01）：视锥 ±70→±48 收紧到岛芯，纹素密度 ×2.1，阴影边缘可读；
// bias/normalBias 压掠射角噪点。落地深度靠真实方向光阴影，不靠贴地色斑。
sun.shadow.camera.left = -48; sun.shadow.camera.right = 48;
sun.shadow.camera.top = 48; sun.shadow.camera.bottom = -48;
sun.shadow.camera.far = 260;
sun.shadow.bias = -0.0005;
sun.shadow.normalBias = 0.02;
scene.add(sun); scene.add(sun.target);
// 灯光四层（调研 #2，2026-12-01）：暖色方向主光 + 半球光 sky/ground 双色（ground 取沙滩暖色，假反弹）
// + 点光（营火/提灯/信标）；平压的 AmbientLight 已关——其 0.8/0.4 的强度折进半球光（见 applyGrade），
// 暗部不再是一层死灰，亮度总量不变。
const hemi = new THREE.HemisphereLight(0xc2d8e8, 0x8a6a48, 0.75); // 地面色提亮 #4a3a28→#8a6a48：半球光地面反弹托住地面亮度（封面欠账手段）
scene.add(hemi);
const moon = new THREE.DirectionalLight(0xb8c8e8, 0);
moon.castShadow = true; // 月光实时阴影（质感升级 2026-12-01）：夜里物体同样有方向影落地
moon.shadow.mapSize.set(2048, 2048);
moon.shadow.camera.left = -48; moon.shadow.camera.right = 48;
moon.shadow.camera.top = 48; moon.shadow.camera.bottom = -48;
moon.shadow.camera.far = 260;
moon.shadow.bias = -0.0005;
moon.shadow.normalBias = 0.02;
scene.add(moon); scene.add(moon.target);

// ---- keeper ----
const keeper = createKeeper(textures);
scene.add(keeper.group);
const keeperLight = new THREE.PointLight(PALETTE.lampWarm, 0, 12, 1.8);
keeper.joints.lantern.add(keeperLight);
const skirtSpring = makeSpring(60, 9);
const coilSpring = makeSpring(60, 9);

// ---- gulls ----
const gulls = [];
for (let i = 0; i < 3; i++) {
  const gull = createGull();
  scene.add(gull.group);
  gulls.push({ ...gull, a: i * 2.1, r: 30 + i * 8, h: 16 + i * 3, speed: 0.12 + i * 0.02 });
}
// ---- particles ----
const ps = createParticleSystem(300);
scene.add(ps.points);

// ---- builds manager ----
const builds = { list: [], byKind: {} };
const CAMP = { fire: [-2, 2], shelter: [-7, -2], rack: [2.5, -1.5], lantern: [1.5, 5.5], beacon: [34, -38] };
const FENCE_SPOTS = [[-6, 7, 0.3], [0, 8.5, 1.2]];
function placeBuild(kind) {
  let b;
  if (kind === 'fire') b = buildFire(CAMP.fire[0], CAMP.fire[1], textures);
  else if (kind === 'shelter') b = buildShelter(CAMP.shelter[0], CAMP.shelter[1], textures);
  else if (kind === 'rack') b = buildRack(CAMP.rack[0], CAMP.rack[1], textures);
  else if (kind === 'lantern') b = buildLanternPost(CAMP.lantern[0], CAMP.lantern[1], textures);
  else if (kind === 'beacon') b = buildBeacon(CAMP.beacon[0], CAMP.beacon[1], textures);
  else if (kind === 'fence') {
    const spot = FENCE_SPOTS[builds.list.filter((x) => x.kind === 'fence').length % 2];
    b = buildFence(spot[0], spot[1], spot[2], textures);
    b.x = spot[0]; b.z = spot[1];
  }
  if (!b) return null;
  scene.add(b.group);
  builds.list.push(b);
  builds.byKind[kind] = b;
  return b;
}
builds.ensure = (kinds) => { for (const k of kinds) if (!builds.byKind[k]) placeBuild(k); };
const firePos = () => builds.byKind.fire ? new THREE.Vector3(CAMP.fire[0], 0, CAMP.fire[1]) : null;
const beaconPos = () => builds.byKind.beacon ? new THREE.Vector3(CAMP.beacon[0], 0, CAMP.beacon[1]) : null;

// ---- threats ----
const dir = createThreatDirector(rng);
const threatsApi = {
  stage(name) {
    // clear previous
    for (const t of dir.active) scene.remove(t.group);
    dir.active = [];
    const mk = (species, x, z, opts = {}) => {
      let rig = species === 'crab' ? createCrab() : species === 'stalker' ? createStalker() : createHeron();
      rig.group.position.set(x, species === 'heron' ? (opts.y ?? 12) : heightAt(x, z), z);
      rig.species = species; rig.hp = THREAT[species].hp; rig.phase = rng() * 6.28; rig.attackT = 0; rig.hitFlash = opts.hitFlash ?? 0;
      rig.speed = THREAT[species].speed;
      if (opts.yaw !== undefined) rig.group.rotation.y = opts.yaw;
      scene.add(rig.group);
      dir.active.push(rig);
      return rig;
    };
    if (name === 'cover') {
      // 北向机位布景：两只昼态暮蟹在中景左/中，苇影兽在中景右林缘（威胁在地平线）
      mk('crab', -13, -13, { yaw: 2.2 }); mk('crab', -6, -16, { yaw: 1.8 });
      mk('stalker', 8, -14, { yaw: -2.4 });
    } else if (name === 'gather') {
      mk('crab', -22, -8, { yaw: 2.0 }); mk('crab', -26, -4, { yaw: 2.4 });
    } else if (name === 'dusk') {
      // 黄昏：苇影兽在右（林缘剪影）、暮蟹在左中景——配合新北向机位
      // 摆位三修：旧 (12,-2)→(8,-4) 仍距机位 ~19m、兽高 2.2m 只占帧高 ~6% 且背对机位（r1/r2 均不可见）；
      // 改至 (4,5)——南侧苇沼边缘（苇影兽出自苇荡，故事自洽）、距机位 ~15m、距火 7m，正在围栏线外逼近，
      // 剪影占帧高 ~9%、双眼反光朝机位可读。yaw -1.55 正对机位与主角；不缩放（定妆卡 2.2m 不动，靠移近放大）
      const s = mk('stalker', 4, 5, { yaw: -1.55 });
      s.group.scale.setScalar(1.0);
      mk('crab', -14, -10, { yaw: 1.5 });
    } else if (name === 'night') {
      const s = mk('stalker', -1.2, 6.2, { yaw: 2.6, hitFlash: 0.5 });
      // 3 只暮蟹停在火光缘外（距营火 8–9m），围住火圈
      mk('crab', -10, -3, { yaw: 0.6 }); mk('crab', -9, 6, { yaw: 0.9 }); mk('crab', 4, -4, { yaw: 0.3 });
      // 苍鹭在北侧高空、月面方向（月在西北高空），掠过月面与信标光柱
      // 移近/降低：旧 (-12,20,-28) 从夜机位看仰角 +16.8°，超出帧顶（+9.2°）未入画；
      // 新 (-10,12,-26) 仰角 +5.5°，在帧内上部、翼展张开掠过夜空。月面本身仰角 38° 仍在帧外，
      // 「掠月」按夜空剪影读，不动全局月向
      // 再修：(-10,12,-26) 落在左上 HUD（体力面板）后，r1 实测被挡——移至 (-2,11,-26)，
      // 仰角 +3.9°、方位左偏 18.5°，在帧内上部中央、HUD 之外
      const h = mk('heron', -2, -26, { y: 11, yaw: -1.2 });
      h.group.rotation.z = 0.2;
    }
  },
};
const gullsApi = {
  stage(name) {
    // Deterministic in-frame placement per shot. Shot mode is a frozen frame (stepGame never
    // runs), so the live orbit update never moves the gulls — stage() is their only placement.
    // 修：旧版 stage() 是空函数，海鸥 group 停在 (0,0,0)（y=0，埋在地形下），封面图里不可见。
    const spots = {
      cover: [[-8, 11, -20], [0, 13, -26], [9, 10, -18]],
      gather: [[-14, 12, -22]],
      dusk: [[0, 14, -24]],
      night: [],
    }[name] ?? [];
    gulls.forEach((g, i) => {
      const s = spots[i];
      if (!s) { g.group.visible = false; return; }
      g.group.visible = true;
      g.group.position.set(s[0], s[1], s[2]);
      g.group.rotation.y = -0.6; // 飞向北-东，入画
      const flap = 0.45; // 固定中段挥翼姿势（shot 帧不跑动画）
      g.wings[0].rotation.z = flap; g.wings[1].rotation.z = -flap;
    });
  },
};
const heronApi = {};

// ---- sim / hud / input / audio ----
const sim = createSim();
sim.weather = 'sunny';
const hud = createHUD(document.body);
const input = createInput(canvas);
const audio = createAudio();
const camCtl = createCamera();
const post = createPost(renderer, window.innerWidth, window.innerHeight);
post.setExposure(1.10); // 全局曝光 +10%（质感升级 1.05 → 调研 #1 ACES 后补回高光压缩的亮度；四图目标带复核不越界）

// floaters
const floaterRoot = document.getElementById('floaters');
const floaters = [];
function addFloater(x, y, z, text) {
  const d = document.createElement('div');
  d.className = 'floater'; d.textContent = text;
  floaterRoot.appendChild(d);
  floaters.push({ d, x, y, z, life: 0 });
}
const fx = {
  chips: (x, y, z) => EMITTERS.woodChips(ps, x, y, z),
  floater: (x, y, z, t) => addFloater(x, y, z, t),
  // shot 模式不跑 stepGame，火星/烟须由 shot-director 主动发一波（封面/黄昏/夜图）
  embers: (x, y, z, n = 6) => { for (let i = 0; i < n; i++) EMITTERS.embers(ps, x, y, z); },
  smoke: (x, y, z, n = 2) => { for (let i = 0; i < n; i++) EMITTERS.smoke(ps, x, y, z); },
};

// ---- player state ----
const player = {
  group: keeper.group, joints: keeper.joints,
  pos: new THREE.Vector3(-2, 0, 6), yaw: 0.6,
  speed: 0, phase: 0, swingT: -1, swingCd: 0, pose: 'idle', lanternSwing: 0,
  buildT: 0, hitFlash: 0, relightT: 0, buildSel: 0, buildOpen: false,
};
player.group.position.set(-2, heightAt(-2, 6), 6);
let buildGhost = null;
function setGhost(kind) {
  if (buildGhost) { scene.remove(buildGhost); buildGhost = null; }
  if (!kind) return;
  const tmp = placeBuildGhost(kind);
  if (tmp) { buildGhost = tmp; scene.add(tmp); }
}
function placeBuildGhost(kind) {
  // cheap ghost: reuse a fence/rack silhouette box tinted translucent
  const g = new THREE.Group();
  const m = new THREE.MeshBasicMaterial({ color: PALETTE.glowcap, transparent: true, opacity: 0.35, depthWrite: false });
  const box = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.6, 2.4), m);
  box.position.y = 0.8;
  g.add(box);
  return g;
}

// ---- shot staging ----
let shotCam = null;
const world = {
  sim, player, builds, threats: threatsApi, nodes, gulls: gullsApi, heron: heronApi, fx, scene,
  addNode(kind, x, z) { const n = makeNode(kind, x, z, rng); nodes.push(n); scene.add(n.group); return n; },
};
if (shotMode) {
  shotCam = stageShot(world, shotName);
  sim.state = 'playing';
  document.getElementById('menu').style.display = 'none';
  hud.hideOverlay();
}

function applyGrade(grade, t) {
  const sd = sunDirection(grade);
  const md = moonDirection();
  applyGradeToSky(sky, grade, sd, md);
  scene.fog = new THREE.Fog(grade.skyLow, grade.fogNear, grade.fogFar); // 雾色 = 地平线色（调研 #7），与天空带同源
  const isN = grade.name === 'night';
  sun.position.copy(sd).multiplyScalar(120);
  sun.target.position.set(0, 0, 0);
  sun.intensity = isN ? 0 : grade.sunI;
  sun.color.setHex(grade.sun);
  moon.position.copy(md).multiplyScalar(120);
  moon.intensity = isN ? 0.8 : 0; // 月光 0.55→0.8：夜图目标亮度 55–75 的一部分
  hemi.intensity = grade.ambI + (isN ? 0.4 : 0.8); // 原 AmbientLight 0.8/0.4 的强度折进半球光（调研 #2）
  hemi.color.setHex(grade.hemi);
  water.uniforms.sunDir.value.copy(sd);
  water.uniforms.sunColor.value.setHex(grade.sun);
  water.uniforms.sunI.value = grade.sunI;
  post.setGrade(grade.tint, grade.tintAmt, grade.vignette, grade.gain ?? 1.0, grade.sat ?? 1.0);
  post.setTime(t);
}
function applyKeeperPose(dt) {
  const J = player.joints;
  const moving = player.speed > 0.5;
  const gait = phaseGait(player.phase, player.speed);
  const swingEnv = player.swingT >= 0 ? attackEnvelope(player.swingT, 0.35) : 0;
  const buildEnv = player.pose === 'build' ? 0.5 + 0.5 * Math.sin(player.buildT * 4) : 0;
  // legs
  const legLT = moving ? gait.legL : 0, legRT = moving ? gait.legR : 0;
  J.legL.rotation.x = damp(J.legL.rotation.x, legLT, 14, dt);
  J.legR.rotation.x = damp(J.legR.rotation.x, legRT, 14, dt);
  J.legL.userData.knee.rotation.x = damp(J.legL.userData.knee.rotation.x, moving ? gait.kneeL : 0.06, 14, dt);
  J.legR.userData.knee.rotation.x = damp(J.legR.userData.knee.rotation.x, moving ? gait.kneeR : 0.06, 14, dt);
  // arms: swing envelope drives the right (axe) arm, lantern arm swings with gait
  const armRT = player.swingT >= 0 ? -2.2 * swingEnv : (moving ? gait.armR : 0.1);
  J.armR.rotation.x = damp(J.armR.rotation.x, armRT, player.swingT >= 0 ? 28 : 14, dt);
  const armLT = player.pose === 'build' ? -1.4 * buildEnv : (moving ? gait.armL : 0.12);
  J.armL.rotation.x = damp(J.armL.rotation.x, armLT, 14, dt);
  // lantern swing arc (silhouette): side-to-side with gait phase
  J.armR.rotation.z = damp(J.armR.rotation.z, moving ? Math.sin(player.phase) * 0.18 : 0.06, 10, dt);
  // spine + head stabilisation (item 10)
  const spinePitch = moving ? 0.08 : 0.02;
  J.spine.rotation.x = damp(J.spine.rotation.x, spinePitch, 12, dt);
  J.head.rotation.x = damp(J.head.rotation.x, headStabilise(spinePitch) + (player.swingT >= 0 ? 0.1 : 0), 12, dt);
  // coat skirt + rope coil springs driven by bob and turn rate
  const skirtSway = skirtSpring.step(gait.bob * 2 + player.speed * 0.01, dt);
  J.skirt.rotation.x = skirtSway * 0.4;
  J.skirt.rotation.z = coilSpring.step(Math.sin(player.phase) * 0.05, dt);
  // bob
  player.group.position.y = heightAt(player.pos.x, player.pos.z) + (moving ? gait.bob : Math.sin(performance.now() * 0.0012) * 0.008);
}
function applyThreatPose(t, dt) {
  const J = t.joints;
  if (!J) return;
  const g = phaseGait(t.phase, t.speed);
  if (t.species === 'crab') {
    t.group.position.y = heightAt(t.group.position.x, t.group.position.z) + Math.abs(Math.sin(t.phase)) * 0.03;
    for (let i = 0; i < (J.legs?.length ?? 0); i++) {
      J.legs[i].rotation.x = Math.sin(t.phase * 2 + i * 1.1) * 0.25;
    }
    for (const c of J.claws ?? []) c.rotation.x = t.attackT > 0 ? -0.6 : 0;
  } else if (t.species === 'stalker') {
    J.legL.rotation.x = damp(J.legL.rotation.x, g.legL, 14, dt);
    J.legR.rotation.x = damp(J.legR.rotation.x, g.legR, 14, dt);
    J.armL.rotation.x = damp(J.armL.rotation.x, 0.25 + g.armL, 14, dt);
    J.armR.rotation.x = damp(J.armR.rotation.x, 0.25 + g.armR, 14, dt);
    if (J.head) J.head.rotation.x = damp(J.head.rotation.x, 0.45, 8, dt);
    if (t.hitFlash > 0) {
      const s = 1 + hitEnvelope(Math.min(1, 0.3 - t.hitFlash), 0.3) * 0.15;
      t.group.scale.setScalar(s);
    } else t.group.scale.setScalar(1);
  } else if (t.species === 'heron') {
    const flap = Math.sin(t.phase * 1.4);
    for (const w of J.wings ?? []) w.rotation.z = (w.position.x > 0 ? 1 : -1) * (0.15 + flap * 0.45);
    let i = 0;
    for (const link of J.neckLinks ?? []) { link.rotation.x += Math.sin(t.phase + i * 0.7) * 0.002; i++; }
  }
}
function nearestNode(maxD = 2.8) {
  let best = null, bd = maxD;
  for (const n of nodes) {
    if (!n.alive || n.remaining <= 0) continue;
    if (n.kind === 'glowcap' && !isNight(sim) && !isDusk(sim)) continue;
    const d = Math.hypot(n.pos.x - player.pos.x, n.pos.z - player.pos.z);
    if (d < bd) { bd = d; best = n; }
  }
  return best;
}
function doSwing() {
  if (player.swingCd > 0) return;
  player.swingCd = 0.9;
  player.swingT = 0;
  audio.chop();
  const node = nearestNode();
  if (node) {
    node.remaining -= 1;
    addItem(sim, node.res, 1);
    EMITTERS.woodChips(ps, node.pos.x, node.pos.y + 0.8, node.pos.z);
    addFloater(node.pos.x, node.pos.y + 1.6, node.pos.z, `+1 ${node.res.toUpperCase()}`);
    hud.bumpSlot(node.res);
    audio.pickup();
    if (node.remaining <= 0) { node.alive = false; node.group.visible = false; }
    return;
  }
  // attack threats in reach (GDD §7.4: 工具 8 伤/0.9 秒，光缘够程折损 ×0.6——1.6m 外挥击伤害 ×0.6，与标定模型同口径)
  for (const t of dir.active) {
    const d = Math.hypot(t.group.position.x - player.pos.x, t.group.position.z - player.pos.z);
    if (d < 2.4) {
      t.hp -= 8 * (d > 1.6 ? TOOL.reachFalloff : 1);
      t.hitFlash = 0.3;
      camCtl.trauma = Math.min(1, camCtl.trauma + 0.5);
      audio.hit();
      // 计分由 stepThreats 的死亡处理统一做（只计一次）；此处只报消息
      if (t.hp <= 0) { setMessage(sim, `驱退了${t.species === 'crab' ? '暮蟹' : t.species === 'stalker' ? '苇影兽' : '苍鹭'}！+15 分`); }
    }
  }
}
function tryInteract() {
  const fire = builds.byKind.fire;
  if (fire) {
    const d = Math.hypot(CAMP.fire[0] - player.pos.x, CAMP.fire[1] - player.pos.z);
    if (d < 3) {
      // 未点燃：重燃走按住 E 的 8 秒 tick（stepGame 内），此处只提示
      if (sim.fire.built && !sim.fire.lit) { setMessage(sim, '按住 E 重燃营火（8 秒不被打断）'); return; }
      if (addFuel(sim, 1)) { audio.fireIgnite(); setMessage(sim, '添柴：火 +19 秒'); return; }
      setMessage(sim, '没有木头可添');
      return;
    }
  }
  // eat: best food first
  for (const res of ['roasted', 'dried', 'berry', 'kelp']) {
    if (eat(sim, res)) { audio.eat(); setMessage(sim, `吃了${res === 'roasted' ? '烤海藻' : res === 'dried' ? '晾海藻' : res === 'berry' ? '浆果' : '生海藻'} +${{ roasted: 38, dried: 34, berry: 24, kelp: 16 }[res]}`); hud.bumpSlot(res); return; }
  }
  setMessage(sim, '附近没有可交互的东西');
}
function tryBuild() {
  const kinds = Object.keys(COSTS);
  const kind = kinds[player.buildSel];
  const cost = COSTS[kind];
  if (!canAfford(sim, cost)) { setMessage(sim, '材料不够'); return; }
  pay(sim, cost);
  placeBuild(kind);
  sim.built[kind] = (sim.built[kind] ?? 0) + 1;
  if (kind === 'fire') { sim.fire.built = true; sim.fire.lit = true; sim.fire.fuel = 19; }
  if (kind === 'beacon') { /* lit at dusk of day 3 by the player standing near it */ }
  audio.build();
  setMessage(sim, `建成了${BUILD_NAMES[kind]}`);
  player.buildOpen = false;
  hud.hideBuildMenu();
  setGhost(null);
}
let last = performance.now();
let accumulator = 0;
let painted = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dtMs = Math.min(250, now - last);
  last = now;
  const grade = gradeAt(sim.t);
  const phase = phaseName(sim.t);
  // ---- input ----
  const inp = input.poll();
  camCtl.yaw += inp.yawDelta || 0;
  camCtl.pitch = Math.max(0.15, Math.min(0.9, camCtl.pitch + (inp.pitchDelta || 0)));
  inp.yawDelta = 0; inp.pitchDelta = 0;
  if (inp.mute) audio.toggleMute();
  if (shotMode) {
    // frozen staged frame: no sim stepping
    applyGrade(grade, now / 1000);
    applyKeeperPose(1 / 60);
    for (const t of dir.active) applyThreatPose(t, 1 / 60);
    ps.update(1 / 60);
    renderShotFrame(grade, phase);
    return;
  }
  if (sim.state === 'menu') {
    // attract mode: slow orbit around the camp at golden hour
    sim.t = 110;
    applyGrade(gradeAt(sim.t), now / 1000);
    camCtl.yaw += 0.0004;
    camera.position.set(-2 - Math.sin(camCtl.yaw) * 14, 6, 2 - Math.cos(camCtl.yaw) * 14);
    camera.lookAt(-2, 2, 2);
    ps.update(0.016);
    water.uniforms.time.value = now / 1000;
    renderFrame(grade, phase);
    return;
  }
  if (inp.pause && (sim.state === 'playing' || sim.state === 'paused')) {
    sim.state = sim.state === 'playing' ? 'paused' : 'playing';
    hud.showOverlay(sim.state === 'paused' ? '已暂停' : '', '');
    if (sim.state === 'playing') hud.hideOverlay();
  }
  if (sim.state === 'playing') {
    accumulator += dtMs / 1000;
    while (accumulator >= STEP) {
      accumulator -= STEP;
      stepGame(STEP, inp);
    }
  }
  renderFrame(grade, phase);
  // floaters projection
  for (let i = floaters.length - 1; i >= 0; i--) {
    const f = floaters[i];
    f.life += dtMs / 1000;
    if (f.life > 1.4) { f.d.remove(); floaters.splice(i, 1); continue; }
    const v = new THREE.Vector3(f.x, f.y + f.life * 0.8, f.z).project(camera);
    f.d.style.left = ((v.x * 0.5 + 0.5) * window.innerWidth) + 'px';
    f.d.style.top = ((-v.y * 0.5 + 0.5) * window.innerHeight) + 'px';
    f.d.style.opacity = 1 - f.life / 1.4;
  }
  hud.update(sim, { phase });
}
function stepGame(dt, inp) {
  // movement (camera-relative)
  const sp = (inp.run ? PLAYER_RUN : PLAYER_SPEED);
  const mx = inp.moveX, mz = inp.moveZ;
  const len = Math.hypot(mx, mz) || 1;
  const fx0 = -Math.sin(camCtl.yaw), fz0 = -Math.cos(camCtl.yaw);
  const rx0 = Math.cos(camCtl.yaw), rz0 = -Math.sin(camCtl.yaw);
  const vx = (fx0 * mz + rx0 * mx) / len, vz = (fz0 * mz + rz0 * mx) / len;
  const moving = mx !== 0 || mz !== 0;
  player.speed = moving ? sp : 0;
  if (moving) {
    player.pos.x += vx * sp * dt;
    player.pos.z += vz * sp * dt;
    const r = Math.hypot(player.pos.x, player.pos.z);
    if (r > 56) { player.pos.x *= 56 / r; player.pos.z *= 56 / r; }
    player.phase += dt * (4.2 + 1.15 * sp);
    player.yaw = dampAngle(player.yaw, Math.atan2(vx, vz), 14, dt);
    if (inp.run) sim.hunger -= 0.1 * dt;
  }
  player.group.position.set(player.pos.x, heightAt(player.pos.x, player.pos.z), player.pos.z);
  player.group.rotation.y = player.yaw;
  // swing
  if (player.swingCd > 0) player.swingCd -= dt;
  if (player.swingT >= 0) {
    player.swingT += dt;
    if (player.swingT > 0.35) player.swingT = -1;
  }
  if (inp.swing) doSwing();
  if (inp.interact) tryInteract();
  // relight: hold E near an unlit built fire for 8 s without interruption (GDD §7.4)
  const fireB = builds.byKind.fire;
  if (fireB && sim.fire.built && !sim.fire.lit) {
    const d = Math.hypot(CAMP.fire[0] - player.pos.x, CAMP.fire[1] - player.pos.z);
    if (d < 3 && inp.interactHeld) {
      player.relightT += dt;
      setMessage(sim, `重燃中… ${Math.max(0, Math.ceil(RELIGHT_SECONDS - player.relightT))} 秒`, 0.2);
      if (player.relightT >= RELIGHT_SECONDS) {
        sim.fire.lit = true; sim.fire.fuel = Math.max(sim.fire.fuel, 5);
        audio.fireIgnite(); setMessage(sim, '营火重新燃起'); player.relightT = 0;
      }
    } else if (player.relightT > 0) player.relightT = 0;
  }
  // build menu
  if (inp.build) {
    player.buildOpen = !player.buildOpen;
    if (player.buildOpen) hud.showBuildMenu(COSTS, sim, player.buildSel);
    else { hud.hideBuildMenu(); setGhost(null); }
  }
  if (player.buildOpen) {
    if (inp.digit >= 0) { player.buildSel = inp.digit; hud.showBuildMenu(COSTS, sim, player.buildSel); }
    if (inp.cancel) { player.buildOpen = false; hud.hideBuildMenu(); setGhost(null); }
    if (inp.swing) tryBuild();
  }
  // sim
  const shelter = builds.byKind.shelter;
  const inShelter = shelter ? Math.hypot(CAMP.shelter[0] - player.pos.x, CAMP.shelter[1] - player.pos.z) < 3 : false;
  stepSim(sim, dt, { inShelter, nearFire: sim.fire.lit, threatsNear: dir.active.length > 0 });
  sim.score = scoreTotal(sim);
  // beacon lighting: day 3 dusk, stand near the beacon and press E
  if (sim.built.beacon && !sim.beaconLit && sim.day === 3) {
    const d = Math.hypot(CAMP.beacon[0] - player.pos.x, CAMP.beacon[1] - player.pos.z);
    if (d < 4 && inp.interact) {
      sim.beaconLit = true;
      setMessage(sim, '信标点亮！救援信号已发出');
      audio.fireIgnite();
    }
  }
  // threats (onDeath: remove the dead rig's group from the scene)
  const fences = builds.list.filter((b) => b.kind === 'fence');
  const playerProxy = { position: player.pos, hp: sim.hp };
  stepThreats(dir, dt, sim, playerProxy, fences, firePos(), player.pos, beaconPos(), (t) => scene.remove(t.group), (t) => scene.add(t.group));
  sim.hp = playerProxy.hp;
  if (sim.hp <= 0) sim.state = 'dead';
  // gulls
  for (const g of gulls) {
    g.a += g.speed * dt;
    g.group.position.set(Math.cos(g.a) * g.r, g.h + Math.sin(g.a * 2) * 1.5, Math.sin(g.a) * g.r);
    g.group.rotation.y = -g.a;
    const flap = Math.sin(now0() * 6 + g.a * 5) * 0.5;
    g.wings[0].rotation.z = flap; g.wings[1].rotation.z = -flap;
  }
  // fireflies at night near the marsh
  if (isNight(sim) && Math.random() < 0.3) {
    EMITTERS.firefly(ps, 18 + Math.random() * 16, 1.5 + Math.random(), 14 + Math.random() * 14);
  }
  // fire embers + smoke
  if (sim.fire.lit && builds.byKind.fire) {
    if (Math.random() < 0.5) EMITTERS.embers(ps, CAMP.fire[0], 1.1, CAMP.fire[1]);
    if (Math.random() < 0.15) EMITTERS.smoke(ps, CAMP.fire[0], 1.6, CAMP.fire[1]);
  }
  // fire flicker
  if (builds.byKind.fire) {
    const f = builds.byKind.fire;
    const flick = 0.85 + 0.3 * Math.sin(now0() * 11) * Math.sin(now0() * 5.3);
    f.light.intensity = sim.fire.lit ? 26 * flick : 0;
    f.flame.visible = sim.fire.lit;
    f.flame2.visible = sim.fire.lit;
    const s = sim.fire.lit ? 1 + Math.sin(now0() * 13) * 0.08 : 1;
    f.flame.scale.set(s, 1 + Math.sin(now0() * 9) * 0.12, s);
  }
  // lantern post + keeper lantern
  if (builds.byKind.lantern) builds.byKind.lantern.light.intensity = isNight(sim) || isDusk(sim) ? 10 : 0;
  keeperLight.intensity = isNight(sim) ? 1.6 : isDusk(sim) ? 1.0 : 0.25;
  // beacon beam
  if (builds.byKind.beacon) {
    const b = builds.byKind.beacon;
    b.beamPivot.rotation.y += dt * 0.8;
    b.light.intensity = sim.beaconLit ? 30 + Math.sin(now0() * 3) * 6 : 0;
    b.beamPivot.visible = sim.beaconLit;
    b.room.material.emissiveIntensity = sim.beaconLit ? 2.2 : 0.4;
  }
  // node highlight rings near player
  for (const n of nodes) {
    if (!n.alive) continue;
    const d = Math.hypot(n.pos.x - player.pos.x, n.pos.z - player.pos.z);
    n.ring.material.opacity = d < 6 ? 0.5 : 0;
  }
  // fences breaking
  for (const f of fences) {
    if (f.hp <= 0 && f.group.parent) {
      scene.remove(f.group);
      setMessage(sim, '一段围栏被啃塌了！');
      f.hp = 9999; // once
    }
  }
  // poses
  applyKeeperPose(dt);
  for (const t of dir.active) applyThreatPose(t, dt);
  ps.update(dt);
  water.uniforms.time.value = now0();
  foam.material.opacity = 0.45 + Math.sin(now0() * 1.2) * 0.12;
  audio.setPhase(phaseName(sim.t), sim.weather);
  if (sim.state === 'dead') {
    hud.showOverlay('你倒下了', `活到第 ${sim.day} 天 · 分数 ${sim.score}`);
  } else if (sim.state === 'win') {
    hud.showOverlay('救援来了！', `守住了第 3 夜 · 分数 ${sim.score}`);
  } else if (sim.state === 'survived') {
    hud.showOverlay('熬过来了', `活过第 3 夜，但信标未亮 · 分数 ${sim.score}`);
  }
}
let _now = 0;
function now0() { return _now; }
function renderFrame(grade, phase) {
  _now = performance.now() / 1000;
  applyGrade(grade, _now);
  const cam = updateCamera(camCtl, { x: player.pos.x, y: heightAt(player.pos.x, player.pos.z), z: player.pos.z }, dir.active, 1 / 60, { yawDelta: 0, pitchDelta: 0 });
  // apply live mouse look deltas through camCtl (already updated in stepGame via input poll? use stored)
  camera.position.copy(cam.pos);
  camera.lookAt(cam.look);
  post.setHitFlash(player.hitFlash > 0 ? player.hitFlash : 0);
  if (player.hitFlash > 0) player.hitFlash -= 0.016;
  post.render(renderer, scene, camera);
}
function renderShotFrame(grade, phase) {
  _now = performance.now() / 1000;
  applyGrade(grade, _now);
  const c = shotCam.cam;
  if (c.eye) camera.position.set(c.eye[0], c.eye[1], c.eye[2]);
  else camera.position.set(c.tx - Math.sin(c.yaw) * Math.cos(c.pitch) * c.dist, c.ty + Math.sin(c.pitch) * c.dist, c.tz - Math.cos(c.yaw) * Math.cos(c.pitch) * c.dist);
  camera.lookAt(c.tx, c.ty, c.tz);
  // fire + beacon states for the staged frame
  if (builds.byKind.fire) {
    const f = builds.byKind.fire;
    f.light.intensity = sim.fire.lit ? 26 : 0;
    f.flame.visible = sim.fire.lit; f.flame2.visible = sim.fire.lit;
  }
  if (builds.byKind.beacon) {
    const b = builds.byKind.beacon;
    // 定格光柱角：旧 0.9 让光柱指向西南、几乎正对夜机位（夹角 15°），锥体正对镜头读作灯室光晕、
    // r2/r3 均无可见光柱；改 0（指向正西），光柱横扫上半帧海面。光柱只在 beaconLit 时可见
    // （仅夜图），不影响其余三图
    b.beamPivot.rotation.y = 0;
    b.light.intensity = sim.beaconLit ? 30 : 0;
    b.beamPivot.visible = sim.beaconLit;
    b.room.material.emissiveIntensity = sim.beaconLit ? 2.2 : 0.5;
  }
  if (builds.byKind.lantern) builds.byKind.lantern.light.intensity = (phase === 'night' || phase === 'dusk') ? 10 : 2;
  keeperLight.intensity = phase === 'night' ? 1.6 : phase === 'dusk' ? 1.0 : 0.4;
  post.setHitFlash(player.hitFlash > 0 ? player.hitFlash : 0);
  post.render(renderer, scene, camera);
  painted += 1;
  hud.update(sim, { phase });
  for (const f of floaters) {
    const v = new THREE.Vector3(f.x, f.y, f.z).project(camera);
    f.d.style.left = ((v.x * 0.5 + 0.5) * window.innerWidth) + 'px';
    f.d.style.top = ((-v.y * 0.5 + 0.5) * window.innerHeight) + 'px';
  }
  if (painted >= 2 && document.title !== 'SHOT-READY') document.title = 'SHOT-READY';
}
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  post.setSize(window.innerWidth, window.innerHeight);
});
document.getElementById('startBtn').addEventListener('click', () => {
  audio.ensure();
  document.getElementById('menu').style.display = 'none';
  sim.state = 'playing';
  status.textContent = 'Playing. Day 1.';
});
window.addEventListener('keydown', (e) => {
  if (e.code === 'Enter' && (sim.state === 'dead' || sim.state === 'win' || sim.state === 'survived')) {
    location.reload();
  }
  if (e.code === 'Enter' && sim.state === 'menu') document.getElementById('startBtn').click();
});
// mouse look deltas feed the camera through camCtl each frame
const _poll = input.poll;
requestAnimationFrame(frame);
