// Sim — play state: clock, hunger/hp, 8-slot inventory, fire fuel, builds, score, win/lose.
// All numbers come from config.js (GDD §7.4 locked values).
import { DAY, DAY_SECONDS, DAYS, HUNGER, FOOD, FUEL_PER_WOOD, COSTS, SCORE, LIGHT_RADIUS } from './config.js';

export function createSim() {
  return {
    day: 1, t: 0, // seconds into the current day
    hp: 100, hunger: HUNGER.start,
    inv: { wood: 0, stone: 0, fibre: 0, glowcap: 0, kelp: 0, berry: 0, roasted: 0, dried: 0 },
    fire: { built: false, lit: false, fuel: 0, relight: 0 },
    built: {}, // kind -> count
    beaconLit: false,
    score: 0, repelled: 0, glowcapCollected: 0,
    state: 'menu', // menu | playing | paused | dead | win | survived
    weather: 'sunny', // sunny | fog | wind (seeded per day)
    objective: '天黑前：生起营火',
    message: '',
    messageT: 0,
    night: 0, // threats repelled tonight
  };
}
export function phaseT(sim) { return sim.t; }
export function isNight(sim) { return sim.t >= DAY.day + DAY.dusk && sim.t < DAY.day + DAY.dusk + DAY.night; }
export function isDusk(sim) { return sim.t >= DAY.day && sim.t < DAY.day + DAY.dusk; }
export function dayProgress(sim) { return sim.t / DAY_SECONDS; }
export function nightProgress(sim) {
  const start = DAY.day + DAY.dusk;
  return Math.max(0, Math.min(1, (sim.t - start) / DAY.night));
}
export function canAfford(sim, cost) {
  for (const k of Object.keys(cost)) if ((sim.inv[k] ?? 0) < cost[k]) return false;
  return true;
}
export function pay(sim, cost) {
  for (const k of Object.keys(cost)) sim.inv[k] -= cost[k];
}
export function addItem(sim, res, n) {
  sim.inv[res] = (sim.inv[res] ?? 0) + n;
  if (res === 'glowcap') sim.glowcapCollected += n;
}
export function eat(sim, res) {
  if ((sim.inv[res] ?? 0) <= 0) return false;
  sim.inv[res] -= 1;
  sim.hunger = Math.min(100, sim.hunger + FOOD[res]);
  return true;
}
export function addFuel(sim, n = 1) {
  if ((sim.inv.wood ?? 0) < n || !sim.fire.built) return false;
  sim.inv.wood -= n;
  sim.fire.fuel += n * FUEL_PER_WOOD;
  sim.fire.lit = true;
  return true;
}
export function buildCost(kind) { return COSTS[kind]; }
export function scoreTotal(sim) {
  const nights = Math.min(3, sim.day - (sim.state === 'playing' || sim.state === 'paused' ? 1 : 0));
  let s = 0;
  s += nights * SCORE.perNight;
  if (sim.state === 'win') s += SCORE.win;
  s += Math.round(sim.hp);
  s += Object.keys(sim.built).length * SCORE.perBuildKind;
  s += Math.min(6, sim.glowcapCollected) * SCORE.perGlowcap;
  s += Math.min(20, sim.repelled) * SCORE.perRepel;
  return Math.min(2890, s);
}
export function stepSim(sim, dt, ctx) {
  // ctx: { inShelter, nearFire, threatsNear }
  if (sim.state !== 'playing') return;
  sim.t += dt;
  if (sim.t >= DAY_SECONDS) {
    sim.t -= DAY_SECONDS;
    sim.day += 1;
    sim.weather = ['sunny', 'fog', 'wind'][sim.day % 3];
    if (sim.day > DAYS) {
      sim.state = sim.beaconLit ? 'win' : 'survived';
      return;
    }
    sim.score += SCORE.perNight;
  }
  const night = isNight(sim);
  sim.hunger -= (night ? HUNGER.drainNight : HUNGER.drainDay) * dt;
  if (sim.hunger <= 0) {
    sim.hunger = 0;
    sim.hp -= HUNGER.starve * dt;
  }
  if (ctx.inShelter && sim.fire.lit && sim.hunger > 75 && !ctx.threatsNear) {
    sim.hp = Math.min(100, sim.hp + HUNGER.regen * dt);
  }
  // 燃料只在夜里消耗（GDD §3「整夜需 6 木」与标定模型同口径）。
  // 修：旧版白天也烧燃料，每天白白烧掉约 8 木，信标经济凑不齐；白天/黄昏火亮着只作视觉，不耗燃料。
  if (sim.fire.lit && isNight(sim)) {
    sim.fire.fuel -= dt;
    if (sim.fire.fuel <= 0) { sim.fire.fuel = 0; sim.fire.lit = false; }
  }
  if (sim.hp <= 0) { sim.hp = 0; sim.state = 'dead'; }
  // objective line
  if (!sim.fire.built) sim.objective = '天黑前：生起营火（3 木 2 石）';
  else if (!sim.built.shelter) sim.objective = '搭庇护所（6 木 4 纤维），再给火添柴';
  else if (sim.day < 3) sim.objective = '第 ' + sim.day + ' 天：备足柴火，活过今夜';
  else if (!sim.beaconLit) sim.objective = '黄昏前建成信标（8 木 4 石 2 菌）';
  else sim.objective = '守住信标，等救援到来';
  if (sim.messageT > 0) sim.messageT -= dt;
}
export function setMessage(sim, msg, dur = 3) { sim.message = msg; sim.messageT = dur; }
export { LIGHT_RADIUS };
