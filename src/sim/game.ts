import { PART, type Build, type Part, type Slot } from './parts';
import { canFire, fireGun, hitTarget, type GunResult, type HitResult } from './physics';
import { TARGETS, type Target } from './targets';

export interface GameState {
  version: 1;
  money: number;
  build: Build;
  health: number;                 // 軌道健康 0..1
  best: Record<string, number>;   // 每個目標的最佳進度 0..1
  target: string;
  shots: number;
}

export const START_MONEY = 160;
const REPAIR_RATE = 0.4;

export const newGame = (): GameState => ({
  version: 1, money: START_MONEY,
  build: { power: 'socket', cap: null, shaper: null, rail: null, armature: null, projectile: 'coin', frame: null, cooling: null },
  health: 1, best: {}, target: 'can', shots: 0,
});

export const targetOf = (s: GameState): Target => TARGETS.find((t) => t.id === s.target) ?? TARGETS[0];

export const repairCost = (s: GameState) =>
  s.build.rail ? Math.ceil(PART[s.build.rail].price * REPAIR_RATE * (1 - s.health)) : 0;

/** 賣回價：完好原價；磨損軌道扣除維修費 */
export const resale = (s: GameState, slot: Slot) => {
  const id = s.build[slot];
  return id ? PART[id].price - (slot === 'rail' ? repairCost(s) : 0) : 0;
};

export const netPrice = (s: GameState, part: Part) => part.price - resale(s, part.slot);

export function buy(s: GameState, part: Part): GameState | null {
  if (s.build[part.slot] === part.id) return null;
  const cost = netPrice(s, part);
  if (cost > s.money) return null;
  return { ...s, money: s.money - cost, build: { ...s.build, [part.slot]: part.id }, health: part.slot === 'rail' ? 1 : s.health };
}

export function sell(s: GameState, slot: Slot): GameState | null {
  const id = s.build[slot];
  if (!id || PART[id].price === 0) return null;
  const free = slot === 'power' ? 'socket' : slot === 'projectile' ? 'coin' : null;
  return { ...s, money: s.money + resale(s, slot), build: { ...s.build, [slot]: free }, health: slot === 'rail' ? 1 : s.health };
}

export function repair(s: GameState): GameState | null {
  const cost = repairCost(s);
  if (!cost || cost > s.money) return null;
  return { ...s, money: s.money - cost, health: 1 };
}

/** 獎金：新紀錄按進度全數發放，重複深度只有少量；首次貫穿另有同額獎金 */
export function payout(target: Target, hit: HitResult, best: number) {
  const fresh = Math.max(0, hit.fraction - best) * target.bounty;
  const repeat = Math.min(hit.fraction, best) * target.bounty * 0.25;
  const clear = hit.cleared && best < 1 ? target.bounty : 0;
  return { fresh: Math.round(fresh), repeat: Math.round(repeat), clear, total: Math.max(1, Math.round(fresh) + Math.round(repeat) + clear) };
}

export interface Shot { gun: GunResult; hit: HitResult; target: Target; pay: ReturnType<typeof payout>; before: number; build: Build }

/** luck：0..1 亂數，令初速有 ±2% 誤差 */
export function shoot(s: GameState, charge: number, luck: number): { state: GameState; shot: Shot } | null {
  const raw = fireGun(s.build, charge, s.health);
  if (!raw) return null;
  const velocity = raw.velocity * (0.98 + 0.04 * luck);
  const gun = { ...raw, velocity, kinetic: 0.5 * raw.slugMass * velocity ** 2 };
  const target = targetOf(s);
  const before = s.best[target.id] ?? 0;
  const hit = hitTarget(s.build, gun, target);
  const pay = payout(target, hit, before);
  return {
    shot: { gun, hit, target, pay, before, build: { ...s.build } },
    state: {
      ...s, money: s.money + pay.total, health: Math.max(0, s.health - gun.wear), shots: s.shots + 1,
      best: { ...s.best, [target.id]: Math.max(before, hit.fraction) },
    },
  };
}

/** 砌不出能開的炮又不夠錢時，補到起步資金，避免卡死 */
export function bailout(s: GameState): GameState | null {
  if (canFire(s.build)) return null;
  const need = (s.build.cap ? 0 : PART.salvage.price) + (s.build.rail ? 0 : PART.strip.price);
  return s.money < need ? { ...s, money: need } : null;
}

export function load(raw: string | null): GameState {
  try {
    const s = JSON.parse(raw ?? '') as GameState;
    if (s.version !== 1 || typeof s.money !== 'number' || !Number.isFinite(s.money)) return newGame();
    const fresh = newGame();
    const build = { ...fresh.build };
    for (const slot of Object.keys(build) as Slot[]) {
      const id = s.build?.[slot];
      if (id && PART[id]?.slot === slot) build[slot] = id;
    }
    return { ...fresh, ...s, build, health: Math.min(1, Math.max(0, Number(s.health ?? 1))), best: { ...s.best } };
  } catch {
    return newGame();
  }
}
