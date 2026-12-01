// characterFactory.js — LASTLIGHT COVE: keeper + three threat species.
// Built from the design lock only (GDD, LOOK-LOCK, STYLE-LOCK v1.1, RECIPES):
// every body is a round swept/lathe volume, three-step toon, one warm accent.
// Single responsibility: build rigs and pose them. No sim, no input, no HUD.
import * as THREE from '../vendor/three.module.min.js';
import { PALETTE } from './palette.js';
import { KEEPER_PROFILE, SPECIES } from './catalog.js';
import { damp, dampAngle, attackEnvelope, hitEnvelope, headStabilise } from './animation.js';

// ---------------------------------------------------------------- utilities
function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Catmull-Rom resample of a [{t, r}] profile into n rings (own code, standard math).
function resampleProfile(keys, n) {
  const out = [];
  const N = keys.length;
  for (let i = 0; i < n; i++) {
    const t = N === 1 ? keys[0].t : keys[0].t + (keys[N - 1].t - keys[0].t) * (i / (n - 1));
    let k = 0;
    while (k < N - 2 && keys[k + 1].t < t) k++;
    const A = keys[k], B = keys[k + 1];
    const w = Math.min(1, Math.max(0, (t - A.t) / ((B.t - A.t) || 1)));
    const P0 = keys[Math.max(0, k - 1)], P3 = keys[Math.min(N - 1, k + 2)];
    const p0 = P0.r, p1 = A.r, p2 = B.r, p3 = P3.r;
    const w2 = w * w, w3 = w2 * w;
    const r = 0.5 * (2 * p1 + (p2 - p0) * w + (2 * p0 - 5 * p1 + 4 * p2 - p3) * w2 + (3 * p1 - p0 - 3 * p2 + p3) * w3);
    out.push({ t, r: Math.max(0.004, r) });
  }
  return out;
}

// Sweep an elliptical section along a polyline path.
// Section signature (STYLE-LOCK A2): front radius = side x 1.06, back = side x 0.98.
function sweepPath(path, profile, { rings = 16, radial = 14, frontRef = null } = {}) {
  const keys = resampleProfile(profile, rings);
  const pts = path.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
  // Arc-length parameterisation (RECIPES R1: "用弧长参数放环"): u is the
  // fraction of the total path length, so profile keys land at their R1 arc
  // positions (a segment-parameter mapping misplaces peaks by up to 6%).
  const segLens = [];
  let totalLen = 0;
  for (let i = 0; i < pts.length - 1; i++) { const l = pts[i + 1].distanceTo(pts[i]); segLens.push(l); totalLen += l; }
  const front = frontRef ? new THREE.Vector3(...frontRef) : new THREE.Vector3(0, 0, 1);
  const pos = [], uv = [], idx = [];
  const centre = new THREE.Vector3(), tangent = new THREE.Vector3();
  const side = new THREE.Vector3(), fwd = new THREE.Vector3();
  for (let i = 0; i < rings; i++) {
    const k = keys[i];
    const u = Math.min(1, Math.max(0, k.t));
    let d = u * totalLen, si = 0;
    while (si < segLens.length - 1 && d > segLens[si]) { d -= segLens[si]; si++; }
    const f = segLens[si] > 0 ? d / segLens[si] : 0;
    centre.lerpVectors(pts[si], pts[si + 1], f);
    tangent.subVectors(pts[si + 1], pts[si]).normalize();
    side.crossVectors(tangent, front);
    if (side.lengthSq() < 1e-6) side.set(1, 0, 0); else side.normalize();
    fwd.crossVectors(side, tangent).normalize();
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const s = Math.sin(a), c = Math.cos(a);
      const rr = c > 0 ? k.r * 1.06 : k.r * 0.98;
      pos.push(
        centre.x + side.x * k.r * s + fwd.x * rr * c,
        centre.y + side.y * k.r * s + fwd.y * rr * c,
        centre.z + side.z * k.r * s + fwd.z * rr * c,
      );
      uv.push(j / radial, u);
    }
  }
  for (let i = 0; i < rings - 1; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j, b = a + radial + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Cylinder between two points (limbs, struts, tubes).
function tubeBetween(a, b, r, radial = 8) {
  const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
  const dir = new THREE.Vector3().subVectors(vb, va);
  const len = dir.length();
  const g = new THREE.CylinderGeometry(r, r, len, radial, 1);
  g.translate(0, len / 2, 0);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  g.applyQuaternion(q);
  g.translate(va.x, va.y, va.z);
  return g;
}

// Paint a geometry with a base colour + deterministic +/-4% lightness jitter.
function colourise(geo, hex, jitter = 0.04, seed = 7) {
  const rng = mulberry(seed);
  const col = new THREE.Color(hex);
  const count = geo.attributes.position.count;
  const arr = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const m = 1 + (rng() * 2 - 1) * jitter;
    arr[i * 3] = Math.min(1, col.r * m);
    arr[i * 3 + 1] = Math.min(1, col.g * m);
    arr[i * 3 + 2] = Math.min(1, col.b * m);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

// Merge indexed geometries that share position/normal/color/uv.
function mergeGeos(list) {
  let vTotal = 0, iTotal = 0;
  const norm = list.map((g) => {
    const gg = g.index ? g : g.toNonIndexed();
    if (!gg.attributes.uv) {
      const n = gg.attributes.position.count;
      gg.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
    }
    if (!gg.attributes.color) {
      const n = gg.attributes.position.count;
      gg.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(n * 3).fill(1), 3));
    }
    if (!gg.attributes.normal) gg.computeVertexNormals();
    vTotal += gg.attributes.position.count;
    iTotal += gg.index.count;
    return gg;
  });
  const pos = new Float32Array(vTotal * 3);
  const nor = new Float32Array(vTotal * 3);
  const col = new Float32Array(vTotal * 3);
  const uv = new Float32Array(vTotal * 2);
  const idx = new Uint32Array(iTotal);
  let vo = 0, io = 0;
  for (const g of norm) {
    const n = g.attributes.position.count;
    pos.set(g.attributes.position.array, vo * 3);
    nor.set(g.attributes.normal.array, vo * 3);
    col.set(g.attributes.color.array, vo * 3);
    uv.set(g.attributes.uv.array, vo * 2);
    const src = g.index.array;
    for (let i = 0; i < src.length; i++) idx[io + i] = src[i] + vo;
    vo += n; io += src.length;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

// ---------------------------------------------------------------- materials
const GRADIENT = (() => {
  const t = new THREE.DataTexture(new Uint8Array([140, 204, 255]), 3, 1, THREE.RedFormat);
  t.minFilter = THREE.NearestFilter;
  t.magFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
})();

// Warm-white rim light, STYLE-LOCK M2: #FFD9A0 / 0.50 / 2.5.
function withRim(mat) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uRimColor = { value: new THREE.Color('#FFD9A0') };
    sh.uniforms.uRimStrength = { value: 0.5 };
    sh.uniforms.uRimPower = { value: 2.5 };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWN; varying vec3 vWP;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWN = normalize(mat3(modelMatrix) * objectNormal);\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWN; varying vec3 vWP;\nuniform vec3 uRimColor; uniform float uRimStrength; uniform float uRimPower;')
      .replace('#include <dithering_fragment>', 'vec3 Vv = normalize(cameraPosition - vWP);\nfloat fres = pow(1.0 - abs(dot(normalize(vWN), Vv)), uRimPower);\ngl_FragColor.rgb += uRimColor * fres * uRimStrength;\n#include <dithering_fragment>');
  };
  return mat;
}

function makeMats(tex) {
  const toon = withRim(new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: GRADIENT }));
  const leather = new THREE.MeshStandardMaterial({ color: 0x6b4a2f, roughness: 0.52, metalness: 0.04 });
  const brass = new THREE.MeshStandardMaterial({ color: PALETTE.brass, roughness: 0.35, metalness: 0.7 });
  const warm = new THREE.MeshBasicMaterial({ color: PALETTE.lampWarm });
  const white = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const mats = { toon, leather, brass, warm, white };
  if (tex && tex.oilcloth) {
    const coatMap = tex.oilcloth.clone();
    coatMap.repeat.set(2, 2);
    coatMap.needsUpdate = true;
    mats.coat = withRim(new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: GRADIENT, map: coatMap }));
  } else {
    mats.coat = toon;
  }
  if (tex && tex.rope) {
    const ropeMap = tex.rope.clone();
    ropeMap.needsUpdate = true;
    mats.rope = withRim(new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: GRADIENT, map: ropeMap }));
  } else {
    mats.rope = toon;
  }
  return mats;
}

// Shade a hex toward another hex by k (0..1). Palette discipline: mix only, no new hues.
function shade(hex, toward, k) {
  const a = new THREE.Color(hex), b = new THREE.Color(toward);
  return a.lerp(b, k).getHex();
}

// ---------------------------------------------------------------- keeper
// DESIGN BUILD (2026-12-02): the keeper rebuilt from the approved redesign
// — keeper-redesign-design/DESIGN-BRIEF.md is the authority, LOOK-LOCK the
// sizing card, the design sheets the visual reference. Translation, not
// copy: the sheets are painterly concept art; this build speaks the game's
// low-poly toon language (makeMats family, vertex colour, three-step
// gradient) so he belongs to the same world as the trees and the species.
//
// The man (brief §1/§3): 54, twenty years alone on the cove. Long weathered
// face, broken nose (bridge bump, tip a shade left), LEFT brow split by a
// pale scar, left eye a fraction narrower (the wind-squint eye), hooded
// lids, grey-green eyes, wind-burn on cheekbones and nose, three-day
// grey-flecked stubble, thin downturned mouth. The outfit tells the same
// life (brief §4): stitched crack in the hat brim, sail-stitched patch on
// the LEFT elbow, salt-stiffened hem, rust lining showing only at collar
// inner / turned cuffs / back vent, rope coil on the back at LOOK-LOCK
// size, brass lantern soot-darkened on top with the bail polished bright
// at the thumb, boots scuffed pale at the toes, LEFT boot laced with a
// rust-red cord. Thin brass ring on the left ring finger; pale rope scar
// across the right palm. No watch — that was the modern port's invention.
//
// Anatomy convention (model faces +Z): his right = -X, his left = +X.
// Rig field names stay FUNCTIONAL as the rest of the game expects them:
// rig.armL is the AXE arm (placed at +X, his left), rig.armR is the
// LANTERN arm (placed at -X, his right). poseKeeper is unchanged.
//
// Construction machinery (technique only, per the standard): one spec row
// drives every dimension; limbs are smooth swept volumes (no flatShading
// anywhere on the character); both grips are sculpted fists seated on the
// grip pocket BY CONSTRUCTION and verified numerically (see
// verify-design.mjs: handle-surface samples inside the fist + wrap rays).
//
// KEEPER_SPEC — the spec row. Every keeper dimension derives from it.
// LIKENESS PASS (LIKENESS-SPEC.md): the row is now driven by PIXEL
// MEASUREMENTS of the approved design sheet's front figure (1 px =
// 1.556 mm at body height 1.78 m), not by the brief's text numbers.
// Where the sheet and the brief disagree, the sheet wins — the two big
// deviations are logged in LIKENESS-SPEC §3: the drawn figure is 4.93
// heads tall (brief said 6.5) and its lantern is far larger than the
// LOOK-LOCK card (0.21 wide, 0.50 grip-to-base).
const KEEPER_SPEC = {
  height: 1.78,            // body height, world scale (GDD / LOOK-LOCK)
  heads: 4.93,             // MEASURED from the sheet: chin y332 -> skull
                           // crown y~100 = 232 px of the 1,144 px body.
                           // The brief's 6.5 was never drawn; the sheet's
                           // stocky big-headed man is the likeness target.
  headH: 0.361,            // = height / heads (measured)
  headRx: 0.126, headRz: 0.115, // eye-row width 162 px -> 0.252 m across;
                           // depth from the sheet's side figure (~0.23 m)
  shoulderX: 0.225, shoulderY: 1.40, // sheet: shoulder silhouette
                           // 0.63-0.65 m incl sleeve tops at y~345-430 px
  hipX: 0.115, hipY: 0.92,
  armLen: 0.53,            // sheet: shoulder -> wrist 338 px = 0.526 m;
                           // his fist rides at 0.79 m, mid-thigh
  legLen: 0.92,            // hip -> sole
  coat: PALETTE.oilcloth, lining: PALETTE.rustLining,
  skin: PALETTE.skin, hat: PALETTE.hatBrown,
  brass: PALETTE.brass, lamp: PALETTE.lampWarm,
  coilW: 0.22, coilH: 0.29, coilCY: 1.30, // LOOK-LOCK rope coil, verbatim
                           // (the sheet draws it bigger; brief §2 flags
                           // that as undecided design emphasis — not taken)
  lantern: { w: 0.21, h: 0.50 },          // MEASURED from the sheet
                           // (LIKeness-SPEC §3.2): body 0.366 + bail arch
                           // to the grip = 0.50 grip-to-base, 0.21 wide.
                           // Deviates from LOOK-LOCK 0.12 x 0.27 — the
                           // sheet's lamp is a head-tall mass block, and
                           // the sheet is this round's source of truth.
};

const TOTAL_H = KEEPER_SPEC.height;
const HEAD_H = KEEPER_SPEC.headH;
const HEAD_RX = KEEPER_SPEC.headRx;
// Ellipsoid radius for the skull: slightly more than HEAD_H/2, because
// the sculpt's jaw-underside lift shortens the measured crown-to-chin.
// Likeness pass: HEAD_H is now the measured 0.361; RY 0.188 with the
// underside lift at 0.024 (in sculptHeadGeometry) builds a head that
// measures ≈ 0.361 m (verify-design.mjs) — the sheet's 4.93-head
// proportion as built, not just as specced.
const HEAD_RY = 0.188;
const HEAD_RZ = KEEPER_SPEC.headRz;
const CROWN_Y = TOTAL_H;
const HEAD_CY = CROWN_Y - HEAD_RY;   // head centre height (1.592)
const HEAD_PIVOT_Y = 1.47;           // neck joint
const SHOULDER_Y = KEEPER_SPEC.shoulderY;
const SHOULDER_X = KEEPER_SPEC.shoulderX;
const HIP_Y = KEEPER_SPEC.hipY;
const HIP_X = KEEPER_SPEC.hipX;

// Hair: dark brown from the hat-brown family, greyed at the temples.
const HAIR_HEX = (() => new THREE.Color(PALETTE.hatBrown).multiplyScalar(0.52).getHex())();
const HAIR_GREY = (() => new THREE.Color(PALETTE.rock).lerp(new THREE.Color(PALETTE.sand), 0.25).getHex())();
// Iris: grey-green derived from the palette (oilcloth pulled toward skin).
const IRIS_HEX = (() => new THREE.Color(PALETTE.oilcloth).lerp(new THREE.Color(PALETTE.skin), 0.38).getHex())();
// Wind-burn: skin pulled toward the rust lining (brief §3: frozen, not rouge).
// Round 2 calibration: 0.42 -> 0.34 toward rust with a hat-brown admixture —
// at 0.42 the field rendered pink (rouge); frozen skin reads browner.
const WINDBURN_HEX = (() => new THREE.Color(PALETTE.skin).lerp(new THREE.Color(PALETTE.rustLining), 0.34).lerp(new THREE.Color(PALETTE.hatBrown), 0.12).getHex())();

// Grip pocket in hand-local space: the point a held handle's axis passes
// through. createKeeper places the axe shaft and the lantern bail apex
// exactly on it, and buildHand centres the sculpted fist on it, so the
// fist physically closes on the tool (proven construction, kept).
const GRIP_CY = -0.115, GRIP_CZ = 0.034;
// The axe's tilt in arm space (head forward, butt kicked out). Shared:
// buildHand basis-rotates the axe fist onto this exact haft direction.
const AXE_TILT = [0.28, 0, -0.06];

// sweepPath/resampleProfile take {t, r} key objects; this wraps the
// [t, r] pairs used throughout the keeper section.
const prof = (pairs) => pairs.map(([t, r]) => ({ t, r }));

