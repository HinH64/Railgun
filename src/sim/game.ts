import { COIN, PART, SLOTS, baysTotal, baysUsed, countOf, countable, fitSlug, idOf, mixable, priceOf, qtyOf, unitsOf, withCount, withOnly, type Build, type Items, type Part, type Slot, type Slug } from './parts';
import { bankOf, canFire, coolDown, fireGun, hitTarget, supplyOf, unitFault, type GunResult, type HitResult } from './physics';
import { TARGETS, type Target } from './targets';

export interface GameState {
  version: 3;
  money: number;
  build: Build;
  health: number;               // 軌道健康 0..1
  heat: number;                 // 軌道殘熱
  best: Record<string, number>; // 每個目標的最佳進度 0..1
  target: string;
  shots: number;
}

export const START_MONEY = 200;
const REPAIR_RATE = 0.4;
const FAULT_RATE = 0.3; // 爆一組電容的維修費（佔售價）

export const newBuild = (): Build => ({
  items: { power: { socket: 1 }, cap: {}, shaper: {}, rail: {}, armature: {}, projectile: { coin: 1 }, frame: {}, cooling: {} },
  slug: { ...COIN },
});
export const newGame = (): GameState => ({ version: 3, money: START_MONEY, build: newBuild(), health: 1, heat: 0, best: {}, target: 'can', shots: 0 });

export const targetOf = (s: GameState): Target => TARGETS.find((t) => t.id === s.target) ?? TARGETS[0];

export const repairCost = (s: GameState) => Math.ceil(priceOf(s.build, 'rail') * REPAIR_RATE * (1 - s.health));

/** 整個部件賣回價；磨損軌道扣除維修費 */
export const resale = (s: GameState, slot: Slot) => priceOf(s.build, slot) - (slot === 'rail' ? repairCost(s) : 0);

/** 不可混用的部件：換成新款式 */
const swapped = (b: Build, part: Part, n: number): Build => {
  const next = withOnly(b, part.slot, part.id, n);
  if (part.slot === 'projectile') next.slug = fitSlug(part.id, part.id === 'coin' ? COIN : idOf(b, 'projectile') === 'coin' ? { length: 0.05, diameter: 0.01 } : b.slug);
  return next;
};

export type Plan = { n: number; cost: number; build: Build } | { n: 0; reason: 'own' | 'money' | 'bays'; short: number };
/** 可混用的部件：加一件。其他：換款式，盡量保留原有數量，不夠錢或掛位就減少 */
export function planBuy(s: GameState, part: Part): Plan {
  const fits = (b: Build) => baysUsed(b) <= baysTotal(b);
  if (mixable(part.slot)) {
    const build = withCount(s.build, part.id, countOf(s.build, part.id) + 1);
    if (!fits(build)) return { n: 0, reason: 'bays', short: 0 };
    return part.price <= s.money ? { n: 1, cost: part.price, build } : { n: 0, reason: 'money', short: Math.ceil(part.price - s.money) };
  }
  if (countOf(s.build, part.id)) return { n: 0, reason: 'own', short: 0 };
  const back = resale(s, part.slot), want = countable(part.slot) ? Math.max(1, qtyOf(s.build, part.slot)) : 1;
  let blocked: 'money' | 'bays' = 'money';
  for (let n = want; n >= 1; n--) {
    const build = swapped(s.build, part, n), cost = part.price * n - back;
    if (!fits(build)) { blocked = 'bays'; continue; }
    blocked = 'money';
    if (cost <= s.money) return { n, cost, build };
  }
  return { n: 0, reason: blocked, short: Math.ceil(part.price - back - s.money) };
}

export function buy(s: GameState, part: Part): GameState | null {
  const p = planBuy(s, part);
  if (!('build' in p)) return null;
  const rail = part.slot === 'rail';
  return { ...s, money: s.money - p.cost, build: p.build, health: rail ? 1 : s.health, heat: rail ? 0 : s.heat };
}

