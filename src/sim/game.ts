import { COIN, PART, SLOTS, baysTotal, baysUsed, countOf, countable, fitSlug, idOf, mixable, priceOf, qtyOf, statsOf, unitsOf, withCount, withOnly, type Build, type Items, type Part, type Slot, type Slug } from './parts';
import { bankOf, canFire, coolDown, fireGun, hitTarget, supplyOf, unitFault, type GunResult, type HitResult } from './physics';
import { ASKS, VISITOR, askAt, drawEncore, isKey, redos, showVisitor, targetFor, upcoming, type Ask } from './requests';
import { KINDS, type Target } from './targets';
import { FULL_DATA } from './estimate';
import { granted, measure } from './wish';
import { BURST_PAUSE, TYPES, doneCount, judge, restock, type Job, type JobType, type Order, type Verdict } from './orders';
import { readLivery, stock, type Livery } from './livery';

export interface GameState {
  version: 4;
  money: number;
  build: Build;
  health: number;               // 軌道健康 0..1
  heat: number;                 // 軌道殘熱
  best: Record<string, number>; // 每則留言的最佳進度 0..1
  wishes: Record<string, number>; // 已做到的額外要求
  known: Record<string, number>; // 每種目標試射過幾多炮（最多 3）
  pick: string;                 // 正在做的留言
  encore: Ask | null;           // 加場留言
  orders: Order[];              // 訂單板
  jobs: Partial<Record<JobType, number>>; // 每種訂單完成過幾多張
  prints: (Blueprint | null)[]; // 藍圖
  views: number;                // 累計觀看次數
  shots: number;
  livery: Livery;
}

/** 藍圖：記低整支炮的砌法，不包括零件本身 */
export interface Blueprint { name: string; build: Build }
export const PRINTS = 3;

const REPAIR_RATE = 0.4;
const FAULT_RATE = 0.3; // 爆一組電容的維修費（佔售價）

const build = (cap: Record<string, number>, rail: Record<string, number>): Build => ({
  items: { power: { socket: 1 }, cap, shaper: {}, rail, armature: {}, projectile: { coin: 1 }, frame: {}, cooling: {} },
  slug: { ...COIN },
});
/** 只有免費的插座和硬幣 */
export const bareBuild = () => build({}, {});
/** 開局送一支最低級的炮，身上沒有錢 */
export const newBuild = () => build({ salvage: 1 }, { strip: 1 });
export const newGame = (): GameState => ({ version: 4, money: 0, build: newBuild(), health: 1, heat: 0, best: {}, wishes: {}, known: {}, pick: ASKS[0].key, encore: null, orders: [], jobs: {}, prints: Array(PRINTS).fill(null), views: 0, shots: 0, livery: stock() });

/** 目前可以接的留言 */
export const asksOf = (s: GameState): Ask[] => [...upcoming(s.best), ...redos(s.best, s.wishes), ...(s.encore ? [s.encore] : []), ...(showVisitor(s.best) ? [VISITOR] : [])];
/** 連射測試做到一半：不可以改炮、維修或轉做其他 */
export const lockedBy = (s: GameState): Order | null => s.orders.find((o) => o.job.type === 'burst' && o.job.shots > 0) ?? null;
export const askOf = (s: GameState): Ask => lockedBy(s) ?? s.orders.find((o) => o.key === s.pick) ?? asksOf(s).find((a) => a.key === s.pick) ?? asksOf(s)[0];
/** 放棄連射測試：這張單作廢，換一張新的 */
export function abandon(s: GameState): GameState | null {
  const o = lockedBy(s);
  return o && { ...s, orders: restock(s.orders.filter((x) => x !== o), doneCount(s.best), s.shots), pick: upcoming(s.best)[0].key };
}
/** 對目前目標有幾多試射資料 */
export const knownOf = (s: GameState) => s.known[askOf(s).kind] ?? 0;
export const targetOf = (s: GameState): Target => targetFor(askOf(s));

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

/** 換上藍圖要付（正）或退（負）幾多錢。軌道一樣就保留現有軌道和損耗 */
export function planPrint(s: GameState, i: number): { cost: number; next: GameState } | null {
  const p = s.prints[i];
  if (!p) return null;
  const same = JSON.stringify(p.build.items.rail) === JSON.stringify(s.build.items.rail);
  const cost = SLOTS.reduce((c, { id }) => c + (id === 'rail' && same ? 0 : priceOf(p.build, id) - resale(s, id)), 0);
  return { cost, next: { ...s, money: s.money - cost, build: structuredClone(p.build), ...(!same && { health: 1, heat: 0 }) } };
}
export function usePrint(s: GameState, i: number): GameState | null {
  const p = planPrint(s, i);
  return p && p.next.money >= 0 && !lockedBy(s) ? p.next : null;
}
export const savePrint = (s: GameState, i: number, name: string): GameState => ({ ...s, prints: s.prints.map((p, k) => (k === i ? { name, build: structuredClone(s.build) } : p)) });

