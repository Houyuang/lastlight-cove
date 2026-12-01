// main.js — LASTLIGHT COVE: live assembly.
//
// This file wires the modules into a playable game. It owns: the renderer
// and post chain; the five-segment day grade (gradeAt) driving sky, fog and
// lights; the MENU -> PLAYING <-> PAUSED -> DEAD/WIN -> RESULTS state
// machine; movement, swinging, gathering, eating, relighting and building;
// the threat director's spawn/death hooks; fire and beacon animation; and
// the ?shot= staging path that renders one deterministic frame and sets
// document.title = 'SHOT-READY'. Game rules live in sim.js, tuning in
// config.js — this file only moves data between them and the scene.
import * as THREE from '../vendor/three.module.min.js';
import { createRandom } from './random.js';
import { PALETTE, gradeAt, phaseName } from './palette.js';
import {
  STEP, DAY, DAY_SECONDS, DAYS, HUNGER, FOOD, FUEL_PER_WOOD, RELIGHT_SECONDS,
  LIGHT_RADIUS, TOOL, THREAT, WAVES, WAVE_SPLITS, FENCE_HP, COSTS, BUILD_NAMES,
  SCORE, STARS, ISLAND_RADIUS, PLAYER_SPEED, PLAYER_RUN,
} from './config.js';
import {
  createSim, stepSim, isNight, isDusk, nightProgress, canAfford, pay, addItem,
  eat, addFuel, buildCost, scoreTotal, setMessage, phaseT,
} from './sim.js';
import { makeTextures } from './textures.js';
import { createSky, applyGradeToSky, sunDirection, moonDirection } from './sky.js';
import { createPost } from './post.js';
import { heightAt, createTerrain, createFoamRing } from './terrain.js';
import { createWater } from './water.js';
import { plantForest, scatterCampGrass, scatterMeadow } from './vegetation.js';
import { createBuilds, damageFence } from './builds.js';
import {
  createKeeper, createCrab, createStalker, createHeron, poseKeeper, poseThreat,
} from './characterFactory.js';
import { createThreatDirector, stepThreats } from './threats.js';
import { makeNode, scatterNodes } from './gatherables.js';
import { createParticleSystem, EMITTERS } from './particles.js';
import { createAudio } from './audio.js';
import { createHUD } from './hud.js';
import { createInput } from './input.js';
import { createCamera, updateCamera } from './camera.js';
import { stageShot } from './shots.js';
import { damp, dampAngle } from './animation.js';

const params = new URLSearchParams(location.search);
const SEED = Number(params.get('seed') ?? 1103) || 1103;
const SHOT = params.get('shot');
const BUILD_ORDER = ['fire', 'shelter', 'lantern', 'fence', 'rack', 'beacon'];

// ---------------------------------------------------------------------------
// Boot: renderer, scene, lights, world.
const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.NoToneMapping; // the post chain owns ACES
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x1a2a44, 60, 220);
const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 600);
const post = createPost(renderer, window.innerWidth, window.innerHeight);
post.setExposure(1.05);

const sun = new THREE.DirectionalLight(0xffffff, 1);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -48; sun.shadow.camera.right = 48;
sun.shadow.camera.top = 48; sun.shadow.camera.bottom = -48;
sun.shadow.camera.near = 1; sun.shadow.camera.far = 180;
sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.02;
scene.add(sun, sun.target);
const hemi = new THREE.HemisphereLight(0xbfd8ff, 0x3a2c1c, 0.55);
scene.add(hemi);
const amb = new THREE.AmbientLight(0xffffff, 0.2);
scene.add(amb);

const rng = createRandom(SEED);
const textures = makeTextures();
const sim = createSim();
const sky = createSky();
scene.add(sky.mesh);
const terrain = createTerrain(textures);
scene.add(terrain);
scene.add(createFoamRing());
const water = createWater();
scene.add(water.mesh);
plantForest(scene, rng, textures);
scatterMeadow(scene, rng);
scatterCampGrass(scene);

