// Character factory — the keeper and the three threat species.
//
// ROUNDNESS IS THE HOUSE RULE for every living thing in this game (user's
// standing order, 2026-12-01: "not sharp, not flat — like a person"). So:
// limbs are swept tubes whose elliptical cross-section swells and relaxes
// along the bone (biceps peak at 6% of the segment, calf at 30% — champion
// craft study, item 1); heads are sculpted, not balls (jaw drawn in ~30%,
// back of the skull ~35%, micro-geometry features 1-3 cm, item 4/5); bodies
// are rounded volumes (lathe coat with a waist, ellipsoid shoulders); and
// every character material is smooth-shaded MeshToonMaterial with a 3-step
// gradient ramp and a Fresnel rim. No flatShading, no cones, no prisms on
// anything alive — facets belong to rocks and terrain only.
import * as THREE from '../vendor/three.module.min.js';
import { PALETTE } from './palette.js';
import { KEEPER_PROFILE, SPECIES } from './catalog.js';
import { damp, phaseGait, attackEnvelope, hitEnvelope, makeSpring, headStabilise } from './animation.js';

// Toon ramp: 3 steps starting at 0.62 so shadowed skin stays coloured, never
// grey-black (craft doc §4.2). RedFormat data texture, nearest filtering.
export const TOON_RAMP = (() => {
  const data = new Uint8Array([158, 217, 255]);
  const t = new THREE.DataTexture(data, 3, 1, THREE.RedFormat);
  t.minFilter = THREE.NearestFilter; t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
})();
// Fresnel rim injected into a toon material: the edge of a living thing
// catches its theme light, which is what separates it from the scenery.
export function toonify(mat, rimHex, rimStrength = 0.6) {
  mat.gradientMap = TOON_RAMP;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.rimColor = { value: new THREE.Color(rimHex) };
    sh.uniforms.rimStrength = { value: rimStrength };
    sh.vertexShader = 'varying vec3 vRimN; varying vec3 vRimV;\n' + sh.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
       vRimN = normalize(normalMatrix * normal);
       vRimV = normalize(-(modelViewMatrix * vec4(position, 1.0)).xyz);`);
    sh.fragmentShader = 'varying vec3 vRimN; varying vec3 vRimV;\nuniform vec3 rimColor; uniform float rimStrength;\n'
      + sh.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         totalEmissiveRadiance += rimColor * pow(1.0 - clamp(dot(normalize(vRimN), normalize(vRimV)), 0.0, 1.0), 2.0) * rimStrength;`);
  };
  mat.customProgramCacheKey = () => 'rim' + rimHex + '/' + rimStrength;
  return mat;
}
function toon(opts, rimHex, rimK) { return toonify(new THREE.MeshToonMaterial(opts), rimHex, rimK); }

