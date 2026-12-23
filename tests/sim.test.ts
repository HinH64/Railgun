import { describe, expect, it } from 'vitest';
import { PART, PARTS, SLOTS, baysTotal, baysUsed, countOf, idOf, priceOf, qtyOf, statsOf, unitsOf, withCount, withOnly, type Build, type Slot } from '../src/sim/parts';
import { STATS } from '../src/sim/statinfo';
import { KINDS, MATERIALS, label, piecesThrough, stack, totalMm } from '../src/sim/targets';
import { ASKS, VISITOR, askAt, drawEncore, targetFor, upcoming } from '../src/sim/requests';
import { bankOf, chargeRate, coolDown, fireGun, hitTarget, impactSpeed, penetration, shapeTip, supplyOf } from '../src/sim/physics';
import { addBlock, addOne, bailout, bareBuild, buy, load, newBuild, newGame, payout, planBuy, removeOne, repair, sell, setSlug, shoot, targetOf, type GameState, marksOf } from '../src/sim/game';
import { stock } from '../src/sim/livery';
import { rng } from './bot';

const make = (parts: Partial<Record<Slot, string | null>>, qty: Partial<Record<Slot, number>> = {}, slug = { length: 0.08, diameter: 0.01 }): Build => {
  let b = newBuild();
  for (const [s, id] of Object.entries(parts)) b = withOnly(b, s as Slot, id, qty[s as Slot] ?? 1);
  return { ...b, slug };
};
const put = (b: Build, id: string, n = 1) => withOnly(b, PART[id].slot, id, n);
const T2 = make({ power: 'diesel', cap: 'rack', shaper: 'toroid', rail: 'bolted', armature: 'ushape', projectile: 'slug', frame: 'welded', cooling: 'water' }, { cap: 3, rail: 3 });
const rich = (b: Build = newBuild()): GameState => ({ ...newGame(), money: 1e6, build: b });
const upTo = (key: string) => Object.fromEntries(ASKS.slice(0, ASKS.findIndex((a) => a.key === key)).map((a) => [a.key, 1]));
const target = (id: string) => (id === 'spaced' ? stack('rha', 6, 30000) : stack(id, 1, 5000));