/** 炮身上的擊破標記：每完成一則留言一個，由易到難 */
export function marksOf(s: GameState): string[] {
  const out: string[] = [];
  for (let i = 0; i < ASKS.length || (s.best[askAt(i).key] ?? 0) >= 1; i++) if ((s.best[askAt(i).key] ?? 0) >= 1) out.push(askAt(i).kind);
  if ((s.best[VISITOR.key] ?? 0) >= 1) out.push(VISITOR.kind);
  return out;
}

export const setSlug = (s: GameState, slug: Slug): GameState => ({ ...s, build: { ...s.build, slug: fitSlug(idOf(s.build, 'projectile')!, slug) } });

/** 進度越深，每 1% 越值錢，鼓勵升級而不是打薄邊 */
export const worth = (t: Target, fraction: number) => fraction ** t.curve;

/** 射得穿收全數；射不穿的片照樣有人看，新進度多一點，重複只有少量 */
export function payout(target: Target, hit: HitResult, best: number, style = 0, wish = 0) {
  const looks = (n: number) => Math.round(n * style); // 炮夠型，多人看
  if (hit.cleared) return { clear: target.bounty, fresh: 0, repeat: 0, wish, style: looks(target.bounty), total: target.bounty + wish + looks(target.bounty) };
  const now = worth(target, hit.fraction), old = worth(target, Math.min(best, hit.fraction));
  const fresh = Math.round((now - old) * target.bounty * 0.4), repeat = Math.round(old * target.bounty * 0.1);
  const base = Math.max(8, fresh + repeat);
  return { clear: 0, fresh, repeat, wish: 0, style: looks(base), total: base + looks(base) };
}
const VIEWS = 38; // 每 $1 廣告費大約要幾多觀看

export interface Shot {
  gun: GunResult; hit: HitResult; target: Target; pay: ReturnType<typeof payout>; before: number; build: Build;
  fee: number; fault: number; net: number; charge: number;
  views: number;
  ask: Ask;
  /** 訂單的判定 */
  job: Verdict | null;
  /** 額外要求：今炮的數值和做到沒有 */
  wish: { value: number; ok: boolean } | null;
  /** 今炮之後有幾多試射資料；已經齊就是 null */
  learned: number | null;
  /** 完成後新出現的留言 */
  fresh: Ask | null;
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
  const ask = askOf(s), target = targetFor(ask), extra = ask.key === 'encore', order = s.orders.find((o) => o === ask) ?? null, before = extra || order ? 0 : s.best[ask.key] ?? 0;
  const hit = hitTarget(b, gun, target, rnd() ** 1.5);
  const wish = ask.wish ? { value: measure(ask.wish.kind, gun, hit), ok: granted(ask.wish, gun, hit) } : null;
  const job = order && judge(order, gun, hit);
  // 訂單按條件付款，不是片酬，所以沒有觀看和上鏡加成
  const pay = job ? { clear: job.status === 'done' ? job.pay : 0, fresh: job.status === 'done' ? 0 : job.pay, repeat: 0, wish: 0, style: 0, total: job.pay }
    : payout(target, hit, before, statsOf(b, 'frame')!.style, wish?.ok ? ask.wish!.bonus : 0);
  const seen = s.known[ask.kind] ?? 0, known = { ...s.known, [ask.kind]: Math.min(FULL_DATA, seen + 1) };
  const purse = s.money + pay.total;
  // 開支不會令錢變負數
  const fee = Math.min(gun.fee, purse), fault = blown ? Math.min(Math.ceil(blown.part.price * FAULT_RATE), purse - fee) : 0;
  const views = job ? 0 : Math.round(pay.total * VIEWS * (0.8 + 0.4 * rnd()));
  const best = extra || job ? s.best : { ...s.best, [ask.key]: Math.max(before, hit.fraction) };
  const next: GameState = {
    ...s, money: purse - fee - fault, health: Math.max(0, s.health - gun.wear), heat: Math.min(3, coolDown(b, s.heat + gun.heatRise, job?.after.type === 'burst' && job.status === 'going' ? BURST_PAUSE : 1)), shots: s.shots + 1, best, known, wishes: wish?.ok ? { ...s.wishes, [ask.key]: 1 } : s.wishes, views: s.views + views,
    encore: !job && hit.cleared && (extra || !s.encore) ? drawEncore(best, rnd) : s.encore,
  };
  const left = job && order ? s.orders.flatMap((o) => (o !== order ? [o] : job.status === 'going' ? [{ ...o, job: job.after }] : [])) : s.orders;
  next.orders = restock(left, doneCount(best), next.shots);
  if (job?.status === 'done') next.jobs = { ...s.jobs, [job.after.type]: (s.jobs[job.after.type] ?? 0) + 1 };
  // 做完或者失敗：換回留言，免得下一炮不知不覺開了新單
  if (job) next.pick = job.status === 'going' ? ask.key : upcoming(best)[0].key;
  else if (next.pick.startsWith('job-')) next.pick = ask.key;
  const open = asksOf(s).map((a) => a.key), fresh = !job && hit.cleared ? asksOf(next).find((a) => !a.redo && !open.includes(a.key) || (extra && a.key === 'encore')) ?? null : null;
  if (!job && hit.cleared && !extra && !(ask.redo && !wish?.ok)) next.pick = upcoming(best)[0].key;
  return { shot: { ask, job, wish, learned: seen < FULL_DATA ? seen + 1 : null, gun, hit, target, pay, before, build: structuredClone(b), fee, fault, charge, blown: blown?.part.name ?? null, net: pay.total - fee - fault, views, fresh }, state: next };
}

