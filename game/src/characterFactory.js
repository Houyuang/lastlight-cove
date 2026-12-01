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
// SAMPLE-V3 PORT (2026-12-01, user decision): the keeper is rebuilt as a
// contemporary young man per the SAMPLE-V3 text record — 7.5 head-body,
// sculpted real face (brow / sockets / cheeks / jaw / chin + layered eyes +
// ridge-tip-wing nose + volume lips), geometric short hair (cap + strand
// clusters, side part), modern outfit (fitted jacket + white tee + jeans +
// layered sneakers), three-segment fingers, Adam's apple, wrist watch.
// Smooth PBR (MeshStandardMaterial, record roughness tiers + Fresnel rim);
// the toon gradientMap no longer applies to the keeper. Built from the
// SAMPLE-V3.md text record only — no sample code was read. The three
// species below are untouched, as are poseKeeper / poseThreat.
// Colours: PALETTE symbols first; outfit colours are the record's named
// palette (slate grey / off-white / indigo / grey-white shoes); hair is the
// record's verbatim #1E150F.
const SLATE = 0x5b6470;      // record: slate grey (jacket)
const OFFWHITE = 0xe8e2d4;   // record: off-white (white tee)
const INDIGO = 0x2e405e;     // record: indigo (jeans)
const SHOE_GREY = 0xb9bcbe;  // record: grey-white (sneaker knit)
const HAIR_HEX = 0x1e150f;   // record verbatim: dark brown-black #1E150F
const IRIS_HEX = 0x2e1c10;   // layered-eye implementation colour: deep brown iris

// Dimensions: 7.5 head-body (record: 1.8086 m total / 0.2376 m head / 7.61;
// ported at 1.80 / 0.24 / 7.50 so scene scale and pose anchors stay put).
const TOTAL_H = 1.80;
const HEAD_H = 0.24;
const HEAD_RX = 0.0848;  // record head width 0.1695
const HEAD_RY = HEAD_H / 2;
const HEAD_RZ = 0.1017;  // record head depth 0.2034
const CROWN_Y = TOTAL_H;
const HEAD_CY = CROWN_Y - HEAD_RY;   // head centre height
const HEAD_PIVOT_Y = 1.552;          // neck joint
const SHOULDER_Y = 1.452;
const SHOULDER_X = 0.172;
const HIP_Y = 0.90;
const HIP_X = 0.096;

// Grip pocket in hand-local space: the point a held handle's axis passes
// through. createKeeper places the axe shaft and the lantern bail apex
// exactly on it, and buildHand centres the sculpted fist on it, so the
// fist physically closes on the tool (RESCUE 2026-12-01: previously the
// tools were placed near the hand but never in it — the axe floated
// beside the arm and the palm slapped onto the lantern cap).
const GRIP_CY = -0.115, GRIP_CZ = 0.034;
// The axe's tilt in arm space (head forward, butt kicked out). Shared:
// buildHand basis-rotates the axe fist onto this exact haft direction.
const AXE_TILT = [0.28, 0, -0.06];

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
// RESCUE (2026-12-01): the geometric dot-face (bead eyes, floating lid
// slivers, blob brows) failed the magnified review. The features are now
// PAINTED: a procedurally drawn canvas texture — sclera + iris + pupil +
// lash line + shaped brows + lip colour + nose shading — in
// equirectangular UV space. sculptHeadGeometry assigns the skull UVs
// from the same projection, so feature placement is exact by
// construction. Zero external assets: drawn at build time, PALETTE only.
const FACE_TEX_W = 2048, FACE_TEX_H = 1024;

// Head-local (x, y) on the face -> canvas pixel, via the equirectangular
// projection of the ellipsoid direction (headSurfaceZ gives the surface).
// Canvas y is flipped against texture v (CanvasTexture flipY): the row
// for v is (1 - v) * H. Getting this wrong mirrors every feature about
// the eye line — brows land on the cheeks (caught in lab review).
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
  // -- complexion washes (the old paintHead zones, baked into the map) --
  wash(0.045, -0.018, 0.030, 0.024, 0xcf8f66, 0.30, 26);   // cheek warmth R
  wash(-0.045, -0.018, 0.030, 0.024, 0xcf8f66, 0.30, 26);  // cheek warmth L
  wash(0, -0.024, 0.016, 0.026, 0xcf8f66, 0.28, 22);       // nose warmth
  wash(0.0365, 0.004, 0.027, 0.016, 0x1e2a30, 0.13, 22);   // socket shade R
  wash(-0.0365, 0.004, 0.027, 0.016, 0x1e2a30, 0.13, 22);  // socket shade L
  wash(0, -0.098, 0.056, 0.020, 0x1e2a30, 0.10, 30);       // jaw shadow
  // -- stubble speckle on the jaw band (deterministic) --
  {
    const rng = mulberry(7);
    ctx.fillStyle = rgba(new THREE.Color(0x2a1c12), 1);
    for (let i = 0; i < 1100; i++) {
      const a = rng() * Math.PI * 2, rr = Math.sqrt(rng());
      const x = Math.cos(a) * rr * 0.050, y = -0.084 + Math.sin(a) * rr * 0.027;
      if (Math.abs(x) < 0.021 && y > -0.072 && y < -0.048) continue; // lips clear
      const [px, py] = faceUV(x, y);
      ctx.globalAlpha = 0.04 + rng() * 0.06;
      ctx.fillRect(px, py, 1.6, 1.6);
    }
    ctx.globalAlpha = 1;
  }
  // -- nose shading: side walls, nostrils, sub-nose shadow --
  ctx.lineCap = 'round';
  for (const sx of [-1, 1]) {
    const [nx0, ny0] = faceUV(sx * 0.0105, 0.006);
    const [nx1, ny1] = faceUV(sx * 0.0090, -0.022);
    ctx.save(); ctx.filter = 'blur(4px)';
    ctx.strokeStyle = rgba(ink, 0.17); ctx.lineWidth = 0.0042 * MX;
    ctx.beginPath(); ctx.moveTo(nx0, ny0); ctx.lineTo(nx1, ny1); ctx.stroke();
    ctx.restore();
    ell(sx * 0.0052, -0.0378, 0.0034, 0.0020, 'rgba(42,28,18,0.55)');
  }
  wash(0, -0.0408, 0.010, 0.0028, 0x1e2a30, 0.16, 5);
  // -- eyes: sclera almond, iris, pupil, highlights, lash + lid lines --
  const drawEye = (sx) => {
    const [cx, cy] = faceUV(sx * 0.0365, 0.002);
    const w = 0.0238 * MX, h = 0.0106 * MY;
    ctx.beginPath();
    ctx.moveTo(cx - w / 2, cy);
    ctx.quadraticCurveTo(cx, cy - h * 1.18, cx + w / 2, cy);
    ctx.quadraticCurveTo(cx, cy + h * 0.74, cx - w / 2, cy);
    ctx.closePath();
    ctx.fillStyle = '#f5f1ea'; ctx.fill();
    ctx.save(); ctx.clip();
    const ir = 0.0059 * MX;
    const ig = ctx.createRadialGradient(cx, cy, ir * 0.15, cx, cy, ir);
    ig.addColorStop(0, '#54341c'); ig.addColorStop(0.55, '#2e1c10'); ig.addColorStop(1, '#120b06');
    ctx.fillStyle = ig;
    ctx.beginPath(); ctx.arc(cx, cy + h * 0.03, ir, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(10,6,4,0.85)'; ctx.lineWidth = Math.max(1.5, 0.0009 * MX);
    ctx.beginPath(); ctx.arc(cx, cy + h * 0.03, ir - ctx.lineWidth / 2, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#060505';
    ctx.beginPath(); ctx.arc(cx, cy + h * 0.03, 0.0028 * MX, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.beginPath(); ctx.arc(cx - ir * 0.36, cy - ir * 0.34, 0.0016 * MX, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.beginPath(); ctx.arc(cx + ir * 0.30, cy + ir * 0.36, 0.0009 * MX, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.beginPath();
    ctx.moveTo(cx - w / 2, cy);
    ctx.quadraticCurveTo(cx, cy - h * 1.18, cx + w / 2, cy);
    ctx.strokeStyle = '#191008'; ctx.lineWidth = Math.max(2, 0.0021 * MX); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - w * 0.46, cy + h * 0.10);
    ctx.quadraticCurveTo(cx, cy + h * 0.74, cx + w * 0.46, cy + h * 0.10);
    ctx.strokeStyle = 'rgba(90,55,35,0.40)'; ctx.lineWidth = Math.max(1.2, 0.0008 * MX); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - w * 0.36, cy - h * 1.02);
    ctx.quadraticCurveTo(cx, cy - h * 1.55, cx + w * 0.36, cy - h * 1.02);
    ctx.strokeStyle = 'rgba(90,55,35,0.20)'; ctx.lineWidth = Math.max(1.2, 0.0009 * MX); ctx.stroke();
  };
  drawEye(1); drawEye(-1);
  // -- brows: tapered filled shapes (thick mid, arched, fine tail) --
  const drawBrow = (sx) => {
    const bx = sx * 0.0365, by = 0.0295, len = 0.0315, thick = 0.0054;
    const pts = [];
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      pts.push([
        bx + sx * (t - 0.5) * len,
        by + Math.sin(t * Math.PI) * 0.0028 - t * 0.0012,
        thick * (0.35 + 0.65 * Math.sin(Math.min(1, t * 1.15) * Math.PI * 0.72)) * (1 - 0.35 * t),
      ]);
    }
    ctx.beginPath();
    pts.forEach(([x, y, th], i) => { const [px, py] = faceUV(x, y + th / 2); i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); });
    for (let i = pts.length - 1; i >= 0; i--) { const [px, py] = faceUV(pts[i][0], pts[i][1] - pts[i][2] / 2); ctx.lineTo(px, py); }
    ctx.closePath();
    ctx.fillStyle = '#2a1c11'; ctx.fill();
  };
  drawBrow(1); drawBrow(-1);
  // -- lips: colour mass + mouth line + lower-lip light --
  ell(0, -0.0578, 0.0162, 0.0028, css(shade(PALETTE.skin, PALETTE.rustLining, 0.42)));
  ell(0, -0.0638, 0.0135, 0.0034, css(shade(PALETTE.skin, PALETTE.rustLining, 0.34)));
  {
    const [lx0, ly0] = faceUV(-0.0155, -0.0598);
    const [lx1, ly1] = faceUV(0.0155, -0.0598);
    const [lxc, lyc] = faceUV(0, -0.0588);
    ctx.strokeStyle = css(shade(PALETTE.skin, PALETTE.rustLining, 0.62));
    ctx.lineWidth = Math.max(1.5, 0.0015 * MX);
    ctx.beginPath(); ctx.moveTo(lx0, ly0); ctx.quadraticCurveTo(lxc, lyc, lx1, ly1); ctx.stroke();
  }
  wash(0, -0.0645, 0.007, 0.0016, 0xffffff, 0.10, 3);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

// Keeper materials: MeshStandardMaterial tiers from the record (skin 0.58 /
// hair 0.66 / jacket 0.92 / denim 0.88 / tee 0.95 / shoe knit 0.62 / metal
// 0.34 + metalness 0.88 / eye 0.14-0.25), Fresnel warm rim on skin + jacket.
function makeKeeperMats() {
  const skin = withRim(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.58, envMapIntensity: 0.30 }));
  // RESCUE: the skull wears the painted face texture (no vertex colours —
  // the map carries the complexion; paintHead's attribute is unused here).
  const skinHead = withRim(new THREE.MeshStandardMaterial({ map: buildFaceTexture(), roughness: 0.58, envMapIntensity: 0.30 }));
  const hair = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.66, envMapIntensity: 0.22 });
  const jacket = withRim(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }));
  const denim = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 });
  const tee = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  const shoe = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62 });
  const lip = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 });
  const eye = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.2, envMapIntensity: 1.2 });
  const metal = new THREE.MeshStandardMaterial({ color: 0xb9bec4, roughness: 0.34, metalness: 0.88 });
  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x3a3f45, roughness: 0.4, metalness: 0.85 });
  const strap = new THREE.MeshStandardMaterial({ color: 0x2a2320, roughness: 0.7 });
  const watchFace = new THREE.MeshStandardMaterial({ color: 0x14181c, roughness: 0.25, metalness: 0.3 });
  return { skin, skinHead, hair, jacket, denim, tee, shoe, lip, eye, metal, darkMetal, strap, watchFace };
}

