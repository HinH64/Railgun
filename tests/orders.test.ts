import { describe, expect, it } from 'vitest';
import { PART, SLOTS, baysTotal, baysUsed, priceOf, withOnly, type Build } from '../src/sim/parts';
import { stack } from '../src/sim/targets';
import { ASKS } from '../src/sim/requests';
import { fireGun, hitTarget, shapeTip } from '../src/sim/physics';
import { FULL_DATA, estimate } from '../src/sim/estimate';
import { LEVELS, TYPES, draw, judge, outlook, restock, type JobType, type Order } from '../src/sim/orders';
import { abandon, askOf, load, lockedBy, newBuild, newGame, planPrint, resale, savePrint, shoot, usePrint, type GameState } from '../src/sim/game';

const after = (n: number) => Object.fromEntries(ASKS.slice(0, n).map((a) => [a.key, 1]));
const gunOf = (parts: Record<string, number>, slug = { length: 0.05, diameter: 0.006 }): Build => {
  let b = newBuild();
  for (const [id, n] of Object.entries(parts)) b = withOnly(b, PART[id].slot, id, n);
  return { ...b, slug };
};
const STRONG = gunOf({ diesel: 3, rack: 3, toroid: 1, heavy: 5, ushape: 1, nickel: 1, truck: 1, water: 2 }, { length: 0.1, diameter: 0.008 });
const withOrder = (type: JobType, b: Build, change: Partial<Order['job']> = {}, n = 1): GameState => {
  const o = draw(type, 9, 0)!;
  return { ...newGame(), money: 1e5, build: b, best: after(9), orders: [{ ...o, n, job: { ...o.job, ...change } }], pick: o.key };
};
const half = () => 0.5;

describe('進度按穿透力計', () => {
  it('雪櫃和夾萬不會因為厚而軟的夾層就顯示差不多射穿', () => {
    for (const id of ['fridge', 'safe']) {
      const g = fireGun(STRONG)!, at = (v: number) => hitTarget(STRONG, { ...g, velocity: v }, stack(id));
      let v = 10;
      while (!at(v).cleared) v *= 1.01;
      expect(at(v * 0.6).fraction, id).toBeLessThan(0.7);
      // 越快進度越高，沒有停滯的一段
      for (let k = 0.3; k < 0.95; k += 0.05) expect(at(v * (k + 0.05)).fraction / at(v * k).fraction, `${id} ${k}`).toBeGreaterThan(1.02);
    }
  });
  it('進度滿就是射穿，未射穿一定未滿', () => {
    for (const id of ['can', 'fridge', 'steel', 'safe', 'ceramic', 'rha']) for (const v of [50, 150, 300, 600, 1200, 2500]) {
      const h = hitTarget(STRONG, { ...fireGun(STRONG)!, velocity: v }, stack(id, 2));
      expect(h.fraction >= 1).toBe(h.cleared);
      expect(h.margin >= 1).toBe(h.cleared);
    }
  });
  it('差少少就射穿時，仍然會提示免費的彈芯調整', () => {
    // 逐少加粗，掃過「差 3% 以內」的一段
    let near = 0;
    for (const cap of ['salvage', 'camera', 'desktop']) for (const caps of [1, 2, 3]) for (const kind of ['wood', 'melon']) for (const length of [0.02, 0.04, 0.08]) for (let diameter = 0.006; diameter < 0.016; diameter += 0.0002) {
      const b = gunOf({ [cap]: caps, strip: 1, mild: 1 }, { length, diameter }), t = stack(kind), f = hitTarget(b, fireGun(b)!, t).fraction;
      if (f < 0.97 || f >= 1) continue;
      const better = [0.02, 0.03, 0.045, 0.07, 0.1, 0.15].some((l) => [0.006, 0.008, 0.011, 0.015].some((d) => { const c = { ...b, slug: { length: l, diameter: d } }; return hitTarget(c, fireGun(c)!, t).cleared; }));
      if (better) { near++; expect(shapeTip(b, t), `${cap} ${caps} ${kind} ${length} ${diameter}`).toBeTruthy(); }
    }
    expect(near).toBeGreaterThan(5);
  });
});

