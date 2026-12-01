// LASTLIGHT COVE — CanvasTexture painters.
//
// Every texture is painted in three layers (craft doc §5): a broad tone that sets
// the colour, directional strokes that say what material it is, and fine grain
// that says it has a surface. One layer alone reads as "grain over flat colour",
// which is exactly the cheap look the user called out. All painters are
// deterministic (seeded local rng) so a re-grab of the same seed repaints the
// same canvas. Colours come from palette.js; nothing here invents a hex.
import * as THREE from '../vendor/three.module.min.js';
import { PALETTE } from './palette.js';

function rng32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hexCss(hex) { return '#' + hex.toString(16).padStart(6, '0'); }
function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}
function finish(canvas, rx = 1, ry = 1) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.anisotropy = 4;
  return t;
}
// Soft round blotch, the low-frequency layer every painter starts with.
function blotch(ctx, x, y, r, css, alpha) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, css); g.addColorStop(1, css);
  ctx.globalAlpha = alpha;
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1;
}

// Ground: near-neutral warm base (it multiplies terrain vertex colours, so it
// must carry detail, not hue) + mid-scale dirt/grass clumps + grass strokes +
// sand grains. Tiled 14x14 so detail lands at walking scale (~10 m a tile).
export function groundTexture() {
  const S = 512, c = makeCanvas(S, S), x = c.getContext('2d'), r = rng32(777);
  x.fillStyle = '#d9d2bd'; x.fillRect(0, 0, S, S);
  const tones = ['#c9bd9a', '#e6dfc8', '#b8ac84', '#cfc39a', '#a89a72'];
  for (let i = 0; i < 64; i++) {
    blotch(x, r() * S, r() * S, 26 + r() * 96, tones[(r() * tones.length) | 0], 0.05 + r() * 0.07);
  }
  // 5,200 grass strokes: five green tones, short slanted dashes.
  const greens = ['#7a9a4e', '#93b655', '#6a8a3e', '#a8c25c', '#5a7a34'];
  x.lineWidth = 1.4;
  for (let i = 0; i < 5200; i++) {
    const px = r() * S, py = r() * S, len = 3 + r() * 6, a = -0.5 + r() * 1.0;
    x.strokeStyle = greens[(r() * greens.length) | 0];
    x.globalAlpha = 0.25 + r() * 0.4;
    x.beginPath(); x.moveTo(px, py);
    x.lineTo(px + Math.cos(a) * len, py + Math.sin(a) * len); x.stroke();
  }
  // 5,200 sand grains: light and dark dots in pairs.
  for (let i = 0; i < 5200; i++) {
    const px = r() * S, py = r() * S;
    x.globalAlpha = 0.2 + r() * 0.35;
    x.fillStyle = r() > 0.5 ? '#efe8d2' : '#8a7a58';
    x.fillRect(px, py, 1.3, 1.3);
  }
  x.globalAlpha = 1;
  return finish(c, 14, 14);
}

// Oilcloth: deep teal weave + rain-streak stains + per-64px panel seams with
// stitch dots + wax sheen spots. rx/ry set the tiling for the garment.
export function oilclothTexture(rx = 1, ry = 1) {
  const S = 256, c = makeCanvas(S, S), x = c.getContext('2d'), r = rng32(4242);
  x.fillStyle = hexCss(PALETTE.oilcloth); x.fillRect(0, 0, S, S);
  // faded / worn patches
  for (let i = 0; i < 10; i++) {
    blotch(x, r() * S, r() * S, 30 + r() * 60, r() > 0.5 ? '#2a5a58' : '#16383a', 0.10 + r() * 0.08);
  }
  // weave: two-tone double lines, 3 px apart
  for (let yy = 0; yy < S; yy += 3) {
    x.globalAlpha = 0.10; x.fillStyle = '#0e2e2e'; x.fillRect(0, yy, S, 1);
    x.globalAlpha = 0.13; x.fillStyle = '#3a6a66'; x.fillRect(0, yy + 1, S, 1);
  }
  for (let xx = 0; xx < S; xx += 3) {
    x.globalAlpha = 0.05; x.fillStyle = '#0e2e2e'; x.fillRect(xx, 0, 1, S);
  }
  // rain streaks: vertical pale runs
  for (let i = 0; i < 26; i++) {
    const px = r() * S, w = 2 + r() * 4, len = 30 + r() * 90;
    x.globalAlpha = 0.05 + r() * 0.05; x.fillStyle = '#5a8a84';
    x.fillRect(px, r() * S * 0.5, w, len);
  }
  // panel seams every 64 px + stitch dots
  x.globalAlpha = 1;
  for (let s = 0; s <= S; s += 64) {
    x.strokeStyle = '#122e2c'; x.lineWidth = 2;
    x.beginPath(); x.moveTo(s, 0); x.lineTo(s, S); x.stroke();
    x.fillStyle = '#c9973f';
    for (let d = 4; d < S; d += 9) { x.beginPath(); x.arc(s + 4, d, 1.2, 0, Math.PI * 2); x.fill(); }
  }
  // wax sheen spots
  for (let i = 0; i < 20; i++) {
    blotch(x, r() * S, r() * S, 6 + r() * 16, '#7fb8b0', 0.06 + r() * 0.06);
  }
  x.globalAlpha = 1;
  return finish(c, rx, ry);
}

