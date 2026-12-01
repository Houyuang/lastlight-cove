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
// ------------------------------------------------------------------
// COLOR_SCRIPT — the per-state colour script (REMEDIATION-MANUAL 3.1:
// the script is written BEFORE the scene is painted; the renderer may
// only take values that trace back to this table via GRADES below).
// One row per scene state: a fixed key-light hue vs ambient hue
// complementary pair (3.3: hue angle 150–210°), sky band, sea pair,
// ground read, and the one signal colour. GRADES is the numeric
// implementation of these rows; if a grade value changes, its script
// row changes in the same commit.
//   day:    warm-white sun #fff2d0 (50°)  vs sky-blue ambient #7fb2e0 (205°) — Δ155°
//   golden: amber key #ff9a3c (30°)       vs steel-blue ambient #4a6a8a (212°) — Δ182°
//   dusk:   ember horizon #ffa860 (28°)   vs violet zenith #352a5e (256°) — Δ132°+
//           (split-complementary: ember against violet-blue, EMBERLINE's dusk script)
//   night:  lantern/fire warm #ffc46b (42°) vs blue-teal field #1d4a5e (197°) — Δ155°,
//           moonlight key #bcccff (manual 3.2's named night light); night is
//           RE-LIT from this row, never a darkened day frame (3.5).
export const COLOR_SCRIPT = {
  day:    { key: 0xfff2d0, amb: 0x7fb2e0, pair: 'warm-white sun / sky-blue ambient', signal: 0xc23b4e },
  golden: { key: 0xff9a3c, amb: 0x4a6a8a, pair: 'amber key / steel-blue ambient', signal: 0xffc46b },
  dusk:   { key: 0xffa860, amb: 0x352a5e, pair: 'ember horizon / violet zenith', signal: 0xffc46b },
  night:  { key: 0xbcccff, amb: 0x2a4a7a, pair: 'lantern warm #ffc46b / blue-teal field, moonlight key', signal: 0xffc46b },
  dawn:   { key: 0xffc46b, amb: 0x6a7a9a, pair: 'first amber / grey-blue ambient', signal: 0xffc46b },
};
// Each grade: sky band colours, fog, ambient, sun colour/intensity/elevation/azimuth,
// sea pair (drives water.js — the sea takes the same script as the sky),
// post grade tint, vignette. Interpolated continuously by one coefficient (progress point 1).
export const GRADES = {
  golden: {
    // 封面提亮（首帧欠账关闭手段）：天空带整体提一档（skyLow #ffc46b→#ffd890、skyMid #e88a3c→#f09a4c），
    // 太阳高度角 12°（GDD §2.1 写 ≈8°；8° 实测地面掠射过暗、亮度卡在 80.3，12° 仍是低角度长投影、
    // 地面直射光 +50%，偏差记入 BUILD-REPORT），环境光补到 3.4 托住地面，雾色同步提亮。
    // 色彩脚本（COLOR_SCRIPT golden 行）：暖琥珀主光对蓝钢环境。顶带饱和加深
    // 0x3a5a8a→0x35548c、雾色由米褐 0xe0a878 改蜜桃 0xd9906a（远景不再被米色脱饱和）。
    skyTop: 0x35548c, skyMid: 0xf09a4c, skyLow: 0xffd890, sun: 0xff9a3c, sunI: 5.5,
    sunEl: 12, sunAz: 290, fog: 0xd9906a, fogNear: 45, fogFar: 220,
    amb: 0x4a6a8a, ambI: 5.2, hemi: 0x8aa0b8, tint: 0xffb060, tintAmt: 0.28, vignette: 0.08, gain: 1.0, sat: 0.95,
    seaDeep: 0x14424e, seaShallow: 0x2e7d8a, groundTint: 0xfff4e2,
  },
  day: {
    skyTop: 0x2a6fc0, skyMid: 0x3f8fd0, skyLow: 0xa8d8e8, sun: 0xfff2d0, sunI: 3.8, // 天空带加深（skyMid #5fa8dd→#3f8fd0、skyLow #d8ecf2→#a8d8e8）：gather 饱和卡在 0.52，大面积淡蓝天拉低均值
    sunEl: 55, sunAz: 200, fog: 0xb8d4e0, fogNear: 60, fogFar: 260,
    amb: 0x9ab8d0, ambI: 1.8, hemi: 0xc2d8e8, tint: 0xfff2d0, tintAmt: 0.15, vignette: 0.18, gain: 0.85, sat: 1.02, // 增益 1.0→0.85：gather 亮度 110.8 偏高、ACES 高光去饱和压着饱和 0.52；降增益把高光拉回、亮度仍在 95–115 内
    seaDeep: 0x14424e, seaShallow: 0x2e7d8a, groundTint: 0xffffff,
  },
  dusk: {
    // 黄昏提亮（3-dusk 图实测 37.8 远低于 GDD 70–90）：环境光 0.95→2.0、阳光 1.4→1.8、
    // 天空带提亮、半球天色提亮、暖调 0.14→0.18。黄昏仍是过渡段，不是白天。
    // 再提（实测 61.3、色块 17.7%：前景地面大面积暗匀）：环境光 2.0→2.6、阳光 1.8→2.4、
    // 增益 1.2、天际带 #ff9a5a→#ffa860，地面亮起来、火光池与地形斑块分化，色块散开。
    // 色彩脚本（COLOR_SCRIPT dusk 行）：暮紫天顶对余烬橙地平。天顶 0x2c2a55→0x352a5e
    // 把紫压实，sat 1.00→1.05。
    skyTop: 0x352a5e, skyMid: 0xd06a7a, skyLow: 0xffa860, sun: 0xff6a4a, sunI: 2.4,
    sunEl: 2, sunAz: 250, fog: 0x8a5a6e, fogNear: 40, fogFar: 190,
    amb: 0x4a4a72, ambI: 2.6, hemi: 0x8a6a9a, tint: 0xff7a5a, tintAmt: 0.18, vignette: 0.26, gain: 1.2, sat: 1.05,
    seaDeep: 0x123642, seaShallow: 0x27626e, groundTint: 0xe6c2d4,
  },
  night: {
    // 夜重做（修正轮，COLOR_SCRIPT night 行 + 手册 3.2/3.5）：夜是独立色板、重光不调暗。
    // 旧路径靠半球 1.9 + 环境 2.4 + 增益 1.8 均匀提亮，实测饱和 0.352——本轮全部反转：
    // 天空换饱和深蓝→钴蓝→蓝青地平带；月光色取手册点名的 0xbcccff 作方向主光
    // （sunI 0.5→0.7，main 夜倍率 ×2 = 1.4，有方向有影）；环境光改饱和月蓝且大降
    // （ambI 1.5→1.0，main 夜倍率 ×1.6→×0.55，半球夜 1.9→0.55）；post 增益 1.8→1.05
    // 停掉 ACES 前洗白、饱和倍率 1.0→1.30 靠暖冷互补撑色度；雾改深蓝、海换夜海色对。
    // 夜的亮来自月光方向 + 火光 + 提灯 + 信标，不来自平摊的环境光。
    skyTop: 0x0a1430, skyMid: 0x14305e, skyLow: 0x1d4a5e, sun: 0xbcccff, sunI: 0.7,
    sunEl: 38, sunAz: 120, fog: 0x0d1a30, fogNear: 26, fogFar: 150,
    // 首测 0.436（>0.352 旧值、未过 0.5 线）：拖后腿的是大面积被苍白月光照着的地面——
    // 光色本身色度太低（0xbcccff 与半球 0x8fa8cc 都近白蓝）。脚本层加深光色色度：
    // 半球 0x8fa8cc→0x5f83c4、post 饱和 1.30→1.38（per-state 后链参数入表是赢家
    // 做法——飞行赢家夜档 grade 即含饱和值；本轮的主活仍是重光而非滑杆）、
    // tint 0.04→0.07 让暗部再沉一档蓝。
    amb: 0x2a4a7a, ambI: 1.0, hemi: 0x5f83c4, tint: 0x4a6ab8, tintAmt: 0.07, vignette: 0.30, gain: 1.05, sat: 1.38,
    seaDeep: 0x0a2e3e, seaShallow: 0x14505e, groundTint: 0x9db9dd,
  },
  dawn: {
    skyTop: 0x4a5a8a, skyMid: 0xe8a06a, skyLow: 0xffd08a, sun: 0xffc46b, sunI: 2.0,
    sunEl: 6, sunAz: 70, fog: 0xd8a08a, fogNear: 45, fogFar: 210,
    amb: 0x6a7a9a, ambI: 1.05, hemi: 0x9aa0b8, tint: 0xffa060, tintAmt: 0.12, vignette: 0.22, gain: 1.0, sat: 1.00,
    seaDeep: 0x123c48, seaShallow: 0x2a7282, groundTint: 0xf2e2da,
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
  for (const k of ['skyTop', 'skyMid', 'skyLow', 'sun', 'fog', 'amb', 'hemi', 'tint', 'seaDeep', 'seaShallow', 'groundTint']) out[k] = lerpColor(A[k], B[k], f);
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