// Sculpted skull: displacement field over the ellipsoid — forehead, brow
// ridge, nose bridge + tip mass, eye sockets, cheekbones, jaw angle,
// temples, chin. All offsets are metres on the finished head.
function sculptHeadGeometry() {
  const g = new THREE.SphereGeometry(1, 56, 40);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    // Cranium shaping: slimmer jaw, tapered back of head, chin forward.
    if (y < 0) {
      const k = -y;
      x *= (1 - 0.14 * k * k);
      if (z < 0) z *= (1 - 0.18 * k * k);
      else z += 0.03 * k * k;
    }
    const mx = x * HEAD_RX, my = y * HEAD_RY, mz = z * HEAD_RZ;
    let d = 0;
    const front = smooth01(0.02, 0.07, mz);
    // Forehead.
    d += 0.006 * gauss2(mx, my - 0.058, 0.034) * front;
    // Brow ridge: horizontal band, front only, fading at the sides.
    d += 0.0075 * smooth01(0.014, 0.024, my) * (1 - smooth01(0.036, 0.048, my)) * front * (1 - smooth01(0.055, 0.075, Math.abs(mx)));
    // Nose bridge: front centre strip from between the brows to the tip.
    const strip = 1 - smooth01(0.008, 0.016, Math.abs(mx));
    d += 0.011 * strip * (1 - smooth01(0.028, 0.042, my)) * smooth01(-0.045, -0.028, my) * front;
    // Nose tip mass.
    d += 0.013 * gauss2(mx, my + 0.026, 0.0125) * front;
    // Eye sockets: two shallow bowls.
    for (const sx of [-1, 1]) d -= 0.009 * gauss2(mx - sx * 0.0365, my - 0.002, 0.0135) * front;
    // Cheekbones.
    for (const sx of [-1, 1]) d += 0.008 * gauss2(mx - sx * 0.058, my + 0.012, 0.016) * front;
    // Jaw angle definition.
    for (const sx of [-1, 1]) d += 0.0035 * gauss2(mx - sx * 0.050, my + 0.074, 0.013);
    // Temples pull in slightly.
    for (const sx of [-1, 1]) d -= 0.004 * gauss2(mx - sx * 0.070, my - 0.030, 0.015);
    // Chin.
    d += 0.007 * gauss2(mx, my + 0.103, 0.013) * front;
    const len = Math.hypot(x, y, z) || 1;
    p.setXYZ(i, mx + (x / len) * d, my + (y / len) * d, mz + (z / len) * d);
  }
  g.computeVertexNormals();
  paintHead(g);
  // RESCUE: equirectangular UVs from the sculpted direction — the same
  // projection buildFaceTexture draws in, so the painted features land
  // exactly on the sculpted sockets / nose / lips.
  {
    const uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) {
      let dx = p.getX(i) / HEAD_RX, dy = p.getY(i) / HEAD_RY, dz = p.getZ(i) / HEAD_RZ;
      const l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l;
      uv[i * 2] = 0.5 + Math.atan2(dx, dz) / (Math.PI * 2);
      uv[i * 2 + 1] = 0.5 - Math.asin(Math.max(-1, Math.min(1, dy))) / Math.PI;
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  }
  return g;
}

