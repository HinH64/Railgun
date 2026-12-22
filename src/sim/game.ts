import { COIN, PART, SLOTS, baysTotal, baysUsed, countable, fitSlug, qtyOf, statsOf, type Build, type Part, type Slot, type Slug } from './parts';
import { canFire, coolDown, fireGun, hitTarget, type GunResult, type HitResult } from './physics';
import { TARGETS, type Target } from './targets';

export interface GameState {
  version: 2;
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
  parts: { power: 'socket', cap: null, shaper: null, rail: null, armature: null, projectile: 'coin', frame: null, cooling: null },
  qty: { power: 1, cap: 1, shaper: 1, rail: 1, armature: 1, projectile: 1, frame: 1, cooling: 1 },
  slug: { ...COIN },
});
export const newGame = (): GameState => ({ version: 2, money: START_MONEY, build: newBuild(), health: 1, heat: 0, best: {}, target: 'can', shots: 0 });

export const targetOf = (s: GameState): Target => TARGETS.find((t) => t.id === s.target) ?? TARGETS[0];
const partIn = (s: GameState, slot: Slot) => (s.build.parts[slot] ? PART[s.build.parts[slot]!] : null);

export const repairCost = (s: GameState) => {
  const r = partIn(s, 'rail');
  return r ? Math.ceil(r.price * s.build.qty.rail * REPAIR_RATE * (1 - s.health)) : 0;
};

/** 整個部件賣回價；磨損軌道扣除維修費 */
export const resale = (s: GameState, slot: Slot) => {
  const p = partIn(s, slot);
  return p ? p.price * qtyOf(s.build, slot) - (slot === 'rail' ? repairCost(s) : 0) : 0;
};

const withPart = (b: Build, part: Part, n: number): Build => ({
  parts: { ...b.parts, [part.slot]: part.id },
  qty: { ...b.qty, [part.slot]: n },
  slug: part.slot === 'projectile' ? fitSlug(part.id, part.id === 'coin' ? COIN : b.parts.projectile === 'coin' ? { length: 0.05, diameter: 0.01 } : b.slug) : b.slug,
});

/** 換款式時盡量保留原有數量；不夠錢或掛位就減少 */
export function planBuy(s: GameState, part: Part): { n: number; cost: number; build: Build } | { n: 0; reason: 'own' | 'money' | 'bays'; short: number } {
  if (s.build.parts[part.slot] === part.id) return { n: 0, reason: 'own', short: 0 };
  const back = resale(s, part.slot), want = countable(part.slot) ? Math.max(1, qtyOf(s.build, part.slot)) : 1;
  let blocked: 'money' | 'bays' = 'money';
  for (let n = want; n >= 1; n--) {
    const build = withPart(s.build, part, n), cost = part.price * n - back;
    if (baysUsed(build) > baysTotal(build)) { blocked = 'bays'; continue; }
    blocked = 'money';
    if (cost <= s.money) return { n, cost, build };
  }
  return { n: 0, reason: blocked, short: Math.ceil(part.price - back - s.money) };
}

export function buy(s: GameState, part: Part): GameState | null {
  const p = planBuy(s, part);
  if (!p.n || !('build' in p)) return null;
  const rail = part.slot === 'rail';
  return { ...s, money: s.money - p.cost, build: p.build, health: rail ? 1 : s.health, heat: rail ? 0 : s.heat };
}

export type AddBlock = 'money' | 'bays' | null;
export function addBlock(s: GameState, slot: Slot): AddBlock {
  const p = partIn(s, slot);
  if (!p) return 'money';
  if (baysUsed(s.build) >= baysTotal(s.build)) return 'bays';
  return p.price > s.money ? 'money' : null;
}
/** 加一件：每件都要付錢。新軌道是全新的，會拉高平均健康 */
export function addOne(s: GameState, slot: Slot): GameState | null {
  const p = partIn(s, slot);
  if (!p || !countable(slot) || addBlock(s, slot)) return null;
  const n = s.build.qty[slot];
  return {
    ...s, money: s.money - p.price, build: { ...s.build, qty: { ...s.build.qty, [slot]: n + 1 } },
    health: slot === 'rail' ? (s.health * n + 1) / (n + 1) : s.health,
  };
}
/** 減一件的退款 */
export const unitResale = (s: GameState, slot: Slot) => {
  const p = partIn(s, slot);
  return p ? Math.floor(p.price * (slot === 'rail' ? 1 - REPAIR_RATE * (1 - s.health) : 1)) : 0;
};
export function removeOne(s: GameState, slot: Slot): GameState | null {
  const p = partIn(s, slot), n = s.build.qty[slot];
  if (!p || !countable(slot) || n <= 1) return null;
  return { ...s, money: s.money + unitResale(s, slot), build: { ...s.build, qty: { ...s.build.qty, [slot]: n - 1 } } };
}