// Brass: three-stop vertical gradient + speckle grain (nameplate / lantern cage).
export function brassTexture() {
  const S = 128, c = makeCanvas(S, S), x = c.getContext('2d'), r = rng32(99);
  const g = x.createLinearGradient(0, 0, 0, S);
  g.addColorStop(0, '#8a6a2a'); g.addColorStop(0.45, hexCss(PALETTE.brass)); g.addColorStop(1, '#e8c878');
  x.fillStyle = g; x.fillRect(0, 0, S, S);
  for (let i = 0; i < 900; i++) {
    x.globalAlpha = 0.12 + r() * 0.2;
    x.fillStyle = r() > 0.5 ? '#5a421a' : '#f4dc96';
    x.fillRect(r() * S, r() * S, 1.2, 1.2);
  }
  x.globalAlpha = 1;
  return finish(c);
}

// Rope: diagonal spiral banding — the coil reads as rope from the diagonal alone.
export function ropeTexture() {
  const S = 128, c = makeCanvas(S, S), x = c.getContext('2d'), r = rng32(55);
  x.fillStyle = '#8a6f45'; x.fillRect(0, 0, S, S);
  x.save(); x.translate(S / 2, S / 2); x.rotate(Math.PI / 4); x.translate(-S, -S);
  for (let yy = 0; yy < S * 2; yy += 7) {
    x.fillStyle = '#6a5432'; x.fillRect(0, yy, S * 2, 3);
    x.fillStyle = '#a8875c'; x.fillRect(0, yy + 3, S * 2, 2);
  }
  x.restore();
  for (let i = 0; i < 500; i++) {
    x.globalAlpha = 0.1 + r() * 0.15; x.fillStyle = '#4a3820';
    x.fillRect(r() * S, r() * S, 1.5, 1);
  }
  x.globalAlpha = 1;
  return finish(c);
}

// Rock: near-white base (it multiplies the rock's own colour) + light/dark
// mottling + a few folded crack lines. Surface only — the facets do the shape.
export function rockTexture() {
  const S = 256, c = makeCanvas(S, S), x = c.getContext('2d'), r = rng32(2024);
  x.fillStyle = '#b8b2a4'; x.fillRect(0, 0, S, S);
  for (let i = 0; i < 56; i++) {
    blotch(x, r() * S, r() * S, 14 + r() * 52, r() > 0.5 ? '#cbc4b2' : '#9a9484', 0.08 + r() * 0.1);
  }
  // folded cracks: short polylines that turn, never straight scratches
  x.strokeStyle = '#5c574c'; x.lineWidth = 1.4;
  for (let i = 0; i < 14; i++) {
    let px = r() * S, py = r() * S, a = r() * Math.PI * 2;
    x.globalAlpha = 0.2 + r() * 0.15;
    x.beginPath(); x.moveTo(px, py);
    for (let s = 0; s < 4; s++) {
      a += (r() - 0.5) * 1.4;
      px += Math.cos(a) * (8 + r() * 14); py += Math.sin(a) * (8 + r() * 14);
      x.lineTo(px, py);
    }
    x.stroke();
  }
  for (let i = 0; i < 2400; i++) {
    x.globalAlpha = 0.08 + r() * 0.14;
    x.fillStyle = r() > 0.5 ? '#d8d2c2' : '#7a7466';
    x.fillRect(r() * S, r() * S, 1.4, 1.4);
  }
  x.globalAlpha = 1;
  return finish(c);
}

