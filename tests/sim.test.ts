import { describe, expect, it } from 'vitest';
import { PART, PARTS, SLOTS, baysTotal, baysUsed, type Build, type Slot, type Stats } from '../src/sim/parts';
import { STATS } from '../src/sim/statinfo';
import { TARGETS } from '../src/sim/targets';
import { chargeRate, coolDown, fireGun, hitTarget, impactSpeed, penetration } from '../src/sim/physics';
import { addBlock, addOne, bailout, buy, load, newBuild, newGame, payout, planBuy, removeOne, repair, sell, setSlug, shoot, type GameState } from '../src/sim/game';
import { rng } from './bot';

const make = (parts: Partial<Record<Slot, string | null>>, qty: Partial<Record<Slot, number>> = {}, slug = { length: 0.08, diameter: 0.01 }): Build => {
  const b = newBuild();
  return { parts: { ...b.parts, ...parts }, qty: { ...b.qty, ...qty }, slug };
};
const T2 = make({ power: 'diesel', cap: 'rack', shaper: 'toroid', rail: 'bolted', armature: 'ushape', projectile: 'slug', frame: 'welded', cooling: 'water' }, { cap: 3, rail: 3 });
const rich = (b: Build = newBuild()): GameState => ({ ...newGame(), money: 1e6, build: b });
const target = (id: string) => TARGETS.find((t) => t.id === id)!;

describe('零件資料', () => {
  it('清單有 41 個專屬數值（重量除外）', () => {
    const n = Object.values(STATS).reduce((c, rows) => c + rows.filter((r) => r.label !== '重量').length, 0);
    expect(n).toBe(41);
  });

  it('每個數值都有說明，沒有漏寫', () => {
    for (const p of PARTS) expect(STATS[p.slot].map((r) => r.key as string).sort()).toEqual(Object.keys(p.stats).sort());
  });

  it('同級沒有一款全面勝出（價錢計算在內）', () => {
    const score = (p: (typeof PARTS)[number]) => [
      ...STATS[p.slot].map((r) => (r.better === 0 ? NaN : (p.stats as unknown as Record<string, number>)[r.key as string] * r.better)), -p.price,
    ];
    for (const a of PARTS) for (const b of PARTS) {
      if (a === b || a.slot !== b.slot || a.tier !== b.tier) continue;
      const x = score(a), y = score(b);
      const dominated = x.every((v, i) => Number.isNaN(v) || v >= y[i]);
      expect(dominated, `${a.name} 全面勝過 ${b.name}`).toBe(false);
    }
  });
});

describe('每個數值都會影響模擬', () => {
  // 每項改差一點，至少一個結果要跟着變
  const one = (b: Build) => {
    const g = fireGun(b, { charge: 1.1, heat: 0.4 })!;
    const spaced = target('spaced'), hard = target('ceramic');
    const cap = PART[b.parts.cap!].stats as Stats['cap'];
    return JSON.stringify([g, hitTarget(b, g, spaced), hitTarget(b, g, hard), coolDown(b, 0.5), chargeRate(1, 1, cap.leak), baysTotal(b), cap.overcharge, (PART[b.parts.power!].stats as Stats['power']).stability,
      (PART[b.parts.projectile!].stats as Stats['projectile']).lengths, (PART[b.parts.projectile!].stats as Stats['projectile']).diameters]);
  };
  // 三支炮分別觸發不同限制：處處超標、電源不足加長軌、超重
  const stress = make({ power: 'diesel', cap: 'rack', shaper: 'ironcore', rail: 'light', armature: 'foil', projectile: 'slug', frame: 'trestle', cooling: 'freon' }, { cap: 2, rail: 2 }, { length: 0.2, diameter: 0.007 });
  const starved = make({ power: 'diesel', cap: 'rack', shaper: 'regen', rail: 'bolted', armature: 'fibre', projectile: 'nickel', frame: 'welded', cooling: 'icebox' }, { cap: 4, rail: 3 });
  const heavy = make({ power: 'diesel', cap: 'rack', rail: 'tungcu', projectile: 'nickel', frame: 'truck' }, { cap: 2, rail: 3 });
  for (const { id } of SLOTS) for (const r of STATS[id]) {
    it(`${id} / ${r.label}`, () => {
      const moved = [stress, starved, heavy].filter((b) => b.parts[id]).some((b) => {
        const stats = PART[b.parts[id]!].stats as unknown as Record<string, number | [number, number]>, key = r.key as string, old = stats[key];
        const before = one(b);
        stats[key] = Array.isArray(old) ? [old[0] * 1.3, old[1] * 1.3] : old * 1.3;
        const after = one(b);
        stats[key] = old;
        return after !== before;
      });
      expect(moved).toBe(true);
    });
  }
});