/** 砌不出能開的炮又不夠錢時，補到起步資金，避免卡死 */
export function bailout(s: GameState): GameState | null {
  if (canFire(s.build)) return null;
  const need = (qtyOf(s.build, 'cap') ? 0 : PART.salvage.price) + (qtyOf(s.build, 'rail') ? 0 : PART.strip.price);
  // 有其他零件可以賣就不資助，否則賣走電容再買別的就能無限領錢
  const assets = SLOTS.reduce((m, { id }) => m + resale(s, id), s.money);
  return assets < need ? { ...s, money: need } : null;
}

// ---------- 存檔 ----------
/** 第一版每件零件的售價，用來把舊存檔折現 */
const V1_PRICE: Record<string, number> = {
  diesel: 900, grid: 24000, salvage: 80, rack: 1200, bank: 32000, coil: 60, toroid: 700, pfn: 15000, strip: 60, bolted: 1100, composite: 30000,
  block: 40, ushape: 600, laminate: 12000, slug: 260, rod: 18000, trestle: 50, welded: 800, plinth: 20000, fan: 45, water: 650, cryo: 14000,
};
/** 第三版或以前的目標，對應現在哪一則留言 */
const OLD_BEST: Record<string, string> = { can: 'canx3', wood: 'woodx3', steel: 'steelx1', ceramic: 'ceramicx1', spaced: 'rhax6', armour: 'armourx3' };
const readAsk = (a: Partial<Ask> | null | undefined): Ask | null => (a && KINDS[a.kind ?? ''] && !KINDS[a.kind!].shield
  ? { key: 'encore', kind: a.kind!, n: clamp(Math.round(num(a.n, 1)), 1, 40), bounty: clamp(num(a.bounty, 20), 0, 1e6), from: String(a.from).slice(0, 20), text: String(a.text).slice(0, 80) } : null);
/** 只信進度，條件按現有數值夾好 */
function readOrder(o: Partial<Order> | null | undefined, shots: number): Order | null {
  const j = o?.job as Partial<Job> | undefined, type = TYPES.find((t) => t === j?.type);
  if (!o || !j || !type || !KINDS[o.kind ?? ''] || KINDS[o.kind!].shield) return null;
  const need = clamp(Math.round(num(j.need, 1)), 1, 9), tries = clamp(Math.round(num(j.tries, need)), need, 12), done = clamp(Math.round(num(j.shots, 0)), 0, tries - 1);
  return {
    key: `job-${type}`, kind: o.kind!, n: clamp(Math.round(num(o.n, 1)), 1, 40), bounty: clamp(num(o.bounty, 20), 0, 1e6), from: String(o.from).slice(0, 20), text: String(o.text).slice(0, 80),
    job: { type, need, tries, shots: done, hits: clamp(Math.round(num(j.hits, 0)), 0, Math.min(done, need - 1)), limit: clamp(num(j.limit, 100), 1, 1e4), tol: clamp(num(j.tol, 0), 0, 1), mass: clamp(num(j.mass, 0), 0, 10), wear: clamp(num(j.wear, 0), 0, 9), until: clamp(num(j.until, 0), 0, shots + 99) },
  };
}
function readBuild(x: { items?: unknown; slug?: Partial<Slug> } | null | undefined): Build {
  const build = bareBuild(), items = (x?.items ?? {}) as Partial<Items>;
  for (const { id: slot } of SLOTS) {
    const kept = Object.entries(items[slot] ?? {}).filter(([id]) => PART[id]?.slot === slot).slice(0, mixable(slot) ? 9 : 1)
      .map(([id, n]) => [id, countable(slot) ? clamp(Math.round(num(n, 1)), 1, 40) : 1]);
    if (kept.length) build.items[slot] = Object.fromEntries(kept);
  }
  build.slug = fitSlug(idOf(build, 'projectile')!, { length: num(x?.slug?.length, 0.05), diameter: num(x?.slug?.diameter, 0.01) });
  return build;
}
const num = (x: unknown, d: number) => (typeof x === 'number' && Number.isFinite(x) ? x : d);
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