export function sell(s: GameState, slot: Slot): GameState | null {
  const p = partIn(s, slot);
  if (!p || p.price === 0) return null;
  const free = slot === 'power' ? 'socket' : slot === 'projectile' ? 'coin' : null;
  const build: Build = {
    parts: { ...s.build.parts, [slot]: free }, qty: { ...s.build.qty, [slot]: 1 },
    slug: slot === 'projectile' ? { ...COIN } : s.build.slug,
  };
  if (baysUsed(build) > baysTotal(build)) return null; // 先減件數才可拆炮架
  const rail = slot === 'rail';
  return { ...s, money: s.money + resale(s, slot), build, health: rail ? 1 : s.health, heat: rail ? 0 : s.heat };
}

export function repair(s: GameState): GameState | null {
  const cost = repairCost(s);
  return !cost || cost > s.money ? null : { ...s, money: s.money - cost, health: 1 };
}

export const setSlug = (s: GameState, slug: Slug): GameState => ({ ...s, build: { ...s.build, slug: fitSlug(s.build.parts.projectile!, slug) } });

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
}

export function shoot(s: GameState, charge: number, rnd: () => number): { state: GameState; shot: Shot } | null {
  const b = s.build, base = fireGun(b, { charge, health: s.health, heat: s.heat });
  if (!base) return null;
  const n = qtyOf(b, 'cap'), blown = rnd() < base.faultChance;
  const jitter = 1 - (1 - statsOf(b, 'power')!.stability) * rnd();
  const gun = fireGun(b, { charge, health: s.health, heat: s.heat, energyFactor: jitter * (blown ? Math.max(0.6, 1 - 1 / n) : 1) })!;
  const target = targetOf(s), before = s.best[target.id] ?? 0;
  const hit = hitTarget(b, gun, target, rnd() ** 1.5);
  const pay = payout(target, hit, before);
  const purse = s.money + pay.total;
  // 開支不會令錢變負數
  const fee = Math.min(gun.fee, purse), fault = blown ? Math.min(Math.ceil(PART[b.parts.cap!].price * FAULT_RATE), purse - fee) : 0;
  return {
    shot: { gun, hit, target, pay, before, build: structuredClone(b), fee, fault, net: pay.total - fee - fault },
    state: {
      ...s, money: purse - fee - fault, health: Math.max(0, s.health - gun.wear), heat: Math.min(3, coolDown(b, s.heat + gun.heatRise)), shots: s.shots + 1,
      best: { ...s.best, [target.id]: Math.max(before, hit.fraction) },
    },
  };
}

/** 砌不出能開的炮又不夠錢時，補到起步資金，避免卡死 */
export function bailout(s: GameState): GameState | null {
  if (canFire(s.build)) return null;
  const need = (s.build.parts.cap ? 0 : PART.salvage.price) + (s.build.parts.rail ? 0 : PART.strip.price);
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
    if (s.version !== 2) return { state: fresh, note: null };
    const build = newBuild();
    for (const { id } of SLOTS) {
      const p = s.build?.parts?.[id];
      if (p && PART[p]?.slot === id) { build.parts[id] = p; build.qty[id] = countable(id) ? clamp(Math.round(num(s.build.qty?.[id], 1)), 1, 40) : 1; }
    }
    build.slug = fitSlug(build.parts.projectile!, { length: num(s.build?.slug?.length, 0.05), diameter: num(s.build?.slug?.diameter, 0.01) });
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