// Per-vertex skin zoning (record: cheeks/nose warm, sockets shaded, jaw
// shadow, stubble zone deeper) over PALETTE.skin with a fine jitter.
function paintHead(geo) {
  const p = geo.attributes.position;
  const arr = new Float32Array(p.count * 3);
  const base = new THREE.Color(PALETTE.skin);
  const warm = new THREE.Color(shade(PALETTE.skin, 0xcf8f66, 0.45));
  const inkC = new THREE.Color(0x1e2a30);
  const stubC = new THREE.Color(shade(PALETTE.skin, 0x6a5138, 0.5));
  const rng = mulberry(11);
  const tmp = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const mx = p.getX(i), my = p.getY(i), mz = p.getZ(i);
    tmp.copy(base);
    if (mz > 0) {
      const wArm = Math.max(
        gauss2(mx, my + 0.026, 0.020),
        gauss2(mx - 0.045, my + 0.018, 0.024),
        gauss2(mx + 0.045, my + 0.018, 0.024));
      tmp.lerp(warm, 0.38 * wArm * smooth01(0.0, 0.04, mz));
    }
    for (const sx of [-1, 1]) tmp.lerp(inkC, 0.16 * gauss2(mx - sx * 0.0365, my - 0.002, 0.014));
    if (my < -0.07) tmp.lerp(inkC, 0.13 * smooth01(-0.07, -0.115, my) * (1 - smooth01(0.02, 0.06, mz)));
    tmp.lerp(stubC, 0.20 * gauss2(mx, my + 0.072, 0.030) * smooth01(0.03, 0.07, mz));
    const m = 1 + (rng() * 2 - 1) * 0.02;
    arr[i * 3] = Math.min(1, tmp.r * m);
    arr[i * 3 + 1] = Math.min(1, tmp.g * m);
    arr[i * 3 + 2] = Math.min(1, tmp.b * m);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

// Face geometry after the RESCUE: eyes, brows, nostrils and lip colour
// live in the painted face texture (buildFaceTexture); geometry keeps
// only what must have real volume — ears, nose tip + wings, volume lips
// (the texture's lip paint aligns with them by the same projection).
function buildFace(km) {
  const grp = new THREE.Group();
  const skinParts = [], lipParts = [];
  const skinTone = PALETTE.skin;
  const skinWarm = shade(PALETTE.skin, 0xcf8f66, 0.3);
  const skinDark = shade(PALETTE.skin, 0x1e2a30, 0.30);
  const lipHex = shade(PALETTE.skin, PALETTE.rustLining, 0.42);
  const lipDark = shade(PALETTE.skin, PALETTE.rustLining, 0.62);
  for (const sx of [-1, 1]) {
    // Ear: midline on the eye line, ~56 mm tall (record).
    skinParts.push(colourise(ellipsoid(0.0105, 0.027, 0.0165), skinTone, 0.02, 28).translate(sx * (HEAD_RX - 0.001), -0.004, 0));
    skinParts.push(colourise(ellipsoid(0.0055, 0.016, 0.007), skinDark, 0, 29).translate(sx * (HEAD_RX + 0.0035), -0.004, 0.004));
  }
  // Nose: tip + wings (bridge sculpted in the field; nostrils, side
  // shading and the sub-nose shadow are painted in the texture).
  const nzS = headSurfaceZ(0, -0.0275);
  skinParts.push(colourise(ellipsoid(0.0090, 0.0078, 0.008), skinWarm, 0.02, 30).translate(0, -0.0275, nzS + 0.0055));
  for (const sx of [-1, 1]) {
    skinParts.push(colourise(ellipsoid(0.0062, 0.0072, 0.0062), skinWarm, 0.02, 31).translate(sx * 0.0098, -0.0325, headSurfaceZ(sx * 0.0098, -0.0325) + 0.005));
  }
  // Lips: cupid-bow upper (two lobes) + lip line + full lower lip.
  const mzS = headSurfaceZ(0, -0.0585);
  for (const sx of [-1, 1]) {
    const lobe = colourise(ellipsoid(0.0092, 0.0034, 0.0036), lipHex, 0.02, 34);
    lobe.rotateZ(sx * 0.18);
    lobe.translate(sx * 0.0078, -0.0562, mzS + 0.0005);
    lipParts.push(lobe);
  }
  lipParts.push(colourise(ellipsoid(0.0168, 0.0016, 0.0032), lipDark, 0, 35).translate(0, -0.0598, mzS + 0.0005));
  lipParts.push(colourise(ellipsoid(0.0132, 0.0046, 0.0042), lipHex, 0.02, 36).translate(0, -0.0642, headSurfaceZ(0, -0.0642) + 0.0005));
  grp.add(new THREE.Mesh(mergeGeos(skinParts), km.skin));
  grp.add(new THREE.Mesh(mergeGeos(lipParts), km.lip));
  return grp;
}

// Hairline height (head-local metres) by azimuth: 0 = front, ±π = back.
// Record control points ported: front high forehead, temples recede,
// sides close above the ears, back closes low at the nape.
function hairlineY(az) {
  let t = 0.011 + 0.032 * Math.cos(az) + 0.005 * Math.cos(2 * az);
  const temple = Math.exp(-(((Math.abs(az) - 1.15) ** 2) / (2 * 0.35 * 0.35)));
  t += 0.016 * temple;
  return t;
}

// Hair: shaped cap shell + ~230 strand clusters with a side part
// (record: cap volume + clusters flowing off the part; no hat).
function buildHairGeo() {
  const parts = [];
  const cap = new THREE.SphereGeometry(1, 36, 20, 0, Math.PI * 2, 0, Math.PI * 0.62);
  const p = cap.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const theta = Math.acos(Math.min(1, Math.max(-1, y)));
    const az = Math.atan2(x, z);
    let nx = x * HEAD_RX * 1.065, ny = y * HEAD_RY * 1.058, nz = z * HEAD_RZ * 1.065;
    const rim = smooth01(0.80, 1.30, theta);
    if (rim > 0) {
      ny = ny + (hairlineY(az) - ny) * rim;
      // RESCUE: the rim fold stacks several rings at one height; at the
      // tighter 1.065 fit its seams showed the sculpted forehead (+6 mm)
      // through. Push the fold band radially out so it stays a shell.
      const push = 1 + 0.07 * rim;
      nx *= push; nz *= push;
    }
    p.setXYZ(i, nx, ny, nz);
  }
  cap.computeVertexNormals();
  parts.push(colourise(cap, HAIR_HEX, 0.03, 41));
  // Strand clusters: deterministic scatter over the cap, flow by region.
  // RESCUE: each strand's flow direction is projected onto the cap's
  // tangent plane (plus a small normal lift), so clusters lie along the
  // surface following the style instead of spiking straight out of the
  // shell (the "black bowl of sticks" defect). A slot over the side part
  // stays empty so the part reads as a real parting; ~28% of strands use
  // a warm mid-tone so the mass is not one flat black.
  const rng = mulberry(20240);
  const up = new THREE.Vector3(0, 1, 0);
  const HAIR_LIGHT = shade(HAIR_HEX, 0x6a4a2c, 0.38);
  const clusters = [];
  for (let i = 0; i < 340; i++) {
    const az = (rng() * 2 - 1) * Math.PI;
    const th = 0.18 + rng() * 1.05;
    const px = Math.sin(th) * Math.sin(az) * HEAD_RX * 1.068;
    const py = Math.cos(th) * HEAD_RY * 1.060;
    const pz = Math.sin(th) * Math.cos(az) * HEAD_RZ * 1.068;
    if (py < hairlineY(az) + 0.004) continue;
    if (th < 0.95 && Math.abs(px - 0.016) < 0.0035) continue; // the parting slot
    const sideSign = px >= 0.016 ? 1 : -1; // side part at x = +0.016
    const frontness = Math.cos(az);
    let flow;
    if (th < 0.85) flow = new THREE.Vector3(sideSign * 0.80, -0.22, -0.52);              // crown: off the part, back-down
    else if (frontness > 0.45) flow = new THREE.Vector3(sideSign * 0.28, 0.30, -0.88);   // front: swept up-back
    else if (frontness < -0.45) flow = new THREE.Vector3(sideSign * 0.15, -0.95, -0.28); // back: falls down
    else flow = new THREE.Vector3(sideSign * 0.32, -0.92, -0.16);                       // sides: tight down
    flow.x += (rng() * 2 - 1) * 0.07;
    flow.y += (rng() * 2 - 1) * 0.05;
    flow.z += (rng() * 2 - 1) * 0.07;
    const n = new THREE.Vector3(px / (HEAD_RX * HEAD_RX), py / (HEAD_RY * HEAD_RY), pz / (HEAD_RZ * HEAD_RZ)).normalize();
    const tan = flow.clone().addScaledVector(n, -flow.dot(n));
    if (tan.lengthSq() < 1e-4) tan.copy(flow);
    const dir = tan.normalize().addScaledVector(n, 0.38).normalize();
    const len = 0.016 + rng() * 0.020 + (frontness < -0.45 ? 0.006 : 0);
    const geo = new THREE.CylinderGeometry(0.0012, 0.0026, len, 4);
    geo.translate(0, len / 2, 0);
    geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, dir));
    geo.translate(px, py, pz);
    clusters.push([geo, rng() < 0.28 ? HAIR_LIGHT : HAIR_HEX]);
  }
  // Hairline row: extra short clusters along the front/side rim so the
  // cap edge never reads as one hard line.
  for (let i = 0; i < 44; i++) {
    const az = (rng() * 2 - 1) * 1.9;
    const th = 1.02 + rng() * 0.30;
    const px = Math.sin(th) * Math.sin(az) * HEAD_RX * 1.070;
    const py = Math.cos(th) * HEAD_RY * 1.062;
    const pz = Math.sin(th) * Math.cos(az) * HEAD_RZ * 1.070;
    if (py < hairlineY(az) - 0.002) continue;
    const sideSign = px >= 0.016 ? 1 : -1;
    const frontness = Math.cos(az);
    const flow = frontness > 0.45
      ? new THREE.Vector3(sideSign * 0.22, 0.05, -0.92)
      : new THREE.Vector3(sideSign * 0.30, -0.90, -0.20);
    flow.x += (rng() * 2 - 1) * 0.07;
    const n = new THREE.Vector3(px / (HEAD_RX * HEAD_RX), py / (HEAD_RY * HEAD_RY), pz / (HEAD_RZ * HEAD_RZ)).normalize();
    const tan = flow.clone().addScaledVector(n, -flow.dot(n));
    if (tan.lengthSq() < 1e-4) tan.copy(flow);
    const dir = tan.normalize().addScaledVector(n, 0.38).normalize();
    const len = 0.012 + rng() * 0.009;
    const geo = new THREE.CylinderGeometry(0.0012, 0.0025, len, 4);
    geo.translate(0, len / 2, 0);
    geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, dir));
    geo.translate(px, py, pz);
    clusters.push([geo, HAIR_HEX]);
  }
  // Sideburns: short tight clusters in front of the ears.
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      const len = 0.016 + rng() * 0.008;
      const geo = new THREE.CylinderGeometry(0.0015, 0.0030, len, 4);
      geo.translate(0, len / 2, 0);
      const dir = new THREE.Vector3(sx * 0.10, -1, 0.12).normalize();
      geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, dir));
      geo.translate(sx * (HEAD_RX * 1.03), 0.016 - i * 0.0022, 0.030 - i * 0.0012);
      clusters.push([geo, HAIR_HEX]);
    }
  }
  for (const [c, hex] of clusters) parts.push(colourise(c, hex, 0.04, 43));
  // Frontal patch: a thin shell strip over the centre of the rim fold
  // (az ±0.55, theta 0.98..1.36). Even pushed out, the fold's deepest
  // seam at the centre hairline showed a sliver of sculpted forehead;
  // the patch covers it, its lower edge hidden under the hairline row.
  {
    const patch = new THREE.SphereGeometry(1, 16, 5, Math.PI / 2 - 0.65, 1.30, 0.98, 0.38);
    const pp = patch.attributes.position;
    for (let i = 0; i < pp.count; i++) {
      pp.setXYZ(i, pp.getX(i) * HEAD_RX * 1.075, pp.getY(i) * HEAD_RY * 1.068, pp.getZ(i) * HEAD_RZ * 1.075);
    }
    patch.computeVertexNormals();
    parts.push(colourise(patch, HAIR_HEX, 0.03, 44));
  }
  return mergeGeos(parts);
}