// Sweep a varying elliptical profile DOWNWARD from a joint: profile frames
// are [t, rx, rz], t in 0..1 root -> tip, resampled with smoothstep so the
// muscle peaks swell gradually. End rings pinch in so joints close roundly.
export function sweptLimb(profile, radial = 12, rings = 14) {
  const frames = profile.frames, len = profile.len;
  const radiiAt = (t) => {
    let i = 0;
    while (i < frames.length - 2 && t > frames[i + 1][0]) i++;
    const a = frames[i], b = frames[i + 1];
    const u = Math.min(1, Math.max(0, (t - a[0]) / ((b[0] - a[0]) || 1)));
    const s = u * u * (3 - 2 * u);
    return [a[1] + (b[1] - a[1]) * s, a[2] + (b[2] - a[2]) * s];
  };
  const pos = [], uv = [], idx = [];
  for (let r = 0; r <= rings; r++) {
    const t = r / rings;
    const [rx, rz] = radiiAt(t);
    const cap = r === 0 ? 0.6 : r === rings ? 0.35 : 1;
    for (let s = 0; s <= radial; s++) {
      const a = (s / radial) * Math.PI * 2;
      pos.push(Math.cos(a) * rx * cap, -t * len, Math.sin(a) * rz * cap);
      uv.push(s / radial, t);
    }
  }
  for (let r = 0; r < rings; r++) for (let s = 0; s < radial; s++) {
    const A = r * (radial + 1) + s, B = A + radial + 1;
    idx.push(A, B, A + 1, B, B + 1, A + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
// A tube of varying radius along a curve (heron neck, reed strips, rope
// ends): rings ride the curve's Frenet frames, radius is a function of t.
export function tubeAlongCurve(curve, radiusAt, segs = 14, radial = 8) {
  const frames = curve.computeFrenetFrames(segs, false);
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs, p = curve.getPointAt(t);
    const N = frames.normals[i], B = frames.binormals[i], r = radiusAt(t);
    for (let s = 0; s <= radial; s++) {
      const a = (s / radial) * Math.PI * 2, co = Math.cos(a), si = Math.sin(a);
      pos.push(p.x + r * (co * N.x + si * B.x), p.y + r * (co * N.y + si * B.y), p.z + r * (co * N.z + si * B.z));
      uv.push(s / radial, t);
    }
  }
  for (let i = 0; i < segs; i++) for (let s = 0; s < radial; s++) {
    const A = i * (radial + 1) + s, Bp = A + radial + 1;
    idx.push(A, Bp, A + 1, Bp, Bp + 1, A + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
function ball(rx, ry, rz, mat, w = 18, h = 12) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, w, h), mat);
  m.scale.set(rx, ry, rz);
  m.castShadow = true;
  return m;
}

// Sculpted head: a sphere re-carved — jaw drawn in by p.jawTaper, the back of
// the skull by p.backTaper, chin pushed p.chinPush forward. Smooth normals
// recomputed after the carve. Never a bare ball.
export function sculptedHead(p, mat) {
  const R = 0.115;
  const g = new THREE.SphereGeometry(R, 24, 18);
  const pos = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const ny = v.y / R;
    if (ny < -0.12) {
      const u = Math.min(1, (-ny - 0.12) / 0.88);
      const k = 1 - p.jawTaper * u;
      v.x *= k; v.z *= k * 0.55 + 0.45;
      if (v.z > R * 0.4) v.z += p.chinPush * u * u; // chin carried forward
    }
    if (v.z < 0) {
      const u = Math.min(1, -v.z / R);
      v.z *= 1 - p.backTaper * u * u;
    }
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, mat);
  mesh.scale.set(0.94, 1.06, 0.99);
  mesh.castShadow = true;
  return mesh;
}
// Micro-face, merged into the head group: 1-3 cm features that carry the
// expression at portrait distance (craft study item 5) — flattened-sphere
// eyes with lids implied by scale, capsule brows, a real nose volume, ears,
// lips. Nothing painted on.
export function microFace(head, mats) {
  const eyeGeo = new THREE.SphereGeometry(0.0115, 10, 8);
  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(eyeGeo, mats.dark);
    eye.scale.set(1, 0.62, 0.5);
    eye.position.set(sx * 0.041, 0.014, 0.103);
    head.add(eye);
    const brow = new THREE.Mesh(new THREE.CapsuleGeometry(0.0038, 0.026, 3, 6), mats.dark);
    brow.rotation.z = Math.PI / 2 - sx * 0.12;
    brow.position.set(sx * 0.042, 0.038, 0.104);
    head.add(brow);
    const ear = ball(0.012, 0.02, 0.008, mats.skin);
    ear.position.set(sx * 0.104, -0.004, 0.0);
    head.add(ear);
  }
  const nose = ball(0.0105, 0.019, 0.013, mats.skin);
  nose.position.set(0, -0.013, 0.110);
  head.add(nose);
  const lips = ball(0.019, 0.0048, 0.007, mats.lip);
  lips.position.set(0, -0.054, 0.0985);
  head.add(lips);
  return head;
}
// The keeper's hat: rounded dome, wide brim as a flattened torus, band, and
// the chin cord hanging to a knot at the chest (construction card 7).
function keeperHat(mats) {
  const g = new THREE.Group();
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.132, 22, 12, 0, Math.PI * 2, 0, Math.PI * 0.52), mats.hat);
  dome.scale.set(1.06, 1.14, 1.06);
  dome.castShadow = true;
  g.add(dome);
  const brim = new THREE.Mesh(new THREE.TorusGeometry(0.148, 0.026, 8, 26), mats.hat);
  brim.rotation.x = Math.PI / 2; brim.scale.set(1, 1, 0.38);
  brim.position.y = 0.012;
  g.add(brim);
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.133, 0.013, 6, 22), mats.scarf);
  band.rotation.x = Math.PI / 2;
  band.position.y = 0.026;
  g.add(band);
  const cordCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.125, 0.005, 0.03), new THREE.Vector3(-0.07, -0.125, 0.088),
    new THREE.Vector3(0, -0.155, 0.102), new THREE.Vector3(0.07, -0.125, 0.088),
    new THREE.Vector3(0.125, 0.005, 0.03)]);
  const cord = new THREE.Mesh(new THREE.TubeGeometry(cordCurve, 16, 0.0045, 5), mats.rope);
  g.add(cord);
  const knot = ball(0.011, 0.011, 0.011, mats.rope, 10, 8);
  knot.position.set(0, -0.158, 0.104);
  g.add(knot);
  return g;
}
// Hand lantern, built to card 13 in miniature: lathe oil pot, burner, onion
// globe (transparent, warm emissive core inside), three guard wires, twin
// air tubes, cap and bail. userData.core is the flame glass the game pulses.
function handLantern(mats) {
  const g = new THREE.Group();
  const potProfile = [[0.001, 0], [0.045, 0.002], [0.052, 0.016], [0.030, 0.032], [0.016, 0.042]]
    .map((p) => new THREE.Vector2(p[0], p[1]));
  const pot = new THREE.Mesh(new THREE.LatheGeometry(potProfile, 14), mats.brass);
  g.add(pot);
  const globeProfile = [[0.016, 0.040], [0.034, 0.062], [0.037, 0.085], [0.026, 0.112], [0.013, 0.126]]
    .map((p) => new THREE.Vector2(p[0], p[1]));
  const globe = new THREE.Mesh(new THREE.LatheGeometry(globeProfile, 14), mats.glass);
  g.add(globe);
  const core = ball(0.011, 0.02, 0.011, mats.core, 10, 8);
  core.position.y = 0.072;
  g.add(core);
  g.userData.core = core;
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const wire = new THREE.Mesh(new THREE.TorusGeometry(0.039, 0.0018, 4, 12, Math.PI), mats.brass);
    wire.position.set(Math.cos(a) * 0.0, 0.083, Math.sin(a) * 0.0);
    wire.rotation.y = -a + Math.PI / 2;
    wire.rotation.z = 0;
    wire.scale.set(1, 1, 1);
    wire.position.x = Math.cos(a) * 0.012; wire.position.z = Math.sin(a) * 0.012;
    g.add(wire);
  }
  for (const sx of [-1, 1]) {
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.075, 6), mats.brass);
    tube.position.set(sx * 0.043, 0.075, 0);
    g.add(tube);
  }
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.030, 0.026, 12), mats.brass);
  cap.position.y = 0.138;
  g.add(cap);
  const bailCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.038, 0.128, 0), new THREE.Vector3(-0.03, 0.185, 0),
    new THREE.Vector3(0, 0.205, 0), new THREE.Vector3(0.03, 0.185, 0),
    new THREE.Vector3(0.038, 0.128, 0)]);
  const bail = new THREE.Mesh(new THREE.TubeGeometry(bailCurve, 12, 0.0035, 5), mats.brass);
  g.add(bail);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}