const nodes = scatterNodes(rng);
for (const n of nodes) scene.add(n.group);
const builds = createBuilds(scene, textures, rng);

// The keeper is the player. rig.pos IS group.position; stepThreats also
// reads player.position and main.js syncs player.hp with sim.hp each frame.
const player = createKeeper(textures);
player.position = player.group.position;
player.pose = 'idle';
player.swingT = -1; player.buildT = -1; player.hitFlash = 0; player.lanternSwing = 0;
player.group.position.set(-2, heightAt(-2, 4), 4);
player.group.rotation.y = Math.PI;
scene.add(player.group);

const director = createThreatDirector(createRandom(SEED + 7));
const liveRigs = [];
const fenceStates = [];
function syncFenceStates() {
  for (const b of builds.list) {
    if (b.kind !== 'fence') continue;
    if (!fenceStates.some((f) => f.build === b)) {
      fenceStates.push({ x: b.group.position.x, z: b.group.position.z, hp: b.hp, build: b, damaged: false });
    }
  }
}
const ps = createParticleSystem(500);
scene.add(ps.points);

// Gulls: three white birds. Live, they circle the island; the cover shot
// pins them north of the camp as fixed points in the frame.
function createGulls(scene) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.9 });
  const gulls = [];
  for (let i = 0; i < 3; i++) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), mat);
    body.scale.set(0.7, 0.7, 2.2);
    g.add(body);
    const wingGeo = new THREE.SphereGeometry(0.3, 8, 6);
    const wingL = new THREE.Mesh(wingGeo, mat);
    wingL.scale.set(1, 0.06, 0.45); wingL.position.x = -0.32;
    g.add(wingL);
    const wingR = new THREE.Mesh(wingGeo, mat);
    wingR.scale.set(1, 0.06, 0.45); wingR.position.x = 0.32;
    g.add(wingR);
    g.userData = { wingL, wingR, angle: i * 2.1, radius: 38 + i * 4, height: 13 + i * 2, speed: 0.05 + i * 0.008, staged: false };
    scene.add(g);
    gulls.push(g);
  }
  return {
    stage(name) {
      if (name === 'cover') {
        const spots = [[-18, 9, -30], [-10, 10, -34], [-2, 8, -28]];
        gulls.forEach((g, i) => {
          g.position.set(spots[i][0], spots[i][1], spots[i][2]);
          g.userData.staged = true;
          g.rotation.y = 0.6;
        });
      } else {
        gulls.forEach((g) => { g.userData.staged = false; });
      }
    },
    update(dt, t) {
      for (const g of gulls) {
        const u = g.userData;
        if (u.staged) { g.position.y += Math.sin(t * 0.8 + u.angle) * dt * 0.3; continue; }
        u.angle += dt * u.speed;
        g.position.set(Math.cos(u.angle) * u.radius, u.height + Math.sin(t * 0.5 + u.angle) * 1.2, Math.sin(u.angle) * u.radius);
        g.rotation.y = -u.angle;
        const flap = Math.sin(t * 5 + u.angle * 3) * 0.5;
        u.wingL.rotation.z = flap; u.wingR.rotation.z = -flap;
      }
    },
  };
}
const gulls = createGulls(scene);

