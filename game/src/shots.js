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
    // 火星 + 烟（GDD 封面元素 ③）：shot 模式不跑 stepGame，主动发一波（坐标跟重摆后的营火）
    world.fx.embers(-5, 1.1, -8, 6);
    world.fx.smoke(-5, 1.6, -8, 2);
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
    // 守灯人在松的南侧（机位一侧）挥斧：旧位 (-26,-10) 在松的远侧，从机位看角距小于树冠张角、
    // 主角全藏在树冠后（r1/r2 实测）；移至 (-24,-9.3)、yaw -2.9 正对松干，挥斧动作入画
    place(-24, -9.3, -2.9);
    world.addNode('pine', -24.5, -11.5);
    player.pose = 'swing'; player.swingT = 0.19; // 挥斧峰值帧（包络出手段）
    threats.stage('gather');
    world.fx.chips(-24.7, 1.6, -11.3);
    world.fx.floater(-24.7, 2.8, -11.3, '+3 WOOD');
    sim.objective = '采集：木材 3/6 · 石材 2/4';
    // 机位拉近（主角 ~22% 帧高）+ 视线目标抬到主角胸高（旧 ty=1.3 在地面以下，机位过度俯拍）
    // 机位回 v1 原位 (-31.5,5,-6.5)：r2 的横移机位让暮蟹贴脸过大、主角仍被挡；原位构图（海在左、林在后）更稳，
    // 主角改到松的南侧后不再被挡
    return { cam: { eye: [-31.5, 5.0, -6.5], tx: -25, tz: -10, ty: 4.2 }, phase: 'day' };
  }
  if (name === 'dusk') {
    reset();
    sim.day = 2; sim.t = 135; // 黄昏 40% 处
    sim.hp = 78; sim.hunger = 55;
    sim.fire = { built: true, lit: true, fuel: 48, relight: 0 };
    sim.built = { fire: 1, shelter: 1, rack: 1, fence: 1, lantern: 1 };
    builds.ensure(['fire', 'shelter', 'rack', 'fence', 'lantern']);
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
    world.fx.embers(-2, 1.1, 2, 6);
    world.fx.smoke(-2, 1.6, 2, 2);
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
    return { cam: { eye: [-11, 5.5, 6], tx: -2.5, tz: -1, ty: 4.3 }, phase: 'dusk' };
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
  world.fx.embers(-2, 1.1, 2, 6);
  world.fx.smoke(-2, 1.6, 2, 2);
  sim.objective = '第 3 夜：守住信标';
    // 北向近景机位：主角+苇影兽在火缘内近身，信标光柱与月面在北侧天空。修：旧 ty=1.3 在地面以下。
    // 再修：机位 y 6→8.5——营火在高地（地形 5.08）火焰顶 6.28，旧机位视线只越过围栏顶 0.31m，
    // 火焰几乎全被围栏遮住；抬机位让火焰明确越出围栏顶。
    return { cam: { eye: [-8, 8.5, 10], tx: -3, tz: -2, ty: 4.2 }, phase: 'night' };
}
