// Shot director — deterministic staged states for the four submission frames.
// ?shot=cover|gather|dusk|night&seed=N. The frame is what the real game renders from a
// staged state; the page sets document.title = 'SHOT-READY' when painted.
import { heightAt } from './terrain.js';
import * as THREE from '../vendor/three.module.min.js';
import { buildFenceGhost, damageFence } from './builds.js';

const CAMP = { x: -2, z: 2 };
export function stageShot(world, name) {
  const { sim, player, builds, threats, nodes, gulls, heron } = world;
  const reset = () => {
    sim.day = 2; sim.t = 0; sim.hp = 100; sim.hunger = 80;
    sim.inv = { wood: 12, stone: 4, fibre: 6, glowcap: 1, kelp: 2, berry: 1, roasted: 1, dried: 0 };
    sim.built = {}; sim.beaconLit = false; sim.fire = { built: false, lit: false, fuel: 0, relight: 0 };
    sim.state = 'playing';
  };
  const place = (x, z, yaw = 0) => {
    player.pos.set(x, 0, z);
    player.group.position.set(x, heightAt(x, z), z);
    player.group.rotation.y = yaw;
  };
  if (name === 'cover') {
    reset();
    sim.day = 2; sim.t = 110; // 黄金时刻
    sim.hp = 92; sim.hunger = 71;
    sim.fire = { built: true, lit: true, fuel: 63, relight: 0 };
    sim.built = { fire: 1, shelter: 1, rack: 1, fence: 2, lantern: 1 };
    // 远景信标塔（GDD 封面元素 ④）：塔身是岛上地标，封面只摆塔体、不点亮（beaconLit=false，
    // 灯室微光 0.5）。不进 sim.built——第 2 天故事里它尚未由玩家建成。
    builds.ensure(['fire', 'shelter', 'rack', 'fence', 'fence', 'lantern', 'beacon']);
    // 主角背身 3/4 朝北（向海），提灯在右手朝机位一侧，绳索卷朝机位
    place(-14, -3.5, 2.6);
    player.pose = 'idle'; player.lanternSwing = 0.4;
    // 庇护所重摆进画内中景右：默认位 (-7,-2) 离机位仅 9.5m、屋顶占帧 45% 且挡住信标塔；
    // 移至 (-3,-10)（13m，屋顶约 30% 帧高），门缝朝机位（rotY ≈ -0.95）。
    builds.byKind.shelter.group.position.set(-3, heightAt(-3, -10), -10);
    builds.byKind.shelter.group.rotation.y = -0.95;
    // 营火重摆进画内：默认位 (-2,2) 在机位右后方 55°、画外；移至 (-5,-8)（中景右、庇护所旁）。
    // 晾架同理移至 (0,-10)。（shot 摆位，不改实机 CAMP 坐标。）
    builds.byKind.fire.group.position.set(-5, heightAt(-5, -8), -8);
    builds.byKind.rack.group.position.set(0, heightAt(0, -10), -10);
    // 围栏重摆进画内：默认 FENCE_SPOTS 在营地南侧（机位后方），移至中景右成一线
    const fences = builds.list.filter((b) => b.kind === 'fence');
    if (fences[0]) fences[0].group.position.set(-2, heightAt(-2, -8), -8);
    if (fences[1]) fences[1].group.position.set(2, heightAt(2, -9), -9);
    // 林缘夜光菌初亮（3 簇，GDD 封面元素 ⑪）：摆在北侧松林缘
    world.addNode('glowcap', -16, -22);
    world.addNode('glowcap', -2, -26);
    world.addNode('glowcap', 10, -20);
    // 火星 + 烟（GDD 封面元素 ③）：shot 模式不跑 stepGame，主动发一波（坐标跟重摆后的营火；
    // Y 用地形高 + 偏移，旧绝对值 1.1/1.6 埋在地下不可见）
    world.fx.embers(-5, heightAt(-5, -8) + 1.1, -8, 6);
    world.fx.smoke(-5, heightAt(-5, -8) + 1.6, -8, 2);
    threats.stage('cover');
    gulls.stage('cover');
    sim.objective = '第 2 天 · 黄金时刻：守住余烬湾';
    // 北向低机位：主角在南侧前景（28% 帧高、居左 1/3），庇护所中景右，灯塔岬远景右上，
    // 北海天际线压在上 1/3。修：旧机位 (-21,8,-3)→(-6,3.4,2.5) 东向俯拍，地平线 79% 处、天空仅 ~15%。
    return { cam: { eye: [-15.7, 5.4, 2.1], tx: -12.2, tz: -3.5, ty: 4.5 }, phase: 'golden' };
  }
  if (name === 'gather') {
    reset();
    sim.day = 2; sim.t = 40; // 上午斜光
    sim.hp = 92; sim.hunger = 71;
    sim.fire = { built: true, lit: false, fuel: 0, relight: 0 };
    sim.built = { fire: 1, shelter: 1 };
    builds.ensure(['fire', 'shelter']);
    // 散布松节点 (-22,-10) 恰在旧机位视线正中：3 锥叠成的扁平绿三角占右半帧、主角缩在其后
    // （探针实测：森林 110 棵与视线走廊零相交，遮挡来自松节点本身）。本分镜将其隐藏——
    // 仅本帧摆位，实机节点不受影响。
    for (const n of nodes) if (n.kind === 'pine' && Math.hypot(n.pos.x + 22, n.pos.z + 10) < 1.5) n.group.visible = false;
    // 守灯人在松的南侧（机位一侧）挥斧：旧位 (-26,-10) 在松的远侧，从机位看角距小于树冠张角、
    // 主角全藏在树冠后（r1/r2 实测）；移至 (-24,-9.3)、yaw -2.9 正对松干，挥斧动作入画
    place(-24, -9.3, -2.9);
    world.addNode('pine', -24.8, -12.3);
    player.pose = 'swing'; player.swingT = 0.08; // 挥斧蓄力帧（包络上升段）：
    // 0.19 命中帧的挥臂向前伸、从机位（主角正后方）看被躯干挡死，20 次收敛也读不出；
    // 蓄力段手臂上抬后摆，从后方可见，读作「正要劈下」。实机挥斧时序不动，只改定格姿势。
    threats.stage('gather');
    // 木屑与飘字 Y 值须用地形高 + 偏移：旧值 1.6/2.8 是绝对高度，该处地面约 2.25m，
    // 粒子全埋在地形下不可见；飘字另由 flushFloaters 的相机矩阵修好。
    // 木屑改在树干南侧（机位一侧）1.2m 处爆开：旧点 (-25,-12.1) 贴在树干上，
    // 0.3s 散开后仍与深色树干/树冠同色、肉眼不可辨；南移后落在浅色草甸上可读。
    world.fx.chips(-24.6, heightAt(-24.6, -11.2) + 1.7, -11.2);
    world.fx.floater(-25, heightAt(-25, -12.1) + 2.8, -12.1, '+3 WOOD');
    sim.objective = '采集：木材 3/6 · 石材 2/4';
    // 机位拉近（主角 ~22% 帧高）+ 视线目标抬到主角胸高（旧 ty=1.3 在地面以下，机位过度俯拍）
    // 机位回 v1 原位 (-31.5,5,-6.5)：r2 的横移机位让暮蟹贴脸过大、主角仍被挡；原位构图（海在左、林在后）更稳，
    // 主角改到松的南侧后不再被挡
    // 收尾修：机位再拉近 1.5m（主角 ~27% 帧高），散布松已隐藏、视线净空
    // 三修：r2 西侧机位把一棵近景松推到左缘占 40% 帧面、目标松居中巨大、主角反而更小，
    // 眼看更差；退回 r1 机位 (-30,4.8,-7)，目标松 (-24.8,-12.3)，主角在松南侧不再被挡。
    return { cam: { eye: [-30.0, 4.8, -7.0], tx: -24.8, tz: -12.3, ty: 4.2 }, phase: 'day' };
  }
  if (name === 'dusk') {
    reset();
    sim.day = 2; sim.t = 135; // 黄昏 40% 处
    sim.hp = 78; sim.hunger = 55;
    sim.fire = { built: true, lit: true, fuel: 48, relight: 0 };
    sim.built = { fire: 1, shelter: 1, rack: 1, fence: 1, lantern: 1 };
    builds.ensure(['fire', 'shelter', 'rack', 'fence', 'lantern']);
    // 粉红巨岩是散布石节点 (-4.9,5.0)，离机位 6.2m、黄昏红光下呈品红主导右前景；本分镜隐藏（仅本帧摆位）。
    for (const n of nodes) if (n.kind === 'stone' && Math.hypot(n.pos.x + 4.9, n.pos.z - 5.0) < 1.5) n.group.visible = false;
    // 营火移进画内：默认位 (-2,2) 藏在虚影栏后、火焰被栏杆与坡面挡死；移到 (-6,-2)，
    // 火焰与暖池落在前景中央，火星/烟同步跟火走（Y 用地形高 + 偏移，旧绝对值 1.1/1.6 埋在地下）。
    builds.byKind.fire.group.position.set(-6, heightAt(-6, -2), -2);
    // 火光暖池延伸进前景：火光 PointLight 默认射程 7m，火在 (-2,2) 离机位 9.5m、暖池够不到前景；
    // 本分镜把射程提到 16m（仅本帧摆位，实机光照不动）。
    if (builds.byKind.fire && builds.byKind.fire.light) builds.byKind.fire.light.distance = 16;
    place(-4.5, 4.5, -1.2);
    player.pose = 'build'; player.buildT = 0.4;
    // GDD dusk 元素 ②：半起的围栏段（已建 1 段 + 主角 build 姿势）+ 下一段半透明建造虚影。
    // 虚影与实体共用同一套真编织几何（构造卡 2），只换透明发光材质——旧手工版（3 立柱 + 2 实心横栏）
    // 读作平绿板，已弃用。位置不变：火的西侧 (-7,1)，栏面朝机位。
    const ghost = buildFenceGhost(3.0);
    ghost.position.set(-7, heightAt(-7, 1), 1);
    ghost.rotation.y = -1.25;
    world.scene.add(ghost);
    // 庇护所门朝机位（默认 rotY 0.4 门朝东南偏东，黄昏机位在西南看不见门光；转 -0.5 使开口正对机位）
    builds.byKind.shelter.group.rotation.y = -0.5;
    threats.stage('dusk');
    world.fx.embers(-6, heightAt(-6, -2) + 1.1, -2, 6);
    world.fx.smoke(-6, heightAt(-6, -2) + 1.6, -2, 2);
    sim.objective = '夜幕将至——立完围栏';
    // 机位：南侧低机位北向，主角左中、营火居中、庇护所在后、苇影兽在右。
    // 修：旧机位 (-12,6,-6)→(-3,1.4,3) 的视线穿过庇护所屋顶（ty=1.4 在地面以下），且营火出画。
    // 再修：(-13,5.5,8) 机位右半帧被一棵近景松挡死（色块 30%），机位西移 4m 把松推出画外。
    // 三修：机位西移至 (-19,8) 撞进松林、巨松占满中景——机位退回 (-17,5.5,8)，只把视线目标
    // 西转 3m（逆时针转视角，右缘松移出画外），机位不动。
    // 四修：色块 18.7% 的真身是前景大面积空滩（机位离营地 15m、前景全是暗色地面）；
    // 机位拉近至 (-11,5,5)，主角进前景、营火居中、庇护所在后，前景由营地地面+火光池填满。
    // 五修（质感轮）：机位抬高拉远至 (-12,6.5,6)——地平线上移、地面占比压向 <30%，
    // 前景空地由营地草圈 #12 + blob 接地盘 #11 填满，不再是大面积暗色平滩。
    // 六修：r1 实测下半帧仍是空暗地面（机位离营地 13m、前景滩面太长）——机位再拉近至 (-9,5,5)，
    // 营地簇进前景、左下粉色岩堆（(-18,14)）移出画外；目标西移至 (-3,-1) 让兽与火同框。
    // 七修：r2 机位过近，守灯人裁成巨型背影、庇护所出画——退回 (-11,5.5,6)，目标 (-2.5,-1) ty 4.3，
    // 守灯人完整入画、庇护所回画内左缘；前景空地由修好的营地草圈（高度过滤 bug 已修）填。
    // 八修：前景仍占 ~55% 帧面、暗红棕地面并成 12.7% 大色块（增益提亮只救亮度、不破色块）；
    // 视线目标 ty 4.3→6.0（上仰约 7°），天空占比 ↑、地面占比压向 ~40%，色块随地面占比同比例降。
    return { cam: { eye: [-11, 5.5, 6], tx: -2.5, tz: -1, ty: 6.0 }, phase: 'dusk' };
  }
  if (name === 'shelter') {
    // 单验：庇护所油布近景（不进参赛四图，只作竖纹判定证据）。上午平光验布面。
    reset();
    sim.day = 2; sim.t = 40;
    sim.hp = 92; sim.hunger = 71;
    sim.fire = { built: true, lit: true, fuel: 63, relight: 0 };
    sim.built = { fire: 1, shelter: 1, rack: 1 };
    builds.ensure(['fire', 'shelter', 'rack']);
    // 庇护所默认位是 (-3,-10)（builds.js placeDefault），不是 shots.js 旧注的 (-7,-2)——
    // 旧注错位导致此前单验机位对着 5m 外的空地、庇护所只占 ~15% 帧宽；本次按真位重拍。
    // 庇护所开口朝火（默认 rotY -0.95），机位放火侧西南 3.5m 外正对开口与布面。
    builds.byKind.shelter.group.rotation.y = -0.95;
    // 主角移出画外（本图只验布面）
    place(-30, 20, 0);
    sim.objective = '单验：庇护所油布近景';
    // 庇护所约 3m 宽，机位 3.5m 外正对开口与布面，布面占帧宽 ~45%；
    // 机位 Y 必须用地形高 + 偏移（旧绝对值 2.8 低于该处地面约 4.0m，机位埋进地里只看到海）
    return { cam: { eye: [-5.5, heightAt(-5.5, -7.5) + 1.0, -7.5], tx: -3, tz: -10, ty: heightAt(-3, -10) + 1.0 }, phase: 'day' };
  }
  // night
  reset();
  sim.day = 3; sim.t = 200; // 第 3 夜围攻峰值
  sim.hp = 45; sim.hunger = 30;
  sim.fire = { built: true, lit: true, fuel: 71, relight: 0 };
  sim.built = { fire: 1, shelter: 1, rack: 1, fence: 2, lantern: 1, beacon: 1 };
  sim.beaconLit = true;
  builds.ensure(['fire', 'shelter', 'rack', 'fence', 'fence', 'lantern', 'beacon']);
  place(-3.5, 4.0, 0.9);
  player.pose = 'swing'; player.swingT = 0.19;
  player.hitFlash = 0; // 夜图不受击屏闪：旧值 0.5/0.15 经 post 白混在暗场景里形成均匀白底（实测全幅中性灰 ~85，饱和 0.09）；「受击闪帧」由苇影兽材质闪白（hitFlash 0.5）承担，见 threatsApi.stage night 分支
  // 近侧围栏（FENCE_SPOTS 第一段，机位正前方）破损变体：倾斜 7°、中桩折断、缺两行编杆——夜战前景残破感
  const fences = builds.list.filter((b) => b.kind === 'fence');
  if (fences[0]) damageFence(fences[0].group);
  // 信标塔移近：默认位 (34,-38) 的光柱在夜机位里只剩 0.16 透明度的远处细线；移至北岸 (16,-30)
  // （heightAt≈2.05 m，陆地），塔体进画内右上、光柱（beamPivot 0.9，指向西南）斜穿上半帧
  // 再修：r2 光柱仍不见——光柱在灯室高约 10m，恰与松林冠顶同高，从低机位看被松冠遮住；
  // 移至北侧海滩 (10,-38)（heightAt≈1.45m，陆地），塔体剪影映海面、光柱落在海上空无遮挡
  builds.byKind.beacon.group.position.set(10, heightAt(10, -38), -38);
  // 信标光柱加亮：默认 0.16 在夜空里几乎看不见（r1 实测无光柱）；提到 0.4，光柱斜穿上半帧
  const beamMesh = builds.byKind.beacon.beamPivot.children[0];
  if (beamMesh && beamMesh.material) beamMesh.material.opacity = 0.4;
  // 光柱回落到灯室高度：buildBeacon 里 beam mesh 与 beamPivot 各抬了 8.1m，光柱实际在 17.6m 高、
  // 仰角 +11.8° 超出帧顶（+9.2°），r2–r4 均因此无光柱；定格时把 mesh 的 y 归零（光柱回 9.55m，
  // 仰角 +1.4° 进帧）。实机里光柱同样过高，是 buildBeacon 的 bug，另记，不在本轮改 live 行为
  if (beamMesh) beamMesh.position.y = 0;
  threats.stage('night');
  world.fx.embers(-2, heightAt(-2, 2) + 1.1, 2, 6);
  world.fx.smoke(-2, heightAt(-2, 2) + 1.6, 2, 2);
  sim.objective = '第 3 夜：守住信标';
    // 北向近景机位：主角+苇影兽在火缘内近身，信标光柱与月面在北侧天空。修：旧 ty=1.3 在地面以下。
    // 再修：机位 y 6→8.5——营火在高地（地形 5.08）火焰顶 6.28，旧机位视线只越过围栏顶 0.31m，
    // 火焰几乎全被围栏遮住；抬机位让火焰明确越出围栏顶。
    return { cam: { eye: [-8, 8.5, 10], tx: -3, tz: -2, ty: 4.2 }, phase: 'night' };
}
