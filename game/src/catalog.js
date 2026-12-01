// Catalog — all descriptor data: species profiles, builds, gatherables, keeper palette.
// Species profile tables are deliberately different row-by-row (no recoloured clones).
export const KEEPER_PROFILE = {
  // DESIGN BUILD (2026-12-02): spec row for the redesigned keeper —
  // keeper-redesign-design/DESIGN-BRIEF.md is the authority. 6.5-head
  // stocky proportion (brief §5), long weathered face, oilcloth coat.
  height: 1.78, heads: 6.5,
  torsoSZ: [[0, 0.176, 0.137], [0.3, 0.166, 0.129], [0.55, 0.172, 0.134], [0.8, 0.184, 0.144], [1, 0.150, 0.117]],
  pelvisSZ: [[0, 0.180, 0.140], [0.5, 0.192, 0.150], [1, 0.208, 0.162]],
  limbProfiles: {
    upperArm: { len: 0.30, radii: [[0, 0.066], [0.5, 0.049], [1, 0.043]] },
    forearm: { len: 0.34, radii: [[0, 0.043], [0.6, 0.0395], [1, 0.036]] },
    thigh: { len: 0.47, radii: [[0, 0.088], [0.45, 0.058], [1, 0.047]] },
    shin: { len: 0.45, radii: [[0, 0.047], [0.5, 0.062], [1, 0.038]] },
  },
  skull: { jawTaper: 0.085, backTaper: 0.16, chinPush: 0.025 },
  deltoid: [0.076, 0.057, 0.070],
  coil: { w: 0.22, h: 0.29, centreY: 1.30 },
  lantern: { w: 0.12, h: 0.27 },
};
export const SPECIES = {
  crab: {
    name: '暮蟹', silhouette: '横向穹顶 + 双眼柄 + 侧张钳肢', size: [1.1, 0.45],
    shell: { profile: 'flattened hemisphere', squash: 0.42, rimTeeth: 12 },
    eyeStalks: 2, legs: 6, clawTeeth: true,
    gait: { freq: 2.2, amp: 0.18, mode: 'lateral' },
    damp: { move: 14, attack: 28, hit: 16 },
    attackEnvelope: { dur: 0.3, windup: 0.3, strike: 0.25, recover: 0.45 },
  },
  stalker: {
    name: '苇影兽', silhouette: '瘦高人形 2.3m + 过长双臂垂过膝 + 头低垂前倾', size: [0.7, 2.3],
    torsoSZ: 0.52, pelvisSZ: 0.58, armStretch: 1.6,
    limbProfiles: {
      upperArm: { len: 0.70, frames: [[0, 0.045, 0.040], [0.06, 0.052, 0.046], [0.30, 0.042, 0.038], [1.0, 0.030, 0.028]] },
      forearm: { len: 0.60, frames: [[0, 0.038, 0.034], [0.30, 0.040, 0.036], [1.0, 0.026, 0.024]] },
      thigh: { len: 0.68, frames: [[0, 0.060, 0.054], [0.06, 0.066, 0.060], [0.30, 0.052, 0.046], [1.0, 0.036, 0.032]] },
      shin: { len: 0.64, frames: [[0, 0.042, 0.038], [0.30, 0.048, 0.044], [1.0, 0.028, 0.026]] },
    }, // 臂长合 1.30m：肩 1.96m → 指尖 0.49m，过膝（膝 0.64m）；腿长合 1.32m，髋 1.32m，足底落 0；头顶 2.30m
    skull: { jawTaper: 0.38, backTaper: 0.22, chinPush: -0.02 }, // 拉长版颅型（条目4反向用）
    claws: 'elongated capsule cluster', eyes: 'twin glow points',
    gait: { freq: 3.1, amp: 0.55, mode: 'long-leg' },
    damp: { move: 14, attack: 28, hit: 8 },
    attackEnvelope: { dur: 0.35, windup: 0.3, strike: 0.25, recover: 0.45 },
  },
  heron: {
    name: '苍鹭', silhouette: '翼展 3.4m + S 形长颈 + 长腿垂下', size: [3.4, 1.6],
    wing: { span: 3.4, segments: 2, featherEdge: 'vertex-colour serration' },
    neck: { links: 5, springDriven: true }, // 砍线④可降级：去颈弹簧，保翼展与 S 颈
    beak: 'long cone', legs: 'trailing',
    gait: { freq: 1.4, amp: 0.5, mode: 'wing-flap' },
    damp: { move: 14, attack: 28, hit: 10 },
    attackEnvelope: { dur: 1.1, windup: 0.3, strike: 0.4, recover: 0.3 }, // 俯冲三段
  },
};
export const GATHERABLE_DEFS = [
  { kind: 'driftwood', res: 'wood', yield: 3, label: '漂流木', color: 0x7a5c3e },
  { kind: 'pine', res: 'wood', yield: 3, label: '松树', color: 0x2e5d3a },
  { kind: 'stone', res: 'stone', yield: 2, label: '石块', color: 0x8a8578 },
  { kind: 'reed', res: 'fibre', yield: 2, label: '芦苇', color: 0xb8a25e },
  { kind: 'kelp', res: 'kelp', yield: 2, label: '海藻', color: 0x3f7a4a },
  { kind: 'berry', res: 'berry', yield: 2, label: '浆果', color: 0xc23b4e },
  { kind: 'glowcap', res: 'glowcap', yield: 1, label: '夜光菌', color: 0x7fe8c8, nightOnly: true },
];
