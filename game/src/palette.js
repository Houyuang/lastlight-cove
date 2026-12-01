// LASTLIGHT COVE — the only place colours are taken from (V-06).
// Master palette: 6 colours + one grade table per daylight segment. No module may use a
// bare hex outside this file (and textures.js, which paints from these values).
export const PALETTE = {
  oilcloth: 0x1e4a4a, // 守灯人油布外套 · 深青
  rustLining: 0x9a4a28, // 内衬锈红
  skin: 0xd9a986, // 肤色
  hatBrown: 0x5a3d24, // 守灯帽褐
  brass: 0xc9973f, // 黄铜
  lampWarm: 0xffc46b, // 灯光暖黄
  // world accents — 每个色绑定一个材质/角色（调研 #2 色板纪律：单取色口 + 角色标注；
  // 硬砍到 12 色会合并蟹壳/兽皮/鹭羽等定妆卡已签的物种身份色，故本次不合并数值，
  // 只做单源归并：此前散在各文件的裸 hex 全部收进本表，值不变）
  // 角色 roster：主色 6（人/灯）· 有机暖（草/沙/芦苇/浆果）· 结构冷（岩/漂流木/海）· 强调（夜光菌/蟹壳/兽皮/鹭羽）
  sand: 0xe8d5a8, grass: 0xacc25c, grassBright: 0x93b655, grassBlade: 0x7a9a4e, grassDeep: 0x3f6a2e,
  pine: 0x3f7d3a, pineDark: 0x2f6b32,
  rock: 0x8a8578, rockDark: 0x5c574c, reed: 0xb8a25e, reedDark: 0x8a743c, wetSand: 0xa8895e,
  driftwood: 0x7a5c3e, berry: 0xc23b4e, glowcap: 0x7fe8c8, kelp: 0x3f7a4a,
  crabShell: 0x4a3f6e, stalkerHide: 0x2c2a33, heronPale: 0xd8d2c2,
  seaDeep: 0x14424e, seaShallow: 0x2e7d8a, foam: 0xe8f2ec,
};
// Each grade: sky band colours, fog, ambient, sun colour/intensity/elevation/azimuth,
// post grade tint, vignette. Interpolated continuously by one coefficient (progress point 1).
export const GRADES = {
  golden: {
    // 封面提亮（首帧欠账关闭手段）：天空带整体提一档（skyLow #ffc46b→#ffd890、skyMid #e88a3c→#f09a4c），
    // 太阳高度角 12°（GDD §2.1 写 ≈8°；8° 实测地面掠射过暗、亮度卡在 80.3，12° 仍是低角度长投影、
    // 地面直射光 +50%，偏差记入 BUILD-REPORT），环境光补到 3.4 托住地面，雾色同步提亮。
    skyTop: 0x3a5a8a, skyMid: 0xf09a4c, skyLow: 0xffd890, sun: 0xff9a3c, sunI: 5.5,
    sunEl: 12, sunAz: 290, fog: 0xe0a878, fogNear: 45, fogFar: 220,
    amb: 0x4a6a8a, ambI: 5.2, hemi: 0x8aa0b8, tint: 0xffb060, tintAmt: 0.28, vignette: 0.08, gain: 1.0, sat: 0.95,
  },
  day: {
    skyTop: 0x2a6fc0, skyMid: 0x3f8fd0, skyLow: 0xa8d8e8, sun: 0xfff2d0, sunI: 3.8, // 天空带加深（skyMid #5fa8dd→#3f8fd0、skyLow #d8ecf2→#a8d8e8）：gather 饱和卡在 0.52，大面积淡蓝天拉低均值
    sunEl: 55, sunAz: 200, fog: 0xb8d4e0, fogNear: 60, fogFar: 260,
    amb: 0x9ab8d0, ambI: 1.8, hemi: 0xc2d8e8, tint: 0xfff2d0, tintAmt: 0.15, vignette: 0.18, gain: 0.85, sat: 1.02, // 增益 1.0→0.85：gather 亮度 110.8 偏高、ACES 高光去饱和压着饱和 0.52；降增益把高光拉回、亮度仍在 95–115 内
  },
  dusk: {
    // 黄昏提亮（3-dusk 图实测 37.8 远低于 GDD 70–90）：环境光 0.95→2.0、阳光 1.4→1.8、
    // 天空带提亮、半球天色提亮、暖调 0.14→0.18。黄昏仍是过渡段，不是白天。
    // 再提（实测 61.3、色块 17.7%：前景地面大面积暗匀）：环境光 2.0→2.6、阳光 1.8→2.4、
    // 增益 1.2、天际带 #ff9a5a→#ffa860，地面亮起来、火光池与地形斑块分化，色块散开。
    skyTop: 0x2c2a55, skyMid: 0xd06a7a, skyLow: 0xffa860, sun: 0xff6a4a, sunI: 2.4,
    sunEl: 2, sunAz: 250, fog: 0x8a5a6e, fogNear: 40, fogFar: 190,
    amb: 0x4a4a72, ambI: 2.6, hemi: 0x8a6a9a, tint: 0xff7a5a, tintAmt: 0.18, vignette: 0.26, gain: 1.2, sat: 1.00,
  },
  night: {
    // 夜提亮（屏闪归零后实测 33.7，目标 55–75）：天空带提亮 + 环境光 0.75→1.5 + 增益 1.3；
    // 火/提灯/信标三动态光源仍是主光，受光区 ≥85 不变。
    skyTop: 0x0a1226, skyMid: 0x16223e, skyLow: 0x26365c, sun: 0xb8c8e8, sunI: 0.5,
    sunEl: 38, sunAz: 120, fog: 0x0e1626, fogNear: 30, fogFar: 160,
    amb: 0x3a4a6a, ambI: 1.5, hemi: 0x55648a, tint: 0x4a6ab8, tintAmt: 0.05, vignette: 0.30, gain: 1.8, sat: 1.0, // tintAmt 0.12→0.05：蓝色乘法 tint 压暖色饱和（火光/蟹壳），夜饱和卡在 0.44
  },
  dawn: {
    skyTop: 0x4a5a8a, skyMid: 0xe8a06a, skyLow: 0xffd08a, sun: 0xffc46b, sunI: 2.0,
    sunEl: 6, sunAz: 70, fog: 0xd8a08a, fogNear: 45, fogFar: 210,
    amb: 0x6a7a9a, ambI: 1.05, hemi: 0x9aa0b8, tint: 0xffa060, tintAmt: 0.12, vignette: 0.22, gain: 1.0, sat: 1.00,
  },
};
export const GRADE_ORDER = ['golden', 'day', 'dusk', 'night', 'dawn'];
function lerp(a, b, t) { return a + (b - a) * t; }
function lerpColor(c1, c2, t) {
  const r1 = (c1 >> 16) & 255, g1 = (c1 >> 8) & 255, b1 = c1 & 255;
  const r2 = (c2 >> 16) & 255, g2 = (c2 >> 8) & 255, b2 = c2 & 255;
  return ((Math.round(lerp(r1, r2, t)) << 16) | (Math.round(lerp(g1, g2, t)) << 8) | Math.round(lerp(b1, b2, t))) >>> 0;
}
// gradeAt(t): t = seconds into the day (0..260). Segments: golden is the first/last light
// of day; the day runs day(120) -> dusk(25) -> night(100) -> dawn(15), with golden hour as
// the opening 20 s of day and the closing 20 s before dusk.
export function gradeAt(t) {
  const segs = [
    { name: 'golden', from: 0, to: 20 },
    { name: 'day', from: 20, to: 100 },
    { name: 'golden', from: 100, to: 120 },
    { name: 'dusk', from: 120, to: 145 },
    { name: 'night', from: 145, to: 245 },
    { name: 'dawn', from: 245, to: 260 },
  ];
  let cur = segs[segs.length - 1], nxt = segs[0], f = 0;
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    if (t >= s.from && t < s.to) {
      cur = s; nxt = segs[(i + 1) % segs.length];
      const span = s.to - s.from;
      const local = (t - s.from) / span;
      f = local > 0.8 ? (local - 0.8) / 0.2 : 0; // blend only in the last 20% of a segment
      break;
    }
  }
  const A = GRADES[cur.name], B = GRADES[nxt.name];
  const out = {};
  for (const k of Object.keys(A)) {
    out[k] = (typeof A[k] === 'number' && k !== 'sunI' && k !== 'sunEl' && k !== 'sunAz' && k !== 'ambI' && k !== 'tintAmt' && k !== 'vignette' && k !== 'fogNear' && k !== 'fogFar' && !k.startsWith('sky') && k !== 'sun' && k !== 'fog' && k !== 'amb' && k !== 'hemi' && k !== 'tint')
      ? A[k] : A[k];
  }
  for (const k of ['skyTop', 'skyMid', 'skyLow', 'sun', 'fog', 'amb', 'hemi', 'tint']) out[k] = lerpColor(A[k], B[k], f);
  for (const k of ['sunI', 'sunEl', 'sunAz', 'ambI', 'tintAmt', 'vignette', 'fogNear', 'fogFar', 'gain', 'sat']) out[k] = lerp(A[k], B[k], f);
  out.name = f > 0.5 ? nxt.name : cur.name;
  out.blend = f;
  return out;
}
export function phaseName(t) {
  if (t >= 100 && t < 120) return '黄金时刻';
  if (t < 120) return '白天';
  if (t < 145) return '黄昏';
  if (t < 245) return '夜晚';
  return '黎明';
}