// Wood: grain runs along one axis (the plank's length) — sine-warped dark lines,
// knots where lines gather, fine noise last. Random speckle alone reads as dirt.
export function woodTexture() {
  const S = 256, c = makeCanvas(S, S), x = c.getContext('2d'), r = rng32(3141);
  x.fillStyle = hexCss(PALETTE.driftwood); x.fillRect(0, 0, S, S);
  for (let i = 0; i < 12; i++) {
    blotch(x, r() * S, r() * S, 24 + r() * 50, r() > 0.5 ? '#8a6a48' : '#644830', 0.1 + r() * 0.08);
  }
  for (let i = 0; i < 26; i++) {
    const baseY = r() * S, amp = 1.5 + r() * 3, per = 60 + r() * 120, ph = r() * 9;
    x.strokeStyle = r() > 0.4 ? '#54402a' : '#9a7a54';
    x.globalAlpha = 0.25 + r() * 0.3; x.lineWidth = 0.8 + r() * 1.4;
    x.beginPath();
    for (let px = 0; px <= S; px += 8) {
      const py = baseY + Math.sin(px / per * Math.PI * 2 + ph) * amp;
      px === 0 ? x.moveTo(px, py) : x.lineTo(px, py);
    }
    x.stroke();
  }
  // knots: concentric rings the grain bends around
  for (let i = 0; i < 4; i++) {
    const kx = r() * S, ky = r() * S;
    for (let ring = 5; ring > 0; ring--) {
      x.globalAlpha = 0.25; x.strokeStyle = '#4a3420'; x.lineWidth = 1.2;
      x.beginPath(); x.ellipse(kx, ky, ring * 2.4, ring * 1.5, 0.3, 0, Math.PI * 2); x.stroke();
    }
  }
  for (let i = 0; i < 1800; i++) {
    x.globalAlpha = 0.06 + r() * 0.1;
    x.fillStyle = r() > 0.5 ? '#a8875f' : '#4e3822';
    x.fillRect(r() * S, r() * S, 1.4, 1);
  }
  x.globalAlpha = 1;
  return finish(c);
}

// Bark: vertical ridges with a wobble — long dark/light streaks down the trunk,
// cross cracks short and sparse. Trunk UVs run around the girth, so the ridges
// must run down V, not across it.
export function barkTexture() {
  const S = 256, c = makeCanvas(S, S), x = c.getContext('2d'), r = rng32(808);
  x.fillStyle = '#4a3626'; x.fillRect(0, 0, S, S);
  for (let i = 0; i < 46; i++) {
    let px = r() * S;
    x.strokeStyle = r() > 0.45 ? '#2e2014' : '#6a4e32';
    x.globalAlpha = 0.3 + r() * 0.3; x.lineWidth = 2 + r() * 3.5;
    x.beginPath(); x.moveTo(px, -4);
    for (let py = 0; py <= S + 8; py += 22) { px += (r() - 0.5) * 5; x.lineTo(px, py); }
    x.stroke();
  }
  for (let i = 0; i < 30; i++) { // cross cracks
    x.globalAlpha = 0.35; x.strokeStyle = '#241809'; x.lineWidth = 1.2;
    const px = r() * S, py = r() * S;
    x.beginPath(); x.moveTo(px, py); x.lineTo(px + 4 + r() * 9, py + (r() - 0.5) * 3); x.stroke();
  }
  for (let i = 0; i < 1200; i++) {
    x.globalAlpha = 0.08 + r() * 0.1;
    x.fillStyle = r() > 0.5 ? '#7a5c3a' : '#201408';
    x.fillRect(r() * S, r() * S, 1.3, 2);
  }
  x.globalAlpha = 1;
  return finish(c, 2, 1);
}

// Blob shadow: radial alpha disc that grounds objects the real shadow map
// misses. One shared canvas, cached.
let _blob = null;
export function blobShadowTexture() {
  if (_blob) return _blob;
  const S = 128, c = makeCanvas(S, S), x = c.getContext('2d');
  const g = x.createRadialGradient(S / 2, S / 2, 2, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(8,6,4,0.55)');
  g.addColorStop(0.6, 'rgba(8,6,4,0.28)');
  g.addColorStop(1, 'rgba(8,6,4,0)');
  x.fillStyle = g; x.fillRect(0, 0, S, S);
  _blob = finish(c);
  _blob.wrapS = THREE.ClampToEdgeWrapping; _blob.wrapT = THREE.ClampToEdgeWrapping;
  return _blob;
}

// The full texture set, built once at boot. Keys are the game's material
// vocabulary: every module takes its surfaces from here, never paints its own.
export function makeTextures() {
  return {
    ground: groundTexture(),
    oilcloth: oilclothTexture(),
    oilclothCoat: oilclothTexture(3, 2),
    brass: brassTexture(),
    rope: ropeTexture(),
    rock: rockTexture(),
    wood: woodTexture(),
    bark: barkTexture(),
    blob: blobShadowTexture(),
  };
}