// sweepPath's index winding faces INWARD (measured on a limb sweep:
// 0/240 normals outward, vs 248/248 on a lathe of the same factory).
// The shipped species never showed it — dark hides read as shadow, and
// the far inner wall fills the silhouette — but a hero character in
// daylight renders his sleeves as their own insides. Flip the winding
// on the keeper's own sweeps only; the species keep their shipped look.
function fixSweep(geo) {
  const idx = geo.index.array;
  for (let i = 0; i < idx.length; i += 3) {
    const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t;
  }
  geo.index.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

function ellipsoid(rx, ry, rz, w = 24, h = 16) {
  const g = new THREE.SphereGeometry(1, w, h);
  g.scale(rx, ry, rz);
  return g;
}

// Ellipsoid front-surface z at head-local (x, y). Used to seat the face pieces.
function headSurfaceZ(x, y) {
  const q = 1 - (x / HEAD_RX) ** 2 - (y / HEAD_RY) ** 2;
  return q <= 0 ? 0 : HEAD_RZ * Math.sqrt(q);
}

function smooth01(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / ((b - a) || 1)));
  return t * t * (3 - 2 * t);
}

function gauss2(dx, dy, s) {
  const q = (dx * dx + dy * dy) / (s * s);
  return Math.exp(-q);
}

// ---------------------------------------------------------------- face texture
// The face is PAINTED, procedurally, in equirectangular UV space (the
// game's proven pipeline: sculptHeadGeometry assigns skull UVs from the
// same projection, so every painted feature lands on its sculpted seat by
// construction). This build art-directs the map from the design brief's
// feature list (§3) instead of the old contemporary portrait:
//   * wind-burn washes across cheekbones + nose (frozen red, rust-derived)
//   * grey-green irises; his LEFT eye (+X) a fraction narrower, both
//     hooded — a heavy lid shadow band + fold line above each almond
//   * crow's feet at the outer corners; two faint forehead weather lines
//   * heavy, low, fairly straight brows; the LEFT brow is drawn in two
//     segments with a pale scar stroke crossing the gap (his left only)
//   * grey-flecked three-day stubble, heaviest at chin centre + temples
//   * thin lips, mouth line downturned at the corners (a mouth used to
//     being pressed shut, not an unhappy one)
// Zero external assets: drawn at build time, palette colours only.
const FACE_TEX_W = 2048, FACE_TEX_H = 1024;

// Head-local (x, y) on the face -> canvas pixel, via the equirectangular
// projection of the ellipsoid direction (headSurfaceZ gives the surface).
// Canvas y is flipped against texture v (CanvasTexture flipY).
function faceUV(x, y) {
  const z = headSurfaceZ(x, y);
  let dx = x / HEAD_RX, dy = y / HEAD_RY, dz = z / HEAD_RZ;
  const l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l;
  const u = 0.5 + Math.atan2(dx, dz) / (Math.PI * 2);
  const v = 0.5 - Math.asin(Math.max(-1, Math.min(1, dy))) / Math.PI;
  return [u * FACE_TEX_W, (1 - v) * FACE_TEX_H];
}