// Floating pickup text: DOM divs in #floaters, projected from world space
// after the camera is set (so the gather shot's '+3 WOOD' lands on the pine).
const floaterLayer = document.getElementById('floaters');
const pendingFloaters = [];
function flushFloaters() {
  // 投影用 camera.matrixWorldInverse：实机每帧渲染后它已更新，定格模式首帧渲染前
  // 它还是单位阵（相机在原点朝 -Z），飘字会被投影到画外；先手动更新一次。
  camera.updateMatrixWorld();
  for (const f of pendingFloaters) {
    const v = new THREE.Vector3(f.x, f.y, f.z).project(camera);
    if (v.z > 1) continue;
    const el = document.createElement('div');
    el.className = 'floater';
    el.textContent = f.text;
    el.style.left = ((v.x * 0.5 + 0.5) * window.innerWidth) + 'px';
    el.style.top = ((-v.y * 0.5 + 0.5) * window.innerHeight) + 'px';
    floaterLayer.appendChild(el);
    // 定格模式：飘字不淡出、不移除——首帧渲染（着色器编译）耗时 >1.1s，
    // 1400ms 的移除定时器会在截图前烧完，飘字永远拍不到；实机照常淡出。
    if (!SHOT) {
      requestAnimationFrame(() => {
        el.style.transition = 'transform 1.2s ease-out, opacity 1.2s';
        el.style.transform = 'translate(-50%,-50%) translateY(-42px)';
        el.style.opacity = '0';
      });
      setTimeout(() => el.remove(), 1400);
    }
  }
  pendingFloaters.length = 0;
}
const fx = {
  embers(x, y, z, n = 6) { for (let i = 0; i < n; i++) EMITTERS.embers(ps, x, y, z); },
  smoke(x, y, z, n = 2) { for (let i = 0; i < n; i++) EMITTERS.smoke(ps, x, y, z); },
  chips(x, y, z) { EMITTERS.woodChips(ps, x, y, z); },
  floater(x, y, z, text) { pendingFloaters.push({ x, y, z, text }); },
};

// Threat staging for the four shots. Live waves come from stepThreats;
// stage() only builds the frozen tableaux the screenshots need.
const stagedRigs = [];
const threatsApi = {
  stage(tier) {
    for (const rig of stagedRigs) scene.remove(rig.group);
    stagedRigs.length = 0;
    world.heron = null;
    if (tier === 'cover') return;
    if (tier === 'gather') {
      // 收尾修：旧位 (-30,-14) 在机位视场外 ~50°、(-19,-18) 藏在松后；两蟹改入画内
      // （左前景一只、主角身后一只），朝向仍由公式对准主角
      for (const [x, z, ph] of [[-27, -12.5, 1.2], [-21.5, -13.5, 2.6]]) {
        const rig = createCrab();
        rig.group.position.set(x, heightAt(x, z), z);
        rig.group.rotation.y = Math.atan2(-24 - x, -9.3 - z);
        rig.setEyes(false); // day: stalks folded away
        rig.phase = ph;
        scene.add(rig.group); stagedRigs.push(rig); poseThreat(rig, 0);
      }
    } else if (tier === 'dusk') {
      const s = createStalker();
      s.group.position.set(4, heightAt(4, 5), 5);
      s.group.rotation.y = -1.55; s.phase = 0.8;
      scene.add(s.group); stagedRigs.push(s); poseThreat(s, 0);
      const c = createCrab();
      c.group.position.set(-14, heightAt(-14, -10), -10);
      c.group.rotation.y = 2.2; c.phase = 2.0; c.setEyes(true);
      scene.add(c.group); stagedRigs.push(c); poseThreat(c, 0);
    } else if (tier === 'night') {
      const s = createStalker();
      s.group.position.set(-2.8, heightAt(-2.8, 1.2), 1.2);
      s.group.rotation.y = 2.6; s.phase = 1.5; s.hitFlash = 0.5; // white-hot in the firelight
      scene.add(s.group); stagedRigs.push(s); poseThreat(s, 0);
      for (const [x, z] of [[-10, -3], [-9, 6], [4, -4]]) {
        const c = createCrab();
        c.group.position.set(x, heightAt(x, z), z);
        c.group.rotation.y = Math.atan2(-3 - x, 4 - z);
        c.phase = 1.0 + x; c.setEyes(true);
        scene.add(c.group); stagedRigs.push(c); poseThreat(c, 0);
      }
      const h = createHeron();
      // 收尾修：旧位 (-2,11,-26) 距机位 36m、翼展轴与视线夹角 ~87°（几乎正对机位、翼面缩成细条），
      // 且半个身子藏在 HUD 顶栏后；改到 (-4,8.5,-20)、翼展转 -0.4（翼轴贴合机位右向量、翼面正对镜头），
      // 落在顶栏下方空旷天区
      h.group.position.set(-4, 8.5, -20);
      h.group.rotation.y = -0.4; h.phase = 2.0; h.state = 'circle';
      scene.add(h.group); stagedRigs.push(h); world.heron = h; poseThreat(h, 0);
    }
  },
};
function addNode(kind, x, z) {
  const node = makeNode(kind, x, z, rng);
  nodes.push(node);
  scene.add(node.group);
  return node;
}
const world = {
  scene, sim, player, builds, threats: threatsApi, nodes, gulls, heron: null, fx, addNode,
};

