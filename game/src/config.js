// LASTLIGHT COVE — every tuning number in one place (GDD §7.4 locked values).
export const STEP = 1 / 60;
export const DAY = { day: 120, dusk: 25, night: 100, dawn: 15 };
export const DAY_SECONDS = DAY.day + DAY.dusk + DAY.night + DAY.dawn; // 260
export const DAYS = 3;
export const HUNGER = { start: 80, drainDay: 0.21, drainNight: 0.15, starve: 0.8, regen: 0.25 };
export const FOOD = { kelp: 16, berry: 24, roasted: 38, dried: 34 };
export const FUEL_PER_WOOD = 19; // seconds of fire per wood
export const RELIGHT_SECONDS = 8;
export const LIGHT_RADIUS = { fire: 7, lantern: 4.5, beacon: 15 };
export const TOOL = { damage: 8, swing: 0.9, reachFalloff: 0.6 };
export const THREAT = {
  crab: { hp: 16, dmg: 6, speed: 1.6, gnaw: 1.2 },
  stalker: { hp: 38, dmg: 10, speed: 2.6, gnaw: 2.0 },
  heron: { hp: 44, dmg: 14, speed: 5.0 },
};
export const WAVES = [
  { crab: 5, stalker: 1, heron: 0 },
  { crab: 8, stalker: 3, heron: 0 },
  { crab: 10, stalker: 5, heron: 1 },
];
export const WAVE_SPLITS = [0.15, 0.5, 0.8]; // night progress fractions
export const FENCE_HP = 60;
export const COSTS = {
  fire: { wood: 3, stone: 2 },
  shelter: { wood: 6, fibre: 4 },
  lantern: { wood: 2, fibre: 1, glowcap: 1 },
  fence: { wood: 2, fibre: 4 },
  rack: { wood: 3, fibre: 3 },
  beacon: { wood: 8, stone: 4, glowcap: 2 },
};
export const BUILD_NAMES = {
  fire: '营火', shelter: '庇护所', lantern: '提灯', fence: '苇围栏', rack: '晾架', beacon: '信标',
};
export const SCORE = { perNight: 400, win: 600, perBuildKind: 90, perGlowcap: 25, perRepel: 15 };
export const STARS = { one: 1700, two: 2600, three: 2925 };
export const ISLAND_RADIUS = 60;
export const PLAYER_SPEED = 6.5;
export const PLAYER_RUN = 9.5;