describe('物理', () => {
  it('零件未齊或掛位超標不能開炮', () => {
    expect(fireGun(newBuild())).toBeNull();
    expect(fireGun(make({ cap: 'salvage', rail: 'strip' }, { cap: 9 }))).toBeNull();
  });
  it('動能永遠少於輸入電能', () => {
    const g = fireGun(T2)!;
    expect(g.efficiency).toBeGreaterThan(0.02);
    expect(g.efficiency).toBeLessThan(0.6);
  });
  it('加電容更快也更傷軌道；加軌道更快而損耗更少', () => {
    const g = fireGun(T2)!, caps = fireGun({ ...T2, qty: { ...T2.qty, power: 2, cap: 4 } })!, rails = fireGun({ ...T2, qty: { ...T2.qty, rail: 5 } })!;
    expect(caps.velocity).toBeGreaterThan(g.velocity);
    expect(caps.wear).toBeGreaterThan(g.wear);
    expect(rails.velocity).toBeGreaterThan(g.velocity);
    expect(rails.wear).toBeLessThan(g.wear);
  });
  it('冷卻耗電會搶走充電的電', () => {
    const b = { ...T2, qty: { ...T2.qty, cap: 5 } };
    expect(fireGun({ ...b, parts: { ...b.parts, cooling: 'freon' } })!.energy).toBeLessThan(fireGun({ ...b, parts: { ...b.parts, cooling: 'heatsink' } })!.energy);
  });
  it('太幼長的彈芯會斷，韌性高的材料頂得住', () => {
    const slug = { length: 0.2, diameter: 0.007 };
    expect(fireGun({ ...T2, slug })!.slugLoad).toBeGreaterThan(fireGun({ ...T2, slug, parts: { ...T2.parts, projectile: 'nickel' } })!.slugLoad);
    expect(fireGun({ ...T2, slug })!.effectiveLength).toBeLessThan(0.2);
  });
  it('陶瓷剋軟彈芯，間隔裝甲剋粗短彈芯', () => {
    const c = { density: 3900, strength: 5e9, hardness: 1500 };
    expect(penetration({ length: 0.1, density: 9000, hardness: 1500 }, 1500, c)).toBeGreaterThan(2 * penetration({ length: 0.1, density: 9000, hardness: 300 }, 1500, c));
    const g = { ...fireGun(T2)!, velocity: 1500, slugMass: 0.05 };
    const long = hitTarget({ ...T2, slug: { length: 0.1, diameter: 0.006 } }, { ...g, effectiveLength: 0.1 }, target('spaced'));
    const fat = hitTarget({ ...T2, slug: { length: 0.1, diameter: 0.02 } }, { ...g, effectiveLength: 0.1, slugMass: 0.5 }, target('spaced'));
    expect(long.fraction).toBeGreaterThan(fat.fraction);
  });
  it('越遠的靶到達時越慢', () => {
    const g = fireGun(T2)!;
    expect(impactSpeed(T2, g, target('armour'))).toBeLessThan(impactSpeed(T2, g, target('steel')));
  });
  it('漏電高的電容升不到超充', () => expect(chargeRate(1.1, 2, 0.2)).toBeLessThan(0));
});