function buildFaceTexture() {
  const cv = document.createElement('canvas');
  cv.width = FACE_TEX_W; cv.height = FACE_TEX_H;
  const ctx = cv.getContext('2d');
  const css = (hex) => new THREE.Color(hex).getStyle();
  ctx.fillStyle = css(PALETTE.skin);
  ctx.fillRect(0, 0, FACE_TEX_W, FACE_TEX_H);
  // px-per-metre at face centre, sampled from the projection itself.
  const [ax0] = faceUV(0, 0); const [ax1] = faceUV(0.02, 0);
  const [, ay0] = faceUV(0, 0); const [, ay1] = faceUV(0, 0.02);
  const MX = Math.abs(ax1 - ax0) / 0.02, MY = Math.abs(ay1 - ay0) / 0.02;
  const ink = new THREE.Color(0x1e2a30);
  const rgba = (c, a) => `rgba(${(c.r * 255) | 0},${(c.g * 255) | 0},${(c.b * 255) | 0},${a})`;
  // Soft wash: blurred ellipse (rx, ry in metres of head-local space).
  const wash = (x, y, rx, ry, hex, alpha, blurPx) => {
    const [cx, cy] = faceUV(x, y);
    ctx.save();
    ctx.filter = `blur(${blurPx}px)`;
    ctx.fillStyle = rgba(new THREE.Color(hex), alpha);
    ctx.beginPath(); ctx.ellipse(cx, cy, rx * MX, ry * MY, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  };
  const ell = (x, y, rx, ry, style) => {
    const [cx, cy] = faceUV(x, y);
    ctx.fillStyle = style;
    ctx.beginPath(); ctx.ellipse(cx, cy, rx * MX, ry * MY, 0, 0, Math.PI * 2); ctx.fill();
  };
  const stroke = (x0, y0, x1, y1, style, wMeters, blurPx = 0) => {
    const [ax, ay] = faceUV(x0, y0); const [bx, by] = faceUV(x1, y1);
    ctx.save();
    if (blurPx) ctx.filter = `blur(${blurPx}px)`;
    ctx.strokeStyle = style; ctx.lineWidth = Math.max(1.2, wMeters * MX); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
    ctx.restore();
  };
  // LIKENESS PASS: the whole feature map is re-based on the measured
  // sheet addresses (LIKENESS-SPEC §2) — eyes (±0.053, -0.030), brows
  // at +0.004, cheekbones (±0.082, -0.062), mouth at -0.128, chin at
  // -0.180. Round 2's map belonged to the smaller round head.
  const EYE_X = 0.053, EYE_Y = -0.030;
  // -- complexion zoning --
  wash(0.062, -0.055, 0.038, 0.030, 0xcf8f66, 0.22, 26);   // cheek warmth R (his left)
  wash(-0.062, -0.055, 0.038, 0.030, 0xcf8f66, 0.22, 26);  // cheek warmth L
  wash(EYE_X, -0.026, 0.034, 0.020, 0x1e2a30, 0.10, 20);   // socket shade
  wash(-EYE_X, -0.026, 0.034, 0.020, 0x1e2a30, 0.10, 20);
  wash(0.068, -0.100, 0.032, 0.020, 0x1e2a30, 0.17, 22);   // sub-cheek hollow (years, not fat) — painted at delivery strength: the toon bands erase the sculpt's hollow, so the paint carries it
  wash(-0.068, -0.100, 0.032, 0.020, 0x1e2a30, 0.17, 22);
  wash(0, -0.150, 0.070, 0.026, 0x1e2a30, 0.10, 30);       // jaw shadow
  // -- wind-burn: WEATHERED TEXTURE, not rouge (round 2). Round 1 laid
  //    two round blurred discs on the cheeks and they read as blush.
  //    Real wind-burn is a field: elongated streaks dragged along the
  //    cheekbone's diagonal (the wind's direction), a speckle of
  //    chapped points inside the field, and short broken-capillary
  //    strokes — irregular edges everywhere, no circles. It sits on
  //    the cheekbones and across the nose (brief §3: 冻的，不是腮红). --
  {
    const rng = mulberry(19);
    const burn = new THREE.Color(WINDBURN_HEX);
    const burnDeep = new THREE.Color(shade(WINDBURN_HEX, PALETTE.rustLining, 0.30));
    for (const sx of [-1, 1]) {
      // streak field: overlapping elongated washes along the bone.
      // Likeness pass: the field is re-centred on the measured
      // cheekbone (±0.082, -0.062) and dragged along its diagonal;
      // alphas stay at the round-2 calibration (at first strength it
      // pooled under the eyes and read as bruising).
      for (let i = 0; i < 7; i++) {
        const t = i / 6;
        wash(sx * (0.038 + t * 0.058), -0.048 - t * 0.026 + (rng() - 0.5) * 0.005,
          0.020 + rng() * 0.010, 0.0065 + rng() * 0.003,
          rng() < 0.4 ? burnDeep : WINDBURN_HEX, 0.10 + rng() * 0.09, 7);
      }
      // chapped speckle inside the field
      for (let i = 0; i < 260; i++) {
        const x = sx * (0.034 + rng() * 0.062), y = -0.042 - rng() * 0.042;
        const [px, py] = faceUV(x, y);
        ctx.fillStyle = rgba(rng() < 0.5 ? burn : burnDeep, 0.07 + rng() * 0.10);
        ctx.fillRect(px, py, 1.4 + rng() * 1.6, 1.2 + rng() * 1.2);
      }
      // broken capillaries: short thin strokes, mostly horizontal drag
      for (let i = 0; i < 9; i++) {
        const x = sx * (0.042 + rng() * 0.046), y = -0.046 - rng() * 0.032;
        stroke(x, y, x + sx * (0.005 + rng() * 0.006), y + (rng() - 0.5) * 0.002,
          rgba(burnDeep, 0.10 + rng() * 0.08), 0.0008, 0);
      }
    }
    // across the nose: a dragged band + speckle on the tip (the nose
    // runs -0.028 bridge -> -0.095 tip on the measured face)
    for (let i = 0; i < 5; i++) {
      wash((rng() - 0.5) * 0.010, -0.052 - i * 0.009, 0.016, 0.0055,
        WINDBURN_HEX, 0.15 + rng() * 0.10, 6);
    }
    for (let i = 0; i < 90; i++) {
      const [px, py] = faceUV((rng() - 0.5) * 0.026, -0.078 - rng() * 0.024);
      ctx.fillStyle = rgba(burnDeep, 0.10 + rng() * 0.14);
      ctx.fillRect(px, py, 1.4, 1.2);
    }
  }
  // -- forehead weather lines (faint, two) --
  stroke(-0.048, 0.050, 0.048, 0.050, rgba(ink, 0.10), 0.0016, 3);
  stroke(-0.042, 0.066, 0.042, 0.066, rgba(ink, 0.08), 0.0014, 3);
  // -- glabella furrows: the two deep vertical lines between the
  //    brows. The sculpt carves them (see sculptHeadGeometry); the
  //    paint darkens the grooves so they survive the toon bands. On
  //    the sheet they run from above the brow line down between the
  //    eyes — the face's signature scowl of concentration, not anger.
  for (const sx of [-1, 1]) {
    stroke(sx * 0.0075, 0.018, sx * 0.0068, -0.008, rgba(ink, 0.34), 0.0018, 1);
    stroke(sx * 0.0135, 0.014, sx * 0.0128, -0.002, rgba(ink, 0.16), 0.0013, 1);
  }
  // -- stubble: three-day, grey-flecked; heaviest at chin centre, grey
  //    heaviest toward the temples (brief §3) --
  {
    const rng = mulberry(7);
    const dark = new THREE.Color(shade(PALETTE.skin, PALETTE.hatBrown, 0.72));
    const grey = new THREE.Color(shade(PALETTE.skin, PALETTE.rock, 0.50));
    for (let i = 0; i < 4200; i++) {
      const a = rng() * Math.PI * 2, rr = Math.sqrt(rng());
      const x = Math.cos(a) * rr * 0.076, y = -0.148 + Math.sin(a) * rr * 0.048;
      if (Math.abs(x) < 0.043 && y > -0.142 && y < -0.114) continue; // lips clear (measured mouth: y -0.128, half-width 0.040)
      const chinW = Math.exp(-((x / 0.026) ** 2)) * 0.5;              // chin centre heavier
      const templeW = smooth01(0.070, 0.110, Math.abs(x));            // grey toward temples
      if (rng() > 0.45 + chinW) continue;
      const [px, py] = faceUV(x, y);
      // Grey heaviest at the chin centre and toward the temples — on
      // the sheet the chin beard reads almost white-grey (brief §3:
      // 花白以两鬓和下巴中央为重).
      const chinGrey = Math.exp(-((x / 0.024) ** 2)) * smooth01(0.118, 0.155, -y) * 0.55;
      const c = rng() < templeW * 0.8 + chinGrey + 0.18 ? grey : dark;
      ctx.fillStyle = rgba(c, 1);
      ctx.globalAlpha = 0.13 + rng() * 0.15;
      ctx.fillRect(px, py, 1.8, 1.8);
    }
    ctx.globalAlpha = 1;
  }
  // -- nose shading: side walls, nostrils, sub-nose shadow (the bridge
  //    bump and the left-deviated tip are geometry, in the sculpt field).
  //    Likeness pass: re-seated on the measured nose (bridge -0.028 ->
  //    tip -0.095, nostril line -0.084, wing span 0.062). --
  ctx.lineCap = 'round';
  for (const sx of [-1, 1]) {
    const [nx0, ny0] = faceUV(sx * 0.0155, -0.026);
    const [nx1, ny1] = faceUV(sx * 0.0130, -0.078);
    ctx.save(); ctx.filter = 'blur(4px)';
    ctx.strokeStyle = rgba(ink, 0.17); ctx.lineWidth = 0.0052 * MX;
    ctx.beginPath(); ctx.moveTo(nx0, ny0); ctx.lineTo(nx1, ny1); ctx.stroke();
    ctx.restore();
    ell(sx * 0.0092 - 0.0022, -0.0865, 0.0038, 0.0022, 'rgba(42,28,18,0.45)'); // nostrils follow the tip left
  }
  wash(-0.0022, -0.0895, 0.014, 0.0036, 0x1e2a30, 0.16, 5);
  // Nasolabial folds: the age lines from nose wing to mouth corner —
  // two soft segments a side, at the measured fold line and painted
  // stronger than round 2 (0.22 -> 0.30): the sculpt now carves the
  // groove too, and paint + geometry together carry the fold.
  for (const sx of [-1, 1]) {
    stroke(sx * 0.0200, -0.082, sx * 0.0275, -0.103, rgba(ink, 0.30), 0.0016, 2);
    stroke(sx * 0.0275, -0.103, sx * 0.0305, -0.117, rgba(ink, 0.24), 0.0015, 2);
  }
  // -- eyes: narrow, hooded, deep-set (round 2 redesign from the face
  //    sheet — this is the language fix, not a touch-up). Round 1's eye
  //    read as a big round cartoon eye: near-white sclera #efe9df, a
  //    large iris and a bright highlight on a wide-open almond. The
  //    design's eye is a slit under a heavy brow: the almond is narrower
  //    and flatter, the sclera sits in socket shadow (skin pulled toward
  //    hat-brown, never white), the iris is smaller and CUT by the
  //    hooded upper lid (a skin band painted over its top third), and
  //    the highlight is a whisper. sx = +1 is HIS LEFT eye: a fraction
  //    narrower (the wind-squint eye, brief §3). --
  const drawEye = (sx) => {
    const narrow = sx > 0 ? 0.88 : 1.0;
    const [cx, cy] = faceUV(sx * EYE_X, EYE_Y);
    // Likeness pass: the sheet's eye is WIDE but short (0.046 x 0.019
    // measured) — a long hooded slit, not round 2's small almond
    // (0.0275 wide belonged to the young port's proportions).
    const w = 0.046 * MX, h = 0.020 * MY * narrow;
    // Socket shade: the whole eye sits IN the sculpted socket — a soft
    // dark pocket around the almond, plus the brow ridge's cast band.
    wash(sx * EYE_X, EYE_Y + 0.002, 0.027, 0.016, 0x1e2a30, 0.15, 9);
    wash(sx * EYE_X, EYE_Y + 0.0145, 0.026, 0.0085, 0x1e2a30, 0.17, 8);
    ctx.beginPath();
    ctx.moveTo(cx - w / 2, cy);
    ctx.quadraticCurveTo(cx, cy - h * 1.05, cx + w / 2, cy);
    ctx.quadraticCurveTo(cx, cy + h * 0.66, cx - w / 2, cy);
    ctx.closePath();
    // Sclera in shadow: warm grey derived from the palette skin — an
    // eye-white that has never been white in this light.
    ctx.fillStyle = css(shade(PALETTE.skin, PALETTE.hatBrown, 0.34)); ctx.fill();
    ctx.save(); ctx.clip();
    // Corner shadows: the almond darkens toward both canthi.
    for (const csx of [-1, 1]) {
      const cg = ctx.createRadialGradient(cx + csx * w * 0.46, cy, 0, cx + csx * w * 0.46, cy, w * 0.30);
      cg.addColorStop(0, 'rgba(30,20,14,0.42)'); cg.addColorStop(1, 'rgba(30,20,14,0)');
      ctx.fillStyle = cg; ctx.fillRect(cx - w / 2, cy - h * 1.2, w, h * 2.4);
    }
    const ir = 0.0095 * MX; // sheet iris Ø ~0.023 drawn; 0.019 built — the drawing exaggerates, the lid cut keeps it grave
    const icy = cy + h * 0.05; // iris sits low; the lid takes its top
    const ig = ctx.createRadialGradient(cx, icy, ir * 0.15, cx, icy, ir);
    ig.addColorStop(0, css(shade(IRIS_HEX, PALETTE.skin, 0.22)));
    ig.addColorStop(0.55, css(shade(IRIS_HEX, PALETTE.sand, 0.14)));
    ig.addColorStop(1, css(shade(IRIS_HEX, PALETTE.hatBrown, 0.62)));
    ctx.fillStyle = ig;
    ctx.beginPath(); ctx.arc(cx, icy, ir, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(10,8,6,0.85)'; ctx.lineWidth = Math.max(1.5, 0.0009 * MX);
    ctx.beginPath(); ctx.arc(cx, icy, ir - ctx.lineWidth / 2, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#060505';
    ctx.beginPath(); ctx.arc(cx, icy, 0.0024 * MX, 0, Math.PI * 2); ctx.fill();
    // The hooded lid: a skin band laid over the top of the almond,
    // its lower edge soft — the lid HANGS over the eye (brief §3
    // 上眼睑微垂). This, not the almond outline, sets the eye's shape.
    // It covers the iris's top ~third (first round-2 pass covered
    // nearly all of it and the eyes read shut; the sheet's calm gaze
    // keeps the iris visible under the lid).
    ctx.filter = 'blur(2.5px)';
    ctx.fillStyle = css(shade(PALETTE.skin, PALETTE.hatBrown, 0.10));
    ctx.fillRect(cx - w / 2 - 2, cy - h * 1.25, w + 4, h * 0.92);
    ctx.filter = 'none';
    // One dim catchlight, low alpha: a calm level gaze does not sparkle.
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath(); ctx.arc(cx - ir * 0.30, icy - ir * 0.28, 0.0010 * MX, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    // Lash line along the lid's lower edge (below the almond's top arc),
    // lower lid line, lid fold line higher up.
    ctx.beginPath();
    ctx.moveTo(cx - w / 2, cy - h * 0.10);
    ctx.quadraticCurveTo(cx, cy - h * 0.48, cx + w / 2, cy - h * 0.10);
    ctx.strokeStyle = '#191008'; ctx.lineWidth = Math.max(2, 0.0017 * MX); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - w * 0.46, cy + h * 0.08);
    ctx.quadraticCurveTo(cx, cy + h * 0.66, cx + w * 0.46, cy + h * 0.08);
    ctx.strokeStyle = 'rgba(90,55,35,0.40)'; ctx.lineWidth = Math.max(1.2, 0.0008 * MX); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - w * 0.40, cy - h * 1.42);
    ctx.quadraticCurveTo(cx, cy - h * 2.0, cx + w * 0.40, cy - h * 1.42);
    ctx.strokeStyle = 'rgba(90,55,35,0.30)'; ctx.lineWidth = Math.max(1.2, 0.0010 * MX); ctx.stroke();
    // Crow's feet: four short strokes fanning from the outer corner,
    // deeper than round 1 (0.20 -> 0.26) — twenty years of squinting
    // at bright water is written here (brief §3).
    const ox = sx * (EYE_X + 0.0265), oy = EYE_Y + 0.001;
    for (let f = 0; f < 4; f++) {
      const dy = (f - 1.5) * 0.0028;
      stroke(ox, oy + dy * 0.4, ox + sx * 0.0080, oy + dy + (f >= 2 ? 0.0016 : 0), rgba(ink, 0.26), 0.0011, 1);
    }
  };
  drawEye(1); drawEye(-1);
  // -- brows: heavy, low, fairly straight. HIS LEFT brow (+X) is split
  //    by the old scar (brief §3, the identity mark): two segments and a
  //    pale stroke crossing the gap. The right brow is whole. --
  const browPath = (sx, t0, t1) => {
    // Likeness pass: the sheet's brows are LONG and HEAVY — measured
    // len 0.088, thick 0.015, centred at y +0.004, spanning nearly the
    // whole eye-to-temple width. Round 2's (len 0.034, thick 0.0095 at
    // y 0.0298) were half-size and a full eye-height too high.
    const bx = sx * EYE_X, by = 0.004, len = 0.088, thick = 0.015;
    const pts = [];
    const N = 8;
    for (let i = 0; i <= N; i++) {
      const t = t0 + (t1 - t0) * (i / N);
      pts.push([
        bx + sx * (t - 0.5) * len,
        by + Math.sin(t * Math.PI) * 0.0016 - t * 0.0010, // flatter arch than a young brow
        thick * (0.45 + 0.55 * Math.sin(Math.min(1, t * 1.1) * Math.PI * 0.72)) * (1 - 0.30 * t),
      ]);
    }
    ctx.beginPath();
    pts.forEach(([x, y, th], i) => { const [px, py] = faceUV(x, y + th / 2); i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); });
    for (let i = pts.length - 1; i >= 0; i--) { const [px, py] = faceUV(pts[i][0], pts[i][1] - pts[i][2] / 2); ctx.lineTo(px, py); }
    ctx.closePath();
    ctx.fillStyle = '#241a10'; ctx.fill();
  };
  browPath(-1, 0, 1);            // his right brow: whole
  browPath(1, 0, 0.42);          // his left brow: inner segment
  browPath(1, 0.58, 1);          // his left brow: outer segment
  // The scar itself: a pale stroke slanting across the gap, running a
  // little above and below the brow line, as scars do.
  stroke(EYE_X - 0.0015, 0.0135, EYE_X + 0.0028, -0.0035, rgba(new THREE.Color(shade(PALETTE.skin, PALETTE.lampWarm, 0.35)), 0.95), 0.0034, 1);
  // -- lips: thin, the mouth line downturned at the corners (brief §3).
  //    Likeness pass: the mouth is at the measured address (y -0.128)
  //    and the measured WIDTH (0.080 — round 2's 0.032-wide mouth was
  //    the young port's; the sheet's mouth is wide and pressed). --
  ell(0, -0.1245, 0.0400, 0.0030, css(shade(PALETTE.skin, PALETTE.rustLining, 0.52)));
  ell(0, -0.1325, 0.0340, 0.0038, css(shade(PALETTE.skin, PALETTE.rustLining, 0.44)));
  {
    const [lx0, ly0] = faceUV(-0.0400, -0.1285);
    const [lx1, ly1] = faceUV(0.0400, -0.1285);
    const [lxc, lyc] = faceUV(0, -0.1262);
    ctx.strokeStyle = css(shade(PALETTE.skin, PALETTE.rustLining, 0.62));
    ctx.lineWidth = Math.max(1.5, 0.0015 * MX);
    ctx.beginPath(); ctx.moveTo(lx0, ly0); ctx.quadraticCurveTo(lxc, lyc, lx1, ly1); ctx.stroke();
  }
  wash(0, -0.1335, 0.009, 0.0016, 0xffffff, 0.08, 3);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

// STYLE PASS — weathered coat map: the shared oilcloth weave redrawn
// with a blotch layer (dark grime blooms, pale worn patches, faint
// vertical rain streaks) so no large clean flat fill survives on the
// coat at read distance. Keeper-only: the world's oilcloth texture is
// untouched; this clone lives on the keeper's coat material alone.
// Deterministic (seeded) so every build weathers identically.
function weatheredCoatMap(srcTex) {
  const S = 512;
  const cv = document.createElement('canvas');
  cv.width = S; cv.height = S;
  const ctx = cv.getContext('2d');
  if (srcTex && srcTex.image) ctx.drawImage(srcTex.image, 0, 0, S, S);
  let seed = 90210;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  // dark grime blooms
  for (let i = 0; i < 210; i++) {
    const x = rnd() * S, y = rnd() * S, r = 12 + rnd() * 52;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(16,20,16,${0.05 + rnd() * 0.09})`);
    g.addColorStop(1, 'rgba(16,20,16,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // pale worn patches (sun/salt bleaching)
  for (let i = 0; i < 130; i++) {
    const x = rnd() * S, y = rnd() * S, r = 8 + rnd() * 34;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(196,186,158,${0.04 + rnd() * 0.07})`);
    g.addColorStop(1, 'rgba(196,186,158,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // rain streaks: faint vertical runs
  ctx.globalAlpha = 0.05;
  for (let i = 0; i < 90; i++) {
    const x = rnd() * S, y = rnd() * S, len = 20 + rnd() * 70;
    ctx.strokeStyle = rnd() > 0.5 ? '#0c100c' : '#b9ac8e';
    ctx.lineWidth = 1 + rnd() * 2;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (rnd() - 0.5) * 3, y + len); ctx.stroke();
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// ---------------------------------------------------------------- keeper materials
// Built from the game's own makeMats family so the keeper is the same
// material world as the trees, rocks and species — toon + vertex colour +
// rim, oilcloth weave on the coat — plus two honest standards: the wet
// sheen on the coat's shoulders (roughness 0.32, the one gloss accent the
// design allows: shoulders that have taken twenty years of sea spray) and
// the polished bail where his thumb has brightened the brass.
// OUTLINE PASS （描边）: the construction standard's clarity rule #1 —
// an outline layer, one discipline across the whole figure. Inverted-
// hull shells (BackSide, dark umber) sharing each hero mesh's geometry,
// displaced along normals in the vertex shader with DISTANCE-SCALED
// weight: w = 3.8 mm x clamp(dist / 5.6, 0.35, 2.4) — ~1.3 mm at face
// distance (the face is never fattened), ~3.8 mm at full-figure read
// distance, up to ~9 mm at far gameplay range so the figure separates
// from trees and ground day and night. The lamp's light pool is a
// separate system; both coexist — this layer is geometry, not light.
// Excluded by material: the glass globe (km.warm), stitch/crack dash
// materials, and the brim's cloned DoubleSide sheets (no volume).
function makeOutlineMaterial() {
  const m = new THREE.MeshBasicMaterial({ color: 0x2a1e14, side: THREE.BackSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uOutW = { value: 0.0038 };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uOutW;')
      .replace('#include <begin_vertex>', [
        '#include <begin_vertex>',
        'vec4 oMv = modelViewMatrix * vec4(transformed, 1.0);',
        'float oScale = clamp(-oMv.z / 5.6, 0.35, 2.4);',
        'transformed += normal * uOutW * oScale;',
      ].join('\n'));
  };
  m.customProgramCacheKey = () => 'keeper-outline';
  return m;
}

function addKeeperOutline(root, km) {
  const wanted = new Set([km.coat, km.toon, km.wet, km.head, km.rope, km.leather, km.brass, km.polishedBrass, km.soot]);
  const mat = makeOutlineMaterial();
  const meshes = [];
  root.traverse((o) => { if (o.isMesh && wanted.has(o.material)) meshes.push(o); });
  for (const mesh of meshes) {
    const hull = new THREE.Mesh(mesh.geometry, mat);
    hull.position.copy(mesh.position);
    hull.rotation.copy(mesh.rotation);
    hull.scale.copy(mesh.scale);
    hull.userData.isOutline = true;
    mesh.parent.add(hull);
  }
}

function makeKeeperMats(textures) {
  const mats = makeMats(textures);
  if (mats.coat && textures && textures.oilcloth) {
    mats.coat.map = weatheredCoatMap(textures.oilcloth);
    mats.coat.needsUpdate = true;
  }
  const head = new THREE.MeshToonMaterial({ map: buildFaceTexture(), gradientMap: GRADIENT });
  head.defines = { USE_UV: '' };
  head.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vFlashEmissive;')
      .replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += diffuseColor.rgb * vFlashEmissive;');
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float flashMix;\nvarying float vFlashEmissive;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvFlashEmissive = flashMix;');
  };
  head.customProgramCacheKey = () => 'keeper-head';
  const wet = new THREE.MeshStandardMaterial({
    color: new THREE.Color(PALETTE.oilcloth).multiplyScalar(0.82),
    roughness: 0.42, metalness: 0.05,
  });
  withRim(wet, 0.35, 0.55);
  const soot = new THREE.MeshStandardMaterial({ color: 0x17130f, roughness: 0.85, metalness: 0.1 });
  const polishedBrass = new THREE.MeshStandardMaterial({
    color: new THREE.Color(PALETTE.brass).lerp(new THREE.Color(PALETTE.lampWarm), 0.3),
    roughness: 0.22, metalness: 0.85,
  });
  withRim(polishedBrass, 0.35, 0.5);
  return {
    ...mats, head, wet, soot, polishedBrass,
    flash: [mats.coat, mats.toon, mats.rope, mats.brass, head, wet, soot, polishedBrass],
  };
}

// ---------------------------------------------------------------- head sculpt
// The skull is a DISPLACEMENT FIELD over the base ellipsoid: signed
// gaussian features at anatomical addresses. A feature moves because its
// address or amplitude changes here — never by nudging one mesh against
// another. Addresses are the design's feature map (brief §3): heavy brow
// ridge, the old break's bump on the bridge, tip pushed on and a shade
// LEFT, hollowed sockets under the ridge, cheekbones with a gaunt hollow
// beneath, firm square jaw, chin that takes weather.
function sculptHeadGeometry() {
  const geo = new THREE.SphereGeometry(1, 64, 44);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  const F = (cx, cy, s, amp) => [cx, cy, s, amp];
  // LIKENESS PASS: every address below is re-derived from the sheet's
  // measured feature map (LIKENESS-SPEC §2) in the new head's local
  // frame — the round-2 field was composed for a smaller, rounder head
  // and its features sat ~30 mm too high and too close together. Age is
  // attacked GEOMETRY-FIRST this round: the brow ridge, sockets,
  // sub-cheek hollows, nasolabial grooves and the two glabella furrows
  // are sculpted, so the toon bands themselves draw the age lines
  // instead of the paint having to fake them on a smooth ball.
  const feats = [
    // brow ridge: one heavy band across both brows, sitting just above
    // the eyes (sheet: brow y +0.004, eyes -0.030) — the ridge is what
    // the lids hood under. Amp up 0.0125 -> 0.0160: it must shade the
    // sockets through the toon gradient, not merely exist.
    F(0, 0.004, 0.058, 0.0160),
    // glabella furrows: the two deep VERTICAL lines between the brows
    // — on the sheet they are the strongest single age mark on the
    // face. Two narrow grooves flanking the centreline.
    F(0.0075, 0.006, 0.006, -0.0045), F(-0.0075, 0.006, 0.006, -0.0045),
    // bridge: the nose's long slope from between the brows
    F(0, -0.028, 0.016, 0.0090),
    // the OLD BREAK: a distinct bump across the bridge, slightly high —
    // the one asymmetry you can find with a fingertip (brief §3)
    F(-0.001, -0.020, 0.010, 0.0065),
    // nose tip: pushed on, centre nudged LEFT (his left, +X), at the
    // measured address (sheet: tip y -0.095, nostril line -0.084).
    F(0.0025, -0.095, 0.016, 0.0095),
    // eye sockets: pressed in under the ridge at the measured eye
    // address (±0.053, -0.030). Deepened -0.0135 -> -0.0170 — deep-set
    // is a geometry fact before it is a paint fact.
    F(0.053, -0.030, 0.017, -0.0170), F(-0.053, -0.030, 0.017, -0.0170),
    // cheekbones: high and wide (the wind-burn sits on these)
    F(0.082, -0.062, 0.020, 0.0095), F(-0.082, -0.062, 0.020, 0.0095),
    // the hollow beneath them: lean years, not illness. Deepened
    // -0.0075 -> -0.0105 and moved to the measured address.
    F(0.068, -0.100, 0.018, -0.0105), F(-0.068, -0.100, 0.018, -0.0105),
    // nasolabial grooves: SCULPTED this round (round 2 only painted
    // them, and the toon bands washed the paint flat). Two beads of
    // groove per side along the fold line nose-wing -> mouth corner.
    F(0.026, -0.098, 0.008, -0.0042), F(-0.026, -0.098, 0.008, -0.0042),
    F(0.032, -0.112, 0.008, -0.0036), F(-0.032, -0.112, 0.008, -0.0036),
    // jaw angles: a square working jaw under the stubble, at the
    // measured jaw address — kept wide (taper below is gentler now)
    F(0.072, -0.150, 0.017, 0.0060), F(-0.072, -0.150, 0.017, 0.0060),
    // temples: pressed — the skull narrows above the cheekbones
    F(0.098, -0.020, 0.019, -0.0070), F(-0.098, -0.020, 0.019, -0.0070),
    // chin: firm, takes weather; a shallow central cleft (the sheet's
    // chin has a centre shadow, not a smooth dome)
    F(0, -0.170, 0.017, 0.0070),
    F(0, -0.180, 0.007, -0.0030),
    // forehead: broad and calm
    F(0, 0.075, 0.048, 0.0050),
  ];
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const x = v.x * HEAD_RX, y = v.y * HEAD_RY, z = v.z * HEAD_RZ;
    let nz = z;
    if (z > 0) {
      for (const [cx, cy, s, amp] of feats) nz += amp * gauss2(x - cx, y - cy, s);
    }
    let nx = x, ny = y;
    // Long rectangular face: the jaw tapers only a little — the sheet's
    // jaw is nearly as wide as its cheekbones (taper 0.085 -> 0.060);
    // the back of the skull rounds away harder (0.16). The underside
    // lift fades at the front so the chin keeps its depth (the measured
    // crown-to-chin is the proportion that matters). Lift 0.021 ->
    // 0.024, in step with RY 0.188, so the built head measures the
    // specced 0.361 m.
    if (y < 0) {
      const k = -y / HEAD_RY;
      nx = x * (1 - 0.060 * k * k);
      ny = y + 0.024 * k * k * (1 - 0.85 * gauss2(x, z - 0.055, 0.036));
    }
    if (z < 0) nz = z * (1 - 0.16 * Math.min(1, Math.abs(x) / HEAD_RX));
    pos.setXYZ(i, nx, ny, nz);
  }
  geo.computeVertexNormals();
  // Equirectangular UVs from the same projection buildFaceTexture paints
  // in: the painted brow lands on the sculpted ridge BY CONSTRUCTION.
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const dx = v.x / HEAD_RX, dy = v.y / HEAD_RY, dz = v.z / HEAD_RZ;
    const l = Math.hypot(dx, dy, dz) || 1;
    uv[i * 2] = 0.5 + Math.atan2(dx / l, dz / l) / (Math.PI * 2);
    uv[i * 2 + 1] = 0.5 - Math.asin(Math.max(-1, Math.min(1, dy / l))) / Math.PI;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

// Nose / lips / ears as ellipsoid volumes seated on the sculpted surface
// (seats computed from headSurfaceZ + the sculpt field, never eyeballed).
function buildFace(km) {
  const g = new THREE.Group();
  const skin = PALETTE.skin;
  // Nose: tip volume (centre a shade LEFT, matching the sculpt + texture)
  // and the two wings, at the LIKENESS-SPEC §2 addresses (tip -0.095,
  // nostril line -0.084, wing span 0.062). The tip stays a merged volume
  // on the sculpt's slope — a nose with a broken bridge and wings, not
  // a ball on a stalk — but it is bigger than round 2's, because the
  // sheet's nose is a long, strong working nose, not a button.
  const tipZ = headSurfaceZ(0.0025, -0.095) + 0.0095;
  const tip = ellipsoid(0.0105, 0.0080, 0.0060, 18, 12);
  tip.translate(0.0025, -0.0955, tipZ - 0.0022);
  const parts = [colourise(tip, skin)];
  for (const sx of [-1, 1]) {
    const wx = 0.0025 + sx * 0.0165, wy = -0.088;
    const wing = ellipsoid(0.0075, 0.0060, 0.0065, 12, 10);
    wing.translate(wx, wy, headSurfaceZ(wx, wy) + 0.001);
    parts.push(colourise(wing, shade(skin, PALETTE.hatBrown, 0.16)));
  }
  // Lips: thin upper + lower lobes hugging the surface at the measured
  // mouth (y -0.128, width 0.080 — the sheet's mouth is WIDE and stern;
  // round 2's 0.032-wide mouth belonged to the young port). The texture
  // paints the downturned mouth line between them.
  const lip = (cx, cy, rx, ry, rz, hex) => {
    const e = ellipsoid(rx, ry, rz, 16, 10);
    e.translate(cx, cy, headSurfaceZ(cx, cy) - 0.0028);
    parts.push(colourise(e, hex));
  };
  lip(0, -0.1245, 0.0380, 0.0032, 0.0038, shade(skin, PALETTE.rustLining, 0.40));
  lip(0, -0.1325, 0.0320, 0.0038, 0.0040, shade(skin, PALETTE.rustLining, 0.34));
  const faceMesh = new THREE.Mesh(mergeGeos(parts), km.toon);
  g.add(faceMesh);
  // Ears: flattened ellipsoids at the skull sides — the sheet's ears
  // are sizeable and sit at eye level, proud of the hair. Bigger and
  // lower than round 2's.
  for (const sx of [-1, 1]) {
    const ear = ellipsoid(0.0130, 0.0340, 0.0200, 14, 12);
    ear.translate(sx * (HEAD_RX + 0.001), -0.045, 0.002);
    const m = new THREE.Mesh(colourise(ear, skin), km.toon);
    g.add(m);
  }
  return g;
}

// ---------------------------------------------------------------- hair + hat
// Hair is mostly a silhouette duty: the hat owns the crown. What shows is
// the fall at the sides and back below the brim, the sideburns, and the
// grey at the temples (brief §1: 两鬓与下巴中央重 — the grey is a
// feature, painted per-vertex on the shell).
function buildHairGeo() {
  // Parametric shell whose rim depth depends on azimuth: a plain sphere
  // cap hangs to one depth all round and VEILS THE FACE (first
  // inspection frame: it covered the eyes entirely). The rim follows a
  // hairline instead — high at the front (0.34π from the pole), mid at
  // the sides (0.50π), low at the back (0.64π).
  const SEGS = 40, RINGS = 10;
  const verts = [], cols = [], uvs = [], idx = [];
  const base = new THREE.Color(HAIR_HEX);
  const grey = new THREE.Color(HAIR_GREY);
  const rimPhi = (az) => {
    const back = Math.max(0, -Math.cos(az)); // az = π at the back
    const side = Math.abs(Math.sin(az));
    // Likeness pass: the sheet's hair falls LONG at the sides — grey
    // shaggy masses in front of the ears reaching toward the jaw
    // (side rim 0.50π -> 0.70π), and nearly as long at the back
    // (0.64π -> 0.72π). The front hairline stays high (0.36π).
    return Math.PI * (0.36 + 0.34 * side * side + 0.36 * back * back);
  };
  for (let s = 0; s <= SEGS; s++) {
    const az = (s / SEGS) * Math.PI * 2;
    const rim = rimPhi(az);
    for (let r = 0; r <= RINGS; r++) {
      const phi = rim * (r / RINGS);
      verts.push(
        Math.sin(az) * Math.sin(phi) * HEAD_RX * 1.035,
        Math.cos(phi) * HEAD_RY * 1.035,
        Math.cos(az) * Math.sin(phi) * HEAD_RZ * 1.035);
      uvs.push(s / SEGS, r / RINGS);
      // Grey at the temples: azimuth near ±1.15 rad, low on the shell.
      // Likeness pass: the sheet's side hair is MORE grey than dark —
      // the lerp ceiling rises 0.6 -> 0.8 and the grey field widens.
      const temple = gauss2(Math.abs(az) - 1.15, 0, 0.42) * smooth01(0.45, 0.95, r / RINGS);
      const c = base.clone().lerp(grey, Math.min(0.8, temple * 1.05));
      cols.push(c.r, c.g, c.b);
    }
  }
  for (let s = 0; s < SEGS; s++) for (let r = 0; r < RINGS; r++) {
    const a = s * (RINGS + 1) + r, b = a + RINGS + 1;
    idx.push(a, a + 1, b, b, a + 1, b + 1);
  }
  const cap = new THREE.BufferGeometry();
  cap.setAttribute('position', new THREE.BufferAttribute(new Float32Array(verts), 3));
  cap.setAttribute('color', new THREE.BufferAttribute(new Float32Array(cols), 3));
  cap.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
  cap.setIndex(idx);
  cap.computeVertexNormals();
  const parts = [cap];
  // Sideburns: falls in front of the ears, grey-flecked like the
  // temples. Likeness pass: longer and heavier (the sheet's sideburn
  // mass reaches halfway down the cheek).
  for (const sx of [-1, 1]) {
    const sb = ellipsoid(0.0080, 0.034, 0.0140, 10, 10);
    sb.translate(sx * (HEAD_RX + 0.0015), -0.050, 0.012);
    parts.push(colourise(sb, shade(HAIR_HEX, HAIR_GREY, 0.45)));
  }
  // Nape fall: a short uneven fringe under the brim at the back.
  const rng = mulberry(23);
  for (let i = 0; i < 34; i++) {
    const a = Math.PI + (rng() - 0.5) * 1.7; // around the back
    const rr = 1.0 + rng() * 0.012;
    const cx = Math.sin(a) * HEAD_RX * 1.03 * rr, cz = Math.cos(a) * HEAD_RZ * 1.03 * rr;
    const len = 0.020 + rng() * 0.016;
    const strand = ellipsoid(0.0038, len / 2, 0.0038, 6, 8);
    strand.translate(cx, -HEAD_RY * 0.52 - len * 0.28, cz);
    parts.push(colourise(strand, HAIR_HEX, 0.06, 23));
  }
  return mergeGeos(parts);
}

// The hat (brief §4, silhouette anchor #1): broad brim drooping all
// round and lower at the front, leather band with a small brass buckle,
// and the stitched crack — a split in the brim's edge closed with pale
// stitches, never repaired properly because it never leaked there.
// (Placed on the brim edge that reads image-left in the approved front
// sheet, as drawn there.)
function buildHat(km) {
  const g = new THREE.Group();
  // STYLE PASS: the palette brown is a clean new-leather primary; the
  // sheet's hat is greyed, sun-faded umber. Muted locally toward grey.
  const hatCol = shade(PALETTE.hatBrown, 0x6f6a5e, 0.16);
  // Crown: a soft dome seated low on the skull. Likeness pass: with
  // the measured head (RY 0.188) the crown's Y scale goes to 1.00 so
  // the hat stack measures the sheet's: brim plane at head-local
  // +0.090 (hat group offset in createKeeper), crown top at +0.261 —
  // a tall battered dome with air in it, not a pith helmet.
  const crown = new THREE.SphereGeometry(1, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.40);
  crown.scale(HEAD_RX * 1.30, HEAD_RY * 1.07, HEAD_RZ * 1.24); // Y 1.07: the built stack measures the sheet's 1.861 m total (verify-design). X/Z widened after overlay pass 1: the drawn dome is broader than the skull it sits on
  crown.translate(0, 0.006, 0);
  const crownMesh = new THREE.Mesh(colourise(crown, hatCol, 0.065, 31), km.toon);
  g.add(crownMesh);
  // Brim: a ring surface, drooping with radius and extra at the front.
  // Likeness pass: R1 0.222 -> 0.296 — the sheet's brim measures
  // 0.593 m wide, nearly shoulder width; it is silhouette anchor #1.
  // Overlay pass 3: the drawn brim is a THICK slab whose side tips
  // curl ~0.09 m below the crown base — R1 -> 0.318, droop slope
  // 0.16 -> 0.30, a side-curl term added, plus an underside ring
  // (0.034 lower, 4% smaller, dark) and a rim tube on the edge curve
  // so the slab's thickness reads in the silhouette.
  {
    const RINGS = 6, SEGS = 48, R0 = 0.128, R1 = 0.300;
    const droopAt = (rad, th) => {
      const t = (rad - R0) / (R1 - R0);
      const front = Math.max(0, Math.cos(th)); // th=0 at +Z (front)
      const back = Math.max(0, -Math.cos(th));
      const ripple = Math.sin(th * 3 + 1.3) * 0.0035 * t;
      // Overlay pass 4 (row-width profile, measured): the drawn brim's
      // SIDES CURL UP (mass at 0.06-0.12 of height, 0.58 m wide) while
      // the front dips — pass 3's side-droop law was inverted. R1 back
      // to the measured 0.300 (0.318 overshot the width).
      return -0.004 - (rad - R0) * 0.10 - front * 0.030 * t - back * 0.012 * t
        + Math.abs(Math.sin(th)) * 0.080 * t + ripple;
    };
    const brimGeo = (scaleR) => {
      const verts = [], idx = [];
      for (let r = 0; r <= RINGS; r++) {
        const rad = (R0 + (R1 - R0) * (r / RINGS)) * scaleR;
        for (let s = 0; s <= SEGS; s++) {
          const th = (s / SEGS) * Math.PI * 2;
          verts.push(Math.sin(th) * rad, droopAt(rad, th), Math.cos(th) * rad * 1.05);
        }
      }
      for (let r = 0; r < RINGS; r++) for (let s = 0; s < SEGS; s++) {
        const a = r * (SEGS + 1) + s, b = a + SEGS + 1;
        idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(verts), 3));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      return geo;
    };
    const brimMat = km.toon.clone();
    brimMat.side = THREE.DoubleSide;
    const brim = new THREE.Mesh(colourise(brimGeo(1), hatCol, 0.065, 37), brimMat);
    brim.position.y = 0.030;
    g.add(brim);
    // Underside: the shadowed slab under the brim.
    const underMat = km.toon.clone();
    underMat.side = THREE.DoubleSide;
    const under = new THREE.Mesh(
      colourise(brimGeo(0.96), shade(hatCol, 0x000000, 0.30), 0.03, 43), underMat);
    under.position.y = 0.030 - 0.040;
    g.add(under);
    // Rim tube: the rolled edge that gives the slab its thickness.
    const edgePts = [];
    for (let s = 0; s < SEGS; s++) {
      const th = (s / SEGS) * Math.PI * 2;
      edgePts.push(new THREE.Vector3(
        Math.sin(th) * R1, 0.030 + droopAt(R1, th) - 0.015, Math.cos(th) * R1 * 1.05));
    }
    const rim = new THREE.Mesh(
      colourise(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(edgePts, true), 72, 0.020, 7, true),
        shade(hatCol, 0x000000, 0.12), 0.03, 47), km.toon);
    g.add(rim);
    // The crack + its stitches, at the -X brim edge (radii re-based
    // on the wider brim: crack near the edge at r 0.252).
    const crackDir = new THREE.Vector2(-0.94, 0.34).normalize(); // (x, z)
    // Surface height at radius rr on the crack azimuth (th has
    // sin = crackDir.x, cos = crackDir.y): same droop law as the brim.
    const brimY = (rr) => 0.030 + droopAt(rr, Math.atan2(crackDir.x, crackDir.y));
    const crack = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.0016, 0.004),
      new THREE.MeshToonMaterial({ color: shade(hatCol, 0x000000, 0.45), gradientMap: GRADIENT }));
    crack.position.set(crackDir.x * 0.252, brimY(0.252) + 0.0008, crackDir.y * 0.252 * 1.05);
    crack.rotation.y = Math.atan2(crackDir.x, crackDir.y) + Math.PI / 2;
    g.add(crack);
    for (let i = 0; i < 4; i++) {
      const rr = 0.232 + i * 0.0145;
      const dash = new THREE.Mesh(new THREE.BoxGeometry(0.0032, 0.0018, 0.011),
        new THREE.MeshToonMaterial({ color: PALETTE.sand, gradientMap: GRADIENT }));
      dash.position.set(crackDir.x * rr, brimY(rr) + 0.0016, crackDir.y * rr * 1.05);
      dash.rotation.y = Math.atan2(crackDir.x, crackDir.y);
      g.add(dash);
    }
  }
  // Band + brass buckle at the front (band radius follows the crown).
  const band = new THREE.Mesh(
    colourise(new THREE.CylinderGeometry(0.1335, 0.1385, 0.034, 24, 1, true).scale(1, 1, 1.10).translate(0, 0.038, 0),
      shade(hatCol, 0x000000, 0.28)), km.toon);
  g.add(band);
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.019, 0.014, 0.0035), km.brass);
  buckle.position.set(0, 0.038, HEAD_RZ * 1.10 + 0.008);
  g.add(buckle);
  const buckleHole = new THREE.Mesh(new THREE.BoxGeometry(0.010, 0.007, 0.004),
    new THREE.MeshToonMaterial({ color: shade(hatCol, 0x000000, 0.28), gradientMap: GRADIENT }));
  buckleHole.position.set(0, 0.038, HEAD_RZ * 1.10 + 0.0085);
  g.add(buckleHole);
  return g;
}