// HUD, input, audio, camera state.
const hud = createHUD(document.body);
const input = createInput(canvas);
const audio = createAudio();
const camState = createCamera();
const statusEl = document.getElementById('status');
let lastObjective = '';
let phase = 'menu'; // menu | playing | paused | results
let clockT = 0;
let playerPhase = 0;
let swingCooldown = 0, eatCooldown = 0, fuelTimer = 0, emberTimer = 0, smokeTimer = 0, fireflyTimer = 0;
let buildSelected = 0, buildMenuOpen = false;
let prevInteract = false;
let lastHp = sim.hp;
let resultsShown = false;

// One grade drives everything visual: sky, fog, sun/moon, ambient, post.
function applyGrade(grade) {
  applyGradeToSky(sky, grade, sunDirection(grade), moonDirection());
  scene.fog.color.setHex(grade.fog);
  scene.fog.near = grade.fogNear;
  scene.fog.far = grade.fogFar;
  // The grade is faithful: palette's night "sun" IS the moon (pale blue,
  // el 38°) — no second-guessing it here, the grades were tuned against a
  // straight application. Calibration knobs below are this rig's own: the
  // hemisphere carries more of the ground than the old rig's, so it runs
  // hotter; the night segment gets an extra lift because its terrain falls
  // into moon-shadow and the old build's night landed 55–75 on the same
  // grade numbers.
  const night = grade.name === 'night';
  const dusk = grade.name === 'dusk';
  sun.position.copy(sunDirection(grade)).multiplyScalar(90);
  sun.color.setHex(grade.sun);
  sun.intensity = grade.sunI * (night ? 2.0 : 1);
  hemi.color.setHex(grade.hemi);
  hemi.groundColor.setHex(grade.fog);
  // 夜（修正轮，COLOR_SCRIPT night 行）：旧口径半球 1.9 + 环境 ×1.6 的平摊提亮把夜
  // 洗成灰绿（实测饱和 0.352）——反转：半球夜 0.55、环境夜 ×0.55，夜的亮由方向月光
  // （grade.sun = 0xbcccff，×2 = 1.4，有方向有影）与火/提灯/信标的局部光池承担。
  // 黄昏口径不变（半球 2.2、环境 ×1.2）。
  hemi.intensity = night ? 0.55 : dusk ? 2.2 : 1.5;
  amb.color.setHex(grade.amb);
  amb.intensity = grade.ambI * (night ? 0.55 : dusk ? 1.2 : 1);
  // 海面进色彩脚本：水色对与日/月 glint 全部由 grade 驱动（此前 water uniforms
  // 从未被 grade 碰过，全时段同一套色，是夜帧脱脚本的一处实漏）。
  water.uniforms.deep.value.setHex(grade.seaDeep);
  water.uniforms.shallow.value.setHex(grade.seaShallow);
  water.uniforms.sunColor.value.setHex(grade.sun);
  water.uniforms.sunI.value = grade.sunI;
  water.uniforms.sunDir.value.copy(sunDirection(grade));
  // The ground is IN the colour script too (grade.groundTint): the
  // terrain's albedo is multiplied per state — at night a blue-teal
  // multiplier turns the day ground INTO the night ground instead of
  // merely lighting it less (round 2: the until-now fixed ground was
  // the night frame's largest desaturated mass).
  terrain.material.color.setHex(grade.groundTint);
  // 黄昏再提（r3c 实测 89.8/0.520/9.1%：亮度近顶、饱和掉出 0.55、色块已过）：
  // 增益 ×1.15 撤掉（ACES 高光去饱和是饱和杀手，降增益把高光拉回、饱和回升）；
  // 暗角仍压 0.26→0.14（前景亮边）；饱和 ×1.15（grade sat 1.00→1.15，comp 层乘法提色度）。
  // 只动黄昏分镜的后期应用层，grade 表与实机光照不动；夜帧不受影响。
  post.setGrade(grade.tint, grade.tintAmt, dusk ? 0.14 : grade.vignette, grade.gain, dusk ? grade.sat * 1.15 : grade.sat);
}
// Fire flame flicker, ember/smoke trickle, beacon sweep, lamp-room glow.
function updateFireVisuals(dt, t) {
  const fire = builds.byKind.fire;
  if (fire) {
    const lit = sim.fire.built && sim.fire.lit;
    fire.flame.visible = lit;
    fire.light.visible = lit;
    if (lit) {
      fire.flame.children.forEach((layer, i) => {
        const s = 1 + Math.sin(t * (9 + i * 3) + i * 2) * 0.09;
        layer.scale.set(s * (1 + Math.sin(t * 17 + i) * 0.04), 1 + Math.sin(t * 12 + i) * 0.10, s);
        layer.rotation.y = t * (0.3 + i * 0.15);
      });
      fire.light.intensity = 2.4 + Math.sin(t * 13.7) * 0.35 + Math.sin(t * 29.3) * 0.15;
      emberTimer += dt;
      if (emberTimer > 0.14) { emberTimer = 0; fx.embers(fire.group.position.x, fire.group.position.y + 0.7, fire.group.position.z, 1); }
      smokeTimer += dt;
      if (smokeTimer > 0.5) { smokeTimer = 0; fx.smoke(fire.group.position.x, fire.group.position.y + 1.3, fire.group.position.z, 1); }
    }
  }
  const beacon = builds.byKind.beacon;
  if (beacon) {
    beacon.beamPivot.visible = !!sim.beaconLit;
    beacon.core.material.emissiveIntensity = sim.beaconLit
      ? 2.4 + Math.sin(t * 2.2) * 0.25
      : 0.5; // unbuilt tower on the cape: faint lamp-room glow only
    if (sim.beaconLit) beacon.beamPivot.rotation.y += dt * 0.55;
  }
  // fireflies drift over the camp at night
  if (isNight(sim)) {
    fireflyTimer += dt;
    if (fireflyTimer > 0.35) {
      fireflyTimer = 0;
      const a = Math.random() * Math.PI * 2, r = 4 + Math.random() * 10;
      EMITTERS.firefly(ps, -2 + Math.cos(a) * r, 1 + Math.random() * 1.6, 2 + Math.sin(a) * r);
    }
  }
}