// Neck lathe (throat-true radii) — trapezius slopes and the Adam's apple
// are separate pieces added in createKeeper.
function buildNeckGeo() {
  const pts = [
    new THREE.Vector2(0.038, 0.00),
    new THREE.Vector2(0.041, 0.05),
    new THREE.Vector2(0.044, 0.10),
    new THREE.Vector2(0.047, 0.15),
    new THREE.Vector2(0.062, 0.20),
  ];
  const g = new THREE.LatheGeometry(pts, 20);
  g.translate(0, 1.40, 0);
  g.computeVertexNormals();
  return colourise(g, PALETTE.skin, 0.02, 51);
}

// RESCUE: the tee opening as a true V panel — point at the zipper top
// (y 1.430), widening to the collar (y 1.510) — with vertex-colour inner
// shadow along both slanted edges and under the collar, so it reads as
// an opening with depth. The old lathe sector was a straight-edged
// rectangle that read as a sticker pasted on the chest. The panel lies
// on the jacket's front surface (same profile table as buildTorso).
function buildTeeVPanel() {
  const prof = [[0.94, 0.148], [0.98, 0.152], [1.06, 0.146], [1.16, 0.136], [1.26, 0.142], [1.36, 0.156], [1.44, 0.154], [1.50, 0.136], [1.545, 0.058]];
  const rAt = (y) => {
    for (let i = 0; i < prof.length - 1; i++) {
      const [y0, r0] = prof[i], [y1, r1] = prof[i + 1];
      if (y >= y0 && y <= y1) return r0 + (r1 - r0) * ((y - y0) / (y1 - y0));
    }
    return 0.1;
  };
  const NX = 10, NY = 12;
  const pos = [], col = [], uvA = [], idx = [];
  const base = new THREE.Color(OFFWHITE);
  const shadow = new THREE.Color(shade(OFFWHITE, 0x1e2a30, 0.52));
  const tmp = new THREE.Color();
  for (let j = 0; j <= NY; j++) {
    const t = j / NY;                    // 0 = V point (bottom), 1 = collar (top)
    const y = 1.430 + t * 0.080;
    const halfW = 0.0035 + (0.0465 - 0.0035) * Math.pow(t, 0.85);
    const r = rAt(y);
    for (let i = 0; i <= NX; i++) {
      const s = i / NX;
      const x = (s * 2 - 1) * halfW;
      const z = 0.74 * r * Math.sqrt(Math.max(0.02, 1 - (x / r) ** 2)) + 0.0012;
      pos.push(x, y, z);
      const edge = Math.min(s, 1 - s) * 2 * halfW;   // metres to nearest slanted edge
      let k = 0;
      if (edge < 0.007) k = Math.max(k, 0.85 * (1 - edge / 0.007));
      if (t > 0.85) k = Math.max(k, 0.55 * (t - 0.85) / 0.15);
      tmp.copy(base).lerp(shadow, k);
      col.push(tmp.r, tmp.g, tmp.b);
      uvA.push(s, t);
    }
  }
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
    const a = j * (NX + 1) + i, b = a + NX + 1;
    idx.push(a, a + 1, b, a + 1, b + 1, b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvA, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Torso: fitted outdoor jacket (lathe, waist in, ribbed hem + collar,
// draped hood, 13-segment zipper + metal pull, two side zip pockets)
// over a white tee (neck ring + front V panel). Record outfit, verbatim
// structure; slate / off-white from the record's named palette.
function buildTorso(km) {
  const grp = new THREE.Group();
  const prof = [[0.94, 0.148], [0.98, 0.152], [1.06, 0.146], [1.16, 0.136], [1.26, 0.142], [1.36, 0.156], [1.44, 0.154], [1.50, 0.136], [1.545, 0.058]];
  const frontZ = (y) => {
    for (let i = 0; i < prof.length - 1; i++) {
      const [y0, r0] = prof[i], [y1, r1] = prof[i + 1];
      if (y >= y0 && y <= y1) return (r0 + (r1 - r0) * ((y - y0) / (y1 - y0))) * 0.74;
    }
    return 0.1;
  };
  const jg = new THREE.LatheGeometry(prof.map(([y, r]) => new THREE.Vector2(r, y)), 28);
  jg.scale(1, 1, 0.74);
  jg.computeVertexNormals();
  const slateParts = [colourise(jg, SLATE, 0.04, 61)];
  const hem = new THREE.CylinderGeometry(0.1505, 0.152, 0.045, 24, 1, true);
  hem.scale(1, 1, 0.74);
  hem.translate(0, 0.9625, 0);
  slateParts.push(colourise(hem, shade(SLATE, 0x1e2a30, 0.22), 0.02, 62));
  const collar = new THREE.TorusGeometry(0.060, 0.0155, 10, 24);
  collar.rotateX(Math.PI / 2);
  collar.scale(1, 1, 0.82);
  collar.translate(0, 1.530, 0);
  slateParts.push(colourise(collar, shade(SLATE, 0x1e2a30, 0.28), 0.02, 63));
  const hood = ellipsoid(0.098, 0.068, 0.048);
  hood.translate(0, 1.498, -0.072);
  slateParts.push(colourise(hood, shade(SLATE, 0x1e2a30, 0.18), 0.02, 64));
  const hoodLip = ellipsoid(0.104, 0.048, 0.030);
  hoodLip.translate(0, 1.470, -0.084);
  slateParts.push(colourise(hoodLip, shade(SLATE, 0x1e2a30, 0.10), 0.02, 65));
  grp.add(new THREE.Mesh(mergeGeos(slateParts), km.jacket));
  // White tee: neck ring + V panel proud of the jacket chest.
  const teeParts = [];
  const ring = new THREE.TorusGeometry(0.047, 0.0085, 8, 20);
  ring.rotateX(Math.PI / 2);
  ring.scale(1, 1, 0.85);
  ring.translate(0, 1.524, 0);
  teeParts.push(colourise(ring, OFFWHITE, 0.02, 66));
  teeParts.push(buildTeeVPanel());
  grp.add(new THREE.Mesh(mergeGeos(teeParts), km.tee));
  // Zipper: teeth run up the front to the V point, with short teeth
  // following both slanted edges of the opening; metal pull at the top.
  const teeth = [];
  for (let s = 0; s < 17; s++) {
    const y = 0.978 + s * 0.0286;
    const t = new THREE.BoxGeometry(0.015, 0.020, 0.0035);
    t.translate(0, y, frontZ(y) + 0.0018);
    teeth.push(t);
  }
  for (const sx of [-1, 1]) {
    for (let s = 0; s < 4; s++) {
      const t = (s + 0.5) / 4;
      const y = 1.438 + t * 0.064;
      const x = sx * (0.006 + t * 0.037);
      const tooth = new THREE.BoxGeometry(0.011, 0.017, 0.003);
      tooth.rotateY(sx * -0.30);
      tooth.rotateZ(sx * -0.53);
      tooth.translate(x, y, frontZ(y) * (1 - 0.55 * (x / 0.145) ** 2) + 0.0018);
      teeth.push(tooth);
    }
  }
  grp.add(new THREE.Mesh(mergeGeos(teeth), km.darkMetal));
  const pull = new THREE.Mesh(new THREE.BoxGeometry(0.009, 0.022, 0.003).rotateX(0.25).translate(0, 1.442, frontZ(1.442) + 0.006), km.metal);
  grp.add(pull);
  // Side zip pockets: angled dark slits + the jacket's lower front.
  const pockets = [];
  for (const sx of [-1, 1]) {
    const pk = new THREE.BoxGeometry(0.052, 0.009, 0.0035);
    pk.rotateZ(sx * 0.45);
    pk.rotateY(sx * -0.35);
    pk.translate(sx * 0.104, 1.055, 0.0775);
    pockets.push(pk);
  }
  grp.add(new THREE.Mesh(mergeGeos(pockets), km.darkMetal));
  return grp;
}

// Whole-arm sweep profile: deltoid peak inside the profile, forearm peak
// at 30% of the forearm (record limb numbers), no separate shoulder ball.
const ARM_PROFILE_V3 = [
  { t: 0, r: 0.050 }, { t: 0.13, r: 0.062 }, { t: 0.30, r: 0.047 },
  { t: 0.48, r: 0.041 }, { t: 0.64, r: 0.046 }, { t: 0.82, r: 0.036 }, { t: 1, r: 0.027 },
];

// A hand: palm + wrist as ONE lathe volume, thenar/hypothenar mounds,
// plus one of two hand ends:
//  * GRIP (axe / lantern): a single SCULPTED FIST volume — see
//    buildFistGeo. The rescue round's wrap-arc jointed fingers were
//    geometrically closed on the handle yet read as a fractured bone
//    claw in close-up (thin tubes, ball joints, splayed tips), and the
//    wrap plane assumed an X-axis handle while the axe haft actually
//    runs near-vertical through the pocket. A fist is a volume, not a
//    chain: bulges + shaded grooves suggest the four curled fingers,
//    a tapered thumb sweeps diagonally across the front, and the
//    handle passes through the mass and emerges at both ends.
//  * RELAXED: jointed fingers rebuilt as smooth tapered sweeps at
//    near-human thickness — no ball joints, no splay, tips aligned.
// Palm faces +Z, fingers reach -Y. Hand parts use a single skin volume
// family and zero colour jitter (jitter drew seams on part boundaries).
const FINGER_X = [-0.0235, -0.0078, 0.0078, 0.0235];
const GROOVE_X = [-0.0157, 0, 0.0157];
const FIST_R = [0.0415, 0.0375, 0.0315]; // canonical fist half extents

// The fist volume, in canonical grip space: origin at the grip pocket,
// handle along +X, finger backs facing +Z, palm behind (-Z). A unit
// sphere is scaled to the fist ellipsoid, then displaced: four finger
// bulges on the front face, three grooves between them (indented AND
// darkened — a toon/standard material needs the colour groove to read
// the separation), a knuckle ridge along the top-front, fingertips
// tucked at the lower front, pinky end (-X... +X holds the shortest
// finger in this model's layout) tapered, palm side flattened.
function buildFistGeo(side) {
  const g = new THREE.SphereGeometry(1, 36, 26);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  const groove = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    let x = v.x * FIST_R[0], y = v.y * FIST_R[1], z = v.z * FIST_R[2];
    const front = Math.max(0, v.z); // 0 at the equator, 1 at the +Z pole
    const wy = smooth01(-0.034, -0.020, y) * (1 - smooth01(0.022, 0.034, y));
    let gv = 0, bv = 0;
    for (const gx of GROOVE_X) { const d = (x - gx) / 0.0038; gv += Math.exp(-d * d); }
    for (const fx of FINGER_X) { const d = (x - fx) / 0.0088; bv += Math.exp(-d * d); }
    gv = Math.min(1, gv); bv = Math.min(1, bv);
    z += (0.0042 * bv - 0.0066 * gv) * front * wy;
    const kd = (y - 0.016) / 0.008; // knuckle ridge, top-front
    z += 0.0022 * Math.exp(-kd * kd) * front;
    z -= 0.0035 * (1 - smooth01(-0.030, -0.014, y)) * front; // fingertips tuck under
    if (v.z < 0) z *= 0.90; // flatter palm side
    const taper = 1 - 0.10 * smooth01(0.018, 0.040, x); // pinky-end taper
    y *= taper; z *= taper;
    groove[i] = gv * front * wy;
    p.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  // Paint: skin, groove cores darkened toward the lining tone, no jitter.
  const base = new THREE.Color(PALETTE.skin);
  const dark = new THREE.Color(shade(PALETTE.skin, PALETTE.rustLining, 0.45));
  const col = new Float32Array(p.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    c.copy(base).lerp(dark, Math.min(1, groove[i]));
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

// The gripping thumb: ONE tapered solid lying diagonally across the
// front of the fist, root low on the thumb side, tip crossing over the
// index/middle bulges — a power grip's thumb, not a cross pin. Built
// as a vertex-tapered ellipsoid (a closed surface): two sweep-tube
// attempts failed here — wherever the tube crossed the fist's surface
// at a shallow angle, the rim shader lit the thin emerging slice as a
// pale fin on the silhouette (thumb-less A/B render proved the tube
// was the artifact). The ellipsoid emerges only through the FRONT
// face, at a steep angle, everywhere along its length.
function buildFistThumb(side) {
  const th = -side; // thumb toward the midline
  const g = new THREE.SphereGeometry(1, 22, 16);
  g.scale(0.0245, 0.0100, 0.0078);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    // Taper toward the tip (+X local end): cross-section shrinks 38%.
    const k = 1 - 0.38 * smooth01(0.0, 0.0245, v.x);
    p.setXYZ(i, v.x, v.y * k, v.z * k);
  }
  g.computeVertexNormals();
  // Long axis onto the front-face diagonal (root -> tip direction).
  const ang = Math.atan2(0.032, -th * 0.034);
  g.rotateZ(ang);
  g.translate(th * 0.007, -0.002, 0.0275);
  return colourise(g, PALETTE.skin, 0, 131);
}

// Assemble the fist in canonical space. No separate thumb nail: as a
// proud ellipsoid it read as a stuck-on dot at close range; the groove
// shading carries the finger read on its own.
function buildFist(km, side) {
  const grp = new THREE.Group();
  grp.add(new THREE.Mesh(mergeGeos([buildFistGeo(side), buildFistThumb(side)]), km.skin));
  return grp;
}

function buildHand(km, side, gripKind) {
  const grp = new THREE.Group();
  const skinParts = [], nailParts = [];
  const palmPts = [
    [0.0160, -0.108], [0.0245, -0.098], [0.0290, -0.074], [0.0305, -0.045],
    [0.0275, -0.020], [0.0215, 0.004], [0.0200, 0.020], [0.0205, 0.034],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const palm = new THREE.LatheGeometry(palmPts, 22);
  palm.scale(1, 1, 0.62);
  palm.computeVertexNormals();
  skinParts.push(colourise(palm, PALETTE.skin, 0, 91));
  const thSign = -side; // thumb toward the midline, palm forward
  // Mounds sit mostly INSIDE the palm volume (proud by ~3 mm only) so
  // they read as palm flesh, not as balls glued onto the surface.
  const thenar = ellipsoid(0.0120, 0.023, 0.0100);
  thenar.translate(thSign * 0.0195, -0.048, 0.002);
  skinParts.push(colourise(thenar, PALETTE.skin, 0, 93));
  const hypo = ellipsoid(0.0095, 0.020, 0.0085);
  hypo.translate(-thSign * 0.0200, -0.050, 0.001);
  skinParts.push(colourise(hypo, PALETTE.skin, 0, 94));

  if (gripKind) {
    // ---- sculpted fist, oriented onto the tool's handle axis ----
    const fist = buildFist(km, side);
    if (gripKind === 'axe') {
      // Canonical +X must lie on the axe haft: the haft direction in
      // hand space is the axe's own tilt (AXE_TILT) applied to +Y.
      const d = new THREE.Vector3(0, 1, 0).applyEuler(new THREE.Euler(...AXE_TILT)).normalize();
      const zA = new THREE.Vector3(0, 0, 1).addScaledVector(d, -d.z).normalize();
      const yA = new THREE.Vector3().crossVectors(zA, d);
      fist.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(d, yA, zA));
      fist.position.set(0, GRIP_CY, GRIP_CZ);
    } else {
      // Lantern: the bail already runs along X at the pocket. Lift the
      // mass a touch so the wire sits in the finger curl, knuckles above.
      fist.position.set(0, GRIP_CY + 0.004, GRIP_CZ - 0.002);
    }
    grp.add(new THREE.Mesh(mergeGeos(skinParts), km.skin));
    grp.add(fist);
    if (side < 0) grp.add(buildWatch(km));
    return grp;
  }

  // ---- relaxed hand: smooth tapered finger sweeps, no ball joints ----
  const fingers = [
    { x: -0.0235, total: 0.079, s: 0.96 }, { x: -0.0078, total: 0.085, s: 1.0 },
    { x: 0.0078, total: 0.076, s: 0.97 }, { x: 0.0235, total: 0.060, s: 0.88 },
  ];
  const relaxed = [0.32, 0.50, 0.66]; // cumulative direction angles
  for (let f = 0; f < 4; f++) {
    const { x, total, s } = fingers[f];
    const fan = (f - 1.5) * 0.014; // near-parallel, slight natural fan
    const segs = [total * 0.44, total * 0.32, total * 0.24];
    const joints = [[x, -0.098, 0.006]];
    let jx = x, jy = -0.098, jz = 0.006, tipA = 0;
    for (let sg = 0; sg < 3; sg++) {
      const A = relaxed[sg];
      jx += fan * segs[sg] * 0.5;
      jy -= Math.cos(A) * segs[sg];
      jz += Math.sin(A) * segs[sg];
      joints.push([jx, jy, jz]);
      tipA = A;
    }
    // Subdivide the joint polyline so the sweep bends at the knuckles
    // instead of kinking around exposed joint balls.
    const path = [joints[0]];
    for (let sg = 0; sg < 3; sg++) {
      const a = joints[sg], b = joints[sg + 1];
      path.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], b);
    }
    const r0 = 0.0088 * s;
    const profile = [
      { t: 0, r: 0.0020 }, { t: 0.08, r: r0 }, { t: 0.30, r: r0 * 0.95 }, { t: 0.55, r: 0.0078 * s },
      { t: 0.80, r: 0.0066 * s }, { t: 0.93, r: 0.0052 * s }, { t: 1, r: 0.0016 },
    ];
    skinParts.push(colourise(sweepPath(path, profile, { rings: 24, radial: 11 }), PALETTE.skin, 0, 95));
    // Nail just behind the fingertip, on the back of the last segment.
    const tip = joints[3];
    const nail = ellipsoid(0.0052, 0.0068, 0.0020);
    nail.rotateX(Math.PI - tipA);
    nail.translate(tip[0], tip[1] + Math.cos(tipA) * 0.004, tip[2] - Math.sin(tipA) * 0.004 - 0.001);
    nailParts.push(colourise(nail, shade(PALETTE.skin, PALETTE.rustLining, 0.30), 0, 96));
  }
  // Thumb: one tapered sweep, opposed and relaxed.
  const tb = [thSign * 0.026, -0.040, 0.008];
  const tm = [tb[0] + thSign * 0.014, tb[1] - 0.026, tb[2] + 0.010];
  const tt = [tm[0] - thSign * 0.004, tm[1] - 0.022, tm[2] + 0.012];
  const thumbProfile = [
    { t: 0, r: 0.0016 }, { t: 0.10, r: 0.0095 }, { t: 0.45, r: 0.0092 }, { t: 0.78, r: 0.0078 }, { t: 1, r: 0.0018 },
  ];
  skinParts.push(colourise(sweepPath([tb, [(tb[0] + tm[0]) / 2, (tb[1] + tm[1]) / 2, (tb[2] + tm[2]) / 2], tm, [(tm[0] + tt[0]) / 2, (tm[1] + tt[1]) / 2, (tm[2] + tt[2]) / 2], tt], thumbProfile, { rings: 20, radial: 11 }), PALETTE.skin, 0, 97));
  const tnail = ellipsoid(0.0056, 0.0072, 0.0020);
  tnail.rotateX(0.9);
  tnail.translate(tt[0], tt[1] + 0.002, tt[2] - 0.004);
  nailParts.push(colourise(tnail, shade(PALETTE.skin, PALETTE.rustLining, 0.30), 0, 99));
  grp.add(new THREE.Mesh(mergeGeos(skinParts), km.skin));
  grp.add(new THREE.Mesh(mergeGeos(nailParts), km.lip));
  if (side < 0) grp.add(buildWatch(km));
  return grp;
}

// Wrist watch (record: left wrist). RESCUE: the strap is an ellipse
// fitted to the lathe wrist (x r 0.0255 / z r 0.0158 at hand-local
// y -0.012) and the case sits flat on the DORSAL side — the old design
// mounted the case on an X-axis stalk beside the wrist, where it read
// as a black bolt / floating ring in every close-up.
function buildWatch(km) {
  const grp = new THREE.Group();
  const strapGeo = new THREE.TorusGeometry(0.0258, 0.0048, 8, 22).rotateX(Math.PI / 2);
  strapGeo.scale(1, 1, 0.62);
  const strap = new THREE.Mesh(strapGeo, km.strap);
  strap.position.y = -0.012;
  grp.add(strap);
  const caseMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.0138, 0.0138, 0.0062, 20).rotateX(Math.PI / 2).translate(0, -0.012, -0.0168), km.metal);
  grp.add(caseMesh);
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.0112, 20).rotateY(Math.PI).translate(0, -0.012, -0.0200), km.watchFace);
  grp.add(face);
  return grp;
}