// ---------------------------------------------------------------- coat & body
// The coat is the body's silhouette (brief §2/§4): a heavy oiled-canvas
// bell — high collar with the rust lining ONLY inside it, a row of brass
// buttons down the placket, shoulders carrying the wet sheen, and the
// skirt flaring past the knees, salt-stiffened at the hem, opening at the
// back vent onto the rust lining. The torso and skirt are lathes with the
// game's 0.78 depth squash; the skirt rides the rig's skirt pivot so the
// existing spring in poseKeeper swings real cloth now.
// Coat vertex tint: km.coat multiplies its oilcloth weave texture by
// the vertex colour, and the texture's base IS the palette oilcloth —
// so the tint is white and the texture carries the colour at full
// value. (A mid-grey tint here measured ~2.5x too dark: the coat read
// black in daylight frames.)
const COAT_TINT = () => 0xffffff;

function latheFromProfile(profile, mat, squashZ = 0.78, paint = null, phiStart = 0, phiLength = Math.PI * 2) {
  const pts = profile.map(([y, r]) => new THREE.Vector2(Math.max(0.001, r), y));
  const g = new THREE.LatheGeometry(pts, 30, phiStart, phiLength);
  g.scale(1, 1, squashZ);
  if (paint) {
    const pos = g.attributes.position;
    const col = new Float32Array(pos.count * 3);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      paint(pos.getX(i), pos.getY(i), pos.getZ(i), c);
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  } else {
    colourise(g, 0xffffff);
  }
  return new THREE.Mesh(g, mat);
}