describe('買賣', () => {
  it('每加一件都要付錢，拆走原價退回', () => {
    let s = buy(rich(make({ cap: 'salvage', rail: 'strip' })), PART.film)!;
    const before = s.money;
    s = addOne(addOne(s, 'cap')!, 'cap')!;
    expect(s.build.qty.cap).toBe(3);
    expect(before - s.money).toBe(PART.film.price * 2);
    expect(removeOne(removeOne(s, 'cap')!, 'cap')!.money).toBe(before);
  });
  it('換款式保留數量，不夠錢就買少幾件', () => {
    const s = { ...rich(make({ cap: 'salvage', rail: 'strip' }, { cap: 3 })), money: 1100 };
    const p = planBuy(s, PART.rack);
    expect(p.n).toBe(2);
    expect(planBuy({ ...s, money: 1 }, PART.rack).n).toBe(0);
  });
  it('掛位滿了不能再加，也不能換上太細的炮架', () => {
    const s = rich(make({ cap: 'salvage', rail: 'strip', frame: 'bench2' }, { cap: 4, rail: 4 }));
    expect(baysUsed(s.build)).toBe(9);
    expect(addBlock(s, 'cap')).toBe('bays');
    expect(addOne(s, 'cap')).toBeNull();
    expect(buy(s, PART.sandbag)).toBeNull();
    expect(sell(s, 'frame')).toBeNull();
  });
  it('隨機買賣一千次，總資產不會增加', () => {
    const rnd = rng(11), worthOf = (s: GameState) => SLOTS.reduce((w, { id }) => { const t = s.build.parts[id]; return w + (t ? PART[t].price * s.build.qty[id] * (id === 'rail' ? 1 - 0.4 * (1 - s.health) : 1) : 0); }, s.money);
    let s: GameState = { ...rich(make({ cap: 'salvage', rail: 'bolted' })), health: 0.4 };
    const start = worthOf(s);
    for (let i = 0; i < 1000; i++) {
      const slot = SLOTS[Math.floor(rnd() * 8)].id, r = rnd();
      s = (r < 0.4 ? buy(s, PARTS[Math.floor(rnd() * PARTS.length)]) : r < 0.65 ? addOne(s, slot) : r < 0.9 ? removeOne(s, slot) : r < 0.95 ? sell(s, slot) : repair(s)) ?? s;
      expect(s.money).toBeGreaterThanOrEqual(0);
    }
    expect(worthOf(s)).toBeLessThanOrEqual(start + 1);
  });
  it('彈芯尺寸會夾在材料範圍內，硬幣不能改', () => {
    expect(setSlug(rich(T2), { length: 9, diameter: 0 }).build.slug).toEqual({ length: 0.26, diameter: 0.006 });
    expect(setSlug(newGame(), { length: 9, diameter: 9 }).build.slug).toEqual({ length: 0.002, diameter: 0.0255 });
  });
});

describe('發射與存檔', () => {
  it('首次貫穿有額外獎金，重複打較少', () => {
    const t = target('can'), hit = { depth: 0.2, total: 0.2, fraction: 1, cleared: true, impactVelocity: 1, exitVelocity: 1, shieldRatio: null };
    expect(payout(t, hit, 0).total).toBe(t.bounty * 2);
    expect(payout(t, hit, 1).total).toBeLessThan(t.bounty * 0.5);
  });
  it('錢不會變負數，熱會累積', () => {
    const s = { ...rich({ ...T2, parts: { ...T2.parts, power: 'three' } }), money: 0, target: 'visitor' };
    const r = shoot(s, 1.1, () => 0)!;
    expect(r.state.money).toBeGreaterThanOrEqual(0);
    expect(r.shot.fault).toBeGreaterThanOrEqual(0);
    expect(r.state.heat).toBeGreaterThan(0);
  });
  it('破產又缺零件時會補助', () => {
    expect(bailout({ ...newGame(), money: 3 })!.money).toBe(PART.salvage.price + PART.strip.price);
    expect(bailout(newGame())).toBeNull();
  });
  it('存檔可以還原，壞檔重開', () => {
    const s = { ...rich(T2), health: 0.5 };
    expect(load(JSON.stringify(s)).state).toEqual(s);
    expect(load('{oops').state).toEqual(newGame());
    expect(load(JSON.stringify({ ...newGame(), build: { parts: { rail: 'nope' } } })).state.build.parts.rail).toBeNull();
  });
  it('第一版存檔會原價折現，不會白費', () => {
    const old = { version: 1, money: 500, build: { power: 'diesel', cap: 'rack', rail: 'bolted', projectile: 'slug' }, health: 0.3, best: { can: 1, armour: 0.5 }, target: 'can', shots: 9 };
    const r = load(JSON.stringify(old));
    expect(r.state.money).toBe(500 + 900 + 1200 + 1100 + 260);
    expect(r.state.best).toEqual({ can: 1 });
    expect(r.note).toBeTruthy();
  });
});