export interface Loaded { state: GameState; note: string | null }
export function load(raw: string | null): Loaded {
  try {
    const s = JSON.parse(raw ?? '');
    const fresh = newGame();
    const best: Record<string, number> = {};
    if (s.version === 4) for (const [k, v] of Object.entries(s.best ?? {})) { if (isKey(k)) best[k] = clamp(num(v, 0), 0, 1); }
    else {
      // 舊目標換成留言：打穿過的，連同之前較易的都當完成
      const last = Math.max(-1, ...Object.entries(OLD_BEST).filter(([id]) => s.best?.[id] >= 1 && !(s.version === 1 && id === 'armour')).map(([, k]) => ASKS.findIndex((a) => a.key === k)));
      for (const a of ASKS.slice(0, last + 1)) best[a.key] = 1;
    }
    if (s.version === 1) {
      // 舊零件全數折現，讓玩家用新系統重砌
      const value = Object.values(s.build ?? {}).reduce((m: number, id) => m + (V1_PRICE[id as string] ?? 0), 0);
      return { state: { ...fresh, money: Math.max(0, Math.round(num(s.money, 0)) + value), best, pick: upcoming(best)[0].key, shots: num(s.shots, 0) }, note: '零件系統已更新：舊零件全數原價折現，請重新砌炮' };
    }
    if (![2, 3, 4].includes(s.version)) return { state: fresh, note: null };
    // 舊存檔沒有試射資料：射穿過的當作齊
    const known: Record<string, number> = {}, wishes: Record<string, number> = {};
    for (const a of ASKS) {
      if ((best[a.key] ?? 0) >= 1) known[a.kind] = FULL_DATA;
      if (s.wishes?.[a.key]) wishes[a.key] = 1;
    }
    for (const id of Object.keys(KINDS)) if (s.known?.[id] !== undefined) known[id] = clamp(Math.round(num(s.known[id], 0)), 0, FULL_DATA);
    // 第二版每個部件只有一款：parts + qty，直接轉成 items
    const items = s.version >= 3 ? s.build?.items : Object.fromEntries(SLOTS.map(({ id }) => [id, s.build?.parts?.[id] ? { [s.build.parts[id]]: s.build.qty?.[id] } : {}]));
    const build = readBuild({ items, slug: s.build?.slug }), shots = num(s.shots, 0);
    const saved = (Array.isArray(s.orders) ? s.orders : []).map((o: Partial<Order>) => readOrder(o, shots)).filter((o: Order | null): o is Order => !!o);
    const jobs = Object.fromEntries(TYPES.filter((t) => num(s.jobs?.[t], 0) > 0).map((t) => [t, Math.round(s.jobs[t])]));
    return {
      state: {
        ...fresh, build, best, known, wishes, money: Math.max(0, num(s.money, 0)), health: clamp(num(s.health, 1), 0, 1), heat: clamp(num(s.heat, 0), 0, 3),
        pick: isKey(s.pick) ? s.pick : upcoming(best)[0].key, encore: readAsk(s.encore), orders: restock(saved, doneCount(best), shots), jobs, prints: fresh.prints.map((_, i) => (s.prints?.[i]?.build ? { name: String(s.prints[i].name).slice(0, 24), build: readBuild(s.prints[i].build) } : null)),
        views: Math.max(0, num(s.views, 0)), shots, livery: readLivery(s.livery),
      }, note: s.version === 4 ? null : '目標改為觀眾留言，你的炮和錢都保留',
    };
  } catch {
    return { state: newGame(), note: null };
  }
}