function buildNeckAndTorso(km) {
  const g = new THREE.Group();
  // Neck: a working neck, mostly swallowed by the collar.
  const neck = new THREE.Mesh(
    colourise(new THREE.LatheGeometry([
      new THREE.Vector2(0.052, 1.355), new THREE.Vector2(0.058, 1.42),
      new THREE.Vector2(0.054, 1.48), new THREE.Vector2(0.047, 1.545),
    ], 20), PALETTE.skin), km.toon);
  g.add(neck);
  // Trapezius slope into the shoulders (moved out/down with the
  // measured shoulder line: joints ±0.225 at 1.40).
  for (const sx of [-1, 1]) {
    const trap = ellipsoid(0.105, 0.052, 0.075);
    trap.translate(sx * 0.150, 1.415, -0.004);
    g.add(new THREE.Mesh(colourise(trap, COAT_TINT()), km.coat));
  }
  // Torso bell (waist -> collar base). The wet shell covers the top band.
  // LIKENESS PASS: the profile is the sheet's measured coat (waist
  // r 0.227 @1.00 m, chest r 0.230, no pinch — a bell that only widens
  // downward into the skirt), on the broader frame. Round 2's +11%
  // tube (max r 0.205) was still 20% under the drawn coat.
  const torsoProfile = [
    [0.94, 0.227], [1.00, 0.226], [1.08, 0.230], [1.16, 0.234],
    [1.26, 0.240], [1.34, 0.234], [1.42, 0.182], [1.485, 0.128],
  ];
  // STYLE PASS (design sheet is the style authority): the torso's
  // vertex paint carries the weathering the flat toon cannot — broken
  // tone (3 cm hash noise, ±8%), grime settling toward the waist, and
  // a faint overall muting so the coat reads as the sheet's desaturated
  // oilcloth, not a clean primary. The canvas coat map gets the same
  // treatment in makeKeeperMats (blotch layer).
  const torsoPaint = (x, y, z, c) => {
    const h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
    const n = h - Math.floor(h);
    let v = 0.93 + 0.11 * n;
    if (y < 1.06) v *= 0.90 + 0.10 * ((y - 0.94) / 0.12); // grime at the waist
    c.setRGB(v * 0.985, v * 0.995, v * 0.965);
  };
  g.add(latheFromProfile(torsoProfile, km.coat, 0.78, torsoPaint));
  const wetProfile = torsoProfile.filter(([y]) => y >= 1.24)
    .map(([y, r]) => [y, r + 0.0028]);
  g.add(latheFromProfile(wetProfile, km.wet));
  // Rounded shoulder caps (brief: 肩略圆), in the wet material — the
  // shoulders are where twenty years of spray landed. Likeness pass:
  // caps ride the new shoulder line (±0.175, 1.425) and grow with it.
  for (const sx of [-1, 1]) {
    const cap = ellipsoid(0.070, 0.036, 0.066);
    cap.translate(sx * 0.165, 1.385, 0);
    g.add(new THREE.Mesh(colourise(cap, 0xffffff), km.wet));
  }
  // High collar. LIKENESS PASS — rebuilt from the sheet, which
  // contradicts the brief's text: the drawn collar is a FLARED stand
  // collar whose points reach jaw height at the sides (top ≈1.467,
  // just under the chin at 1.419... the points cup the jaw from
  // below/side), opening at the front in a wide V where the RUST
  // LINING FACES show as two wings either side of the throat — not a
  // glimpse, a designed read (LIKENESS-SPEC §3.4). Geometry: an
  // outward-flaring cone (top r 0.148 > base r 0.118), front sector
  // of 1.35 rad left open, the lining on a slightly smaller cone
  // whose FRONT-facing inner surface carries the rust.
  const COLLAR_GAP = 1.35;
  const collarOut = new THREE.Mesh(
    colourise(new THREE.CylinderGeometry(0.160, 0.118, 0.105, 22, 1, true, COLLAR_GAP / 2, Math.PI * 2 - COLLAR_GAP).scale(1, 1, 0.82).translate(0, 1.415, 0),
      COAT_TINT()), km.coat);
  g.add(collarOut);
  const collarMat = new THREE.MeshToonMaterial({ color: PALETTE.rustLining, gradientMap: GRADIENT, side: THREE.BackSide });
  const collarIn = new THREE.Mesh(
    new THREE.CylinderGeometry(0.155, 0.112, 0.101, 22, 1, true, COLLAR_GAP / 2, Math.PI * 2 - COLLAR_GAP).scale(1, 1, 0.82).translate(0, 1.417, 0),
    collarMat);
  g.add(collarIn);
  // Collar rim: a short band on the same theta convention as the
  // cones (guaranteed to follow the flare and stop at the same gap).
  const collarRim = new THREE.Mesh(
    colourise(new THREE.CylinderGeometry(0.163, 0.160, 0.012, 22, 1, true, COLLAR_GAP / 2, Math.PI * 2 - COLLAR_GAP).scale(1, 1, 0.82).translate(0, 1.464, 0),
      COAT_TINT()), km.coat);
  g.add(collarRim);
  // The shirt glimpse inside the V: a grey-olive wedge at the throat
  // (the sheet shows a work shirt under the open collar, one button's
  // worth of it). Seated on the neck's front, inside the gap sector.
  const shirt = new THREE.Mesh(
    colourise(ellipsoid(0.052, 0.075, 0.030), shade(PALETTE.rock, PALETTE.oilcloth, 0.35)), km.toon);
  shirt.position.set(0, 1.415, 0.038);
  g.add(shirt);
  // Placket seam: a dark tube hugging the torso's front profile exactly
  // (its centreline is the profile itself, offset 1.5 mm proud), with the
  // row of brass buttons seated on the same profile.
  const profR = (y) => {
    const P = torsoProfile;
    for (let i = 0; i < P.length - 1; i++) {
      if (y >= P[i][0] && y <= P[i + 1][0]) {
        const t = (y - P[i][0]) / (P[i + 1][0] - P[i][0]);
        return P[i][1] + (P[i + 1][1] - P[i][1]) * t;
      }
    }
    return P[P.length - 1][1];
  };
  const seamPts = [];
  for (let i = 0; i <= 8; i++) {
    const y = 0.99 + (1.46 - 0.99) * (i / 8);
    seamPts.push(new THREE.Vector3(0, y, profR(y) * 0.78 + 0.0015));
  }
  const seam = new THREE.Mesh(
    colourise(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(seamPts), 16, 0.0028, 6),
      shade(COAT_TINT(), 0x000000, 0.35)), km.coat);
  g.add(seam);
  // Buttons: the sheet's row starts just under the collar V (first at
  // ~1.32) and runs down the placket at ~0.09 spacing.
  for (let i = 0; i < 5; i++) {
    const y = 1.320 - i * 0.095;
    const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.0095, 0.0095, 0.0045, 12).rotateX(Math.PI / 2), km.brass);
    btn.position.set(0, y, profR(y) * 0.78 + 0.0035);
    g.add(btn);
  }
  return g;
}

// The coat skirt: a real flaring lathe on the rig's skirt pivot (spring
// in poseKeeper). Salt-paled stiff band at the hem (vertex paint by
// height), and the back vent: a rust lining wedge glimpsed through a
// centre-back slit, closed at the top with two pale stitches (the
// details sheet's back view).
function buildSkirt(km) {
  const grp = new THREE.Group();
  grp.position.y = 0.98;
  // LIKENESS PASS: the sheet's coat is a true BELL — measured skirt
  // radii run 0.257 @0.86 m out to r 0.350 at the hem (0.700 m wide),
  // and the hem hangs LOW (bottom at 0.285 m, was 0.40). Round 2's
  // r-0.222 hem was the single largest silhouette miss in the build:
  // the drawn coat carries its weight at the bottom (brief §2 anchor
  // 2), the model's carried none.
  const profile = [
    [0.285, 0.346], [0.37, 0.340], [0.48, 0.330], [0.67, 0.292], [0.86, 0.257], [1.00, 0.235],
  ];
  // The skirt rides km.toon with TRUE palette colours, not the coat
  // texture: a multiplier can only darken, so the salt-paled hem band
  // (a lightening) cannot be painted through km.coat at all.
  const salt = new THREE.Color(shade(PALETTE.oilcloth, PALETTE.sand, 0.55));
  const base = new THREE.Color(PALETTE.oilcloth);
  const paint = (x, y, z, c) => {
    const t = smooth01(0.50, 0.32, y) * 0.82; // salt band: the bottom ~18 cm (brief §4), re-based on the lower hem
    c.copy(base).lerp(salt, t);
    // STYLE PASS: broken tone across the skirt (hash noise) and a dark
    // grime crust UNDER the salt at the very hem edge — the details
    // sheet's hem is crusted, not clean-dipped.
    const h = Math.sin(x * 141.3 + y * 297.1 + z * 89.3) * 43758.5453;
    const n = h - Math.floor(h);
    c.multiplyScalar(0.92 + 0.12 * n);
    if (y < 0.315) c.lerp(new THREE.Color(0x4a3d2e), 0.30 * (0.315 - y) / 0.03);
  };
  // The skirt is lathed in two arcs, leaving a real centre-back gap —
  // the vent. (Lathe phi runs from +X around; the back is phi = pi.)
  const GAP = 0.10;
  const segA = latheFromProfile(profile, km.toon, 0.78, paint, 0, Math.PI - GAP);
  const segB = latheFromProfile(profile, km.toon, 0.78, paint, Math.PI + GAP, Math.PI - GAP);
  segA.geometry.translate(0, -0.98, 0);
  segB.geometry.translate(0, -0.98, 0);
  grp.add(segA); grp.add(segB);
  // The rust lining wedge glimpsed through the vent (group-local y:
  // world 0.40 -> -0.58), sitting just inside the new hem surface
  // (back surface at hem = 0.354 x 0.78 squash ≈ 0.276).
  const vent = new THREE.Mesh(
    colourise(new THREE.BoxGeometry(0.058, 0.24, 0.010), PALETTE.rustLining), km.toon);
  vent.position.set(0, -0.580, -0.262);
  grp.add(vent);
  // Two pale stitches closing the vent's top, as drawn on the sheet.
  for (let i = 0; i < 2; i++) {
    const st = new THREE.Mesh(new THREE.BoxGeometry(0.013, 0.0022, 0.003),
      new THREE.MeshToonMaterial({ color: PALETTE.sand, gradientMap: GRADIENT }));
    st.position.set((i ? 1 : -1) * 0.006, -0.445, -0.272);
    st.rotation.z = (i ? -1 : 1) * 0.5;
    grp.add(st);
  }
  return grp;
}

// The rope coil on his back (brief §2 anchor, LOOK-LOCK size verbatim:
// 0.22 x 0.29 m, centre 1.30 m). Three loops, one whipping of waxed line,
// one frayed tail tucked back — twenty years of habit, not decoration.
function buildCoil(km) {
  const g = new THREE.Group();
  const ropeCol = shade(PALETTE.hatBrown, PALETTE.sand, 0.45);
  const loops = [0.0625, 0.0785, 0.0945];
  const parts = [];
  loops.forEach((R, i) => {
    const t = new THREE.TorusGeometry(R, 0.0155, 8, 28);
    t.scale(1, KEEPER_SPEC.coilH / KEEPER_SPEC.coilW, 1);
    t.translate(0, 0, (i - 1) * 0.017);
    parts.push(colourise(t, ropeCol, 0.05, 41 + i));
  });
  // Whipping: a waxed-line wrap binding the loops at the upper right.
  const whip = new THREE.Mesh(
    colourise(new THREE.BoxGeometry(0.020, 0.036, 0.052), shade(ropeCol, PALETTE.hatBrown, 0.35)), km.rope);
  whip.position.set(0.062, 0.098, 0);
  whip.rotation.z = -0.62;
  g.add(new THREE.Mesh(mergeGeos(parts), km.rope));
  g.add(whip);
  // Frayed tail, tucked back into the bottom loop.
  const rng = mulberry(47);
  for (let i = 0; i < 3; i++) {
    const tail = new THREE.Mesh(
      colourise(new THREE.ConeGeometry(0.0045, 0.024, 6).rotateX(Math.PI), ropeCol), km.rope);
    tail.position.set(-0.018 + i * 0.016, -0.130 - rng() * 0.004, 0.006);
    tail.rotation.z = (rng() - 0.5) * 0.5;
    g.add(tail);
  }
  g.position.set(0, KEEPER_SPEC.coilCY, -0.198); // likeness pass: torso r 0.238 x 0.78 squash = 0.186 back surface; coil rides it
  return g;
}

// ---------------------------------------------------------------- hands & arms
// The sculpted fist (kept machinery — it is the grip): a palm mass with
// four knuckle bulges and groove shading, plus a thumb ellipsoid, merged
// into one smooth volume. The fist's origin IS the grip point and its
// local Y axis is the handle axis, so the handle passes through the fist
// by construction; the numbers are verified in verify-design.mjs.
// Design additions: the fist is a LARGE working hand (brief §1: 大手 —
// palm scaled up a touch), the lantern fist carries the pale rope scar
// across its palm (painted), the axe fist (his LEFT hand) wears the thin
// brass ring on its ring finger.
// Fist radii: long enough along the handle axis (Y) that the haft stays
// inside the fist across the whole grip zone — at the end stations the
// ellipsoid's cross-section shrinks, and the Z radius must still clear
// the haft radius (verified numerically in verify-design.mjs).
// Likeness pass: x1.12 — the sheet's hands are LARGE (fist ~0.10 m
// across, hand length 0.171 m wrist to fingertips). A uniformly bigger
// fist only deepens the grip containment (verify-design.mjs re-proves
// it); the grip pocket position is unchanged.
const FIST_R = [0.0493, 0.0487, 0.0403];

function buildFistGeo(km, { palmScar = false } = {}) {
  const palm = new THREE.SphereGeometry(1, 22, 16);
  palm.scale(FIST_R[0], FIST_R[1], FIST_R[2]);
  const pos = palm.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const base = new THREE.Color(PALETTE.skin);
  const scarC = new THREE.Color(shade(PALETTE.skin, PALETTE.lampWarm, 0.30));
  const v = new THREE.Vector3();
  const FINGER_X = [-0.0278, -0.0093, 0.0093, 0.0278]; // scaled with FIST_R (likeness pass)
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const u = v.clone().normalize();
    let bulge = 0, groove = 0;
    if (u.z > 0.25) {
      for (const fx of FINGER_X) bulge += gauss2(u.x * FIST_R[0] - fx, u.y * FIST_R[1] + 0.0045, 0.0118);
      for (const gx of [-0.0185, 0, 0.0185]) groove += gauss2(u.x * FIST_R[0] - gx, u.y * FIST_R[1] + 0.0045, 0.0039);
    }
    const s = 1 + 0.085 * bulge - 0.05 * groove;
    pos.setXYZ(i, v.x * s, v.y * s, v.z * s);
    const sh = 1 - 0.16 * groove + 0.05 * bulge;
    let c = base.clone().multiplyScalar(sh);
    // The rope scar: a pale band across the palm (the -Z face), where
    // twenty years of hauling line has written itself (brief §4).
    if (palmScar && u.z < -0.45 && Math.abs(u.y * FIST_R[1] + 0.002) < 0.0075) {
      c.lerp(scarC, 0.55);
    }
    // Details panel six: the same hand carries a pale scar streak
    // across its BACK (the +Z knuckle face — the side that reads when
    // the fist closes on the bail). A short diagonal, as drawn.
    if (palmScar && u.z > 0.45 && Math.abs(u.x * FIST_R[0] * 0.9 - u.y * FIST_R[1] - 0.006) < 0.0042) {
      c.lerp(scarC, 0.50);
    }
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  palm.setAttribute('color', new THREE.BufferAttribute(col, 3));
  palm.computeVertexNormals();
  return palm;
}

