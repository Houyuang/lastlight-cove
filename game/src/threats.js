// Threats director — wave table, spawning, light rules, fence gnawing (GDD §7.4).
// Light is a wall, not a weapon: crabs stop at the light edge, stalkers cross slowed and
// burning, herons fear only the beacon beam.
import { WAVES, WAVE_SPLITS, THREAT, LIGHT_RADIUS } from './config.js';
import { createCrab, createStalker, createHeron } from './characterFactory.js';
import { createRandom } from './random.js';
import { heightAt } from './terrain.js';

export function createThreatDirector(rng) {
  return { rng, active: [], spawnedTonight: 0, waveIndex: 0, splitsDone: [false, false, false] };
}
export function lightRadiusAt(x, z, sim, firePos, lanternPos, beaconPos) {
  let r = 0;
  if (sim.fire.lit && firePos) r = Math.max(r, dist(x, z, firePos) <= LIGHT_RADIUS.fire ? 1 : 0);
  if (lanternPos && dist(x, z, lanternPos) <= LIGHT_RADIUS.lantern) r = Math.max(r, 1);
  if (sim.beaconLit && beaconPos && dist(x, z, beaconPos) <= LIGHT_RADIUS.beacon) r = Math.max(r, 2);
  return r; // 0 outside light, 1 in small light, 2 in beacon light
}
function dist(x, z, p) { return Math.hypot(x - p.x, z - p.z); }
export function spawnWave(dir, nightIdx, splitIdx, sim) {
  // 波次构成照标定模型：全夜队列洗牌后轮流发到三波（苇影兽分散入场，不许全挤在最后一波）。
  // 修：旧版按螃蟹→兽→鹭顺序切片，夜 2 的 3 只兽同到，玩家必死；与 GDD §7.3 标定模型不一致。
  if (!dir.queue || dir.queueNight !== nightIdx) {
    const wave = WAVES[nightIdx];
    const q = [];
    for (let i = 0; i < wave.crab; i++) q.push('crab');
    for (let i = 0; i < wave.stalker; i++) q.push('stalker');
    for (let i = 0; i < wave.heron; i++) q.push('heron');
    for (let i = q.length - 1; i > 0; i--) { const j = Math.floor(dir.rng() * (i + 1)); [q[i], q[j]] = [q[j], q[i]]; }
    dir.queue = q; dir.queueNight = nightIdx;
  }
  const out = [];
  const mk = (species) => {
    const a = dir.rng() * Math.PI * 2, r = 46 + dir.rng() * 8;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    let rig;
    if (species === 'crab') rig = createCrab();
    else if (species === 'stalker') rig = createStalker();
    else rig = createHeron();
    rig.group.position.set(x, species === 'heron' ? 14 + dir.rng() * 6 : heightAt(x, z), z);
    rig.species = species;
    rig.hp = THREAT[species].hp;
    rig.state = species === 'heron' ? 'circle' : 'approach'; // 苍鹭先盘旋后俯冲（修：旧版 state='approach' 使苍鹭出生即俯冲）
    rig.circleT = 0; rig.diveT = 0;
    rig.attackT = 0; rig.phase = dir.rng() * 6.28; rig.speed = THREAT[species].speed;
    rig.hitFlash = 0;
    out.push(rig);
    return rig;
  };
  for (let i = splitIdx; i < dir.queue.length; i += 3) mk(dir.queue[i]);
  dir.spawnedTonight += out.length;
  return out;
}
export function stepThreats(dir, dt, sim, player, fences, firePos, lanternPos, beaconPos, onDeath, onSpawn) {
  // spawn at 15%/50%/80% of the night
  const np = sim.t >= 145 && sim.t < 245 ? (sim.t - 145) / 100 : -1;
  if (np >= 0) {
    for (let i = 0; i < 3; i++) {
      if (np >= WAVE_SPLITS[i] && !dir.splitsDone[i]) {
        dir.splitsDone[i] = true;
        const fresh = spawnWave(dir, sim.day - 1, i, sim);
        for (const t of fresh) if (onSpawn) onSpawn(t); // 修：旧版只 push 进数组、从未 scene.add，实机波次隐形
        dir.active.push(...fresh);
      }
    }
  } else {
    dir.splitsDone = [false, false, false];
    dir.spawnedTonight = 0;
    dir.queue = null; dir.queueNight = -1; // 夜外清掉洗牌队列，下一夜重洗
  }
  const px = player.position.x, pz = player.position.z;
  for (const t of dir.active) {
    if (t.hp <= 0) continue; // 已死的本轮不行动（计数在循环后统一做）
    const dx = px - t.group.position.x, dz = pz - t.group.position.z;
    const d = Math.hypot(dx, dz);
    const light = lightRadiusAt(t.group.position.x, t.group.position.z, sim, firePos, lanternPos, beaconPos);
    t.phase += dt * 3;
    if (t.species === 'crab') {
      // stops at the light edge, lunges periodically; the edge is the radius of the
      // light the crab is standing in (fire 7m / beacon 15m)
      const edge = light === 2 ? LIGHT_RADIUS.beacon + 0.5 : sim.fire.lit ? LIGHT_RADIUS.fire + 0.5 : 0;
      if (light > 0 && d < edge + 1.2) {
        // pounce cycle: 11-16 s — handled by attackT
        t.attackT += dt;
        if (t.attackT > 13 && d < 2.2) {
          player.hp -= THREAT.crab.dmg * dt * 2;
          t.attackT = 0;
        }
        // gnaw a fence if one is between crab and player
        for (const f of fences) {
          if (Math.hypot(f.x - t.group.position.x, f.z - t.group.position.z) < 2.2) {
            f.hp -= THREAT.crab.gnaw * dt;
          }
        }
      } else {
        moveToward(t, dx, dz, d, dt, 1);
      }
    } else if (t.species === 'stalker') {
      // GDD §7.4：兽穿光速度 ×0.5 + 光灼 1.5/秒——火/提灯/信标同值，信标只扩大光半径；
      // 4/秒的信标灼伤只针对苍鹭。修：旧版 light===2 时兽也吃 4/秒 + ×0.3，与 GDD 不符。
      let sp = t.speed;
      if (light >= 1) { sp *= 0.5; t.hp -= 1.5 * dt; } // 光灼
      if (d > 1.6) moveToward(t, dx, dz, d, dt, sp / t.speed);
      else { player.hp -= THREAT.stalker.dmg * dt; t.attackT += dt; }
      for (const f of fences) {
        if (Math.hypot(f.x - t.group.position.x, f.z - t.group.position.z) < 2.2) f.hp -= THREAT.stalker.gnaw * dt;
      }
    } else if (t.species === 'heron') {
      // circles, then dives; only the beacon burns it
      if (light === 2) t.hp -= 4 * dt;
      if (t.state === 'circle') {
        t.circleT = (t.circleT || 0) + dt;
        const a = t.circleT * 0.5;
        t.group.position.x = px + Math.cos(a) * 14;
        t.group.position.z = pz + Math.sin(a) * 14;
        t.group.position.y = 12;
        if (t.circleT > 6) { t.state = 'dive'; t.diveT = 0; }
      } else {
        t.diveT = (t.diveT || 0) + dt;
        const u = Math.min(1, t.diveT / 1.1);
        t.group.position.y = 12 * (1 - u) + 1.2 * u;
        t.group.position.x += dx / d * 6 * dt;
        t.group.position.z += dz / d * 6 * dt;
        if (u >= 1) {
          player.hp -= THREAT.heron.dmg;
          t.state = 'circle'; t.circleT = 0;
          t.group.position.y = 12;
        }
      }
    }
    if (t.hitFlash > 0) t.hitFlash -= dt;
  }
  // 死亡处理（循环后统一扫一遍再过滤）：任何来源的击杀（玩家挥击/光灼）只计一次 repelled 并移出场景。
  // 修：旧版只在循环顶部计数，循环体内光灼致死的威胁在当轮 filter 即被剔除、永不计分。
  for (const t of dir.active) {
    if (t.hp <= 0 && !t.counted) { t.counted = true; sim.repelled += 1; if (onDeath) onDeath(t); }
  }
  dir.active = dir.active.filter((t) => t.hp > 0);
}
function moveToward(t, dx, dz, d, dt, factor) {
  if (d < 0.01) return;
  const sp = t.speed * factor;
  t.group.position.x += (dx / d) * sp * dt;
  t.group.position.z += (dz / d) * sp * dt;
  t.group.position.y = t.species === 'heron' ? t.group.position.y : heightAt(t.group.position.x, t.group.position.z);
  t.group.rotation.y = Math.atan2(dx, dz);
}
export { createRandom };