// One arm: jacket sleeve sweep + ribbed cuff + hand, in shoulder-local
// space. Shoulder at the group origin, arm hanging down -Y.
function buildArm(km, side, gripKind) {
  const group = new THREE.Group();
  const path = [[side * -0.055, 0.040, 0], [side * 0.002, -0.10, 0.002], [side * 0.030, -0.31, 0.008], [side * 0.016, -0.615, 0.020]];
  const sweep = sweepPath(path, ARM_PROFILE_V3, { rings: 18, radial: 20 });
  colourise(sweep, SLATE, 0.04, 101);
  const parts = [sweep];
  const cuff = new THREE.TorusGeometry(0.0278, 0.0058, 10, 20);
  cuff.rotateX(Math.PI / 2);
  cuff.translate(side * 0.016, -0.604, 0.020);
  parts.push(colourise(cuff, shade(SLATE, 0x1e2a30, 0.30), 0, 103));
  group.add(new THREE.Mesh(mergeGeos(parts), km.jacket));
  const hand = buildHand(km, side, gripKind);
  hand.position.set(side * 0.016, -0.615, 0.020);
  group.add(hand);
  return { group, hand, wrist: new THREE.Vector3(side * 0.016, -0.615, 0.020) };
}

// Hurricane lantern, card 13: font, burner, onion globe, guard wires, air tubes,
// top cap, bail. Group origin at the bail hinge; body hangs below.
function buildLantern(mats) {
  const g = new THREE.Group();
  const toon = [];
  const brass = [];
  // Bail: half-torus arc above the cap.
  const bail = new THREE.TorusGeometry(0.055, 0.006, 6, 18, Math.PI);
  brass.push(colourise(bail, PALETTE.brass, 0, 111));
  // Top cap: truncated cone.
  const cap = new THREE.CylinderGeometry(0.0225, 0.0425, 0.045, 12);
  cap.translate(0, -0.045, 0);
  brass.push(colourise(cap, PALETTE.brass, 0, 112));
  // Air tubes: two arcs from the cap down to the burner.
  for (const sx of [-1, 1]) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx * 0.040, -0.055, 0),
      new THREE.Vector3(sx * 0.055, -0.10, 0),
      new THREE.Vector3(sx * 0.045, -0.155, 0),
      new THREE.Vector3(sx * 0.028, -0.175, 0),
    ]);
    brass.push(colourise(new THREE.TubeGeometry(curve, 10, 0.006, 6), PALETTE.brass, 0, 113));
  }
  // Guard wires: three vertical arcs around the globe.
  for (let w = 0; w < 3; w++) {
    const wire = new THREE.TorusGeometry(0.050, 0.0035, 5, 14, Math.PI * 0.9);
    wire.rotateY((w * Math.PI) / 3);
    wire.rotateZ(Math.PI * 0.05);
    wire.translate(0, -0.115, 0);
    brass.push(colourise(wire, PALETTE.brass, 0, 114));
  }
  // Burner + wick knob.
  const burner = new THREE.CylinderGeometry(0.0275, 0.0275, 0.03, 12);
  burner.translate(0, -0.175, 0);
  brass.push(colourise(burner, PALETTE.brass, 0, 115));
  const knob = new THREE.CylinderGeometry(0.007, 0.007, 0.02, 8);
  knob.rotateZ(Math.PI / 2);
  knob.translate(0.035, -0.175, 0);
  brass.push(colourise(knob, PALETTE.brass, 0, 116));
  // Oil font: lathe, bottom-heavy.
  const fontPts = [
    new THREE.Vector2(0.001, -0.235), new THREE.Vector2(0.055, -0.235),
    new THREE.Vector2(0.065, -0.215), new THREE.Vector2(0.050, -0.195),
    new THREE.Vector2(0.055, -0.190), new THREE.Vector2(0.001, -0.190),
  ];
  const font = new THREE.LatheGeometry(fontPts, 14);
  brass.push(colourise(font, PALETTE.brass, 0, 117));
  const toonMesh = new THREE.Mesh(mergeGeos(toon), mats.toon);
  const brassMesh = new THREE.Mesh(mergeGeos(brass), mats.brass);
  // Glass globe + flame: the one warm accent, unlit material.
  const globePts = [
    new THREE.Vector2(0.020, -0.158), new THREE.Vector2(0.030, -0.15),
    new THREE.Vector2(0.042, -0.13), new THREE.Vector2(0.0475, -0.105),
    new THREE.Vector2(0.042, -0.085), new THREE.Vector2(0.030, -0.065),
  ];
  const globe = new THREE.LatheGeometry(globePts, 14);
  const globeMesh = new THREE.Mesh(globe, mats.warm);
  const flame = ellipsoid(0.011, 0.019, 0.011);
  flame.translate(0, -0.125, 0);
  const flameMesh = new THREE.Mesh(flame, mats.warm);
  g.add(toonMesh, brassMesh, globeMesh, flameMesh);
  return g;
}