function buildFist(km, side, gripKind) {
  const grp = new THREE.Group();
  const geo = buildFistGeo(km, { palmScar: gripKind === 'lantern' });
  const thumb = ellipsoid(0.0129, 0.0230, 0.0129, 12, 10);
  const th = -side;
  thumb.translate(th * 0.0347, -0.0146, 0.0224);
  const merged = mergeGeos([geo, colourise(thumb, PALETTE.skin)]);
  const mesh = new THREE.Mesh(merged, km.toon);
  grp.add(mesh);
  grp.userData.fistMesh = mesh;
  // His LEFT ring finger (the axe fist) wears the thin plain brass ring:
  // a band around the curled finger where it crosses the fist's front —
  // its front quadrant sits proud of the knuckle bulge, as a worn ring
  // reads at this scale.
  if (gripKind === 'axe') {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0140, 0.0029, 6, 18).rotateY(Math.PI / 2), km.brass);
    ring.position.set(0.0093, -0.0045, 0.0308);
    grp.add(ring);
  }
  return grp;
}

// Basis-align the fist: local +Y onto `dir`, local +Z as near `hintZ`.
function basisQuat(dir, hintZ) {
  const y = dir.clone().normalize();
  const z0 = hintZ.clone().sub(y.clone().multiplyScalar(hintZ.dot(y)));
  const z = (z0.lengthSq() > 1e-8 ? z0.normalize() : new THREE.Vector3(0, 0, 1));
  const x = new THREE.Vector3().crossVectors(y, z);
  const m = new THREE.Matrix4().makeBasis(x, y, z);
  return new THREE.Quaternion().setFromRotationMatrix(m);
}

// A hand at a wrist point: the grip fist when a tool is held (both of
// this keeper's hands always hold one), else the relaxed hand.
function buildHand(km, side, gripKind) {
  const grp = new THREE.Group();
  const skin = PALETTE.skin;
  // Likeness pass: palm lengthened ~x1.15 (the sheet's hand is long —
  // 0.171 m wrist to fingertips — and broad).
  const prof = [
    [0.039, 0.034], [0.014, 0.041], [-0.021, 0.045], [-0.060, 0.042],
    [-0.094, 0.037], [-0.120, 0.028], [-0.124, 0.016],
  ];
  const palmPts = prof.map(([y, r]) => new THREE.Vector2(r, y));
  const palm = new THREE.LatheGeometry(palmPts, 18);
  palm.scale(1.12, 1, 0.72);
  grp.add(new THREE.Mesh(colourise(palm, skin), km.toon));
  const wrist = ellipsoid(0.033, 0.020, 0.025, 14, 10);
  wrist.translate(0, 0.040, 0);
  grp.add(new THREE.Mesh(colourise(wrist, skin), km.toon));
  if (gripKind) {
    const fist = buildFist(km, side, gripKind);
    fist.position.set(0, GRIP_CY, GRIP_CZ);
    if (gripKind === 'axe') {
      // The fist's handle axis (+Y) goes onto the haft's TRUE direction
      // in arm space: the axe group's Euler applied to +Y. (The shipped
      // port instead fed the Euler angles themselves as a direction —
      // that is the original sin behind its floating axe: the fist sat
      // ~90 degrees off the haft. Do not reintroduce it.)
      const haftDir = new THREE.Vector3(0, 1, 0).applyEuler(new THREE.Euler(...AXE_TILT));
      fist.quaternion.copy(basisQuat(haftDir, new THREE.Vector3(0, 0, 1)));
    } else {
      fist.quaternion.copy(basisQuat(new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1)));
    }
    grp.add(fist);
    grp.userData.fist = fist;
    return grp;
  }
  const th = -side;
  const palmBottomY = -0.122, knuckleY = palmBottomY + 0.016;
  const fingerLens = [0.058, 0.067, 0.063, 0.049];
  const fingerX = [-0.0278, -0.0093, 0.0093, 0.0278];
  const parts = [];
  for (let f = 0; f < 4; f++) {
    const len = fingerLens[f], r = 0.0078;
    const p = sweepPath(
      [[fingerX[f], knuckleY, 0.002], [fingerX[f], knuckleY - len * 0.55, 0.006], [fingerX[f], knuckleY - len, 0.016]],
      prof([[0, r], [0.45, r * 0.92], [1, r * 0.55]]), { rings: 9, radial: 10 });
    parts.push(colourise(fixSweep(p), skin));
  }
  const thumb = sweepPath(
    [[th * 0.034, -0.052, 0.006], [th * 0.040, -0.082, 0.016], [th * 0.034, -0.106, 0.026]],
    prof([[0, 0.0095], [0.5, 0.0088], [1, 0.0058]]), { rings: 9, radial: 10 });
  parts.push(colourise(fixSweep(thumb), skin));
  grp.add(new THREE.Mesh(mergeGeos(parts), km.toon));
  return grp;
}

// Arm: a lofted coat sleeve from the rounded shoulder to the cuff, the
// cuff TURNED to show the rust lining (brief §4), and — on his LEFT arm
// only (side +1) — the sailor-stitched elbow patch: dark canvas ellipse
// with big pale stitches around its rim.
function buildArm(km, side, gripKind) {
  const group = new THREE.Group();
  const coatCol = COAT_TINT();
  // Likeness pass: the arm is SHORTER (shoulder -> wrist 0.53, the
  // sheet's fist rides at mid-thigh) and the sleeve is FATTER (upper
  // r 0.092 -> cuff 0.060; the drawn sleeves are heavy oilcloth tubes),
  // bowed OUTWARD (elbow/wrist x offsets flipped positive) so the arms
  // hang in the sheet's A-line instead of hugging the coat.
  const sleeve = sweepPath(
    [[0, 0.0, 0], [side * 0.055, -0.26, 0.006], [side * 0.095, -0.505, 0.018]],
    prof([[0, 0.070], [0.30, 0.078], [0.52, 0.076], [0.78, 0.070], [1, 0.062]]), { rings: 16, radial: 14 });
  group.add(new THREE.Mesh(colourise(fixSweep(sleeve), coatCol, 0.05, 53 + side), km.coat));
  // Shoulder ball inside the cap.
  const ball = ellipsoid(0.058, 0.046, 0.056);
  ball.translate(0, -0.012, 0);
  group.add(new THREE.Mesh(colourise(ball, coatCol), km.coat));
  // Turned cuff: rust band + the oilcloth fold above it (bigger, like
  // the sheet's heavy turned cuffs).
  const cuff = new THREE.Mesh(
    colourise(new THREE.CylinderGeometry(0.062, 0.064, 0.058, 14).translate(side * 0.095, -0.497, 0.018),
      PALETTE.rustLining), km.toon);
  group.add(cuff);
  const fold = new THREE.Mesh(
    colourise(new THREE.TorusGeometry(0.062, 0.009, 8, 16).rotateX(Math.PI / 2).translate(side * 0.095, -0.468, 0.018),
      shade(0xffffff, PALETTE.hatBrown, 0.20)), km.coat);
  group.add(fold);
  // The elbow patch — his left arm only (elbow at -0.24 on the
  // shorter arm; patch and stitches scale with the fatter sleeve).
  if (side > 0) {
    const patchCol = shade(PALETTE.oilcloth, PALETTE.hatBrown, 0.20);
    const patch = ellipsoid(0.050, 0.062, 0.020, 16, 12);
    // Re-seated (details pass): the patch centre sat INSIDE the fatter
    // likeness sleeve (surface at r ~0.077 on the back quadrant, patch
    // face reached only 0.072) — it was buried. Centre pushed out so
    // the face stands ~9 mm proud, stitches on the patch face.
    patch.translate(side * 0.052, -0.240, -0.066);
    group.add(new THREE.Mesh(colourise(patch, patchCol), km.toon));
    const stitchMat = new THREE.MeshToonMaterial({ color: PALETTE.sand, gradientMap: GRADIENT });
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const dash = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.0026, 0.0034), stitchMat);
      dash.position.set(
        side * 0.052 + Math.sin(a) * 0.046,
        -0.240 + Math.cos(a) * 0.058,
        -0.066 - 0.0185 - Math.abs(Math.cos(a)) * 0.002);
      dash.rotation.z = -a;
      group.add(dash);
    }
  }
  const wrist = new THREE.Vector3(side * 0.095, -0.53, 0.022);
  const hand = buildHand(km, side, gripKind);
  hand.position.copy(wrist);
  group.add(hand);
  return { group, wrist, hand };
}

// ---------------------------------------------------------------- tools
// The lantern — LIKENESS PASS REBUILD. Rounds 1-2 carried a small
// rectangular cage (0.11 wide, 0.25 tall); the design sheet's lamp is a
// full hurricane lantern with presence (LIKENESS-SPEC §1/§3.2,
// measured): 0.21 m wide, lamp body 0.366 m, grip-to-base 0.50 m — as
// tall as the head, the silhouette's lower mass block (brief §2
// anchor 3). Form from the sheet's front + details views: a thin wire
// bail arching from lugs at the font up through the fist; a small cap
// ring and a SOOT-BLACKENED chimney cap; a flared collar; two curved
// lift tubes bowing out past the glass; a bulbous globe with an X
// brace across its face; a wide fuel font on a flared foot; one small
// dent low on the font. Origin AT the bail apex = the grip point, so
// the apex passes through the fist's grip pocket by construction.
function buildLantern(km) {
  const g = new THREE.Group();
  const parts = [];
  const add = (geo, hex) => parts.push(colourise(geo, hex));
  // Chimney (brass under its soot shell) + collar flare + disc.
  add(new THREE.CylinderGeometry(0.028, 0.038, 0.028, 12).translate(0, -0.172, 0), PALETTE.brass);
  add(new THREE.CylinderGeometry(0.052, 0.040, 0.024, 12).translate(0, -0.198, 0), PALETTE.brass);
  add(new THREE.CylinderGeometry(0.060, 0.060, 0.006, 12).translate(0, -0.213, 0), PALETTE.brass);
  // Bail lugs at the font, where the wire ends.
  for (const sx of [-1, 1]) {
    add(new THREE.BoxGeometry(0.012, 0.022, 0.012).translate(sx * 0.086, -0.415, 0), PALETTE.brass);
  }
  // Fuel font: a lathed bowl, wide and low.
  {
    const pts = [
      [0.030, -0.413], [0.062, -0.428], [0.086, -0.452],
      [0.090, -0.466], [0.080, -0.484], [0.062, -0.492],
    ].map(([r, y]) => new THREE.Vector2(r, y));
    add(new THREE.LatheGeometry(pts, 16), PALETTE.brass);
  }
  add(new THREE.CylinderGeometry(0.094, 0.096, 0.010, 14).translate(0, -0.497, 0), PALETTE.brass);
  const brassMesh = new THREE.Mesh(mergeGeos(parts), km.brass);
  g.add(brassMesh);
  // Soot-blackened cap over the chimney's upper half + the cap ring.
  const sootCap = new THREE.Mesh(new THREE.CylinderGeometry(0.0295, 0.0360, 0.020, 12).translate(0, -0.179, 0), km.soot);
  g.add(sootCap);
  const capRing = new THREE.Mesh(new THREE.TorusGeometry(0.010, 0.0032, 6, 14).translate(0, -0.148, 0), km.brass);
  g.add(capRing);
  // The dent: a small dark flattened inset low on the font's front.
  const dent = new THREE.Mesh(new THREE.SphereGeometry(0.0085, 8, 6).scale(1, 0.7, 0.45).translate(0.020, -0.460, 0.082), km.soot);
  g.add(dent);
  // The filler cap (details panel five): a small dark-brass screw cap
  // on the font's front shoulder, left of the dent — where he tops the
  // oil up, thumb-polished on its rim.
  const filler = new THREE.Mesh(new THREE.CylinderGeometry(0.0155, 0.0175, 0.009, 14).rotateX(1.15).translate(-0.026, -0.447, 0.076), km.brass);
  g.add(filler);
  const fillerKnob = new THREE.Mesh(new THREE.SphereGeometry(0.006, 10, 8).translate(-0.026, -0.443, 0.082), km.polishedBrass);
  g.add(fillerKnob);
  // Lift tubes: curved brass arms bowing out past the globe.
  for (const sx of [-1, 1]) {
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(sx * 0.052, -0.210, 0),
      new THREE.Vector3(sx * 0.104, -0.320, 0),
      new THREE.Vector3(sx * 0.088, -0.435, 0));
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.0075, 8), km.brass);
    g.add(tube);
  }
  // The globe: a bulbous glass, widest at its middle (the sheet's
  // glass is a globe, not a cylinder), warm-lit material.
  const glass = new THREE.Mesh(new THREE.SphereGeometry(0.089, 18, 14).scale(1, 0.85, 1).translate(0, -0.345, 0), km.warm);
  g.add(glass);
  // The X brace across the globe's face (thin dark-brass wire,
  // standing slightly proud of the glass like the real guard frame).
  for (const rz of [0.62, -0.62]) {
    const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.0028, 0.0028, 0.135, 6).rotateZ(rz).translate(0, -0.345, 0.080), km.brass);
    g.add(wire);
  }
  // The bail: polished brass wire (his thumb has brightened it — the
  // one bright metal on him), a tall arch from font lug to font lug
  // through the grip point. Kept as its own mesh + curve: it is the
  // grip surface verify-design.mjs samples.
  const bailCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.084, -0.400, 0), new THREE.Vector3(-0.088, -0.230, 0),
    new THREE.Vector3(-0.072, -0.070, 0), new THREE.Vector3(0, 0.004, 0),
    new THREE.Vector3(0.072, -0.070, 0), new THREE.Vector3(0.088, -0.230, 0),
    new THREE.Vector3(0.084, -0.400, 0),
  ]);
  const bail = new THREE.Mesh(new THREE.TubeGeometry(bailCurve, 32, 0.0045, 8), km.polishedBrass);
  g.add(bail);
  g.userData.bail = bail;
  g.userData.bailCurve = bailCurve;
  g.userData.bailTube = 0.0045;
  return g;
}

// The axe: handle, steel head, wedge. Origin at the grip point, handle
// along +Y (butt below the fist, head above).
function buildAxe(km) {
  const g = new THREE.Group();
  const handle = new THREE.Mesh(
    colourise(new THREE.CylinderGeometry(0.0155, 0.0170, 0.30, 10).translate(0, 0.05, 0),
      shade(PALETTE.hatBrown, PALETTE.sand, 0.18)), km.toon);
  g.add(handle);
  g.userData.handle = handle;
  const steel = new THREE.MeshStandardMaterial({ color: 0x8d99a4, roughness: 0.42, metalness: 0.85 });
  withRim(steel, 0.3, 0.45);
  const headParts = [];
  const poll = new THREE.BoxGeometry(0.030, 0.052, 0.034); poll.translate(-0.026, 0.176, 0);
  headParts.push(colourise(poll, 0x8d99a4));
  const blade = new THREE.BoxGeometry(0.052, 0.088, 0.010); blade.translate(0.020, 0.168, 0);
  headParts.push(colourise(blade, 0x9fb0bc));
  const edge = new THREE.BoxGeometry(0.010, 0.092, 0.004); edge.translate(0.048, 0.168, 0);
  headParts.push(colourise(edge, 0xd7e6ee));
  const head = new THREE.Mesh(mergeGeos(headParts), steel);
  g.add(head);
  const wedge = new THREE.Mesh(
    colourise(new THREE.BoxGeometry(0.020, 0.008, 0.020).translate(0, 0.203, 0), shade(PALETTE.hatBrown, PALETTE.sand, 0.3)), km.toon);
  g.add(wedge);
  return g;
}

