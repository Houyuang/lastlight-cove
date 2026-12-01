// CanvasTexture painters — every large surface is painted at runtime, zero external files.
// Colours come from PALETTE; painters take a base hex and return a THREE.CanvasTexture.
import * as THREE from '../vendor/three.module.min.js';
import { PALETTE } from './palette.js';

function canvas(w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}
function grain(ctx, w, h, n, alpha, dark = true) {
  for (let i = 0; i < n; i++) {
    const v = Math.random();
    ctx.fillStyle = dark ? `rgba(0,0,0,${alpha * v})` : `rgba(255,255,255,${alpha * v})`;
    ctx.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 2);
  }
}
function tex(c, rx = 1, ry = 1) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
export function blobShadowTexture() {
  // 落地物接地盘（调研 #11）：径向渐变 alpha，中心黑、边缘透明；单例缓存
  if (blobShadowTexture._t) return blobShadowTexture._t;
  const [c, x] = canvas(128, 128);
  const g = x.createRadialGradient(64, 64, 4, 64, 64, 64);
  g.addColorStop(0, 'rgba(0,0,0,1)');
  g.addColorStop(0.55, 'rgba(0,0,0,0.55)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  blobShadowTexture._t = t;
  return t;
}
export function groundTexture() {
  const [c, x] = canvas(512, 512);
  x.fillStyle = '#f0e0b8'; x.fillRect(0, 0, 512, 512);
  // sand / grass / rock bands painted as blotches so no face is a flat fill
  const blotches = [['#7fae4e', 260], ['#9cbc58', 180], ['#ecd090', 220], ['#8a7a62', 90], ['#cfa860', 160]]; // 地面斑块加色度（等明度）
  for (const [col, n] of blotches) {
    x.fillStyle = col;
    for (let i = 0; i < n; i++) {
      const r = 4 + Math.random() * 22;
      x.globalAlpha = 0.30 + Math.random() * 0.38; // 斑块压淡（质感轮 4：奶油底透出，地面均值回目标带）
      x.beginPath(); x.arc(Math.random() * 512, Math.random() * 512, r, 0, 7); x.fill();
    }
  }
  x.globalAlpha = 1;
  // ---- 质感升级（2026-12-01）：多层细节，质感来自材质本身而非后期颗粒 ----
  // 中尺度土斑/草丛团块：打破平铺后的大面平色（等明度、双向平衡，不动整体亮度）
  const mid = [['#6a9440', 130], ['#a8c46a', 110], ['#8a6f42', 90], ['#d8b878', 90]];
  for (const [col, n] of mid) {
    x.fillStyle = col;
    for (let i = 0; i < n; i++) {
      const r = 2 + Math.random() * 7;
      x.globalAlpha = 0.22 + Math.random() * 0.26;
      x.beginPath(); x.ellipse(Math.random() * 512, Math.random() * 512, r, r * (0.5 + Math.random() * 0.6), Math.random() * 3, 0, 7); x.fill();
    }
  }
  x.globalAlpha = 1;
  // 草叶笔触：短斜线簇，绿调多值——近看是草、远看是粗糙度
  const greens = ['#679a42', '#7fb04e', '#97c462', '#5c8a38', '#a8cc72']; // 提亮一档（质感轮 3：找回地面贴图均值亮度）
  x.lineWidth = 1.1;
  for (let i = 0; i < 5200; i++) {
    x.strokeStyle = greens[(Math.random() * greens.length) | 0];
    x.globalAlpha = 0.20 + Math.random() * 0.35;
    const px = Math.random() * 512, py = Math.random() * 512, a = Math.random() * Math.PI, l = 2.5 + Math.random() * 3.5;
    x.beginPath(); x.moveTo(px, py); x.lineTo(px + Math.cos(a) * l, py + Math.sin(a) * l - 1.5); x.stroke();
  }
  // 砂粒/土粒：细密双向颗粒（深浅成对，均值近零）
  x.globalAlpha = 1;
  for (let i = 0; i < 5200; i++) {
    const v = Math.random();
    x.fillStyle = v > 0.5 ? 'rgba(70,52,26,0.26)' : 'rgba(255,244,205,0.34)';
    x.fillRect(Math.random() * 512, Math.random() * 512, 1.3, 1.3);
  }
  grain(x, 512, 512, 2600, 0.16); grain(x, 512, 512, 1200, 0.1, false);
  return tex(c, 14, 14); // 平铺 6→14：细节尺度落到步行尺度（约 10.7m/片），斑块不再是大面平涂
}
export function barkTexture() {
  const [c, x] = canvas(256, 256);
  x.fillStyle = '#4a3626'; x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 90; i++) {
    x.strokeStyle = Math.random() > 0.5 ? 'rgba(20,12,6,0.55)' : 'rgba(140,100,60,0.4)';
    x.lineWidth = 1 + Math.random() * 3;
    const px = Math.random() * 256;
    x.beginPath(); x.moveTo(px, 0); x.bezierCurveTo(px + 8, 85, px - 8, 170, px + 4, 256); x.stroke();
  }
  grain(x, 256, 256, 700, 0.15);
  return tex(c, 2, 1);
}
export function oilclothTexture(rx = 1, ry = 1) {
  const [c, x] = canvas(256, 256);
  x.fillStyle = '#1e4a4a'; x.fillRect(0, 0, 256, 256);
  // 布面色差：大块褪色/磨旧（油布穿旧了不是一整块匀色）
  for (let i = 0; i < 22; i++) {
    x.fillStyle = Math.random() > 0.5 ? 'rgba(64,110,96,0.20)' : 'rgba(12,34,34,0.22)';
    x.beginPath(); x.ellipse(Math.random() * 256, Math.random() * 256, 18 + Math.random() * 44, 12 + Math.random() * 30, Math.random() * 3, 0, 7); x.fill();
  }
  // weave（加强：明暗双线，正常观看距离可读）
  x.lineWidth = 1;
  for (let i = 0; i < 256; i += 3) {
    x.strokeStyle = 'rgba(255,255,255,0.10)';
    x.beginPath(); x.moveTo(0, i); x.lineTo(256, i); x.stroke();
    x.beginPath(); x.moveTo(i, 0); x.lineTo(i, 256); x.stroke();
    x.strokeStyle = 'rgba(0,0,0,0.13)';
    x.beginPath(); x.moveTo(0, i + 1.5); x.lineTo(256, i + 1.5); x.stroke();
    x.beginPath(); x.moveTo(i + 1.5, 0); x.lineTo(i + 1.5, 256); x.stroke();
  }
  // 裁片接缝：每 64px 一道深缝 + 针脚点
  for (let i = 0; i <= 256; i += 64) {
    x.fillStyle = 'rgba(6,18,18,0.5)'; x.fillRect(i - 1, 0, 2, 256);
    x.fillStyle = 'rgba(200,220,200,0.28)';
    for (let py = 4; py < 256; py += 8) x.fillRect(i + 2, py, 2.5, 1.2);
  }
  // rain streaks, vertical
  for (let i = 0; i < 26; i++) {
    x.fillStyle = 'rgba(10,25,25,0.35)';
    const px = Math.random() * 256, w = 2 + Math.random() * 4;
    x.fillRect(px, Math.random() * 100, w, 60 + Math.random() * 140);
  }
  // wet sheen patches（加强：油布的蜡光）
  for (let i = 0; i < 20; i++) {
    x.fillStyle = 'rgba(190,228,222,0.11)';
    x.beginPath(); x.ellipse(Math.random() * 256, Math.random() * 256, 12 + Math.random() * 26, 8 + Math.random() * 16, Math.random() * 3, 0, 7); x.fill();
  }
  grain(x, 256, 256, 500, 0.10);
  return tex(c, rx, ry);
}
export function rockTexture() {
  // 岩石细节纹理：近白底 + 深浅斑驳 + 裂纹——乘在岩体顶点色上只加表面，不改岩色本身
  const [c, x] = canvas(256, 256);
  x.fillStyle = '#e8e3d6'; x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 150; i++) {
    x.fillStyle = Math.random() > 0.45 ? 'rgba(88,82,70,0.20)' : 'rgba(248,244,234,0.30)';
    x.beginPath(); x.ellipse(Math.random() * 256, Math.random() * 256, 4 + Math.random() * 20, 3 + Math.random() * 12, Math.random() * 3, 0, 7); x.fill();
  }
  // 裂纹：折线细缝
  for (let i = 0; i < 16; i++) {
    x.strokeStyle = 'rgba(52,48,40,0.45)'; x.lineWidth = 0.8 + Math.random();
    let px = Math.random() * 256, py = Math.random() * 256;
    x.beginPath(); x.moveTo(px, py);
    for (let s = 0; s < 4; s++) { px += (Math.random() - 0.5) * 46; py += Math.random() * 30; x.lineTo(px, py); }
    x.stroke();
  }
  grain(x, 256, 256, 2400, 0.13); grain(x, 256, 256, 900, 0.10, false);
  return tex(c, 2, 2);
}
export function ropeTexture() {
  const [c, x] = canvas(128, 128);
  x.fillStyle = '#8a6f3e'; x.fillRect(0, 0, 128, 128);
  x.strokeStyle = 'rgba(40,26,10,0.6)'; x.lineWidth = 5;
  for (let i = -128; i < 256; i += 14) {
    x.beginPath(); x.moveTo(i, 0); x.lineTo(i + 128, 128); x.stroke();
  }
  x.strokeStyle = 'rgba(220,190,130,0.35)'; x.lineWidth = 2;
  for (let i = -128; i < 256; i += 14) {
    x.beginPath(); x.moveTo(i + 7, 0); x.lineTo(i + 135, 128); x.stroke();
  }
  return tex(c, 2, 2);
}
export function reedMatTexture() {
  const [c, x] = canvas(256, 256);
  x.fillStyle = '#b8a25e'; x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 256; i += 6) {
    x.fillStyle = i % 12 ? 'rgba(90,70,30,0.35)' : 'rgba(230,205,130,0.4)';
    x.fillRect(0, i, 256, 3);
  }
  for (let i = 0; i < 40; i++) {
    x.strokeStyle = 'rgba(60,45,18,0.4)'; x.lineWidth = 1;
    const px = Math.random() * 256;
    x.beginPath(); x.moveTo(px, 0); x.lineTo(px + 6, 256); x.stroke();
  }
  return tex(c, 2, 2);
}
export function stoneTexture() {
  const [c, x] = canvas(256, 256);
  x.fillStyle = '#8a8578'; x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 120; i++) {
    x.fillStyle = Math.random() > 0.5 ? 'rgba(40,38,32,0.25)' : 'rgba(220,215,200,0.2)';
    x.beginPath(); x.arc(Math.random() * 256, Math.random() * 256, 3 + Math.random() * 14, 0, 7); x.fill();
  }
  grain(x, 256, 256, 900, 0.14);
  return tex(c, 2, 2);
}
export function woodTexture() {
  const [c, x] = canvas(256, 256);
  x.fillStyle = '#7a5c3e'; x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 60; i++) {
    x.strokeStyle = Math.random() > 0.5 ? 'rgba(40,24,10,0.5)' : 'rgba(200,160,110,0.35)';
    x.lineWidth = 1 + Math.random() * 2;
    const py = Math.random() * 256;
    x.beginPath(); x.moveTo(0, py); x.bezierCurveTo(85, py + 6, 170, py - 6, 256, py + 3); x.stroke();
  }
  return tex(c, 1, 1);
}
export function brassTexture() {
  const [c, x] = canvas(128, 128);
  const g = x.createLinearGradient(0, 0, 128, 128);
  g.addColorStop(0, '#e8b95a'); g.addColorStop(0.5, '#c9973f'); g.addColorStop(1, '#8a6420');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  grain(x, 128, 128, 300, 0.12);
  return tex(c);
}
export function makeTextures() {
  return {
    ground: groundTexture(), bark: barkTexture(), oilcloth: oilclothTexture(),
    oilclothCoat: oilclothTexture(3, 2), // 守灯人外套专用：平铺加密，织纹在观看距离可读
    rock: rockTexture(),
    rope: ropeTexture(), reed: reedMatTexture(), stone: stoneTexture(),
    wood: woodTexture(), brass: brassTexture(), blob: blobShadowTexture(),
  };
}
export { PALETTE };