export function addBlock(s: GameState, part: Part): 'money' | 'bays' | null {
  if (baysUsed(s.build) >= baysTotal(s.build)) return 'bays';
  return part.price > s.money ? 'money' : null;
}
/** 加一件：每件都要付錢。新軌道是全新的，會拉高平均健康 */
export function addOne(s: GameState, part: Part): GameState | null {
  const n = countOf(s.build, part.id);
  if (!countable(part.slot) || (!mixable(part.slot) && !n) || addBlock(s, part)) return null;
  return {
    ...s, money: s.money - part.price, build: withCount(s.build, part.id, n + 1),
    health: part.slot === 'rail' ? (s.health * n + 1) / (n + 1) : s.health,
  };
}
/** 減一件的退款 */
export const unitResale = (s: GameState, part: Part) => Math.floor(part.price * (part.slot === 'rail' ? 1 - REPAIR_RATE * (1 - s.health) : 1));
/** 減一件。軌道最少一節；電源拆清會變回家用插座 */
export function removeOne(s: GameState, part: Part): GameState | null {
  const n = countOf(s.build, part.id);
  if (!countable(part.slot) || !n || (part.slot === 'rail' && n === 1)) return null;
  let build = withCount(s.build, part.id, n - 1);
  if (part.slot === 'power' && !qtyOf(build, 'power')) {
    if (part.id === 'socket') return null;
    build = withOnly(build, 'power', 'socket');
  }
  return { ...s, money: s.money + unitResale(s, part), build };
}

export function sell(s: GameState, slot: Slot): GameState | null {
  if (!priceOf(s.build, slot)) return null;
  const build = withOnly(s.build, slot, slot === 'power' ? 'socket' : slot === 'projectile' ? 'coin' : null);
  if (slot === 'projectile') build.slug = { ...COIN };
  if (baysUsed(build) > baysTotal(build)) return null; // 先減件數才可拆炮架
  const rail = slot === 'rail';
  return { ...s, money: s.money + resale(s, slot), build, health: rail ? 1 : s.health, heat: rail ? 0 : s.heat };
}

export function repair(s: GameState): GameState | null {
  const cost = repairCost(s);
  return !cost || cost > s.money ? null : { ...s, money: s.money - cost, health: 1 };
}

export const setSlug = (s: GameState, slug: Slug): GameState => ({ ...s, build: { ...s.build, slug: fitSlug(idOf(s.build, 'projectile')!, slug) } });

/** 進度越深，每 1% 越值錢，鼓勵升級而不是打薄邊 */
export const worth = (t: Target, fraction: number) => fraction ** t.curve;

/** 獎金：新紀錄按進度全數發放，重複深度只有少量；首次貫穿另有同額獎金 */
export function payout(target: Target, hit: HitResult, best: number) {
  const fresh = Math.max(0, worth(target, hit.fraction) - worth(target, best)) * target.bounty;
  const repeat = worth(target, Math.min(hit.fraction, best)) * target.bounty * 0.2;
  const clear = hit.cleared && best < 1 ? target.bounty : 0;
  return { fresh: Math.round(fresh), repeat: Math.round(repeat), clear, total: Math.max(1, Math.round(fresh) + Math.round(repeat) + clear) };
}

export interface Shot {
  gun: GunResult; hit: HitResult; target: Target; pay: ReturnType<typeof payout>; before: number; build: Build;
  fee: number; fault: number; net: number;
  /** 爆了的電容名稱 */
  blown: string | null;
}

/** 按故障率抽出爆了哪一款電容 */
function pickFault(b: Build, charge: number, roll: number) {
  const units = unitsOf(b, 'cap'), weight = units.map((u) => unitFault(u.stats.fault, charge) * u.n);
  let x = roll * weight.reduce((a, w) => a + w, 0);
  return units.find((_, i) => (x -= weight[i]) <= 0) ?? units[units.length - 1];
}