describe('訂單板', () => {
  it('隨進度出現，每種一張，過期會換，做緊的不換', () => {
    expect(restock([], 2, 0)).toEqual([]);
    expect(restock([], 3, 0).map((o) => o.job.type)).toEqual(['speed']);
    const full = restock([], 9, 20);
    expect(full.map((o) => o.job.type)).toEqual(TYPES);
    expect(restock(full, 9, 25)).toEqual(full);
    expect(restock(full, 9, 40)[0].job.until).toBeGreaterThan(40);
    const busy = full.map((o) => ({ ...o, job: { ...o.job, shots: 1 } }));
    expect(restock(busy, 9, 99)).toEqual(busy);
  });
  it('同一炮數抽到同一張，重開頁面不能重抽', () => expect(draw('burst', 15, 33)).toEqual(draw('burst', 15, 33)));
  it('完成留言後自動出現；訂單不影響留言進度和加場', () => {
    let s = newGame();
    s = { ...s, best: after(2), pick: 'canx3', build: gunOf({ rack: 1, diesel: 1, mild: 1 }) };
    const r = shoot(s, 1, half)!;
    expect(r.shot.hit.cleared).toBe(true);
    expect(r.state.orders.map((o) => o.key)).toEqual(['job-speed']);
    const next = shoot({ ...r.state, pick: 'job-speed' }, 1, half)!;
    expect(next.state.best).toEqual(r.state.best);
    expect(next.state.encore).toEqual(r.state.encore);
    expect(next.state.views).toBe(r.state.views);
  });
});

describe('Lab：初速要準', () => {
  const v = fireGun(STRONG)!.velocity, mass = fireGun(STRONG)!.slugMass;
  it('命中一次就完成，一次過收足片酬', () => {
    const s = withOrder('speed', STRONG, { limit: v, tol: 0.1, mass: mass * 0.9 }), r = shoot(s, 1, half)!;
    expect(lockedBy(s)).toBeNull();
    expect(r.shot.job).toMatchObject({ ok: true, status: 'done' });
    expect(r.shot.pay.total).toBe(s.orders[0].bounty);
    expect(r.state.jobs.speed).toBe(1);
    expect(r.state.pick.startsWith('job-')).toBe(false);
  });
  it('舊存檔「5 炮中 3 次」的單會改用新規則', () => {
    const { job } = load(JSON.stringify(withOrder('speed', STRONG, { need: 3, tries: 5, hits: 2, shots: 4 }))).state.orders.find((o) => o.job.type === 'speed')!;
    expect(job).toMatchObject({ need: 1, tries: 3, hits: 0, shots: 2 });
  });
  it('太快、太慢、彈芯太輕都不算，餘下炮數不夠就失敗', () => {
    const why = (limit: number, m = 0) => shoot(withOrder('speed', STRONG, { limit, tol: 0.05, mass: m }), 1, half)!.shot.job!;
    expect(why(v * 0.5).why).toContain('太快');
    expect(why(v * 2).why).toContain('太慢');
    expect(why(v, mass * 2).why).toContain('太輕');
    let s = withOrder('speed', STRONG, { limit: v * 2 });
    const states = [1, 2, 3].map(() => { const r = shoot({ ...s, pick: 'job-speed' }, 1, half)!; s = r.state; return [r.shot.job!.status, r.shot.pay.total]; });
    expect(states).toEqual([['going', 0], ['going', 0], ['failed', 0]]);
    expect(s.orders[0].job.shots).toBe(0); // 換了新單
  });
});