// ---------------------------------------------------------------------------
// The keeper. Skeleton (world heights, metres): ankle 0.12, knee 0.42, hip
// 0.84, shoulder 1.36, head centre ~1.61, hat top 1.85. Coat is a lathe with
// a waist and a flared hem; the skirt band hangs from its own pivot so a
// spring can sway it. Costume detail per card 7: collar, placket with four
// buttons, belt with sheath / keys / pouch, cuff folds, a patch, the rope
// coil on the back with a hanging end, the rust-red scarf.
export function createKeeper(tex = {}) {
  const P = KEEPER_PROFILE;
  const coatTex = tex.oilclothCoat ?? tex.oilcloth ?? null;
  const mats = {
    coat: toon({ color: PALETTE.oilcloth, map: coatTex, bumpMap: coatTex, bumpScale: 0.6 }, PALETTE.lampWarm, 0.45),
    skin: toon({ color: PALETTE.skin }, PALETTE.lampWarm, 0.35),
    dark: toon({ color: PALETTE.stalkerHide }, PALETTE.lampWarm, 0.3),
    lip: toon({ color: PALETTE.rustLining }, PALETTE.lampWarm, 0.3),
    pants: toon({ color: PALETTE.stalkerHide }, PALETTE.lampWarm, 0.4),
    boot: toon({ color: PALETTE.hatBrown }, PALETTE.lampWarm, 0.4),
    hat: toon({ color: PALETTE.hatBrown, map: coatTex }, PALETTE.lampWarm, 0.5),
    scarf: toon({ color: PALETTE.rustLining }, PALETTE.lampWarm, 0.5),
    brass: toon({ color: PALETTE.brass, map: tex.brass ?? null }, PALETTE.lampWarm, 0.6),
    rope: toon({ color: PALETTE.reedDark, map: tex.rope ?? null }, PALETTE.lampWarm, 0.4),
    glass: new THREE.MeshStandardMaterial({
      color: 0xffd9a0, emissive: 0xff9a40, emissiveIntensity: 0.9,
      transparent: true, opacity: 0.55, roughness: 0.4 }),
    core: new THREE.MeshStandardMaterial({ color: 0xffe6b0, emissive: 0xffb050, emissiveIntensity: 2.2 }),
  };
  const group = new THREE.Group();
  const joints = {};
  // ---- legs: hip pivots at 0.84; thigh sweep, shin sweep, rounded boots
  const hips = new THREE.Group(); hips.position.y = 0.84; group.add(hips);
  const pelvis = ball(0.155, 0.098, 0.122, mats.pants);
  pelvis.position.y = 0.05; hips.add(pelvis);
  for (const side of [-1, 1]) {
    const leg = new THREE.Group();
    leg.position.set(side * 0.105, 0.02, 0);
    hips.add(leg);
    const thigh = new THREE.Mesh(sweptLimb(P.limbProfiles.thigh), mats.pants);
    thigh.castShadow = true; leg.add(thigh);
    const shin = new THREE.Group(); shin.position.y = -P.limbProfiles.thigh.len; leg.add(shin);
    const shinMesh = new THREE.Mesh(sweptLimb(P.limbProfiles.shin), mats.pants);
    shinMesh.castShadow = true; shin.add(shinMesh);
    const bootLeg = new THREE.Mesh(new THREE.CapsuleGeometry(0.047, 0.16, 4, 10), mats.boot);
    bootLeg.position.y = -0.30; bootLeg.castShadow = true; shin.add(bootLeg);
    const foot = ball(0.048, 0.034, 0.105, mats.boot);
    foot.position.set(0, -0.385, 0.032); shin.add(foot);
    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.012, 6, 12), mats.boot);
    cuff.rotation.x = Math.PI / 2; cuff.position.y = -0.155; shin.add(cuff);
    joints[side < 0 ? 'legL' : 'legR'] = leg;
    joints[side < 0 ? 'shinL' : 'shinR'] = shin;
  }
  // ---- spine + coat
  const spine = new THREE.Group(); spine.position.y = 0.92; group.add(spine);
  joints.spine = spine;
  const chest = ball(0.168, 0.20, 0.128, mats.coat);
  chest.position.y = 0.28; spine.add(chest);
  const coatProfile = [
    [0.012, 0.565], [0.088, 0.545], [0.115, 0.50], [0.20, 0.435], [0.212, 0.32],
    [0.186, 0.145], [0.192, 0.05], [0.26, -0.02], [0.30, -0.055],
  ].map((p) => new THREE.Vector2(p[0], p[1]));
  const coat = new THREE.Mesh(new THREE.LatheGeometry(coatProfile, 22), mats.coat);
  coat.castShadow = true; spine.add(coat);
  const hem = new THREE.Group(); hem.position.y = 0.06; spine.add(hem);
  joints.hem = hem;
  const skirtProfile = [
    [0.30, 0.0], [0.32, -0.14], [0.335, -0.28], [0.34, -0.375], [0.20, -0.385], [0.205, -0.20],
  ].map((p) => new THREE.Vector2(p[0], p[1]));
  const skirt = new THREE.Mesh(new THREE.LatheGeometry(skirtProfile, 22), mats.coat);
  skirt.castShadow = true; hem.add(skirt);
  // collar: high ring + rust lining visible at the throat
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.104, 0.075, 14, 1, true), mats.coat);
  collar.position.y = 0.545; spine.add(collar);
  const lining = new THREE.Mesh(new THREE.TorusGeometry(0.086, 0.010, 6, 16), mats.scarf);
  lining.rotation.x = Math.PI / 2; lining.position.y = 0.578; spine.add(lining);
  // placket: a soft raised strip down the chest + four round buttons
  const placket = ball(0.016, 0.20, 0.010, mats.coat);
  placket.position.set(0, 0.27, 0.198); spine.add(placket);
  for (let i = 0; i < 4; i++) {
    const b = ball(0.0105, 0.0105, 0.005, mats.brass, 10, 8);
    b.position.set(0, 0.42 - i * 0.10, 0.219 - i * 0.008);
    spine.add(b);
  }
  // belt + hangings: sheath, key ring, pouch
  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.196, 0.020, 8, 22), mats.boot);
  belt.rotation.x = Math.PI / 2; belt.scale.set(1, 0.94, 1); belt.position.y = 0.115; spine.add(belt);
  const buckle = ball(0.020, 0.016, 0.008, mats.brass, 10, 8);
  buckle.position.set(0, 0.115, 0.196); spine.add(buckle);
  const sheath = new THREE.Mesh(new THREE.CapsuleGeometry(0.020, 0.11, 4, 8), mats.boot);
  sheath.scale.set(1, 1, 0.55); sheath.position.set(-0.20, 0.0, 0.045); sheath.rotation.z = 0.18;
  spine.add(sheath);
  const keyRing = new THREE.Mesh(new THREE.TorusGeometry(0.016, 0.0035, 5, 12), mats.brass);
  keyRing.position.set(0.155, 0.045, 0.125); spine.add(keyRing);
  const key = new THREE.Mesh(new THREE.CapsuleGeometry(0.006, 0.035, 3, 6), mats.brass);
  key.position.set(0.155, -0.005, 0.128); spine.add(key);
  const pouch = ball(0.045, 0.055, 0.032, mats.boot);
  pouch.position.set(0.20, 0.01, -0.04); spine.add(pouch);
  // a patch on the left skirt, slightly darker cloth
  const patch = ball(0.05, 0.06, 0.006, mats.pants);
  patch.position.set(-0.235, -0.22, 0.25); patch.rotation.y = -0.7; spine.add(patch);
  // scarf: rust torus knot at the throat
  const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.098, 0.026, 8, 18), mats.scarf);
  scarf.rotation.x = Math.PI / 2 - 0.18; scarf.position.y = 0.50; spine.add(scarf);
  const scarfTail = ball(0.028, 0.07, 0.012, mats.scarf);
  scarfTail.position.set(0.055, 0.40, 0.19); scarfTail.rotation.z = -0.2; spine.add(scarfTail);
  // rope coil on the back + a hanging rope end
  const coil = new THREE.Group(); coil.position.set(0, 0.36, -0.225); spine.add(coil);
  for (let i = 0; i < 3; i++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.105 - i * 0.008, 0.016, 7, 20), mats.rope);
    ring.position.y = i * 0.034;
    coil.add(ring);
  }
  const ropeEnd = new THREE.Mesh(tubeAlongCurve(new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(0.09, 0.05, -0.01), new THREE.Vector3(0.13, -0.08, -0.03),
    new THREE.Vector3(0.10, -0.17, 0.0)), (t) => 0.009 * (1 - t * 0.4), 8, 6), mats.rope);
  coil.add(ropeEnd);
  // ---- head + hat
  const headG = new THREE.Group(); headG.position.set(0, 0.575, 0.008); spine.add(headG);
  joints.head = headG;
  const neck = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.05, 4, 10), mats.skin);
  neck.position.y = 0.015; headG.add(neck);
  const head = sculptedHead(P.skull, mats.skin);
  head.position.y = 0.135; headG.add(head);
  microFace(head, mats);
  const hat = keeperHat(mats);
  hat.position.y = 0.20; headG.add(hat);
  joints.hat = hat;
  // ---- arms: shoulder pivots, deltoid caps, swept segments, cuffs, hands
  for (const side of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(side * 0.245, 0.44, 0);
    spine.add(arm);
    const delt = ball(0.068, 0.062, 0.066, mats.coat);
    delt.position.x = side * 0.018; arm.add(delt);
    const upper = new THREE.Mesh(sweptLimb(P.limbProfiles.upperArm), mats.coat);
    upper.castShadow = true; arm.add(upper);
    const fore = new THREE.Group(); fore.position.y = -P.limbProfiles.upperArm.len; arm.add(fore);
    const foreMesh = new THREE.Mesh(sweptLimb(P.limbProfiles.forearm), mats.coat);
    foreMesh.castShadow = true; fore.add(foreMesh);
    const cuffA = new THREE.Mesh(new THREE.TorusGeometry(0.040, 0.011, 6, 12), mats.coat);
    cuffA.rotation.x = Math.PI / 2; cuffA.position.y = -0.225; fore.add(cuffA);
    const hand = ball(0.031, 0.048, 0.034, mats.dark);
    hand.position.set(0, -0.305, 0.006); fore.add(hand);
    joints[side < 0 ? 'armL' : 'armR'] = arm;
    joints[side < 0 ? 'foreL' : 'foreR'] = fore;
    if (side > 0) {
      const lantern = handLantern(mats);
      lantern.position.set(0.015, -0.33, 0.03);
      fore.add(lantern);
      joints.lantern = lantern;
    }
  }
  // the lantern's warm point light, fixed ahead-above the keeper (rim duty)
  const rim = new THREE.PointLight(PALETTE.lampWarm, 1.8, 5, 1.6);
  rim.position.set(0.42, 1.62, 0.55);
  group.add(rim);
  joints.rim = rim;
  group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return {
    group, joints, mats, pos: group.position,
    springs: { hemX: makeSpring(60, 9), hemZ: makeSpring(60, 9), lantern: makeSpring(90, 7) },
    species: 'keeper',
  };
}