// ---------------------------------------------------------------- legs & boots
// Work trousers under the coat hem, and the boots (brief §4): leather
// scuffed PALE at the toes from rock and shingle, the LEFT boot laced
// with a rust-red cord standing in for a lace that snapped years ago.
function paintScuff(geo, hex) {
  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const base = new THREE.Color(hex);
  const pale = new THREE.Color(shade(hex, PALETTE.sand, 0.55));
  for (let i = 0; i < pos.count; i++) {
    const t = smooth01(0.030, 0.085, pos.getZ(i)) * smooth01(0.075, 0.030, pos.getY(i));
    const c = base.clone().lerp(pale, t * 0.75);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

function buildBoot(km, side) {
  const g = new THREE.Group();
  g.rotation.y = side * 0.46; // toes out (likeness pass): the sheet's boots angle out hard — the drawn footprint is ~0.25 m wide in front view
  const bootCol = new THREE.Color(PALETTE.hatBrown).multiplyScalar(0.78).getHex();
  const parts = [];
  const sole = ellipsoid(0.062, 0.014, 0.140, 16, 10); sole.translate(0, 0.014, 0.028);
  parts.push(colourise(sole, shade(bootCol, 0x000000, 0.3)));
  const upper = ellipsoid(0.062, 0.036, 0.124, 18, 12); upper.translate(0, 0.052, 0.018);
  parts.push(paintScuff(upper, bootCol));
  const toe = ellipsoid(0.064, 0.026, 0.056, 16, 10); toe.translate(0, 0.042, 0.092);
  parts.push(paintScuff(toe, bootCol));
  const heel = new THREE.BoxGeometry(0.052, 0.030, 0.042); heel.translate(0, 0.015, -0.066);
  parts.push(colourise(heel, shade(bootCol, 0x000000, 0.25)));
  const shaft = new THREE.CylinderGeometry(0.058, 0.062, 0.20, 14); shaft.translate(0, 0.185, -0.002);
  parts.push(colourise(shaft, bootCol));
  const boot = new THREE.Mesh(mergeGeos(parts), km.toon);
  g.add(boot);
  // Laces: four cross bars up the shaft front. HIS LEFT boot (side +1)
  // wears the rust-red replacement cord; the right boot keeps its dark
  // leather lace (the sheets drew both red — the brief says one).
  const laceHex = side > 0 ? PALETTE.rustLining : shade(PALETTE.hatBrown, 0x000000, 0.35);
  for (let i = 0; i < 4; i++) {
    const lace = new THREE.Mesh(
      colourise(new THREE.BoxGeometry(0.036, 0.005, 0.006), laceHex), km.toon);
    lace.position.set(0, 0.125 + i * 0.032, 0.0415);
    lace.rotation.z = (i % 2 ? -1 : 1) * 0.18;
    g.add(lace);
  }
  return g;
}

function buildLeg(km, side) {
  const group = new THREE.Group();
  const trouser = shade(PALETTE.hatBrown, PALETTE.oilcloth, 0.30);
  const cloth = sweepPath(
    [[0, 0, 0], [side * 0.004, -0.45, 0.008], [0, -0.80, 0.014]],
    prof([[0, 0.088], [0.10, 0.094], [0.28, 0.080], [0.47, 0.066], [0.62, 0.076], [0.82, 0.066], [1, 0.060]]), { rings: 16, radial: 14 });
  group.add(new THREE.Mesh(colourise(fixSweep(cloth), trouser, 0.03, 59 + side), km.toon));
  const boot = buildBoot(km, side);
  boot.position.y = -0.92;
  group.add(boot);
  return group;
}

// ---------------------------------------------------------------- assembly
export function createKeeper(textures = {}) {
  const km = makeKeeperMats(textures);
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);

  body.add(buildNeckAndTorso(km));
  const skirt = buildSkirt(km);
  body.add(skirt);
  const coil = buildCoil(km);
  body.add(coil);

  // Head: skull + face + hair + hat on the neck pivot.
  const headPivot = new THREE.Group();
  headPivot.position.y = HEAD_PIVOT_Y;
  const headLocal = HEAD_CY - HEAD_PIVOT_Y;
  const skull = new THREE.Mesh(sculptHeadGeometry(), km.head);
  skull.position.y = headLocal;
  headPivot.add(skull);
  const face = buildFace(km);
  face.position.y = headLocal;
  headPivot.add(face);
  const hair = new THREE.Mesh(buildHairGeo(), km.toon);
  hair.position.y = headLocal;
  headPivot.add(hair);
  const hat = buildHat(km);
  // Likeness pass: the brim plane (hat-local +0.030) must land at
  // head-local +0.090 — the sheet's brim rides just above the brow
  // line, with the tall dome above it (crown top at head-local
  // +0.261, total stack 1.861 m as measured).
  hat.position.y = headLocal + 0.060;
  headPivot.add(hat);
  body.add(headPivot);

  // Arms: rig.armL = AXE arm at +X (his left: patch, ring);
  //       rig.armR = LANTERN arm at -X (his right: palm scar).
  const armL = buildArm(km, +1, 'axe');
  armL.group.position.set(SHOULDER_X, SHOULDER_Y, 0);
  armL.group.rotation.z = 0.115; // A-line hang (likeness pass): the sheet's fists ride at ±0.36-0.38 m — the arms fall well away from the coat
  body.add(armL.group);
  const armR = buildArm(km, -1, 'lantern');
  armR.group.position.set(-SHOULDER_X, SHOULDER_Y, 0);
  armR.group.rotation.x = -0.25;
  armR.group.rotation.z = -0.115;
  body.add(armR.group);

  // Stance (likeness pass): the sheet's boots plant at ±0.20 m, wider
  // than the hips — legs splay ~4.6° from the hip (rotation.z survives
  // poseKeeper, which only drives rotation.x).
  const legL = buildLeg(km, -1); legL.position.set(-HIP_X, HIP_Y, 0); legL.rotation.z = -0.105; body.add(legL);
  const legR = buildLeg(km, +1); legR.position.set(HIP_X, HIP_Y, 0); legR.rotation.z = 0.105; body.add(legR);

  // Lantern: pivot at the lantern fist's grip pocket; the rebuilt
  // lantern's origin IS its bail apex (the grip point), at true
  // measured size — no rig scale, no offset.
  const lanternPivot = new THREE.Group();
  lanternPivot.position.set(armR.wrist.x, armR.wrist.y + GRIP_CY, armR.wrist.z + GRIP_CZ);
  const lantern = buildLantern(km);
  lanternPivot.add(lantern);
  // The lantern is a LIGHT (manual 7.1: every pool of light has a
  // registered source; 7.4: the night's brightness comes from point
  // sources, not ambient). Round 1's keeper carried a lamp that lit
  // nothing. Warm pool, palette lampWarm, seated at the glass centre;
  // it rides lanternPivot, so the existing swing draws its arc of
  // light (brief §2: the swinging lantern is the strongest dynamic
  // silhouette — at night, this is it). Fuel-driven radius is the
  // manual's full form and is logged as next-round debt in
  // SPEC-APPLIED §⑤; this round ships the constant grade.
  const lampLight = new THREE.PointLight(PALETTE.lampWarm, 2.0, 8.5, 2);
  lampLight.position.set(0, -0.345, 0); // the rebuilt globe's centre
  lanternPivot.add(lampLight);
  armR.group.add(lanternPivot);

  // Axe: origin on the axe fist's grip pocket, tilt shared with the fist.
  const axe = buildAxe(km);
  axe.position.set(armL.wrist.x, armL.wrist.y + GRIP_CY, armL.wrist.z + GRIP_CZ);
  axe.rotation.set(...AXE_TILT);
  armL.group.add(axe);

  // OUTLINE PASS: hulls go on last, over the finished figure (they
  // share geometry and local transforms, so posing carries them).
  addKeeperOutline(group, km);

  return {
    group, body, headPivot,
    armL: armL.group, armR: armR.group, legL, legR,
    skirt, lanternPivot, axe,
    position: group.position, pos: group.position,
    species: 'keeper',
    phase: Math.random() * 9, pose: 'idle',
    swingT: -1, buildT: -1, hitFlash: 0, lanternSwing: 0, swingHitDone: false,
    hp: 100, _skirtX: 0, _skirtV: 0,
    _flashMats: km.flash,
    // Verification handles (verify-design.mjs): the actual grip surfaces.
    gripTest: {
      axeFist: armL.hand.userData.fist, axeHandle: axe.userData.handle,
      lanternFist: armR.hand.userData.fist, lanternBail: lantern.userData.bail,
      lanternBailCurve: lantern.userData.bailCurve, lanternBailTube: lantern.userData.bailTube,
    },
    coil, headMesh: skull, lantern,
  };
}

// ---------------------------------------------------------------- crab
export function createCrab() {
  const mats = makeMats({});
  const spec = SPECIES.crab || {};
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);
  const rng = mulberry(1103);
  const shellHex = PALETTE.crabShell;

  // Shell: flattened hemisphere in three slope zones + rim teeth + skirt.
  const shell = new THREE.SphereGeometry(1, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2);
  {
    const p = shell.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y01 = p.getY(i); // 0..1 up the dome
      const band = y01 > 0.66 ? 1.0 : y01 > 0.33 ? 0.97 : 0.93;
      p.setX(i, p.getX(i) * band);
      p.setZ(i, p.getZ(i) * band);
    }
    shell.scale(0.55, 0.45, 0.425);
    shell.translate(0, 0.02, 0);
    shell.computeVertexNormals();
  }
  const shellParts = [colourise(shell, shellHex, 0.04, 201)];
  // Rim teeth: 12 small cones along the front half rim, shrinking rearward.
  for (let t = 0; t < 12; t++) {
    const a = (-0.85 + (t / 11) * 1.7);
    const s = 1 - Math.abs(t - 5.5) / 11;
    const tooth = new THREE.ConeGeometry(0.016 + 0.008 * s, 0.045 + 0.02 * s, 5);
    tooth.rotateX(0.5);
    tooth.translate(Math.sin(a) * 0.52, 0.06, Math.cos(a) * 0.40);
    shellParts.push(colourise(tooth, shade(shellHex, 0x1e2a30, 0.3), 0, 202));
  }
  // Skirt ring under the shell edge, hiding the leg roots. Elliptical
  // (z-scaled 0.425/0.55) so it tucks under the shell front and back.
  const skirt = new THREE.CylinderGeometry(0.50, 0.44, 0.08, 20, 1, true);
  skirt.scale(1, 1, 0.425 / 0.55);
  skirt.translate(0, 0.06, 0);
  shellParts.push(colourise(skirt, shade(shellHex, 0x1e2a30, 0.35), 0.03, 203));
  // Shell bumps + two groove arcs on the dome.
  for (let b = 0; b < 14; b++) {
    const a = rng() * Math.PI * 2, rr = rng() * 0.30;
    const bx = Math.cos(a) * rr, bz = Math.sin(a) * rr;
    const by = 0.02 + 0.45 * Math.sqrt(Math.max(0, 1 - (bx / 0.55) ** 2 - (bz / 0.425) ** 2));
    // Clamp the bump so its tip never exceeds the card's 0.47 total height.
    const bh = Math.min(0.02 + rng() * 0.012, Math.max(0.008, 0.47 - by));
    const bump = new THREE.ConeGeometry(0.010 + rng() * 0.010, bh, 5);
    bump.translate(bx, by, bz);
    shellParts.push(colourise(bump, shade(shellHex, 0x1e2a30, 0.2), 0, 204));
  }
  // Grooves: tubes laid on the dome surface at fixed height (an arc of the
  // ellipsoid's latitude), so they hug the shell instead of floating above it.
  function domeGroove(y, a0, a1) {
    const k = Math.sqrt(Math.max(0, 1 - ((y - 0.02) / 0.45) ** 2));
    const pts = [];
    for (let i = 0; i <= 20; i++) {
      const a = a0 + (a1 - a0) * (i / 20);
      pts.push(new THREE.Vector3(Math.cos(a) * 0.55 * k, y, Math.sin(a) * 0.425 * k));
    }
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 20, 0.006, 5, false);
  }
  shellParts.push(colourise(domeGroove(0.35, 0.77, 1.37), shade(shellHex, 0x1e2a30, 0.5), 0, 205));
  shellParts.push(colourise(domeGroove(0.35, Math.PI - 1.37, Math.PI - 0.77), shade(shellHex, 0x1e2a30, 0.5), 0, 206));
  body.add(new THREE.Mesh(mergeGeos(shellParts), mats.toon));

  // Eye stalks: two pivots so setEyes can fold them flat for day mode.
  const stalkL = new THREE.Group(), stalkR = new THREE.Group();
  for (const [pivot, sx] of [[stalkL, -1], [stalkR, 1]]) {
    pivot.position.set(sx * 0.12, 0.35, 0.30);
    const stalk = tubeBetween([0, 0, 0], [sx * 0.02, 0.085, 0.03], 0.010, 6);
    pivot.add(new THREE.Mesh(colourise(stalk, shellHex, 0.03, 206), mats.toon));
    const eye = new THREE.Mesh(ellipsoid(0.028, 0.028, 0.028).translate(sx * 0.02, 0.095, 0.032), mats.warm);
    pivot.add(eye);
    body.add(pivot);
  }

  // Claws: asymmetric by design (left 1.35x, blunt teeth; right slender).
  function buildClaw(side, scale) {
    const claw = new THREE.Group();
    claw.position.set(side * 0.45, 0.16, 0.32);
    const parts = [];
    const arm = tubeBetween([0, 0, 0], [side * 0.10, -0.04, 0.10], 0.030 * scale, 8);
    parts.push(colourise(arm, shellHex, 0.03, 207));
    const palm = ellipsoid(0.055 * scale, 0.045 * scale, 0.10 * scale);
    palm.translate(side * 0.12, -0.05, 0.16);
    parts.push(colourise(palm, shellHex, 0.03, 208));
    const fixed = new THREE.ConeGeometry(0.018 * scale, 0.09 * scale, 6);
    fixed.rotateX(Math.PI / 2 - 0.25);
    fixed.translate(side * 0.12, -0.05, 0.26);
    parts.push(colourise(fixed, shade(shellHex, 0x1e2a30, 0.25), 0, 209));
    claw.add(new THREE.Mesh(mergeGeos(parts), mats.toon));
    const mover = new THREE.Group();
    mover.position.set(side * 0.12, -0.03, 0.24);
    const finger = new THREE.ConeGeometry(0.014 * scale, 0.075 * scale, 6);
    finger.rotateX(Math.PI / 2 - 0.5);
    finger.translate(0, 0.01, 0.035);
    mover.add(new THREE.Mesh(colourise(finger, shade(shellHex, 0x1e2a30, 0.25), 0, 210), mats.toon));
    claw.add(mover);
    return { claw, mover };
  }
  const clawL = buildClaw(-1, 1.35);
  const clawR = buildClaw(1, 1.0);
  body.add(clawL.claw, clawR.claw);

  // Legs: 3 pairs (6 legs, GDD + card), three segments each, tips on a wide ellipse.
  function buildLegSide(side) {
    const legGroup = new THREE.Group();
    const parts = [];
    for (let l = 0; l < 3; l++) {
      const z = -0.28 + l * 0.28;
      const hip = [side * 0.35, 0.14, z];
      const knee = [side * 0.66, 0.10, z + 0.02];
      const ankle = [side * 0.86, 0.03, z];
      const tip = [side * 0.95, 0.005, z];
      parts.push(colourise(tubeBetween(hip, knee, 0.020, 6), shellHex, 0.03, 211));
      parts.push(colourise(tubeBetween(knee, ankle, 0.015, 6), shellHex, 0.03, 212));
      const tipCap = ellipsoid(0.022, 0.008, 0.010);
      tipCap.translate(tip[0], 0.008, tip[2]);
      parts.push(colourise(tipCap, shade(shellHex, 0x1e2a30, 0.3), 0, 213));
    }
    legGroup.add(new THREE.Mesh(mergeGeos(parts), mats.toon));
    return legGroup;
  }
  const legL = buildLegSide(-1);
  const legR = buildLegSide(1);
  body.add(legL, legR);

  const rig = {
    group, body, position: group.position, pos: group.position,
    species: 'crab', phase: 0, hitFlash: 0,
    hp: (spec && spec.hp) || 16,
    legL, legR, clawL: clawL.mover, clawR: clawR.mover,
    stalkL, stalkR,
    _flashMats: [mats.toon],
    setEyes(up) {
      const fold = up ? 0 : 1.25; // folded: stalk height 0.095*cos(1.25) = 0.030
      stalkL.rotation.x = fold;
      stalkR.rotation.x = fold;
    },
  };
  rig.setEyes(true);
  return rig;
}

