// textures.js — LASTLIGHT COVE: every large surface is painted here, by hand.
// CanvasTexture painters, deterministic (fixed-seed RNG per painter) so that
// ?shot= frames are reproducible. All colours come from palette.js (V-06);
// this file only mixes / lightens / darkens those values, never invents hues.
//
// Design notes (from GDD §2 + GAME-ART-CONSTRUCTION):
// - Ground must break into mid-scale hue/value zones: the frame metric's
//   "largest colour block" is the enemy, and a flat ground is how it wins.
//   So the ground map carries strong VALUE contrast (light sand vs dark peat)
//   as well as hue contrast (sand / grass / reed / rock), in soft clumps of
//   2-6 m, plus speckle — never a smooth wash.
// - Oilcloth must read as cloth, not as a striped panel: its rain stains are
//   broken, staggered and uneven (never full-height, never evenly spaced),
//   over broad value waves, weave, sheen blotches and stitched patches.
import * as THREE from '../vendor/three.module.min.js';
import { PALETTE } from './palette.js';

// ---------------------------------------------------------------- utilities
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hexRgb(hex) {
  return [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
}
function css(rgb, alpha = 1) {
  const r = Math.max(0, Math.min(255, Math.round(rgb[0])));
  const g = Math.max(0, Math.min(255, Math.round(rgb[1])));
  const b = Math.max(0, Math.min(255, Math.round(rgb[2])));
  return alpha >= 1 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${alpha})`;
}
function mix(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}
function shade(rgb, f) {
  return [rgb[0] * f, rgb[1] * f, rgb[2] * f];
}
function jitter(rgb, rng, amt) {
  const d = () => (rng() * 2 - 1) * amt;
  return [rgb[0] + d(), rgb[1] + d(), rgb[2] + d()];
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}
function toTexture(canvas, repeat = 1) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.anisotropy = 4;
  return tex;
}
// Soft radial blotch: colour fading to transparent at the edge.
function blotch(ctx, x, y, r, colour, alpha) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, css(colour, alpha));
  g.addColorStop(0.7, css(colour, alpha * 0.55));
  g.addColorStop(1, css(colour, 0));
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
}

// Irregular patch: a wobbly closed path (radius modulated by two sine
// harmonics with random phases) filled with a soft radial gradient. Plain
// circular blotches land on the perspective ground plane as regular
// ellipses — the "sticker patch" read the detail pass exists to kill.
// Broken, uneven edges make a patch read as ground cover, not a decal.
function blobPatch(ctx, x, y, r, colour, alpha, rng) {
  const p1 = rng() * Math.PI * 2, p2 = rng() * Math.PI * 2;
  const a1 = 0.16 + rng() * 0.12, a2 = 0.08 + rng() * 0.08;
  // Detail pass 2: a third, finer edge harmonic so patch silhouettes fray
  // at a second scale instead of one smooth wobble. Derived from the four
  // values above — deliberately NO extra rng calls, so the calibrated
  // deposit stream of paintGround deals exactly as before.
  const a3 = a2 * 0.7, p3 = p1 * 1.7 + p2;
  const trace = (scale) => {
    ctx.beginPath();
    const steps = 18;
    for (let i = 0; i <= steps; i++) {
      const th = (i / steps) * Math.PI * 2;
      const rr = r * scale * (1 + a1 * Math.sin(th * 3 + p1) + a2 * Math.sin(th * 5 + p2) + a3 * Math.sin(th * 8 + p3));
      const px = x + Math.cos(th) * rr, py = y + Math.sin(th) * rr;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
  };
  // Two nested wobbly fills, so the silhouette itself is the patch edge.
  // (Round 1 filled a wobbly path with a radial gradient — but a gradient's
  // visible edge is its round mid-falloff circle however wobbly the clip
  // is, so the patches still read as ellipses.) Deposit is calibrated to
  // the old gradient's integral (~0.5a): heavier two-layer deposits darkened
  // the whole field and cost the gather frame its brightness line.
  ctx.fillStyle = css(colour, alpha * 0.22); trace(1.14); ctx.fill();
  ctx.fillStyle = css(colour, alpha * 0.55); trace(0.72); ctx.fill();
}

// ------------------------------------------------------------------- ground
// The frame-metric fix lives here. 512 px, tiled 6x over the 150 m island
// (one tile ~25 m, so a 45-130 px blotch reads as 2-6 m on the ground).
// Three layers: (1) large soft hue/value clumps around a few cluster centres
// so the field organises into zones, not confetti; (2) mid dabs; (3) grain.
// The map mean sits HIGH on purpose:
// v1 measured 45% of the dusk frame collapsing into near-black clusters
// because a mid-dark base (mean ~0.45) renders below the first quanta under
// dim grades. v2 (mean ~0.7) still left the dusk ground in the bottom bins:
// the dusk ground receives ~1/5 the light of daylight (sun at 2 deg grazes
// past it; only the dim purple ambient remains), so the map must be LIGHT
// NEUTRAL — mean ~0.88, span 0.6-0.98 — and let the vertex-colour biome
// cascade carry the hue. Nothing in this map goes near-black, and nothing
// below ~0.6 except small sparse specks.
function paintGround() {
  const rng = mulberry32(1103);
  const [c, ctx] = makeCanvas(512, 512);
  const sand = hexRgb(PALETTE.sand), wetSand = hexRgb(PALETTE.wetSand);
  const grass = hexRgb(PALETTE.grass), grassBright = hexRgb(PALETTE.grassBright);
  const grassBlade = hexRgb(PALETTE.grassBlade);
  const reed = hexRgb(PALETTE.reed);
  const rock = hexRgb(PALETTE.rock);
  const drift = hexRgb(PALETTE.driftwood), rust = hexRgb(PALETTE.rustLining);
  const berry = hexRgb(PALETTE.berry);
  const loam = shade(wetSand, 0.62);          // darkest thing in the map: mid-dark loam, never near-black
  const paleSand = mix(sand, [255, 255, 255], 0.25);

  // Base: LIGHT NEUTRAL warm off-white. The vertex-colour biome cascade
  // (sand / grass / rock bands) carries the hue; this map carries variation.
  // A mid-tone coloured base multiplies the vertex colour down into the
  // dark — under the dim dusk/night grades that collapses the whole field
  // into the bottom quanta. Contrast comes from light-vs-mid, not mid-vs-dark.
  const lightBase = [243, 237, 217];
  ctx.fillStyle = css(lightBase);
  ctx.fillRect(0, 0, 512, 512);

  // (1) cluster centres: 6 zones, each a SUBTLE tint (low alpha) over the
  // light base, so the vertex colour still reads through. Tints are light
  // (never below ~0.6 albedo) — the variation is value + gentle hue.
  const zones = [
    { x: 90, y: 80, hues: [sand, paleSand, wetSand], n: 11, a: 0.45 },
    { x: 400, y: 110, hues: [grassBright, grass, lightBase], n: 11, a: 0.45 },
    { x: 130, y: 380, hues: [grass, grassBlade, reed], n: 10, a: 0.45 },
    { x: 420, y: 400, hues: [wetSand, sand, reed, drift], n: 11, a: 0.45 },
    { x: 256, y: 250, hues: [grassBright, grass, wetSand], n: 9, a: 0.45 },
    { x: 40, y: 230, hues: [rock, sand, grass], n: 6, a: 0.45 },
  ];
  for (const z of zones) {
    for (let i = 0; i < z.n; i++) {
      const x = z.x + (rng() * 2 - 1) * 130;
      const y = z.y + (rng() * 2 - 1) * 130;
      const r = 42 + rng() * 88;
      const col = jitter(z.hues[Math.floor(rng() * z.hues.length)], rng, 14);
      blobPatch(ctx, x, y, r, col, z.a * 0.88 * (0.7 + rng() * 0.6), rng);
    }
  }
  // Mid-tone loam pits (darkest thing in the map, and only mid-dark) +
  // light sand flashes: the value contrast that breaks the single quantised
  // block. Soft-edged, never decals. Nothing in the map goes near-black.
  for (let i = 0; i < 9; i++) {
    blobPatch(ctx, rng() * 512, rng() * 512, 24 + rng() * 40, jitter(loam, rng, 10), 0.35 + rng() * 0.2, rng);
  }
  for (let i = 0; i < 22; i++) {
    blobPatch(ctx, rng() * 512, rng() * 512, 24 + rng() * 44, jitter(paleSand, rng, 10), 0.5 + rng() * 0.3, rng);
  }
  // (1.5) mid-scale irregular patches (10-26 px): the missing scale between
  // the 2-6 m zone patches and the 3-8 px dabs. Without it the field reads
  // as big stickers floating on a flat base; with it the scales nest.
  const midHues = [grass, grassBright, reed, wetSand, loam, sand];
  for (let i = 0; i < 34; i++) {
    const col = jitter(midHues[Math.floor(rng() * midHues.length)], rng, 13);
    blobPatch(ctx, rng() * 512, rng() * 512, 10 + rng() * 16, col, 0.3 + rng() * 0.22, rng);
  }
  // Sparse warm accents: rust flecks and a few berry-red dots, so warm hues
  // survive the blue dusk/night ambient instead of the whole field going grey.
  // These also carry the frame's saturation under the purple dusk ambient,
  // where green x purple collapses to grey-brown.
  for (let i = 0; i < 18; i++) {
    blobPatch(ctx, rng() * 512, rng() * 512, 8 + rng() * 16, jitter(rust, rng, 12), 0.5 + rng() * 0.3, rng);
  }

  // (2) mid dabs: 3-8 px irregular strokes, contrasting hues.
  const dabHues = [grass, grassBright, grassBlade, reed, wetSand, sand, rock, drift, rust, berry];
  for (let i = 0; i < 950; i++) {
    const x = rng() * 512, y = rng() * 512;
    const w = 2 + rng() * 6, h = 1.5 + rng() * 4;
    ctx.save();
    ctx.translate(x, y); ctx.rotate(rng() * Math.PI);
    ctx.fillStyle = css(jitter(dabHues[Math.floor(rng() * dabHues.length)], rng, 16), 0.5 + rng() * 0.4);
    ctx.beginPath(); ctx.ellipse(0, 0, w, h, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  // (2.5) fine specks: 2-4 px irregular flecks, a scale below the dabs, so
  // patch interiors and the base between patches both carry detail.
  const speckHues = [grassBlade, grass, loam, rust, reed, wetSand];
  for (let i = 0; i < 650; i++) {
    const x = rng() * 512, y = rng() * 512;
    const w = 2 + rng() * 2.5, h = 1.2 + rng() * 1.8;
    ctx.save();
    ctx.translate(x, y); ctx.rotate(rng() * Math.PI);
    ctx.fillStyle = css(jitter(speckHues[Math.floor(rng() * speckHues.length)], rng, 15), 0.3 + rng() * 0.35);
    ctx.beginPath(); ctx.ellipse(0, 0, w, h, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  // A few pale stones.
  for (let i = 0; i < 14; i++) {
    const x = rng() * 512, y = rng() * 512, r = 3 + rng() * 6;
    ctx.fillStyle = css(jitter(rock, rng, 18), 0.75);
    ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.7, rng() * Math.PI, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = css([235, 235, 225], 0.35);
    ctx.beginPath(); ctx.ellipse(x - r * 0.25, y - r * 0.3, r * 0.45, r * 0.28, 0, 0, Math.PI * 2); ctx.fill();
  }

  // (3) fine grain: 1-2 px dots, light and dark, so no patch stays flat.
  for (let i = 0; i < 5200; i++) {
    const v = rng();
    ctx.fillStyle = v < 0.7
      ? css(shade([225, 215, 185], 0.85 + rng() * 0.3), 0.14 + rng() * 0.22)
      : css(shade([90, 78, 52], 0.8 + rng() * 0.5), 0.12 + rng() * 0.18);
    ctx.fillRect(rng() * 512, rng() * 512, 1 + (rng() < 0.25 ? 1 : 0), 1 + (rng() < 0.25 ? 1 : 0));
  }
  return toTexture(c, 6);
}

// ---------------------------------------------------------------- oilcloth
// Shelter / keeper cloth. The old failure was regular vertical striping
// reading as a flat panel (value waves + rain stains stacked into stripes).
// Here: NO vertical structure at all — large-scale variation is radial
// blotches only; structure comes from a fine weave grid, two horizontal
// seams, a few short faint wind-blown rain streaks, stitched patches and
// scuffs. No vertical feature exists to line up into a stripe.
function paintOilcloth() {
  const rng = mulberry32(90210);
  const [c, ctx] = makeCanvas(512, 512);
  const teal = hexRgb(PALETTE.oilcloth);
  const tealLight = mix(teal, [120, 180, 180], 0.35);
  const tealDark = shade(teal, 0.55);
  const rust = hexRgb(PALETTE.rustLining);

  ctx.fillStyle = css(teal);
  ctx.fillRect(0, 0, 512, 512);

  // Large-scale variation: soft RADIAL blotches only — no vertical bands at
  // all. The shelter face read as a striped panel because vertical value
  // waves + vertical rain stains stacked into regular striping; cloth
  // structure here comes from blotch wear, horizontal seams and patches.
  for (let i = 0; i < 12; i++) {
    const col = rng() < 0.5 ? tealLight : tealDark;
    blotch(ctx, rng() * 512, rng() * 512, 70 + rng() * 110, col, 0.08 + rng() * 0.08);
  }
  // Horizontal seams: how tarp cloth is actually sewn — 2 subtle seams with
  // stitch dashes. Horizontal reads as construction, never as panel striping.
  for (const sy of [128 + rng() * 20, 340 + rng() * 20]) {
    ctx.strokeStyle = css(tealDark, 0.35);
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, sy); ctx.lineTo(512, sy); ctx.stroke();
    ctx.strokeStyle = css(rust, 0.4);
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 7]);
    ctx.beginPath(); ctx.moveTo(0, sy + 5); ctx.lineTo(512, sy + 5); ctx.stroke();
    ctx.setLineDash([]);
  }

  // Weave: fine thread grid, low alpha — reads as fabric, not as stripes.
  ctx.strokeStyle = css(shade(teal, 0.6), 0.06);
  ctx.lineWidth = 1;
  for (let yy = 0; yy < 512; yy += 4) {
    ctx.beginPath(); ctx.moveTo(0, yy + 0.5); ctx.lineTo(512, yy + 0.5); ctx.stroke();
  }
  ctx.strokeStyle = css(mix(teal, [255, 255, 255], 0.4), 0.05);
  for (let xx = 0; xx < 512; xx += 4) {
    ctx.beginPath(); ctx.moveTo(xx + 0.5, 0); ctx.lineTo(xx + 0.5, 512); ctx.stroke();
  }

  // Rain stains: only 8, short, faint, wind-blown ~15 deg off vertical.
  // They must never line up into stripes: sparse, broken, low alpha.
  for (let i = 0; i < 8; i++) {
    const sx = 20 + rng() * 472;
    const w = 3 + rng() * 6;
    const col = rng() < 0.6 ? tealDark : tealLight;
    const alpha = 0.04 + rng() * 0.05;
    const startY = rng() * 300;
    const len = 50 + rng() * 70;
    const tilt = (rng() * 2 - 1) * 0.27; // ~15 deg
    ctx.save();
    ctx.translate(sx, startY);
    ctx.rotate(tilt);
    const g = ctx.createLinearGradient(0, 0, 0, len);
    g.addColorStop(0, css(col, 0));
    g.addColorStop(0.5, css(col, alpha));
    g.addColorStop(1, css(col, 0));
    ctx.fillStyle = g;
    ctx.fillRect(-w / 2, 0, w, len);
    ctx.restore();
  }

  // Wet sheen blotches: large soft highlights, irregular placement.
  for (let i = 0; i < 10; i++) {
    blotch(ctx, rng() * 512, rng() * 512, 50 + rng() * 90, tealLight, 0.05 + rng() * 0.07);
  }

  // Stitched patches: 4, different sizes/tones, dashed rust stitch borders.
  const patches = [
    { x: 60, y: 70, w: 110, h: 84, tone: 0.12 },
    { x: 330, y: 150, w: 92, h: 70, tone: -0.1 },
    { x: 150, y: 320, w: 128, h: 96, tone: 0.08 },
    { x: 360, y: 360, w: 80, h: 64, tone: -0.14 },
  ];
  for (const p of patches) {
    const tone = p.tone > 0 ? mix(teal, tealLight, p.tone * 2) : shade(teal, 1 + p.tone);
    ctx.fillStyle = css(tone, 0.85);
    ctx.beginPath();
    ctx.roundRect(p.x, p.y, p.w, p.h, 10);
    ctx.fill();
    ctx.strokeStyle = css(rust, 0.55);
    ctx.lineWidth = 2;
    ctx.setLineDash([7, 6]);
    ctx.beginPath();
    ctx.roundRect(p.x + 5, p.y + 5, p.w - 10, p.h - 10, 7);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Scuffs near random edges + a soft darker hem at the bottom.
  for (let i = 0; i < 18; i++) {
    const sx = rng() * 512, sy = rng() * 512;
    ctx.strokeStyle = css(mix(teal, [230, 230, 220], 0.5), 0.08 + rng() * 0.08);
    ctx.lineWidth = 1 + rng();
    ctx.beginPath();
    ctx.arc(sx, sy, 4 + rng() * 10, rng() * Math.PI, rng() * Math.PI + 1 + rng() * 2);
    ctx.stroke();
  }
  const hem = ctx.createLinearGradient(0, 380, 0, 512);
  hem.addColorStop(0, css(tealDark, 0));
  hem.addColorStop(1, css(tealDark, 0.16));
  ctx.fillStyle = hem;
  ctx.fillRect(0, 380, 512, 132);
  return toTexture(c, 1);
}

// ---------------------------------------------------------------------- wood
function paintWood() {
  const rng = mulberry32(417);
  const [c, ctx] = makeCanvas(256, 256);
  const drift = hexRgb(PALETTE.driftwood);
  ctx.fillStyle = css(drift);
  ctx.fillRect(0, 0, 256, 256);
  // 5 planks, each its own tone; grain wobbles; knots; staggered end seams.
  const plankH = 256 / 5;
  for (let p = 0; p < 5; p++) {
    const tone = 0.85 + rng() * 0.35;
    ctx.fillStyle = css(jitter(shade(drift, tone), rng, 10), 0.9);
    ctx.fillRect(0, p * plankH, 256, plankH);
    // grain: wavy horizontal strokes
    for (let i = 0; i < 14; i++) {
      const y0 = p * plankH + 4 + rng() * (plankH - 8);
      ctx.strokeStyle = css(shade(drift, 0.55 + rng() * 0.25), 0.2 + rng() * 0.2);
      ctx.lineWidth = 0.8 + rng() * 1.2;
      ctx.beginPath();
      ctx.moveTo(0, y0);
      for (let xx = 0; xx <= 256; xx += 32) {
        ctx.lineTo(xx, y0 + Math.sin(xx * 0.05 + i) * 2.5 + (rng() * 2 - 1));
      }
      ctx.stroke();
    }
    // knot: 0-1 per plank
    if (rng() < 0.7) {
      const kx = 20 + rng() * 216, ky = p * plankH + plankH / 2;
      for (let r = 9; r > 0; r -= 2.5) {
        ctx.strokeStyle = css(shade(drift, 0.5), 0.35);
        ctx.beginPath(); ctx.ellipse(kx, ky, r * 1.6, r, 0, 0, Math.PI * 2); ctx.stroke();
      }
    }
    // plank gap
    ctx.fillStyle = css(shade(drift, 0.35), 0.9);
    ctx.fillRect(0, p * plankH - 1, 256, 2);
    // end seam at a staggered x
    const sx = 30 + rng() * 196;
    ctx.fillStyle = css(shade(drift, 0.4), 0.8);
    ctx.fillRect(sx, p * plankH + 2, 2, plankH - 4);
  }
  return toTexture(c, 1);
}

// ---------------------------------------------------------------------- bark
function paintBark() {
  const rng = mulberry32(823);
  const [c, ctx] = makeCanvas(256, 256);
  const base = shade(hexRgb(PALETTE.driftwood), 0.62);
  ctx.fillStyle = css(base);
  ctx.fillRect(0, 0, 256, 256);
  // Vertical fissures (dark, wavy) with lighter ridges between them.
  for (let i = 0; i < 22; i++) {
    const x0 = rng() * 256;
    const w = 2 + rng() * 4;
    ctx.strokeStyle = css(shade(base, 0.45), 0.5 + rng() * 0.3);
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(x0, -4);
    let x = x0;
    for (let y = 0; y <= 256; y += 32) {
      x += (rng() * 2 - 1) * 6;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.strokeStyle = css(mix(base, [200, 180, 140], 0.35), 0.22);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x0 + w + 3, -4);
    ctx.lineTo(x0 + w + 3 + (rng() * 2 - 1) * 8, 260);
    ctx.stroke();
  }
  // Moss, mostly low on the trunk.
  const moss = hexRgb(PALETTE.grassDeep);
  for (let i = 0; i < 42; i++) {
    blotch(ctx, rng() * 256, 130 + rng() * 126, 4 + rng() * 10, jitter(moss, rng, 12), 0.25 + rng() * 0.3);
  }
  // A few short horizontal cracks.
  for (let i = 0; i < 8; i++) {
    const y = rng() * 256, x = rng() * 256;
    ctx.strokeStyle = css(shade(base, 0.4), 0.5);
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 12 + rng() * 22, y + (rng() * 2 - 1) * 4); ctx.stroke();
  }
  return toTexture(c, 1);
}

// ---------------------------------------------------------------------- rope
function paintRope() {
  const rng = mulberry32(55);
  const [c, ctx] = makeCanvas(256, 256);
  const hemp = hexRgb(PALETTE.reed);
  const hempDark = hexRgb(PALETTE.reedDark);
  ctx.fillStyle = css(hemp);
  ctx.fillRect(0, 0, 256, 256);
  // Diagonal spiral bands with sine-wave edges (twisted-fibre look).
  const period = 28;
  for (let b = -8; b < 18; b++) {
    ctx.fillStyle = css(jitter(hempDark, rng, 8), 0.85);
    ctx.beginPath();
    const x0 = b * period;
    ctx.moveTo(x0, 0);
    for (let y = 0; y <= 256; y += 16) ctx.lineTo(x0 + Math.sin(y * 0.06) * 5, y);
    for (let y = 256; y >= 0; y -= 16) ctx.lineTo(x0 + 13 + Math.sin(y * 0.06) * 5, y);
    ctx.closePath(); ctx.fill();
  }
  // Fibre flecks: short diagonal strokes.
  for (let i = 0; i < 320; i++) {
    const x = rng() * 256, y = rng() * 256;
    ctx.strokeStyle = css(rng() < 0.5 ? shade(hemp, 0.7) : mix(hemp, [255, 255, 255], 0.3), 0.25 + rng() * 0.25);
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 5 + rng() * 6, y + 3 + rng() * 3); ctx.stroke();
  }
  return toTexture(c, 1);
}

// --------------------------------------------------------------------- brass
function paintBrass() {
  const rng = mulberry32(91);
  const [c, ctx] = makeCanvas(256, 256);
  const brass = hexRgb(PALETTE.brass);
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, css(shade(brass, 0.55)));
  g.addColorStop(0.45, css(brass));
  g.addColorStop(0.7, css(mix(brass, [255, 240, 200], 0.35)));
  g.addColorStop(1, css(shade(brass, 0.7)));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  // Brushed horizontal lines + speckle + a few tarnish streaks.
  for (let y = 0; y < 256; y += 3) {
    ctx.strokeStyle = css(rng() < 0.5 ? shade(brass, 0.8) : mix(brass, [255, 255, 255], 0.3), 0.07);
    ctx.beginPath(); ctx.moveTo(0, y + 0.5); ctx.lineTo(256, y + 0.5); ctx.stroke();
  }
  for (let i = 0; i < 90; i++) {
    ctx.fillStyle = css(rng() < 0.5 ? shade(brass, 0.6) : [255, 240, 200], 0.2 + rng() * 0.25);
    ctx.fillRect(rng() * 256, rng() * 256, 1.5, 1.5);
  }
  for (let i = 0; i < 3; i++) {
    const x = rng() * 256;
    ctx.fillStyle = css(shade(brass, 0.45), 0.14);
    ctx.fillRect(x, 0, 4 + rng() * 8, 256);
  }
  return toTexture(c, 1);
}

// ---------------------------------------------------------------------- rock
function paintRock() {
  const rng = mulberry32(37);
  const [c, ctx] = makeCanvas(256, 256);
  const rock = hexRgb(PALETTE.rock);
  const rockDark = hexRgb(PALETTE.rockDark);
  ctx.fillStyle = css(rock);
  ctx.fillRect(0, 0, 256, 256);
  // Facet blobs: large soft polygons in lighter / darker rock, overlapping.
  for (let i = 0; i < 16; i++) {
    const cx = rng() * 256, cy = rng() * 256, r = 30 + rng() * 55;
    const col = rng() < 0.5 ? jitter(mix(rock, [255, 255, 255], 0.25), rng, 10) : jitter(rockDark, rng, 10);
    ctx.fillStyle = css(col, 0.35 + rng() * 0.25);
    ctx.beginPath();
    const n = 5 + Math.floor(rng() * 3);
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const rr = r * (0.7 + rng() * 0.5);
      const px = cx + Math.cos(a) * rr, py = cy + Math.sin(a) * rr;
      if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath(); ctx.fill();
  }
  // Speckle + cracks.
  for (let i = 0; i < 800; i++) {
    ctx.fillStyle = css(rng() < 0.5 ? shade(rock, 0.6) : mix(rock, [255, 255, 255], 0.3), 0.2 + rng() * 0.25);
    ctx.fillRect(rng() * 256, rng() * 256, 1.5, 1.5);
  }
  for (let i = 0; i < 6; i++) {
    let x = rng() * 256, y = rng() * 256;
    ctx.strokeStyle = css(rockDark, 0.55);
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(x, y);
    for (let s = 0; s < 4; s++) {
      x += (rng() * 2 - 1) * 40; y += (rng() * 2 - 1) * 40;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  return toTexture(c, 1);
}

// ------------------------------------------------------------- blob shadows
function paintBlobShadow() {
  const [c, ctx] = makeCanvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, 'rgba(0,0,0,0.55)');
  g.addColorStop(0.65, 'rgba(0,0,0,0.28)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return toTexture(c, 1);
}

// ------------------------------------------------------------------- exports
// makeTextures: one object, keys exactly as the consumers expect:
// terrain.js -> ground; vegetation.js / builds.js -> bark; builds.js -> wood,
// rope, brass, rock, oilcloth. No other module reads keys off this object.
export function makeTextures() {
  return {
    ground: paintGround(),
    bark: paintBark(),
    wood: paintWood(),
    rope: paintRope(),
    brass: paintBrass(),
    rock: paintRock(),
    oilcloth: paintOilcloth(),
  };
}
// Factories (fresh texture per call; rockworks.js caches its own copies):
export function blobShadowTexture() { return paintBlobShadow(); }
export function rockTexture() { return paintRock(); }
export function woodTexture() { return paintWood(); }