// Keeper posing. s = { speed, phase, swingT, buildT, hitT, clock }.
// Gait comes from phaseGait; joint smoothing is damped at three rates —
// 14/s locomotion, 28/s through a swing, 8/s recovering from a hit — so a
// strike snaps and a stagger sags (craft study item 9). The right forearm
// keeps a carry bend: the lantern rides beside the hand, swaying on its own
// spring, hem on two more.
export function poseKeeper(rig, s, dt) {
  const J = rig.joints;
  const speed01 = Math.min(1, Math.abs(s.speed) / 6.5);
  const moving = Math.abs(s.speed) > 0.3;
  const gait = phaseGait(s.phase, speed01);
  const swinging = s.swingT >= 0, building = s.buildT >= 0, hit = s.hitT >= 0;
  const rate = swinging ? 28 : hit ? 8 : 14;
  const D = (cur, tgt, r = rate) => damp(cur, tgt, r, dt);
  // legs
  J.legL.rotation.x = D(J.legL.rotation.x, moving ? -gait.legL : 0);
  J.legR.rotation.x = D(J.legR.rotation.x, moving ? -gait.legR : 0);
  J.shinL.rotation.x = D(J.shinL.rotation.x, moving ? gait.kneeL : 0.02);
  J.shinR.rotation.x = D(J.shinR.rotation.x, moving ? gait.kneeR : 0.02);
  // spine: forward lean with speed, recoil on hit, hammer pitch when building
  let lean = moving ? 0.09 * speed01 : 0.015 + Math.sin(s.clock * 1.7) * 0.008;
  if (building) lean = 0.17;
  if (hit) lean -= hitEnvelope(s.hitT, 0.3) * 0.22;
  J.spine.rotation.x = D(J.spine.rotation.x, lean);
  J.spine.rotation.z = D(J.spine.rotation.z, moving ? Math.sin(s.phase) * 0.03 : 0);
  // head counter-pitch keeps the gaze level (stabilise factor -0.75)
  J.head.rotation.x = D(J.head.rotation.x, headStabilise(J.spine.rotation.x) + (hit ? hitEnvelope(s.hitT, 0.3) * 0.25 : 0));
  J.head.rotation.y = D(J.head.rotation.y, moving ? Math.sin(s.phase * 0.5) * 0.06 : Math.sin(s.clock * 0.4) * 0.14);
  // arms: left swings against the gait; right carries the lantern
  J.armL.rotation.x = D(J.armL.rotation.x, moving ? -gait.armR * 0.8 : Math.sin(s.clock * 1.7) * 0.03);
  J.foreL.rotation.x = D(J.foreL.rotation.x, -0.18 - (moving ? gait.kneeL * 0.2 : 0));
  let armRT = moving ? -gait.armL * 0.3 : 0.02;
  let foreRT = -0.42;
  if (swinging) {
    const env = attackEnvelope(s.swingT, 0.35);
    armRT = 0.55 - 2.45 * env;
    foreRT = -0.42 - 0.30 * Math.sin(env * Math.PI);
  } else if (building) {
    armRT = -0.75 + Math.sin(s.buildT * 7) * 0.28;
    foreRT = -0.50 + Math.cos(s.buildT * 7) * 0.15;
  }
  J.armR.rotation.x = D(J.armR.rotation.x, armRT);
  J.foreR.rotation.x = D(J.foreR.rotation.x, foreRT);
  J.armL.rotation.z = D(J.armL.rotation.z, 0.06);
  J.armR.rotation.z = D(J.armR.rotation.z, -0.06);
  // hem sway springs: trail behind motion, slosh sideways on the stride
  const sp = rig.springs;
  J.hem.rotation.x = sp.hemX.step(dt, -speed01 * 0.13 + (moving ? Math.sin(s.phase * 2) * 0.02 : 0));
  J.hem.rotation.z = sp.hemZ.step(dt, moving ? Math.sin(s.phase) * 0.05 : Math.sin(s.clock * 0.9) * 0.012);
  // lantern pendulum: gait bob through a spring, plus its own slow sway
  const lan = sp.lantern.step(dt, moving ? Math.sin(s.phase * 2) * 0.12 : Math.sin(s.clock * 1.3) * 0.05);
  J.lantern.rotation.x = lan;
  J.lantern.rotation.z = Math.sin(s.clock * 0.9) * 0.07;
  // lantern glass breathes with the flame — RELATIVE to the core's built
  // scale (its size lives in that scale; overwriting it inflates the core
  // into a metre-wide glowing ball, the bug this note exists to prevent)
  const core = J.lantern.userData.core;
  if (core) {
    if (!core.userData.baseScale) core.userData.baseScale = core.scale.clone();
    const b = core.userData.baseScale;
    const f = 0.92 + Math.sin(s.clock * 11) * 0.05 + Math.sin(s.clock * 23.7) * 0.03;
    core.scale.set(b.x * f, b.y * (0.92 + Math.sin(s.clock * 13.3) * 0.09), b.z * f);
  }
}
// A capsule strung between two points — legs, fingers, trailing heron legs.
export function segMesh(a, b, r, mat) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = Math.max(0.012, dir.length() - r * 1.2);
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 4, 10), mat);
  m.position.copy(a).addScaledVector(dir, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  m.castShadow = true;
  return m;
}