// ---------------------------------------------------------------- stalker
export function createStalker() {
  const mats = makeMats({});
  const spec = SPECIES.stalker || {};
  const group = new THREE.Group();
  const body = new THREE.Group();
  // Hunch pivots at the hips (y 1.32), not at the ground: the upper body
  // (spine/head/reeds/arms) leans forward while the legs stay planted.
  const upper = new THREE.Group();
  upper.position.set(0, 1.32, 0);
  upper.rotation.x = 0.12; // hunched spine, total hunch ~15 deg with the bowed path
  body.add(upper);
  group.add(body);
  const rng = mulberry(90210);
  const hide = PALETTE.stalkerHide;

  // Spine: one bowed sweep, tapering 0.08 -> 0.035, hips to shoulders 2.22
  // (upper-local: subtract the 1.32 hip pivot).
  const spine = sweepPath(
    [[0, 0, 0], [0, 0.23, 0.03], [0, 0.46, 0.07], [0, 0.66, 0.10], [0, 0.90, 0.12]],
    [{ t: 0, r: 0.080 }, { t: 0.25, r: 0.070 }, { t: 0.5, r: 0.055 }, { t: 0.75, r: 0.045 }, { t: 1, r: 0.035 }],
    { rings: 14, radial: 12 },
  );
  colourise(spine, hide, 0.04, 221);
  upper.add(new THREE.Mesh(spine, mats.toon));

  // Head: small, bowed 0.45 rad, only two cold glow eyes.
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.90, 0.13);
  headPivot.rotation.x = 0.45;
  const skull = new THREE.Mesh(colourise(ellipsoid(0.07, 0.09, 0.10), hide, 0.03, 222), mats.toon);
  headPivot.add(skull);
  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(
      ellipsoid(0.012, 0.012, 0.008).translate(sx * 0.025, 0.01, 0.088),
      new THREE.MeshBasicMaterial({ color: 0x7fd8ff }),
    );
    headPivot.add(eye);
  }
  upper.add(headPivot);

  // Reed cloak: 16 tapered strips hanging from shoulders and head, staggered.
  const reedGroup = new THREE.Group();
  const reeds = [];
  for (let r = 0; r < 16; r++) {
    const a = (r / 16) * Math.PI * 2;
    const len = 0.5 + rng() * 0.6;
    const rad = 0.006 + rng() * 0.004;
    const reed = new THREE.ConeGeometry(rad, len, 5);
    reed.rotateX(Math.PI); // tip down
    const px = Math.cos(a) * 0.10, pz = Math.sin(a) * 0.08 - 0.02;
    reed.translate(px, 0.73 - len / 2, pz);
    reeds.push(colourise(reed, shade(hide, PALETTE.reed, 0.35), 0.03, 223));
  }
  reedGroup.add(new THREE.Mesh(mergeGeos(reeds), mats.toon));
  upper.add(reedGroup);

  // Arms: 1.30 m total (upper 0.70 + forearm 0.60), fingers of three thin cones.
  function buildStalkerArm(side) {
    const armGroup = new THREE.Group();
    armGroup.position.set(side * 0.13, 0.62, 0.10);
    const sweep = sweepPath(
      [[0, 0, 0], [side * 0.02, -0.70, 0.01], [side * 0.01, -1.30, 0.02]],
      [{ t: 0, r: 0.045 }, { t: 0.135, r: 0.052 }, { t: 0.297, r: 0.042 },
       { t: 0.459, r: 0.036 }, { t: 0.54, r: 0.034 }, { t: 0.678, r: 0.040 },
       { t: 0.816, r: 0.030 }, { t: 1, r: 0.024 }],
      { rings: 16, radial: 12 },
    );
    colourise(sweep, hide, 0.04, 224);
    armGroup.add(new THREE.Mesh(sweep, mats.toon));
    const fingers = [];
    for (let f = 0; f < 3; f++) {
      const fx = (f - 1) * 0.018;
      const fl = f === 1 ? 0.16 : 0.13;
      const finger = ellipsoid(0.007, fl / 2, 0.007);
      finger.translate(side * 0.01 + fx, -1.30 - fl / 2 + 0.02, 0.02);
      fingers.push(colourise(finger, hide, 0.03, 225));
    }
    armGroup.add(new THREE.Mesh(mergeGeos(fingers), mats.toon));
    return armGroup;
  }
  const armL = buildStalkerArm(-1);
  const armR = buildStalkerArm(1);
  upper.add(armL, armR);

  // Legs: long and thin, narrow stance (0.18 m), two-toe feet.
  function buildStalkerLeg(side) {
    const legGroup = new THREE.Group();
    legGroup.position.set(side * 0.09, 1.32, 0);
    const sweep = sweepPath(
      [[0, 0, 0], [0, -0.68, 0.01], [0, -1.30, 0.02]],
      [{ t: 0, r: 0.060 }, { t: 0.10, r: 0.066 }, { t: 0.30, r: 0.052 },
       { t: 0.512, r: 0.036 }, { t: 0.683, r: 0.048 }, { t: 0.85, r: 0.034 }, { t: 1, r: 0.026 }],
      { rings: 14, radial: 10 },
    );
    colourise(sweep, hide, 0.04, 226);
    legGroup.add(new THREE.Mesh(sweep, mats.toon));
    const toes = [];
    for (const tx of [-0.015, 0.015]) {
      const toe = ellipsoid(0.008, 0.008, 0.045);
      toe.translate(tx, -1.312, 0.06);
      toes.push(colourise(toe, hide, 0.03, 227));
    }
    // Ankle cap: closes the sweep's open bottom ring.
    const cap = ellipsoid(0.026, 0.02, 0.05);
    cap.translate(0, -1.30, 0.03);
    toes.push(colourise(cap, hide, 0.03, 228));
    legGroup.add(new THREE.Mesh(mergeGeos(toes), mats.toon));
    return legGroup;
  }
  const legL = buildStalkerLeg(-1);
  const legR = buildStalkerLeg(1);
  body.add(legL, legR);

  const rig = {
    group, body, upper, headPivot, reedGroup, armL, armR, legL, legR,
    position: group.position, pos: group.position,
    species: 'stalker', phase: 0, hitFlash: 0,
    hp: (spec && spec.hp) || 38,
    _flashMats: [mats.toon],
    setEyes() { /* eyes are always lit; no stalks to fold */ },
  };
  return rig;
}

// ---------------------------------------------------------------- heron
export function createHeron() {
  const mats = makeMats({});
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);
  const pale = PALETTE.heronPale;
  const edge = PALETTE.rock;

  // Body: horizontal spindle, flight direction +Z.
  const torso = new THREE.Mesh(colourise(ellipsoid(0.15, 0.17, 0.525), pale, 0.04, 241), mats.toon);
  body.add(torso);

  // Folded S neck: three segments pressed to the shoulders, never straight.
  const neckParts = [];
  const neckPts = [[0, 0.10, 0.30], [0, 0.17, 0.42], [0, 0.11, 0.48], [0, 0.13, 0.52]];
  for (let i = 0; i < neckPts.length - 1; i++) {
    neckParts.push(colourise(tubeBetween(neckPts[i], neckPts[i + 1], 0.035 - i * 0.003, 8), pale, 0.03, 242));
  }
  body.add(new THREE.Mesh(mergeGeos(neckParts), mats.toon));
  // Head + dagger beak + eye band + crest plumes.
  const headParts = [];
  headParts.push(colourise(ellipsoid(0.06, 0.05, 0.09).translate(0, 0.13, 0.55), pale, 0.03, 243));
  const beak = new THREE.ConeGeometry(0.02, 0.28, 6);
  beak.rotateX(Math.PI / 2);
  beak.translate(0, 0.13, 0.72);
  headParts.push(colourise(beak, shade(pale, 0x1e2a30, 0.5), 0, 244));
  const band = new THREE.BoxGeometry(0.10, 0.012, 0.05);
  band.translate(0, 0.145, 0.55);
  headParts.push(colourise(band, shade(pale, 0x1e2a30, 0.6), 0, 245));
  for (const sx of [-1, 1]) {
    const plume = new THREE.ConeGeometry(0.006, 0.16, 5);
    plume.rotateX(-Math.PI / 2 - 0.3);
    plume.translate(sx * 0.03, 0.15, 0.42);
    headParts.push(colourise(plume, shade(pale, 0x1e2a30, 0.5), 0, 246));
  }
  body.add(new THREE.Mesh(mergeGeos(headParts), mats.toon));

  // Wings: inner fan + outer segment + five separated primary feathers each.
  function buildWing(side) {
    const wing = new THREE.Group();
    wing.position.set(side * 0.10, 0.05, 0.05);
    const parts = [];
    const inner = ellipsoid(0.55, 0.03, 0.30);
    inner.translate(side * 0.28, 0, 0);
    parts.push(colourise(inner, pale, 0.04, 247));
    const outer = new THREE.BoxGeometry(0.75, 0.02, 0.26);
    outer.translate(side * 0.95, 0, -0.02);
    parts.push(colourise(outer, pale, 0.04, 248));
    wing.add(new THREE.Mesh(mergeGeos(parts), mats.toon));
    const feathers = [];
    for (let f = 0; f < 5; f++) {
      const feather = new THREE.BoxGeometry(0.25, 0.008, 0.035);
      feather.rotateY(side * (0.10 + f * 0.06));
      feather.translate(side * (1.40 + f * 0.02), 0, -0.02 - f * 0.045);
      feathers.push(colourise(feather, edge, 0.03, 249));
    }
    wing.add(new THREE.Mesh(mergeGeos(feathers), mats.toon));
    return wing;
  }
  const wingL = buildWing(-1);
  const wingR = buildWing(1);
  body.add(wingL, wingR);

  // Tail fan + trailing legs (0.85 m, 0.6 m past the tail).
  const tail = new THREE.BoxGeometry(0.30, 0.02, 0.18);
  tail.translate(0, 0, -0.55);
  body.add(new THREE.Mesh(colourise(tail, pale, 0.03, 250), mats.toon));
  const legs = [];
  for (const sx of [-1, 1]) {
    legs.push(colourise(tubeBetween([sx * 0.04, -0.05, -0.45], [sx * 0.04, -0.02, -1.25], 0.012, 6), pale, 0.03, 251));
    const toe = ellipsoid(0.010, 0.008, 0.03);
    toe.translate(sx * 0.04, -0.02, -1.27);
    legs.push(colourise(toe, shade(pale, 0x1e2a30, 0.4), 0, 252));
  }
  body.add(new THREE.Mesh(mergeGeos(legs), mats.toon));

  const rig = {
    group, body, wingL, wingR,
    position: group.position, pos: group.position,
    species: 'heron', phase: 0, hitFlash: 0,
    state: 'circle', circleT: 0, diveT: 0, attackT: 0,
    hp: 44,
    _flashMats: [mats.toon],
    setEyes() { /* far/mid档 only; no eye stalks */ },
  };
  return rig;
}

// ---------------------------------------------------------------- poses
export function poseKeeper(player, st, dt) {
  dt = dt || 0;
  if (!player || !st) return;
  const speed = st.speed || 0;
  const sf = Math.min(1, speed / 6.5);
  const phase = st.phase || 0;
  const body = player.body;
  const headPivot = player.headPivot;

  // Walk gait + bob + slight forward lean.
  player.legL.rotation.x = Math.sin(phase) * 0.45 * sf;
  player.legR.rotation.x = -Math.sin(phase) * 0.45 * sf;
  player.armL.rotation.x = -Math.sin(phase) * 0.4 * sf;
  player.armR.rotation.x = Math.sin(phase) * 0.25 * sf - 0.25;
  body.position.y = Math.abs(Math.cos(phase)) * 0.03 * sf;
  body.rotation.x = 0.06 * sf;
  body.rotation.y = 0;

  // Axe swing: raise the axe arm forward-up, body counter-rotate.
  if (st.swingT !== undefined && st.swingT >= 0) {
    const env = attackEnvelope(Math.min(1, st.swingT / 0.35), 0.35);
    player.armL.rotation.x = -2.0 * env;
    body.rotation.y = 0.25 * env;
  }
  // Build: both hands forward to the fence.
  if (st.buildT !== undefined && st.buildT >= 0) {
    const benv = Math.sin(Math.PI * Math.min(1, st.buildT / 0.9));
    player.armL.rotation.x = -1.1 * benv;
    player.armR.rotation.x = -1.1 * benv;
    body.rotation.x += 0.08 * benv;
  }
  // Hit: flinch, counter-rotated head.
  let headPitch = headStabilise(body.rotation.x);
  if (st.hitT !== undefined && st.hitT >= 0) {
    const henv = hitEnvelope(Math.min(1, st.hitT / 0.3), 0.3);
    body.rotation.x -= 0.18 * henv;
    headPitch -= 0.2 * henv;
  }
  headPivot.rotation.x = headPitch;

  // Skirt spring: lags the walk phase by ~0.6 rad, damped.
  const target = Math.sin(phase - 0.6) * 0.10 * sf;
  player._skirtV += ((target - player._skirtX) * 60 - player._skirtV * 9) * dt;
  player._skirtX += player._skirtV * dt;
  player.skirt.rotation.x = player._skirtX;
  player.skirt.rotation.z = Math.sin(phase) * 0.03 * sf;

  // Lantern pendulum, driven by main.js lanternSwing.
  const ls = player.lanternSwing || 0;
  player.lanternPivot.rotation.x = Math.sin(ls) * 0.18;
  player.lanternPivot.rotation.z = Math.sin(ls * 0.7) * 0.06;

  // Hit flash: warm white emissive, driven by main.js hitFlash.
  const flash = Math.max(0, player.hitFlash || 0);
  for (const m of player._flashMats || []) {
    m.emissive.setHex(0xffffff);
    m.emissiveIntensity = flash;
  }
}

export function poseThreat(rig, dt) {
  dt = dt || 0;
  if (!rig) return;
  const phase = rig.phase || 0;
  const flash = Math.max(0, rig.hitFlash || 0);
  for (const m of rig._flashMats || []) {
    m.emissive.setHex(0xffffff);
    m.emissiveIntensity = flash;
  }

  if (rig.species === 'crab') {
    rig.legL.rotation.z = Math.sin(phase) * 0.12;
    rig.legR.rotation.z = -Math.sin(phase) * 0.12;
    rig.body.position.y = Math.abs(Math.sin(phase)) * 0.02;
    const at = Math.min(1, (rig.attackT || 0) / 0.3);
    const env = attackEnvelope(at, 0.3);
    rig.clawL.rotation.x = -0.35 * env;
    rig.clawR.rotation.x = -0.35 * env;
  } else if (rig.species === 'stalker') {
    rig.legL.rotation.x = Math.sin(phase) * 0.55;
    rig.legR.rotation.x = -Math.sin(phase) * 0.55;
    rig.armL.rotation.x = Math.sin(phase) * 0.5;
    rig.armR.rotation.x = -Math.sin(phase) * 0.5;
    rig.reedGroup.rotation.x = Math.sin(phase - 0.6) * 0.08;
    const at = Math.min(1, (rig.attackT || 0) / 0.3);
    const env = attackEnvelope(at, 0.3);
    rig.armR.rotation.x = -1.6 * env;
  } else if (rig.species === 'heron') {
    const circle = rig.state === 'circle';
    const dive = rig.state === 'dive';
    const amp = circle ? 0.3 : 1;
    rig.wingL.rotation.z = Math.sin(phase) * 0.5 * amp;
    rig.wingR.rotation.z = -Math.sin(phase) * 0.5 * amp;
    if (dive) {
      rig.wingL.rotation.y = -0.5;
      rig.wingR.rotation.y = 0.5;
      rig.body.rotation.x = 0.5;
    } else {
      rig.wingL.rotation.y = 0;
      rig.wingR.rotation.y = 0;
      rig.body.rotation.x = 0;
    }
  }
}