// Axe: the keeper's only tool. RESCUE: built around the grip point —
// the group origin IS the fist pocket centre of the holding hand, and
// the fist sits close under the head as the brief demands: handle runs
// +0.20 above the fist (into the head) and only -0.10 below it (a
// natural short butt); the head sits above the fist, blade facing
// forward (+Z, away from the body). The old build hung the whole axe
// from a point 0.20 above the wrist with the blade on TOP of the head
// block, so in pose it floated beside the arm like a hammer on a stick
// growing out of the hand.
function buildAxe(mats) {
  const g = new THREE.Group();
  const handle = new THREE.CylinderGeometry(0.0155, 0.0170, 0.30, 10);
  handle.translate(0, 0.05, 0);
  const handleMesh = new THREE.Mesh(colourise(handle, PALETTE.driftwood, 0.04, 121), mats.toon);
  const headBlock = new THREE.BoxGeometry(0.026, 0.078, 0.070);
  headBlock.translate(0, 0.152, 0.006);
  const blade = new THREE.BoxGeometry(0.020, 0.070, 0.026);
  blade.rotateX(0.10);
  blade.translate(0, 0.150, 0.044);
  const edge = new THREE.BoxGeometry(0.0205, 0.064, 0.007);
  edge.rotateX(0.10);
  edge.translate(0, 0.150, 0.0585);
  const headMesh = new THREE.Mesh(mergeGeos([
    colourise(headBlock, shade(PALETTE.rock, 0x1e2a30, 0.3), 0, 122),
    colourise(blade, shade(PALETTE.rock, 0x1e2a30, 0.15), 0, 124),
    colourise(edge, PALETTE.rock, 0, 123),
  ]), mats.toon);
  g.add(handleMesh, headMesh);
  return g;
}