// ---------------------------------------------------------------------------
// Dusk crab (card 8): a domed shell zoned in three slope bands of vertex
// colour, rounded rim bumps instead of spikes, two-segment eye stalks that
// fold away by day, asymmetric claws (left 1.35x), three-segment walking
// legs, a skirt flare under the shell. Everything rounded — a crab is a
// pebble that walks. Shell 1.1 m wide, 1.94 m across the legs, 0.47 m tall.
export function createCrab() {
  const shellMat = toon({ color: 0xffffff, vertexColors: true }, PALETTE.lampWarm, 0.4);
  const limbMat = toon({ color: PALETTE.crabShell }, PALETTE.lampWarm, 0.5);
  const eyeMat = new THREE.MeshStandardMaterial({
    color: PALETTE.stalkerHide, emissive: PALETTE.lampWarm, emissiveIntensity: 1.6, roughness: 0.3 });
  shellMat.emissive = new THREE.Color(0xffffff); shellMat.emissiveIntensity = 0;
  limbMat.emissive = new THREE.Color(0xffffff); limbMat.emissiveIntensity = 0;
  const group = new THREE.Group();
  const joints = { legs: [] };
  const shellG = new THREE.Group(); shellG.position.y = 0.235; group.add(shellG);
  joints.shell = shellG;
  const shellGeo = new THREE.SphereGeometry(0.55, 26, 18);
  {
    const pos = shellGeo.attributes.position, col = new Float32Array(pos.count * 3);
    const base = new THREE.Color(PALETTE.crabShell);
    const light = new THREE.Color(PALETTE.crabShell).lerp(new THREE.Color(PALETTE.lampWarm), 0.55);
    const dark = new THREE.Color(PALETTE.crabShell).multiplyScalar(0.55);
    const tmp = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) / 0.55, z = pos.getZ(i) / 0.55;
      if (z > 0.25 && y > -0.2) tmp.lerpColors(base, light, 0.55); // face zone
      else if (y < -0.25) tmp.lerpColors(base, dark, 0.6); // skirt zone
      else tmp.lerpColors(base, dark, 0.22); // side band
      col[i * 3] = tmp.r; col[i * 3 + 1] = tmp.g; col[i * 3 + 2] = tmp.b;
    }
    shellGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  }
  const shell = new THREE.Mesh(shellGeo, shellMat);
  shell.scale.set(1, 0.42, 0.85);
  shell.castShadow = true;
  shellG.add(shell);
  // rounded rim bumps (the card's side teeth, softened per the roundness rule)
  for (let i = 0; i < 13; i++) {
    const a = -1.15 + (i / 12) * 2.3;
    const bump = ball(0.030, 0.024, 0.030, limbMat, 10, 8);
    bump.position.set(Math.sin(a) * 0.53, -0.115, Math.cos(a) * 0.44);
    shellG.add(bump);
  }
  // dome bumps
  for (let i = 0; i < 14; i++) {
    const a = (i * 2.399) % (Math.PI * 2), r = 0.12 + (i % 5) * 0.07;
    const bump = ball(0.02 + (i % 3) * 0.008, 0.012, 0.02 + (i % 3) * 0.008, limbMat, 8, 6);
    bump.position.set(Math.cos(a) * r, 0.20 - r * r * 0.35, Math.sin(a) * r * 0.8);
    shellG.add(bump);
  }
  // skirt flare under the shell
  const skirtProfile = [[0.30, -0.10], [0.44, -0.155], [0.50, -0.20], [0.47, -0.225]]
    .map((p) => new THREE.Vector2(p[0], p[1]));
  const skirt = new THREE.Mesh(new THREE.LatheGeometry(skirtProfile, 20), limbMat);
  skirt.scale.set(1, 1, 0.85);
  shellG.add(skirt);
  // eye stalks: two segments each, fold flat by day via setEyes
  const stalks = {};
  for (const side of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.095, 0.125, 0.385);
    shellG.add(pivot);
    const stalk = new THREE.Mesh(new THREE.CapsuleGeometry(0.0135, 0.055, 4, 8), limbMat);
    stalk.position.y = 0.035;
    pivot.add(stalk);
    const eye = ball(0.027, 0.027, 0.027, eyeMat, 12, 10);
    eye.position.y = 0.082;
    pivot.add(eye);
    pivot.rotation.x = -0.42;
    stalks[side < 0 ? 'stalkL' : 'stalkR'] = pivot;
  }
  Object.assign(joints, stalks);
  // claws: capsule arm, ellipsoid palm, one fixed finger + one thumb on a
  // pivot (the snap). Left claw 1.35x the right.
  for (const side of [-1, 1]) {
    const clawG = new THREE.Group();
    clawG.position.set(side * 0.30, -0.03, 0.24);
    shellG.add(clawG);
    const k = side < 0 ? 1.35 : 1;
    clawG.add(segMesh(new THREE.Vector3(0, 0, 0), new THREE.Vector3(side * 0.10, -0.03, 0.10), 0.034, limbMat));
    const palm = ball(0.075 * k, 0.058 * k, 0.105 * k, limbMat);
    palm.position.set(side * 0.13, -0.045, 0.13);
    clawG.add(palm);
    const finger = ball(0.030 * k, 0.026 * k, 0.09 * k, limbMat);
    finger.position.set(side * 0.155, -0.035, 0.24);
    finger.rotation.y = side * 0.15;
    clawG.add(finger);
    const thumb = new THREE.Group();
    thumb.position.set(side * 0.085, -0.05, 0.16);
    clawG.add(thumb);
    const thumbMesh = ball(0.024 * k, 0.022 * k, 0.075 * k, limbMat);
    thumbMesh.position.set(side * 0.012, 0, 0.045);
    thumb.add(thumbMesh);
    joints[side < 0 ? 'clawL' : 'clawR'] = thumb;
  }
  // walking legs: three segments a side, feet spread to the 1.94 m ellipse
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const hip = new THREE.Group();
      hip.position.set(side * 0.44, 0.20, 0.17 - i * 0.17);
      group.add(hip);
      const reach = 0.53 - Math.abs(i - 1) * 0.04; // foot lands at |x| ~ 0.97 in world
      const zOff = (i - 1) * 0.10;
      hip.add(segMesh(new THREE.Vector3(0, 0, 0), new THREE.Vector3(side * reach * 0.45, 0.045, zOff * 0.4), 0.023, limbMat));
      hip.add(segMesh(new THREE.Vector3(side * reach * 0.45, 0.045, zOff * 0.4), new THREE.Vector3(side * reach * 0.78, -0.115, zOff * 0.8), 0.019, limbMat));
      hip.add(segMesh(new THREE.Vector3(side * reach * 0.78, -0.115, zOff * 0.8), new THREE.Vector3(side * reach, -0.20, zOff), 0.014, limbMat));
      hip.userData.phase = i * 2.1 + (side > 0 ? Math.PI : 0);
      joints.legs.push(hip);
    }
  }
  return {
    group, joints, mats: { shellMat, limbMat, eyeMat }, flashMats: [shellMat, limbMat],
    kind: 'crab',
    setEyes(up) {
      const rx = up ? -0.42 : 0.62;
      joints.stalkL.rotation.x = rx; joints.stalkR.rotation.x = rx;
    },
  };
}