export function shoot(s: GameState, charge: number, rnd: () => number): { state: GameState; shot: Shot } | null {
  const b = s.build, base = fireGun(b, { charge, health: s.health, heat: s.heat });
  if (!base) return null;
  const blown = rnd() < base.faultChance ? pickFault(b, charge, rnd()) : null;
  const jitter = 1 - (1 - supplyOf(b).stability) * rnd();
  const gun = fireGun(b, { charge, health: s.health, heat: s.heat, energyFactor: jitter * (blown ? Math.max(0.6, 1 - blown.stats.energy / bankOf(b).stored) : 1) })!;
  const target = targetOf(s), before = s.best[target.id] ?? 0;
  const hit = hitTarget(b, gun, target, rnd() ** 1.5);
  const pay = payout(target, hit, before);
  const purse = s.money + pay.total;
  // 開支不會令錢變負數
  const fee = Math.min(gun.fee, purse), fault = blown ? Math.min(Math.ceil(blown.part.price * FAULT_RATE), purse - fee) : 0;
  return {
    shot: { gun, hit, target, pay, before, build: structuredClone(b), fee, fault, blown: blown?.part.name ?? null, net: pay.total - fee - fault },
    state: {
      ...s, money: purse - fee - fault, health: Math.max(0, s.health - gun.wear), heat: Math.min(3, coolDown(b, s.heat + gun.heatRise)), shots: s.shots + 1,
      best: { ...s.best, [target.id]: Math.max(before, hit.fraction) },
    },
  };
}

/** 砌不出能開的炮又不夠錢時，補到起步資金，避免卡死 */
export function bailout(s: GameState): GameState | null {
  if (canFire(s.build)) return null;
  const need = (qtyOf(s.build, 'cap') ? 0 : PART.salvage.price) + (qtyOf(s.build, 'rail') ? 0 : PART.strip.price);
  return s.money < need ? { ...s, money: need } : null;
}

// ---------- 存檔 ----------
/** 第一版每件零件的售價，用來把舊存檔折現 */
const V1_PRICE: Record<string, number> = {
  diesel: 900, grid: 24000, salvage: 80, rack: 1200, bank: 32000, coil: 60, toroid: 700, pfn: 15000, strip: 60, bolted: 1100, composite: 30000,
  block: 40, ushape: 600, laminate: 12000, slug: 260, rod: 18000, trestle: 50, welded: 800, plinth: 20000, fan: 45, water: 650, cryo: 14000,
};
const num = (x: unknown, d: number) => (typeof x === 'number' && Number.isFinite(x) ? x : d);
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

export interface Loaded { state: GameState; note: string | null }
export function load(raw: string | null): Loaded {
  try {
    const s = JSON.parse(raw ?? '');
    const fresh = newGame();
    const best: Record<string, number> = {};
    for (const t of TARGETS) if (s.best?.[t.id]) best[t.id] = clamp(num(s.best[t.id], 0), 0, 1);
    if (s.version === 1) {
      // 舊零件全數折現，讓玩家用新系統重砌；厚裝甲已加厚，所以紀錄重計
      const value = Object.values(s.build ?? {}).reduce((m: number, id) => m + (V1_PRICE[id as string] ?? 0), 0);
      delete best.armour;
      return { state: { ...fresh, money: Math.max(START_MONEY, Math.round(num(s.money, 0)) + value), best, shots: num(s.shots, 0) }, note: '零件系統已更新：舊零件全數原價折現，請重新砌炮' };
    }
    if (s.version !== 2 && s.version !== 3) return { state: fresh, note: null };
    const build = newBuild();
    // 第二版每個部件只有一款：parts + qty，直接轉成 items
    const items: Items = s.version === 3 ? s.build?.items : Object.fromEntries(SLOTS.map(({ id }) => [id, s.build?.parts?.[id] ? { [s.build.parts[id]]: s.build.qty?.[id] } : {}]));
    for (const { id: slot } of SLOTS) {
      const kept = Object.entries(items?.[slot] ?? {}).filter(([id]) => PART[id]?.slot === slot).slice(0, mixable(slot) ? 9 : 1)
        .map(([id, n]) => [id, countable(slot) ? clamp(Math.round(num(n, 1)), 1, 40) : 1]);
      if (kept.length) build.items[slot] = Object.fromEntries(kept);
    }
    build.slug = fitSlug(idOf(build, 'projectile')!, { length: num(s.build?.slug?.length, 0.05), diameter: num(s.build?.slug?.diameter, 0.01) });
    return {
      state: {
        ...fresh, build, best, money: Math.max(0, num(s.money, START_MONEY)), health: clamp(num(s.health, 1), 0, 1), heat: clamp(num(s.heat, 0), 0, 3),
        target: TARGETS.some((t) => t.id === s.target) ? s.target : 'can', shots: num(s.shots, 0),
      }, note: null,
    };
  } catch {
    return { state: newGame(), note: null };
  }
}