// Jeans top: pelvis lathe + waistband + button + fly + pocket slits +
// back pockets, in body space (the jacket hem covers the waistband,
// fly and pocket tops peek below it — contemporary fit).
function buildJeansTop(km) {
  const prof = [[0.855, 0.136], [0.92, 0.147], [0.98, 0.145], [1.03, 0.138]];
  const g = new THREE.LatheGeometry(prof.map(([y, r]) => new THREE.Vector2(r, y)), 26);
  g.scale(1, 1, 0.76);
  g.computeVertexNormals();
  const parts = [colourise(g, INDIGO, 0.04, 151)];
  const band = new THREE.CylinderGeometry(0.140, 0.142, 0.034, 26, 1, true);
  band.scale(1, 1, 0.76);
  band.translate(0, 1.012, 0);
  parts.push(colourise(band, shade(INDIGO, 0x1e2a30, 0.25), 0.02, 152));
  const fly = new THREE.BoxGeometry(0.013, 0.068, 0.0035);
  fly.translate(0, 0.945, 0.1055);
  parts.push(colourise(fly, shade(INDIGO, 0x1e2a30, 0.30), 0, 153));
  for (const sx of [-1, 1]) {
    const slit = new THREE.BoxGeometry(0.050, 0.007, 0.003);
    slit.rotateZ(sx * -0.35);
    slit.rotateY(sx * 0.55);
    slit.translate(sx * 0.098, 0.952, 0.0845);
    parts.push(colourise(slit, PALETTE.reedDark, 0, 154));
    const bp = new THREE.BoxGeometry(0.052, 0.058, 0.004);
    bp.rotateY(sx * -0.15);
    bp.translate(sx * 0.060, 0.945, -0.1025);
    parts.push(colourise(bp, shade(INDIGO, 0x1e2a30, 0.18), 0.02, 155));
  }
  const grp = new THREE.Group();
  grp.add(new THREE.Mesh(mergeGeos(parts), km.denim));
  const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.005, 12).rotateX(Math.PI / 2).translate(0, 1.012, 0.1075), km.metal);
  grp.add(btn);
  return grp;
}