// ---------------------------------------------------------------------------
// Reed stalker (card 9): five humped spine segments, a coat of reed strips
// hanging from the shoulders, arms long enough that the fingertips pass the
// knees (shoulder 1.96 m, arm 1.30 m, fingertips at 0.49 m — knees at 0.64),
// a narrow pelvis, two pin-point cyan eyes. The silhouette stays scarecrow-
// thin, but every surface is a smooth swept volume — no sticks, no cones.
export function createStalker() {
  const S = SPECIES.stalker;
  const hideMat = toon({ color: PALETTE.stalkerHide }, 0x5a7a9a, 0.25);
  const eyeMat = new THREE.MeshStandardMaterial({
    color: PALETTE.stalkerHide, emissive: 0x7fd8ff, emissiveIntensity: 2.0, roughness: 0.3 });
  hideMat.emissive = new THREE.Color(0xffffff); hideMat.emissiveIntensity = 0;
  const group = new THREE.Group();
  const joints = {};
  // legs: hip 1.32, knee 0.64, ankle 0
  const hips = new THREE.Group(); hips.position.y = 1.32; group.add(hips);
  const pelvis = ball(0.125, 0.088, 0.098, hideMat);
  pelvis.position.y = 0.03; hips.add(pelvis);
  for (const side of [-1, 1]) {
    const leg = new THREE.Group();
    leg.position.set(side * 0.085, 0.01, 0);
    hips.add(leg);
    const thigh = new THREE.Mesh(sweptLimb(S.limbProfiles.thigh, 10, 12), hideMat);
    thigh.castShadow = true; leg.add(thigh);
    const shin = new THREE.Group(); shin.position.y = -S.limbProfiles.thigh.len; leg.add(shin);
    const shinMesh = new THREE.Mesh(sweptLimb(S.limbProfiles.shin, 10, 12), hideMat);
    shinMesh.castShadow = true; shin.add(shinMesh);
    for (const ts of [-1, 1]) {
      shin.add(segMesh(new THREE.Vector3(ts * 0.012, -S.limbProfiles.shin.len + 0.015, 0.005),
        new THREE.Vector3(ts * 0.034, -S.limbProfiles.shin.len - 0.005, 0.105), 0.011, hideMat));
    }
    joints[side < 0 ? 'legL' : 'legR'] = leg;
    joints[side < 0 ? 'shinL' : 'shinR'] = shin;
  }
  // spine: five chained segments, each pitched +3 degrees — a 15-degree hump
  let parent = new THREE.Group(); parent.position.y = 1.40; group.add(parent);
  joints.spineBase = parent;
  const segR = [0.082, 0.074, 0.064, 0.052, 0.040];
  let topSeg = parent;
  for (let i = 0; i < 5; i++) {
    const seg = new THREE.Group();
    if (i > 0) seg.position.y = 0.125;
    seg.rotation.x = 0.052;
    parent.add(seg);
    const lump = ball(segR[i], segR[i] * 0.92, segR[i] * 0.9, hideMat, 14, 10);
    lump.position.y = 0.05;
    seg.add(lump);
    parent = seg; topSeg = seg;
  }
  joints.spineTop = topSeg;
  // reed-strip coat: 16 tapered tubes hanging from the shoulders, lengths
  // 0.5-1.1 m. The group counter-pitches -0.26 rad so the strips hang plumb
  // under the humped spine instead of tilting back with it.
  const reeds = new THREE.Group(); reeds.position.y = 0.10; reeds.rotation.x = -0.26; topSeg.add(reeds);
  reeds.userData.baseX = -0.26;
  joints.reeds = reeds;
  {
    const rr = (() => { let s = 4242; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + rr() * 0.3;
      const x0 = Math.cos(a) * 0.10, z0 = Math.sin(a) * 0.085;
      const len = 0.5 + rr() * 0.6;
      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(x0, 0, z0),
        new THREE.Vector3(x0 * 1.7, -len * 0.5, z0 * 1.3 + 0.02),
        new THREE.Vector3(x0 * 2.6, -len, z0 * 1.6 + (rr() - 0.5) * 0.06));
      const strip = new THREE.Mesh(tubeAlongCurve(curve, (t) => 0.0075 * (1 - t * 0.75), 8, 5), hideMat);
      reeds.add(strip);
    }
  }
  // arms from the top segment: shoulder ~1.96 m world once the hump settles.
  // Each arm counter-pitches -0.26 rad so it hangs plumb (gravity), not
  // tilted back with the spine; poseThreat adds gait on top of that base.
  for (const side of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(side * 0.14, 0.065, 0.012);
    arm.rotation.x = -0.26;
    arm.userData.baseX = -0.26;
    topSeg.add(arm);
    const upper = new THREE.Mesh(sweptLimb(S.limbProfiles.upperArm, 10, 12), hideMat);
    upper.castShadow = true; arm.add(upper);
    const fore = new THREE.Group(); fore.position.y = -S.limbProfiles.upperArm.len; arm.add(fore);
    const foreMesh = new THREE.Mesh(sweptLimb(S.limbProfiles.forearm, 10, 12), hideMat);
    foreMesh.castShadow = true; fore.add(foreMesh);
    for (let f = -1; f <= 1; f++) {
      fore.add(segMesh(new THREE.Vector3(f * 0.016, -S.limbProfiles.forearm.len + 0.01, 0.004),
        new THREE.Vector3(f * 0.030, -S.limbProfiles.forearm.len - 0.155, 0.018), 0.0058, hideMat));
    }
    joints[side < 0 ? 'armL' : 'armR'] = arm;
    joints[side < 0 ? 'foreL' : 'foreR'] = fore;
  }
  // head: small sculpted skull; relative pitch 0.19 on top of the spine's
  // 0.26 hump gives the card's 0.45 rad forward pitch in world terms
  const headG = new THREE.Group();
  headG.position.set(0, 0.19, 0.035);
  headG.rotation.x = 0.19;
  topSeg.add(headG);
  joints.head = headG;
  const head = sculptedHead(S.skull, hideMat);
  head.scale.set(0.80, 1.16, 0.88);
  head.position.y = 0.075;
  headG.add(head);
  for (const sx of [-1, 1]) {
    const eye = ball(0.0105, 0.0105, 0.0105, eyeMat, 10, 8);
    eye.position.set(sx * 0.027, 0.082, 0.088);
    headG.add(eye);
  }
  group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return {
    group, joints, mats: { hideMat, eyeMat }, flashMats: [hideMat], kind: 'stalker',
    springs: { reedsX: makeSpring(48, 8), reedsZ: makeSpring(48, 8) },
  };
}
// ---------------------------------------------------------------------------
// Grey heron (card 10): the neck is a variable-radius tube swept along an S
// curve — folded, never a straight cylinder; body a smooth ellipsoid; wings
// in two segments with five rounded finger feathers; legs trailing 0.85 m
// behind in flight. Wingspan 3.41 m.
export function createHeron() {
  const bodyMat = toon({ color: PALETTE.heronPale }, PALETTE.foam, 0.4);
  const darkMat = toon({ color: PALETTE.rock }, PALETTE.foam, 0.5);
  const beakMat = toon({ color: PALETTE.stalkerHide }, PALETTE.foam, 0.4);
  bodyMat.emissive = new THREE.Color(0xffffff); bodyMat.emissiveIntensity = 0;
  const group = new THREE.Group();
  const joints = {};
  const body = ball(0.17, 0.155, 0.50, bodyMat, 22, 16);
  group.add(body);
  const breast = ball(0.145, 0.135, 0.24, bodyMat, 18, 12);
  breast.position.set(0, -0.035, 0.30); group.add(breast);
  const tail = ball(0.155, 0.028, 0.21, darkMat, 16, 8);
  tail.position.set(0, 0.045, -0.52); tail.rotation.x = 0.28; group.add(tail);
  // neck: S-curve tube, radius swells at the throat
  const neckG = new THREE.Group(); neckG.position.set(0, 0.03, 0.40); group.add(neckG);
  joints.neck = neckG;
  const neckCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, -0.115, 0.115),
    new THREE.Vector3(0, -0.045, 0.225), new THREE.Vector3(0, 0.085, 0.265),
    new THREE.Vector3(0, 0.155, 0.255)]);
  const neck = new THREE.Mesh(tubeAlongCurve(neckCurve,
    (t) => 0.040 - 0.013 * Math.sin(t * Math.PI) + 0.004 * t, 16, 10), bodyMat);
  neck.castShadow = true;
  neckG.add(neck);
  const headG = new THREE.Group();
  headG.position.set(0, 0.155, 0.255);
  neckG.add(headG);
  joints.head = headG;
  const head = ball(0.054, 0.049, 0.086, bodyMat, 16, 12);
  headG.add(head);
  const band = ball(0.056, 0.020, 0.060, beakMat, 14, 8);
  band.position.set(0, 0.012, 0.018); headG.add(band);
  const beak = new THREE.Mesh(tubeAlongCurve(new THREE.LineCurve3(
    new THREE.Vector3(0, -0.004, 0.07), new THREE.Vector3(0, -0.016, 0.375)),
    (t) => 0.0155 * (1 - t) + 0.0018, 8, 8), beakMat);
  beak.castShadow = true;
  headG.add(beak);
  for (const sx of [-1, 1]) { // crest plumes sweeping back
    const plume = new THREE.Mesh(tubeAlongCurve(new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(sx * 0.02, 0.03, -0.06), new THREE.Vector3(sx * 0.035, 0.015, -0.14),
      new THREE.Vector3(sx * 0.03, -0.03, -0.20)), (t) => 0.004 * (1 - t * 0.6), 8, 5), darkMat);
    headG.add(plume);
  }
  // wings: inner + outer segments, five rounded finger feathers at the tip
  for (const side of [-1, 1]) {
    const wing = new THREE.Group();
    wing.position.set(side * 0.12, 0.065, 0.03);
    group.add(wing);
    const inner = ball(0.40, 0.027, 0.165, bodyMat, 18, 10);
    inner.position.x = side * 0.36;
    wing.add(inner);
    const outer = new THREE.Group();
    outer.position.x = side * 0.72;
    wing.add(outer);
    const outerSeg = ball(0.375, 0.021, 0.13, bodyMat, 16, 8);
    outerSeg.position.x = side * 0.33;
    outer.add(outerSeg);
    for (let f = 0; f < 5; f++) {
      const feather = ball(0.155, 0.010, 0.026, f >= 3 ? darkMat : bodyMat, 12, 6);
      feather.position.set(side * (0.66 + f * 0.012), 0, -0.085 + f * 0.048);
      feather.rotation.y = side * (-0.16 + f * 0.075);
      outer.add(feather);
    }
    joints[side < 0 ? 'wingL' : 'wingR'] = wing;
    joints[side < 0 ? 'wingLOut' : 'wingROut'] = outer;
  }
  // trailing legs, 0.85 m of them behind the tail in flight
  for (const sx of [-1, 1]) {
    group.add(segMesh(new THREE.Vector3(sx * 0.05, -0.09, -0.28),
      new THREE.Vector3(sx * 0.065, -0.16, -1.06), 0.0105, darkMat));
    const foot = ball(0.008, 0.006, 0.045, beakMat, 8, 6);
    foot.position.set(sx * 0.065, -0.16, -1.10);
    group.add(foot);
  }
  group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return { group, joints, mats: { bodyMat, darkMat, beakMat }, flashMats: [bodyMat], kind: 'heron' };
}
// Threat posing, dispatched by rig.kind. Shared: the hit flash drives the
// body materials' emissive (threats.js owns the hitFlash countdown).
export function poseThreat(rig, dt) {
  const flash = Math.max(0, rig.hitFlash || 0);
  for (const m of rig.flashMats ?? []) m.emissiveIntensity = flash * 0.6;
  const J = rig.joints, ph = rig.phase || 0;
  if (rig.kind === 'crab') {
    for (const leg of J.legs) leg.rotation.y = Math.sin(ph * 2 + leg.userData.phase) * 0.16;
    J.shell.position.y = 0.235 + Math.abs(Math.sin(ph * 2)) * 0.016;
    const snapping = rig.attackT !== undefined && rig.attackT < 0.45;
    const open = snapping ? attackEnvelope(rig.attackT, 0.45) * 0.55 : 0.12 + Math.sin(ph * 0.7) * 0.04;
    J.clawL.rotation.y = open; J.clawR.rotation.y = -open;
  } else if (rig.kind === 'stalker') {
    const stride = Math.sin(ph), stride2 = Math.sin(ph + Math.PI);
    J.legL.rotation.x = stride * 0.42; J.legR.rotation.x = stride2 * 0.42;
    J.shinL.rotation.x = Math.max(0, -stride) * 0.5 + 0.05;
    J.shinR.rotation.x = Math.max(0, -stride2) * 0.5 + 0.05;
    const baseX = J.armL.userData.baseX ?? 0;
    J.armL.rotation.x = baseX + stride2 * 0.26 + 0.06; J.armR.rotation.x = baseX + stride * 0.26 + 0.06;
    J.foreL.rotation.x = -0.12 + Math.max(0, stride) * 0.15;
    J.foreR.rotation.x = -0.12 + Math.max(0, stride2) * 0.15;
    J.head.rotation.z = Math.sin(ph * 2) * 0.045;
    if (rig.springs) {
      J.reeds.rotation.x = (J.reeds.userData.baseX ?? 0) + rig.springs.reedsX.step(dt, -Math.cos(ph) * 0.05 - 0.03);
      J.reeds.rotation.z = rig.springs.reedsZ.step(dt, Math.sin(ph) * 0.04);
    }
  } else if (rig.kind === 'heron') {
    const flap = Math.sin(ph);
    J.wingL.rotation.z = -(0.10 + flap * 0.52);
    J.wingR.rotation.z = 0.10 + flap * 0.52;
    const lag = Math.sin(ph - 0.7);
    J.wingLOut.rotation.z = -(lag * 0.30);
    J.wingROut.rotation.z = lag * 0.30;
    J.neck.rotation.y = Math.sin(ph * 0.5) * 0.07;
    J.head.rotation.x = Math.sin(ph * 2) * 0.03;
  }
}