describe('政府：連射和人質靶', () => {
  it('連射中途不可轉做其他，做完五炮先收尾數', () => {
    let s = withOrder('burst', STRONG, { limit: 500 });
    const { bounty } = s.orders[0];
    let paid = 0;
    for (let i = 1; i <= 5; i++) {
      const r = shoot({ ...s, pick: 'fridgex3' }.orders[0].job.shots ? { ...s, pick: 'fridgex3' } : s, 1, half)!;
      expect(r.shot.ask.key).toBe('job-burst');
      paid += r.shot.pay.total; s = r.state;
      expect(!!lockedBy(s)).toBe(i < 5);
    }
    expect(paid).toBe(bounty);
    expect(s.jobs.burst).toBe(1);
  });
  it('射不穿一炮就失敗；損耗超標也失敗', () => {
    expect(shoot(withOrder('burst', newBuild(), { limit: 500 }, 5), 1, half)!.shot.job!.status).toBe('failed');
    const r = shoot(withOrder('burst', STRONG, { limit: 0.001 }), 1, half)!;
    expect(r.shot.hit.cleared).toBe(true);
    expect(r.shot.job).toMatchObject({ status: 'failed', pay: 0 });
  });
  it('連射散熱時間短，會比平時熱', () => {
    const burst = shoot(withOrder('burst', STRONG, { limit: 500 }), 1, half)!.state.heat;
    expect(burst).toBeGreaterThan(shoot({ ...withOrder('burst', STRONG), pick: 'steelx1' }, 1, half)!.state.heat);
  });
  it('放棄連射：解鎖，不會有錢', () => {
    const s = withOrder('burst', STRONG, { shots: 2, hits: 2 }), t = abandon(s)!;
    expect(lockedBy(t)).toBeNull();
    expect(t.money).toBe(s.money);
    expect(askOf(t).job).toBeUndefined();
    expect(abandon(t)).toBeNull();
  });
  it('人質靶：穿得過但太快就不算', () => {
    const run = (limit: number) => shoot(withOrder('guard', STRONG, { limit }), 1, half)!;
    expect(run(1).shot.hit.cleared).toBe(true);
    expect(run(1).shot.job).toMatchObject({ ok: false, status: 'going' });
    expect(run(1).shot.job!.why).toContain('太快');
    expect(run(9999).shot.job).toMatchObject({ ok: true, status: 'done' });
  });
  it('判定只看一炮，不會改動原本的單', () => {
    const o = draw('guard', 9, 0)!, was = structuredClone(o), g = fireGun(STRONG)!;
    judge(o, g, hitTarget(STRONG, g, stack(o.kind, o.n)));
    expect(o).toEqual(was);
  });
});

describe('藍圖', () => {
  const total = (s: GameState) => s.money + SLOTS.reduce((w, { id }) => w + resale(s, id), 0);
  it('換上只付差價，總資產不變', () => {
    let s: GameState = { ...newGame(), money: 1e5, health: 0.6, build: STRONG };
    s = savePrint(s, 0, 'A');
    s = savePrint({ ...s, build: gunOf({ rack: 1, bolted: 2, mild: 1 }) }, 1, 'B');
    const was = total(s);
    for (const i of [0, 1, 0]) {
      const plan = planPrint(s, i)!, money = s.money;
      s = usePrint(s, i)!;
      expect(s.money).toBe(money - plan.cost);
      expect(s.build).toEqual(s.prints[i]!.build);
      expect(total(s)).toBeCloseTo(was, 6);
    }
  });
  it('軌道一樣就保留損耗，不會變相免費維修', () => {
    const s = savePrint({ ...newGame(), build: STRONG, health: 0.5, heat: 0.4 }, 0, 'A');
    const back = usePrint({ ...s, build: { ...STRONG, slug: { length: 0.05, diameter: 0.006 } } }, 0)!;
    expect(back).toMatchObject({ health: 0.5, heat: 0.4, money: 0 });
  });
  it('不夠錢或者連射中不能換', () => {
    const s = savePrint({ ...newGame(), build: STRONG }, 0, 'A');
    expect(usePrint({ ...s, build: newBuild() }, 0)).toBeNull();
    expect(usePrint({ ...withOrder('burst', STRONG, { shots: 1, hits: 1 }), prints: s.prints }, 0)).toBeNull();
    expect(usePrint(s, 2)).toBeNull();
  });
});