describe('零件資料', () => {
  it('清單有 43 個專屬數值（重量除外）', () => {
    const n = Object.values(STATS).reduce((c, rows) => c + rows.filter((r) => r.label !== '重量').length, 0);
    expect(n).toBe(43);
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
    const bank = bankOf(b), slug = statsOf(b, 'projectile')!;
    return JSON.stringify([g, hitTarget(b, g, spaced), hitTarget(b, g, hard), coolDown(b, 0.5), chargeRate(1, 1, bank.leak), baysTotal(b), bank.overcharge, supplyOf(b).stability, slug.lengths, slug.diameters, payout({ ...hard, bounty: 1e4 }, hitTarget(b, g, hard), 0, statsOf(b, 'frame')!.style)]);
  };
  // 三支炮分別觸發不同限制：處處超標、電源不足加長軌、超重
  const stress = make({ power: 'diesel', cap: 'rack', shaper: 'ironcore', rail: 'light', armature: 'foil', projectile: 'slug', frame: 'trestle', cooling: 'freon' }, { cap: 2, rail: 2 }, { length: 0.2, diameter: 0.007 });
  const starved = make({ power: 'diesel', cap: 'rack', shaper: 'regen', rail: 'bolted', armature: 'fibre', projectile: 'nickel', frame: 'welded', cooling: 'icebox' }, { cap: 4, rail: 3 });
  const heavy = make({ power: 'diesel', cap: 'rack', rail: 'tungcu', projectile: 'nickel', frame: 'truck' }, { cap: 2, rail: 3 });
  for (const { id } of SLOTS) for (const r of STATS[id]) {
    it(`${id} / ${r.label}`, () => {
      const moved = [stress, starved, heavy].filter((b) => qtyOf(b, id)).some((b) => {
        const stats = PART[idOf(b, id)!].stats as unknown as Record<string, number | [number, number]>, key = r.key as string, old = stats[key];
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
    expect(fireGun(bareBuild())).toBeNull();
    expect(fireGun(make({ cap: 'salvage', rail: 'strip' }, { cap: 9 }))).toBeNull();
  });
  it('動能永遠少於輸入電能', () => {
    const g = fireGun(T2)!;
    expect(g.efficiency).toBeGreaterThan(0.02);
    expect(g.efficiency).toBeLessThan(0.6);
  });
  it('加電容更快也更傷軌道；加軌道更快而損耗更少', () => {
    const g = fireGun(T2)!, caps = fireGun(put(put(T2, 'diesel', 2), 'rack', 4))!, rails = fireGun(put(T2, 'bolted', 5))!;
    expect(caps.velocity).toBeGreaterThan(g.velocity);
    expect(caps.wear).toBeGreaterThan(g.wear);
    expect(rails.velocity).toBeGreaterThan(g.velocity);
    expect(rails.wear).toBeLessThan(g.wear);
  });
  it('冷卻耗電會搶走充電的電', () => {
    const b = put(T2, 'rack', 5);
    expect(fireGun(put(b, 'freon'))!.energy).toBeLessThan(fireGun(put(b, 'heatsink'))!.energy);
  });
  it('太幼長的彈芯會斷，韌性高的材料頂得住', () => {
    const slug = { length: 0.2, diameter: 0.007 };
    expect(fireGun({ ...T2, slug })!.slugLoad).toBeGreaterThan(fireGun({ ...put(T2, 'nickel'), slug })!.slugLoad);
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

describe('混用', () => {
  const strong = put(put(T2, 'diesel', 3), 'dock');

  it('加入同款的結果和單一款完全一樣', () => {
    // 兩款數值相同的電容，等於同款兩組
    PART.twin = { ...PART.rack, id: 'twin' };
    const a = fireGun(put(strong, 'rack', 4))!, b = fireGun(withCount(put(strong, 'rack', 2), 'twin', 2))!;
    delete PART.twin;
    expect(b.velocity / a.velocity).toBeCloseTo(1, 3);
    expect(b.peakCurrent / a.peakCurrent).toBeCloseTo(1, 3);
    expect(b.faultChance).toBeCloseTo(a.faultChance, 9);
  });
  it('高壓先放、低壓接力：推得更快，峰值電流只升少少', () => {
    const a = fireGun(put(strong, 'rack', 2))!, b = fireGun(withCount(put(strong, 'rack', 2), 'salvage', 4))!;
    expect(b.velocity / a.velocity).toBeGreaterThan(1.1);
    expect(b.peakCurrent / a.peakCurrent).toBeLessThan(1.15);
  });
  it('任何混搭都不會無中生有', () => {
    const rnd = rng(8), caps = PARTS.filter((p) => p.slot === 'cap');
    for (let i = 0; i < 150; i++) {
      let b = put(put(T2, 'grid'), 'dock');
      for (let k = 0; k < 4; k++) { const c = caps[Math.floor(rnd() * caps.length)]; b = withCount(b, c.id, 1 + Math.floor(rnd() * 3)); }
      expect(fireGun(b)!.efficiency).toBeLessThan(0.6);
    }
  });
  it('超充跟最弱那款；電源和冷卻逐件相加', () => {
    expect(bankOf(withCount(put(T2, 'film', 2), 'surplus', 1)).overcharge).toBe(1.08);
    expect(supplyOf(withCount(put(T2, 'diesel'), 'gas', 1)).energy).toBeGreaterThan(supplyOf(put(T2, 'diesel')).energy);
    const long = put(T2, 'bolted', 5);
    expect(fireGun(withCount(put(long, 'water', 1), 'heatsink', 1))!.heatRise).toBeLessThan(fireGun(put(long, 'water', 1))!.heatRise);
  });
  it('爆了便宜電容只賠便宜那組', () => {
    const s = { ...rich(withCount(put(strong, 'film', 1), 'desktop', 3)), pick: 'steelx1', best: upTo('steelx1') };
    const seq = [0, 0.99, 0.5, 0.5]; let i = 0;
    const r = shoot(s, 1, () => seq[i++])!;
    expect(r.shot.blown).toBe(PART.desktop.name);
    expect(r.shot.fault).toBe(Math.ceil(PART.desktop.price * 0.3));
  });
  it('電源拆清會變回家用插座', () => {
    const s = removeOne(rich(put(T2, 'diesel')), PART.diesel)!;
    expect(s.build.items.power).toEqual({ socket: 1 });
    expect(removeOne(s, PART.socket)).toBeNull();
  });
});

describe('買賣', () => {
  it('每加一件都要付錢，拆走原價退回', () => {
    let s = buy(rich(make({ cap: 'salvage', rail: 'strip', frame: 'truck' })), PART.film)!;
    const before = s.money;
    s = addOne(addOne(s, PART.film)!, PART.film)!;
    expect(countOf(s.build, 'film')).toBe(3);
    expect(countOf(s.build, 'salvage')).toBe(1); // 舊的不會被取代
    expect(before - s.money).toBe(PART.film.price * 2);
    expect(removeOne(removeOne(s, PART.film)!, PART.film)!.money).toBe(before);
  });
  it('軌道換款式保留數量，不夠錢就買少幾節', () => {
    const s = { ...rich(make({ cap: 'salvage', rail: 'strip' }, { rail: 3 })), money: 900 };
    expect(planBuy(s, PART.bolted).n).toBe(2);
    expect(unitsOf(buy(s, PART.bolted)!.build, 'rail').length).toBe(1);
    expect(planBuy({ ...s, money: 1 }, PART.bolted).n).toBe(0);
  });
  it('掛位滿了不能再加，也不能換上太細的炮架', () => {
    const s = rich(make({ cap: 'salvage', rail: 'strip', frame: 'bench2' }, { cap: 4, rail: 4 }));
    expect(baysUsed(s.build)).toBe(9);
    expect(addBlock(s, PART.salvage)).toBe('bays');
    expect(addOne(s, PART.salvage)).toBeNull();
    expect(buy(s, PART.sandbag)).toBeNull();
    expect(sell(s, 'frame')).toBeNull();
  });
  it('隨機買賣一千次，總資產不會增加', () => {
    const rnd = rng(11), worthOf = (s: GameState) => SLOTS.reduce((w, { id }) => w + priceOf(s.build, id) * (id === 'rail' ? 1 - 0.4 * (1 - s.health) : 1), s.money);
    let s: GameState = { ...rich(make({ cap: 'salvage', rail: 'bolted' })), health: 0.4 };
    const start = worthOf(s);
    for (let i = 0; i < 1000; i++) {
      const slot = SLOTS[Math.floor(rnd() * 8)].id, own = unitsOf(s.build, slot), part = own[Math.floor(rnd() * own.length)]?.part ?? PART.salvage, r = rnd();
      s = (r < 0.4 ? buy(s, PARTS[Math.floor(rnd() * PARTS.length)]) : r < 0.65 ? addOne(s, part) : r < 0.9 ? removeOne(s, part) : r < 0.95 ? sell(s, slot) : repair(s)) ?? s;
      expect(s.money).toBeGreaterThanOrEqual(0);
      expect(qtyOf(s.build, 'power')).toBeGreaterThan(0);
      expect(unitsOf(s.build, 'rail').length).toBeLessThan(2);
    }
    expect(worthOf(s)).toBeLessThanOrEqual(start + 1);
  });
  it('彈芯尺寸會夾在材料範圍內，硬幣不能改', () => {
    expect(setSlug(rich(T2), { length: 9, diameter: 0 }).build.slug).toEqual({ length: 0.26, diameter: 0.006 });
    expect(setSlug(newGame(), { length: 9, diameter: 9 }).build.slug).toEqual({ length: 0.002, diameter: 0.0255 });
  });
});

describe('留言', () => {
  it('第一條片由紙皮開始，起步炮一炮就穿', () => {
    expect(targetOf(newGame()).id).toBe('paper');
    // 開局沒有錢，但已有一支最低級的炮，毋須購物
    expect(newGame().money).toBe(0);
    expect(unitsOf(newGame().build, 'cap').concat(unitsOf(newGame().build, 'rail') as never[]).every((u) => u.part.tier === 1)).toBe(true);
    const { shot, state } = shoot(newGame(), 1, () => 0.5)!;
    expect(shoot(newGame(), 0.5, () => 0.5)!.shot.hit.cleared).toBe(false);
    expect(state.money).toBe(ASKS[0].bounty);
    expect(shot.hit.cleared).toBe(true);
    expect(shot.pay.total).toBe(ASKS[0].bounty);
    expect(state.encore).not.toBeNull();
    expect(state.views).toBeGreaterThan(0);
    expect(shot.fresh).not.toBeNull();
    expect(state.pick).toBe(shot.fresh!.key);
  });
  it('數量越多越難，逐件計算', () => {
    const g = fireGun(T2)!, one = stack('rha', 1), six = stack('rha', 6);
    expect(totalMm(six)).toBe(6 * totalMm(one));
    expect(hitTarget(T2, g, six).fraction).toBeLessThanOrEqual(hitTarget(T2, g, one).fraction);
    expect(piecesThrough(stack('can', 3), 0.45)).toBe(2);
    expect(piecesThrough(stack('can', 10), 2)).toBe(10);
    expect(label(stack('can', 3))).toBe('3 個汽水罐');
  });
  it('永遠有三則未完成的留言，編號不重複', () => {
    const best = Object.fromEntries(ASKS.map((a) => [a.key, 1]));
    expect(upcoming({}).map((a) => a.key)).toEqual(['paperx1']);
    expect(upcoming(upTo('canx3')).map((a) => a.key)).toEqual(ASKS.slice(2, 5).map((a) => a.key));
    expect(upcoming(best)).toHaveLength(3);
    expect(askAt(ASKS.length + 2).bounty).toBeGreaterThan(askAt(ASKS.length).bounty);
    expect(new Set(ASKS.map((a) => a.key)).size).toBe(ASKS.length);
    for (const a of ASKS) expect(KINDS[a.kind]).toBeDefined();
  });
  it('加場只會抽已完成的種類，錢比首次少', () => {
    expect(drawEncore({}, () => 0.5)).toBeNull();
    for (let i = 0; i < 10; i++) {
      const e = drawEncore(upTo('canx10'), () => i / 10)!, src = ASKS.filter((a) => a.kind === e.kind);
      expect(src.length).toBeGreaterThan(0);
      expect(e.bounty).toBeLessThan(Math.max(...src.map((a) => a.bounty)));
      expect(targetFor(e).n).toBe(e.n);
    }
  });
});

describe('發射與存檔', () => {
  it('射穿收全數，射不穿只有部分，重複更少', () => {
    const t = target('can'), hit = { depth: 0.2, total: 0.2, fraction: 1, margin: 1, cleared: true, impactVelocity: 1, exitVelocity: 1, shieldRatio: null };
    expect(payout(t, hit, 0).total).toBe(t.bounty);
    const half = { ...hit, fraction: 0.5, cleared: false }, first = payout(t, half, 0).total;
    expect(first).toBeLessThan(t.bounty * 0.5);
    expect(payout(t, half, 0.5).total).toBeLessThan(first);
  });
  it('錢不會變負數，熱會累積', () => {
    const s = { ...rich(put(T2, 'three')), money: 0, pick: VISITOR.key, best: upTo('ceramicx1') };
    const r = shoot(s, 1.1, () => 0)!;
    expect(r.state.money).toBeGreaterThanOrEqual(0);
    expect(r.shot.fault).toBeGreaterThanOrEqual(0);
    expect(r.state.heat).toBeGreaterThan(0);
  });
  it('第一筆 $80 夠過汽水罐：任何一款電容都得，買錯可以全額退', () => {
    const first = { ...shoot(newGame(), 1, () => 0.5)!.state, encore: null };
    expect(first.money).toBe(80);
    expect(targetOf(first).id).toBe('can');
    expect(shoot(first, 1, () => 0.5)!.shot.hit.cleared).toBe(false); // 起步炮未夠力
    for (const id of ['salvage', 'camera', 'desktop']) expect(shoot(buy(first, PART[id])!, 0.88, () => 0.5)!.shot.hit.cleared, id).toBe(true);
    const wrong = PARTS.filter((p) => p.price > 0 && p.price <= 80 && !['cap', 'rail'].includes(p.slot));
    expect(wrong.length).toBeGreaterThan(8);
    for (const p of wrong) {
      const back = sell(shoot(buy(first, p)!, 0.9, () => 0.5)!.state, p.slot)!;
      expect(back.build.items[p.slot], p.id).toEqual(newBuild().items[p.slot]);
      expect(back.money, p.id).toBeGreaterThanOrEqual(80);
    }
  });
  it('炮架的外殼：上鏡度加收入，通風影響散熱', () => {
    const plain = make({ cap: 'salvage', rail: 'strip' }, { cap: 2 }), styled = put(plain, 'sandbag');
    const run = (b: Build) => shoot({ ...newGame(), build: b, best: { paperx1: 1 }, pick: 'canx1' }, 1, () => 0.5)!.shot.pay;
    expect(run(plain)).toMatchObject({ clear: 120, style: 0, total: 120 });
    expect(run(styled)).toMatchObject({ clear: 120, style: 6, total: 126 });
    expect(coolDown(put(plain, 'sandbag'), 1)).toBeLessThan(coolDown(plain, 1));
    expect(coolDown(put(plain, 'bench2'), 1)).toBeGreaterThan(coolDown(plain, 1));
    for (const p of PARTS.filter((x) => x.slot === 'frame')) expect(coolDown(put(put(plain, p.id), 'towel'), 1), p.id).toBeLessThan(1);
  });
  it('塗裝會存檔，亂寫的內容會變回原廠', () => {
    const s: GameState = { ...newGame(), livery: { main: 'blue', second: 'orange', pattern: 'hazard', number: 42 } };
    expect(load(JSON.stringify(s)).state.livery).toEqual(s.livery);
    expect(load(JSON.stringify({ ...s, livery: undefined })).state.livery).toEqual(stock());
    expect(load(JSON.stringify({ ...s, livery: { main: 'url(x)', second: 3, pattern: 'x', number: 1e9 } })).state.livery).toEqual(stock());
  });
  it('每完成一則留言，炮身多一個標記', () => {
    expect(marksOf(newGame())).toEqual([]);
    expect(marksOf(shoot(newGame(), 1, () => 0.5)!.state)).toEqual(['paper']);
    expect(marksOf({ ...newGame(), best: { canx3: 1, paperx1: 1, woodx1: 0.6, visitorx1: 1 } })).toEqual(['paper', 'can', 'visitor']);
  });
  it('賣走必要零件再買其他，不能反覆領資助', () => {
    let s: GameState = newGame();
    for (const slot of ['cap', 'rail'] as const) s = sell(s, slot)!;
    s = buy(s, PART.battery)!;
    expect(bailout(s)).toBeNull(); // 賣走電池就有錢買回
  });
  it('破產又缺零件時會補助', () => {
    expect(bailout({ ...newGame(), money: 3, build: bareBuild() })!.money).toBe(PART.salvage.price + PART.strip.price);
    expect(bailout(newGame())).toBeNull();
  });
  it('存檔可以還原，壞檔重開', () => {
    const s = { ...rich(T2), health: 0.5 };
    expect(load(JSON.stringify(s)).state).toEqual(s);
    expect(load('{oops').state).toEqual(newGame());
    expect(load(JSON.stringify({ ...newGame(), build: { items: { rail: { nope: 2 }, cap: { strip: 1 }, power: 7 } } })).state.build).toEqual({ ...bareBuild(), slug: { length: 0.002, diameter: 0.0255 } });
  });
  it('第二版存檔原封不動轉過來', () => {
    const old = { ...newGame(), version: 2, health: 0.6, build: {
      parts: { power: 'diesel', cap: 'rack', shaper: null, rail: 'bolted', armature: null, projectile: 'slug', frame: 'welded', cooling: null },
      qty: { power: 2, cap: 4, shaper: 1, rail: 3, armature: 1, projectile: 1, frame: 1, cooling: 1 }, slug: { length: 0.1, diameter: 0.01 } } };
    const { state, note } = load(JSON.stringify(old));
    expect(note).toBeTruthy();
    expect(state.version).toBe(4);
    expect(state.build).toEqual({ ...newBuild(), items: { ...newBuild().items, power: { diesel: 2 }, cap: { rack: 4 }, rail: { bolted: 3 }, projectile: { slug: 1 }, frame: { welded: 1 } }, slug: { length: 0.1, diameter: 0.01 } });
  });
  it('第一版存檔會原價折現，不會白費', () => {
    const old = { version: 1, money: 500, build: { power: 'diesel', cap: 'rack', rail: 'bolted', projectile: 'slug' }, health: 0.3, best: { can: 1, armour: 0.5 }, target: 'can', shots: 9 };
    const r = load(JSON.stringify(old));
    expect(r.state.money).toBe(500 + 900 + 1200 + 1100 + 260);
    expect(r.state.best).toEqual({ paperx1: 1, canx1: 1, canx3: 1 });
    expect(r.state.pick).toBe('woodx1');
    expect(r.note).toBeTruthy();
  });
});

describe('西瓜', () => {
  const cheap = (l: number, d: number) => make({ cap: 'salvage', projectile: 'aluslug' }, { cap: 2 }, { length: l, diameter: d });
  const deep = (b: Build, n = 1) => hitTarget(b, fireGun(b)!, stack('melon', n), 0.5);
  it('便宜的炮調好彈芯就射得穿一個，三個要再升級', () => {
    expect(priceOf(cheap(0.05, 0.01), 'cap') + priceOf(cheap(0.05, 0.01), 'projectile')).toBeLessThan(200);
    expect(deep(cheap(0.05, 0.01)).cleared).toBe(false);
    expect(deep(cheap(0.05, 0.006)).cleared).toBe(true);
    expect(deep(cheap(0.05, 0.006), 3).cleared).toBe(false);
  });
  it('硬幣和起步炮射不穿', () => expect(deep(newBuild()).fraction).toBeLessThan(0.3));
  it('越快越深，短彈芯也沒有硬上限', () => {
    const at = (v: number) => penetration({ length: 0.05, density: 7850, hardness: 160 }, v, MATERIALS.flesh);
    expect(at(60)).toBeGreaterThan(at(30));
    expect(at(100)).toBeGreaterThan(250);
  });
  it('射不穿時會提示免費的彈芯調整', () => {
    const thick = shapeTip(cheap(0.05, 0.01), stack('melon'))!;
    expect(thick).toContain('調幼');
    expect(thick).not.toContain('縮短');
    expect(shapeTip(newBuild(), stack('melon'))).toContain('棒形');
    expect(shapeTip(cheap(0.16, 0.006), stack('melon'), { charge: 0.3 })).toContain('充滿電');
    expect(shapeTip(cheap(0.05, 0.006), stack('melon', 3))).toBeNull();
  });
});