// ---------------------------------------------------------------------------
// Play: movement, swinging, gathering, eating, relighting, building.
let hitT = -1;
function tryBuild(kind) {
  const cost = buildCost(kind);
  if (!canAfford(sim, cost)) { setMessage(sim, '材料不足：' + BUILD_NAMES[kind]); return; }
  pay(sim, cost);
  sim.built[kind] = (sim.built[kind] || 0) + 1;
  builds.ensure([kind]);
  syncFenceStates();
  if (kind === 'fire') {
    sim.fire.built = true; sim.fire.lit = true; sim.fire.fuel = 3 * FUEL_PER_WOOD;
    audio.fireIgnite();
  }
  if (kind === 'beacon') sim.beaconLit = true;
  audio.build();
  setMessage(sim, '已建成：' + BUILD_NAMES[kind]);
  hud.hideBuildMenu(); buildMenuOpen = false;
  player.pose = 'build'; player.buildT = 0;
}
function doSwingHit() {
  const px = player.group.position.x, pz = player.group.position.z;
  const yaw = player.group.rotation.y;
  const fx0 = Math.sin(yaw), fz0 = Math.cos(yaw);
  let best = null, bestD = 2.7;
  for (const n of nodes) {
    if (!n.alive) continue;
    const dx = n.pos.x - px, dz = n.pos.z - pz;
    const d = Math.hypot(dx, dz);
    if (d > 2.7 || d < 0.4) continue;
    if ((dx * fx0 + dz * fz0) / d < 0.45) continue;
    if (d < bestD) { best = n; bestD = d; }
  }
  if (best) {
    const got = best.yield;
    addItem(sim, best.res, got);
    best.remaining = 0; best.alive = false;
    scene.remove(best.group);
    fx.chips(best.pos.x, best.pos.y + 1.0, best.pos.z);
    fx.floater(best.pos.x, best.pos.y + 2.2, best.pos.z, '+' + got + ' ' + best.res.toUpperCase());
    hud.bumpSlot(best.res);
    audio.pickup();
    return;
  }
  for (const t of director.active) {
    const dx = t.group.position.x - px, dz = t.group.position.z - pz;
    const d = Math.hypot(dx, dz);
    if (d > 2.2) continue;
    if ((dx * fx0 + dz * fz0) / (d || 1) < 0.3) continue;
    t.hp -= TOOL.damage * (d > 1.6 ? TOOL.reachFalloff : 1);
    t.hitFlash = 0.5;
    audio.hit();
    setMessage(sim, '击中 ' + t.species + '！');
  }
}
function stepGame(dt) {
  const inp = input.poll();
  if (inp.pause) {
    if (phase === 'playing') { phase = 'paused'; hud.showOverlay('暂停', '按 Esc 继续 · 按 M 静音'); }
    else if (phase === 'paused') { phase = 'playing'; hud.hideOverlay(); }
  }
  if (inp.mute) audio.toggleMute();
  if (phase !== 'playing') return;
  if (inp.build) {
    buildMenuOpen = !buildMenuOpen;
    if (buildMenuOpen) hud.showBuildMenu(COSTS, sim, buildSelected);
    else hud.hideBuildMenu();
  }
  if (inp.cancel && buildMenuOpen) { buildMenuOpen = false; hud.hideBuildMenu(); }
  if (inp.digit) {
    const idx = inp.digit - 1;
    if (idx >= 0 && idx < BUILD_ORDER.length) {
      if (buildMenuOpen) tryBuild(BUILD_ORDER[idx]);
      else { buildSelected = idx; buildMenuOpen = true; hud.showBuildMenu(COSTS, sim, buildSelected); }
    }
  }
  // movement, camera-relative, blocked by the sea and the island rim
  const fwd = new THREE.Vector3();
  camera.getWorldDirection(fwd); fwd.y = 0; fwd.normalize();
  const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0));
  const move = new THREE.Vector3().addScaledVector(fwd, inp.moveZ).addScaledVector(right, inp.moveX);
  const moving = move.lengthSq() > 0.001;
  const speed = inp.run ? PLAYER_RUN : PLAYER_SPEED;
  if (moving) {
    move.normalize();
    const nx = player.group.position.x + move.x * speed * dt;
    const nz = player.group.position.z + move.z * speed * dt;
    if (Math.hypot(nx, nz) < ISLAND_RADIUS - 2 && heightAt(nx, nz) > 0.5) {
      player.group.position.x = nx; player.group.position.z = nz;
      player.group.rotation.y = dampAngle(player.group.rotation.y, Math.atan2(move.x, move.z), 14, dt);
    }
    playerPhase += dt * speed * 1.55;
    player.lanternSwing += dt * (2 + speed * 1.1);
  }
  const speedNow = moving ? speed : 0;
  swingCooldown -= dt; eatCooldown -= dt;
  if (inp.swing && swingCooldown <= 0 && player.pose !== 'swing') {
    player.pose = 'swing'; player.swingT = 0; player.swingHitDone = false;
    swingCooldown = TOOL.swing;
    audio.chop();
  }
  if (player.pose === 'swing') {
    player.swingT += dt;
    if (player.swingT >= 0.19 && !player.swingHitDone) { player.swingHitDone = true; doSwingHit(); }
    if (player.swingT >= 0.35) { player.pose = 'idle'; player.swingT = -1; player.swingHitDone = false; }
  }
  if (player.pose === 'build') {
    player.buildT += dt;
    if (player.buildT >= 0.9) { player.pose = 'idle'; player.buildT = -1; }
  }
  // interact: relight (hold E 8 s) / feed the fire / eat
  const fire = builds.byKind.fire;
  const firePos = fire ? fire.group.position : null;
  const nearFire = !!(firePos && Math.hypot(player.group.position.x - firePos.x, player.group.position.z - firePos.z) < 3.2);
  if (nearFire && sim.fire.built && !sim.fire.lit && inp.interactHeld) {
    sim.fire.relight += dt;
    setMessage(sim, '点火中… ' + Math.max(0, Math.ceil(RELIGHT_SECONDS - sim.fire.relight)) + 's', 0.5);
    if (sim.fire.relight >= RELIGHT_SECONDS) {
      sim.fire.lit = true; sim.fire.fuel = 2 * FUEL_PER_WOOD; sim.fire.relight = 0;
      audio.fireIgnite();
      setMessage(sim, '营火重新点燃');
    }
  } else if (nearFire && sim.fire.lit && inp.interactHeld && sim.inv.wood > 0 && sim.fire.fuel < 300) {
    fuelTimer += dt;
    if (fuelTimer > 0.5) { fuelTimer = 0; addFuel(sim, 1); audio.pickup(); }
  } else if (inp.interact && !prevInteract && eatCooldown <= 0 && !nearFire) {
    for (const res of ['roasted', 'dried', 'berry', 'kelp']) {
      if (eat(sim, res)) { audio.eat(); hud.bumpSlot(res); eatCooldown = 0.4; break; }
    }
  }
  prevInteract = !!inp.interact;
  const shelter = builds.byKind.shelter;
  const ctx = {
    inShelter: !!(shelter && Math.hypot(player.group.position.x - shelter.group.position.x, player.group.position.z - shelter.group.position.z) < 3),
    nearFire,
    threatsNear: director.active.some((t) => Math.hypot(t.group.position.x - player.group.position.x, t.group.position.z - player.group.position.z) < 8),
  };
  stepSim(sim, dt, ctx);
  if (inp.run && moving) sim.hunger -= (isNight(sim) ? HUNGER.drainNight : HUNGER.drainDay) * 0.5 * dt;
  player.hp = sim.hp;
  const beacon = builds.byKind.beacon;
  stepThreats(director, dt, sim, player, fenceStates,
    firePos && sim.fire.lit ? { x: firePos.x, z: firePos.z } : null,
    { x: player.group.position.x, z: player.group.position.z },
    beacon && sim.beaconLit ? { x: beacon.group.position.x, z: beacon.group.position.z } : null,
    (t) => { scene.remove(t.group); const i = liveRigs.indexOf(t); if (i >= 0) liveRigs.splice(i, 1); },
    (t) => { scene.add(t.group); liveRigs.push(t); });
  sim.hp = player.hp;
  if (sim.hp < lastHp) { player.hitFlash = 0.6; hitT = 0; post.setHitFlash(0.45); audio.hurt(); }
  lastHp = sim.hp;
  if (player.hitFlash > 0) player.hitFlash -= dt * 1.8;
  for (const f of fenceStates) {
    if (!f.damaged && f.hp < 30) { f.damaged = true; damageFence(f.build.group); }
  }
  poseKeeper(player, { speed: speedNow, phase: playerPhase, swingT: player.swingT, buildT: player.buildT, hitT, clock: clockT }, dt);
  for (const t of director.active) poseThreat(t, dt);
  if (hitT >= 0) { hitT += dt; if (hitT > 0.35) hitT = -1; }
}
// ---------------------------------------------------------------------------
// Frame loop.
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  clockT += dt;
  if (phase === 'playing') stepGame(dt);
  const grade = gradeAt(sim.t);
  applyGrade(grade);
  water.uniforms.time.value = clockT;
  updateFireVisuals(dt, clockT);
  ps.update(dt);
  gulls.update(dt, clockT);
  flushFloaters();
  const camOut = updateCamera(camState, player.group.position, director.active, dt, input);
  camera.position.copy(camOut.pos);
  camera.lookAt(camOut.look);
  post.setTime(clockT);
  sim.score = scoreTotal(sim);
  if (phase !== 'menu') hud.update(sim, { phase: phaseName(sim.t) });
  if (sim.objective !== lastObjective) { lastObjective = sim.objective; statusEl.textContent = sim.objective; }
  audio.setPhase(phaseName(sim.t), sim.weather);
  if ((sim.state === 'dead' || sim.state === 'win' || sim.state === 'survived') && !resultsShown) {
    resultsShown = true; phase = 'results';
    const titles = { dead: '你倒下了', win: '救援到了', survived: '活过了三天' };
    const subs = { dead: '余烬湾又熄了一盏灯', win: '信标的光穿透了夜雾', survived: '但信标还没亮——下次点亮它' };
    hud.showOverlay(titles[sim.state] + ' · ' + sim.score + ' 分', subs[sim.state] + '（按 R 重新开始）');
  }
  post.render(renderer, scene, camera);
}
window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  post.setSize(window.innerWidth, window.innerHeight);
});
// ---------------------------------------------------------------------------
// Shot mode: one deterministic frame, then SHOT-READY. Live mode: menu first.
if (SHOT) {
  document.getElementById('menu').style.display = 'none';
  const shot = stageShot(world, SHOT);
  camera.position.set(shot.cam.eye[0], shot.cam.eye[1], shot.cam.eye[2]);
  camera.lookAt(shot.cam.tx, shot.cam.ty, shot.cam.tz);
  const grade = gradeAt(sim.t);
  applyGrade(grade);
  // 夜帧月面摆位（仅本帧）：实测 sky 月亮方向 (-0.45,0.62,-0.55) 在夜机位视场外约 80°、
  // 帧顶亮斑实为 HUD 的 #sunMoon 图标；把月面挪进帧内右上空旷天区（方位 135°、仰角 3°），
  // 与苍鹭错开；实机夜空月亮位置不动。
  if (SHOT === 'night') sky.uniforms.moonDir.value.set(0.71, 0.05, -0.71).normalize();
  water.uniforms.time.value = 0.5;
  // 粒子推进 0.3s 再定格：木屑初速 ±1.5m/s，0.05s 只飞 0.1m、仍贴在树干上
  // 与深色树干同色不可见；0.3s 散开 ±0.45m、升起 0.3–0.9m，落在浅色草甸上可读。
  // 火星（寿 1.4s）与烟（寿 2.6s）0.3s 仍在飞行中段，无影响。
  for (let i = 0; i < 20; i++) {
    poseKeeper(player, { speed: 0, phase: playerPhase, swingT: player.swingT, buildT: player.buildT, hitT: -1, clock: 0.4 }, 0.05);
  }
  updateFireVisuals(0.016, 0.4);
  ps.update(0.3);
  hud.update(sim, { phase: phaseName(sim.t) });
  statusEl.textContent = sim.objective;
  flushFloaters();
  post.setTime(0.4);
  post.setHitFlash(0);
  post.render(renderer, scene, camera);
  document.title = 'SHOT-READY';
} else {
  const start = () => {
    if (phase !== 'menu') return;
    audio.ensure();
    document.getElementById('menu').style.display = 'none';
    phase = 'playing';
    hud.hideOverlay();
  };
  document.getElementById('startBtn').addEventListener('click', start);
  window.addEventListener('keydown', (e) => {
    if (phase === 'menu' && (e.code === 'Enter' || e.code === 'Space')) start();
    if (phase === 'results' && e.code === 'KeyR') location.reload();
  });
  requestAnimationFrame(frame);
}