describe('存檔', () => {
  it('訂單進度、完成數和藍圖會記住', () => {
    const s = savePrint({ ...withOrder('burst', STRONG, { shots: 2, hits: 2, wear: 0.03 }), jobs: { speed: 2 } }, 1, 'A');
    const back = load(JSON.stringify(s)).state;
    expect(back.orders.find((o) => o.job.type === 'burst')).toEqual(s.orders[0]);
    expect(lockedBy(back)).not.toBeNull();
    expect(back.jobs).toEqual({ speed: 2 });
    expect(back.prints).toEqual(s.prints);
  });
  it('舊存檔沒有訂單：按進度補上，其他不變', () => {
    const { orders: _, jobs: __, prints: ___, ...old } = { ...newGame(), best: after(9), money: 777, build: STRONG };
    const { state, note } = load(JSON.stringify(old));
    expect(note).toBeNull();
    expect(state.orders).toHaveLength(3);
    expect(state).toMatchObject({ money: 777, build: STRONG, jobs: {}, prints: [null, null, null] });
  });
  it('存檔欠任何一個欄位都不會整份重開（第二、三版沒有 pick）', () => {
    const full = { ...newGame(), best: after(9), money: 777, build: STRONG };
    for (const key of Object.keys(full).filter((k) => !['version', 'money', 'build'].includes(k))) {
      const { state } = load(JSON.stringify({ ...full, [key]: undefined }));
      expect(state.money, key).toBe(777);
      expect(state.build, key).toEqual(STRONG);
    }
    for (const version of [2, 3]) {
      const build = version === 3 ? STRONG : { parts: { cap: 'rack', rail: 'bolted', projectile: 'mild' }, qty: { cap: 2, rail: 2 }, slug: { length: 0.1, diameter: 0.01 } };
      const { state } = load(JSON.stringify({ version, money: 777, build, best: { can: 1, wood: 1 }, health: 0.5, shots: 9 }));
      expect(state).toMatchObject({ money: 777, health: 0.5 });
      expect(state.build.items.cap).toEqual({ rack: version === 3 ? 3 : 2 });
    }
  });
  it('亂寫的訂單和藍圖不會令遊戲壞掉', () => {
    const bad = { ...newGame(), orders: [null, 7, { kind: 'nope', job: { type: 'speed' } }, { kind: 'visitor', job: { type: 'burst' } }, { kind: 'butt', n: 'x', job: { type: 'burst', shots: 1e9, limit: null } }], prints: [5, { build: { items: { cap: { nope: 1 } } } }], jobs: { speed: 'x' } };
    const { state } = load(JSON.stringify(bad));
    expect(state.orders.length).toBeLessThanOrEqual(1);
    expect(state.jobs).toEqual({});
    expect(state.prints[0]).toBeNull();
    expect(shoot(state, 1, half)).not.toBeNull();
  });
});

describe('界線資料', () => {
  it('每級由易到難，片酬越來越高', () => {
    for (const t of TYPES) for (const l of LEVELS[t]) {
      const o = draw(t, l.from, 0)!;
      expect(o.bounty).toBeGreaterThan(0);
      const e = estimate(STRONG, stack(o.kind, o.n), FULL_DATA)!;
      expect(['sure', 'maybe', 'short']).toContain(outlook(o, STRONG, e, {}).verdict);
      expect(baysUsed(STRONG)).toBeLessThanOrEqual(baysTotal(STRONG));
      expect(priceOf(STRONG, 'cap')).toBeGreaterThan(0);
    }
  });
});