// Layered sneaker (record: outsole / midsole / knit upper / toe cap /
// heel counter / tongue / 4 lace bars / collar), sole bottom at local 0.
function buildSneaker(km) {
  const parts = [];
  const sole = ellipsoid(0.052, 0.016, 0.135);
  sole.translate(0, 0.016, 0.028);
  parts.push(colourise(sole, 0xe8e8e2, 0.02, 131));
  const mid = ellipsoid(0.053, 0.010, 0.136);
  mid.translate(0, 0.036, 0.028);
  parts.push(colourise(mid, 0xf2f2ee, 0.02, 132));
  const upper = ellipsoid(0.048, 0.037, 0.117);
  upper.translate(0, 0.064, 0.016);
  parts.push(colourise(upper, SHOE_GREY, 0.03, 133));
  const toe = ellipsoid(0.046, 0.025, 0.050);
  toe.translate(0, 0.050, 0.082);
  parts.push(colourise(toe, shade(SHOE_GREY, 0xffffff, 0.25), 0.02, 134));
  const heel = ellipsoid(0.046, 0.033, 0.040);
  heel.translate(0, 0.062, -0.052);
  parts.push(colourise(heel, shade(SHOE_GREY, 0x1e2a30, 0.18), 0.02, 135));
  const tongue = new THREE.BoxGeometry(0.030, 0.052, 0.011);
  tongue.rotateX(-0.42);
  tongue.translate(0, 0.096, 0.026);
  parts.push(colourise(tongue, shade(SHOE_GREY, 0x1e2a30, 0.08), 0.02, 136));
  for (let l = 0; l < 4; l++) {
    const lace = new THREE.BoxGeometry(0.037, 0.0055, 0.010);
    lace.rotateX(-0.42);
    lace.translate(0, 0.090 - l * 0.0075, 0.042 + l * 0.0115);
    parts.push(colourise(lace, 0xf2f2ee, 0, 137));
  }
  const collar = new THREE.TorusGeometry(0.0335, 0.008, 8, 18);
  collar.rotateX(Math.PI / 2);
  collar.translate(0, 0.099, -0.008);
  parts.push(colourise(collar, shade(SHOE_GREY, 0x1e2a30, 0.30), 0.02, 138));
  return new THREE.Mesh(mergeGeos(parts), km.shoe);
}

// One leg: jeans sweep (record profile: thigh peak -> knee -> calf ->
// ankle) + double cuff folds + sneaker, in hip-local space.
const LEG_PROFILE_V3 = [
  { t: 0, r: 0.080 }, { t: 0.10, r: 0.087 }, { t: 0.28, r: 0.073 },
  { t: 0.47, r: 0.057 }, { t: 0.62, r: 0.061 }, { t: 0.82, r: 0.046 }, { t: 1, r: 0.036 },
];
function buildLeg(km, side) {
  const group = new THREE.Group();
  const path = [[0, 0, 0], [side * 0.004, -0.40, 0.008], [0, -0.80, 0.016]];
  const sweep = sweepPath(path, LEG_PROFILE_V3, { rings: 16, radial: 20 });
  colourise(sweep, INDIGO, 0.04, 141);
  const parts = [sweep];
  for (let c = 0; c < 2; c++) {
    const cuff = new THREE.TorusGeometry(0.0395, 0.006, 8, 18);
    cuff.rotateX(Math.PI / 2);
    cuff.translate(0, -0.772 - c * 0.021, 0.016);
    parts.push(colourise(cuff, shade(INDIGO, 0xffffff, 0.10), 0.02, 142));
  }
  group.add(new THREE.Mesh(mergeGeos(parts), km.denim));
  const shoe = buildSneaker(km);
  shoe.position.set(0, -0.90, 0.016);
  group.add(shoe);
  return { group };
}

// ---------------------------------------------------------------- keeper assembly
export function createKeeper(textures) {
  const mats = makeMats(textures || {}); // lantern + axe keep their proven materials
  const km = makeKeeperMats();
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);

  // Head: pivot at the neck joint so stabilise rotates around the neck.
  const headPivot = new THREE.Group();
  headPivot.position.set(0, HEAD_PIVOT_Y, 0);
  const headLocal = HEAD_CY - HEAD_PIVOT_Y;
  const skull = new THREE.Mesh(sculptHeadGeometry(), km.skinHead);
  skull.position.y = headLocal;
  const face = buildFace(km);
  face.position.y = headLocal;
  const hair = new THREE.Mesh(buildHairGeo(), km.hair);
  hair.position.y = headLocal;
  headPivot.add(skull, face, hair);
  body.add(headPivot);

  // Neck + trapezius slopes + Adam's apple (record: slight 喉结).
  const neckParts = [buildNeckGeo()];
  for (const sx of [-1, 1]) {
    const trap = ellipsoid(0.058, 0.024, 0.042);
    trap.rotateZ(sx * -0.35);
    trap.translate(sx * 0.052, 1.488, -0.006);
    neckParts.push(colourise(trap, PALETTE.skin, 0.02, 52));
  }
  const apple = ellipsoid(0.010, 0.008, 0.0045);
  apple.translate(0, 1.540, 0.0465);
  neckParts.push(colourise(apple, PALETTE.skin, 0.02, 53));
  body.add(new THREE.Mesh(mergeGeos(neckParts), km.skin));

  // Torso + jeans top: the contemporary outfit.
  body.add(buildTorso(km));
  body.add(buildJeansTop(km));

  // Arms. Right arm hangs slightly raised so the lantern clears the hem.
  // FIST REWORK: both hands end in sculpted fists centred on the grip
  // pocket, and the tools are placed on the pocket (below).
  const armL = buildArm(km, -1, 'axe'); // left fist grips the axe (+ watch)
  const armR = buildArm(km, 1, 'lantern'); // right fist hook-grips the lantern bail
  armL.group.position.set(-SHOULDER_X, 1.430, 0);
  armR.group.position.set(SHOULDER_X, 1.430, 0);
  armR.group.rotation.x = -0.25;
  body.add(armL.group, armR.group);

  // Lantern: the pivot sits ON the right fist's grip pocket, and the
  // bail apex (lantern-local +0.055 x scale 0.93 = +0.051) lands exactly
  // on it — the wire passes through the closed fist and the lamp hangs
  // below it. poseKeeper swings the pivot around the fist, as held.
  const lanternPivot = new THREE.Group();
  lanternPivot.position.set(armR.wrist.x, armR.wrist.y + GRIP_CY, armR.wrist.z + GRIP_CZ);
  lanternPivot.scale.setScalar(0.93);
  const lantern = buildLantern(mats);
  lantern.position.y = -0.051; // bail apex in the gripping fist
  lanternPivot.add(lantern);
  armR.group.add(lanternPivot);

  // Axe, gripped in the left fist: origin on the grip pocket, head
  // tilted forward (blade out/down-forward), butt kicked slightly
  // outward so the short tail clears the thigh. The fist was
  // basis-rotated onto this same AXE_TILT haft direction in buildHand.
  const axe = buildAxe(mats);
  axe.position.set(armL.wrist.x, armL.wrist.y + GRIP_CY, armL.wrist.z + GRIP_CZ);
  axe.rotation.set(...AXE_TILT);
  armL.group.add(axe);

  // Legs.
  const legL = buildLeg(km, -1);
  const legR = buildLeg(km, 1);
  legL.group.position.set(-HIP_X, HIP_Y, 0);
  legR.group.position.set(HIP_X, HIP_Y, 0);
  body.add(legL.group, legR.group);

  // No coat skirt in the modern outfit: poseKeeper's skirt spring keeps
  // its contract field as an empty waist pivot (nothing visual to swing).
  const skirt = new THREE.Group();
  skirt.position.y = 0.98;
  body.add(skirt);

  const rig = {
    group, body, headPivot, armL: armL.group, armR: armR.group,
    legL: legL.group, legR: legR.group, skirt, lanternPivot, axe,
    position: group.position, pos: group.position, // .pos aliases .position (shots.js place() uses .pos)
    species: 'keeper', phase: 0, pose: 'idle',
    swingT: -1, buildT: -1, hitFlash: 0, lanternSwing: 0, swingHitDone: false,
    hp: 100, _skirtX: 0, _skirtV: 0,
    _flashMats: [km.skin, km.skinHead, km.hair, km.jacket, km.denim, km.tee, km.shoe],
  };
  return rig;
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
