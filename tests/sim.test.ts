import { describe, expect, it } from 'vitest';
import { PARTS, PART, type Build } from '../src/sim/parts';
import { TARGETS } from '../src/sim/targets';
import { fireGun, hitTarget, penetration } from '../src/sim/physics';
import { bailout, buy, load, newGame, payout, repair, resale, sell, shoot } from '../src/sim/game';
import { play } from './bot';

const tier = (n: number) => Object.fromEntries(PARTS.filter((p) => p.tier === n).map((p) => [p.slot, p.id])) as Build;

describe('物理', () => {
  it('零件未齊不能開炮', () => expect(fireGun(newGame().build)).toBeNull());

  it('能量守恆：動能永遠少於輸入電能', () => {
    for (const n of [1, 2, 3]) {
      const g = fireGun(tier(n))!;
      expect(0.5 * g.mass * g.velocity ** 2).toBeLessThan(g.energy);
      expect(g.velocity).toBeGreaterThan(0);
    }
  });

  it('第三級效率接近真實大型原型炮 (15–40%)', () => {
    const g = fireGun(tier(3))!;
    const eff = (0.5 * g.mass * g.velocity ** 2) / g.energy;
    expect(eff).toBeGreaterThan(0.15);
    expect(eff).toBeLessThan(0.4);
  });

  it('充電越多越快，也越傷軌道', () => {
    const lo = fireGun(tier(2), 0.6)!, hi = fireGun(tier(2), 1.15)!;
    expect(hi.velocity).toBeGreaterThan(lo.velocity);
    expect(hi.wear).toBeGreaterThan(lo.wear);
  });

  it('弱電源充不滿大電容', () => {
    const g = fireGun({ ...tier(3), power: 'socket' })!;
    expect(g.chargeLimited).toBe(true);
    expect(g.energy).toBeLessThanOrEqual(8000.001);
  });

  it('軌道磨損會減慢初速', () => expect(fireGun(tier(2), 1, 0.1)!.velocity).toBeLessThan(fireGun(tier(2), 1, 1)!.velocity));

  it('穿深隨速度上升，並有流體極限', () => {
    const slug = { length: 0.2, density: 17600 }, mat = { density: 7850, strength: 5e9 };
    expect(penetration(slug, 2000, mat)).toBeGreaterThan(penetration(slug, 1000, mat));
    expect(penetration(slug, 1e6, mat)).toBeLessThanOrEqual(200 * Math.sqrt(17600 / 7850) + 1e-6);
  });

  it('第一版零件打不穿來訪者的障壁，會完全彈開', () => {
    const boss = TARGETS.find((t) => t.id === 'visitor')!;
    for (const projectile of ['coin', 'slug', 'rod']) {
      const b = { ...tier(3), projectile };
      const h = hitTarget(b, fireGun(b, 1.2)!, boss);
      expect(h.depth).toBe(0);
      expect(h.shieldRatio!).toBeLessThan(1);
    }
  });
});

describe('經濟', () => {
  it('買賣不會憑空賺錢', () => {
    let s = { ...newGame(), money: 50000 };
    for (const id of ['strip', 'bolted', 'strip', 'rack']) s = buy(s, PART[id]) ?? s;
    s = sell(s, 'rail')!;
    s = sell(s, 'cap')!;
    expect(s.money).toBe(50000);
  });

  it('磨損軌道：先維修再賣，與直接賣所得一樣', () => {
    const s = { ...buy({ ...newGame(), money: 50000 }, PART.bolted)!, health: 0.3 };
    expect(sell(repair(s)!, 'rail')!.money).toBe(sell(s, 'rail')!.money);
    expect(resale(s, 'rail')).toBeLessThan(PART.bolted.price);
  });

  it('不夠錢不能買', () => expect(buy(newGame(), PART.bank)).toBeNull());

  it('重複打同一深度獎金較少，首次貫穿有額外獎金', () => {
    const t = TARGETS[0], hit = { depth: 0.2, total: 0.2, fraction: 1, cleared: true, exitVelocity: 1, shieldRatio: null };
    expect(payout(t, hit, 0).total).toBe(t.bounty * 2);
    expect(payout(t, hit, 1).total).toBeLessThan(t.bounty * 0.5);
  });

  it('破產又缺零件時會補助', () => {
    expect(bailout({ ...newGame(), money: 3 })!.money).toBe(140);
    expect(bailout(newGame())).toBeNull();
  });

  it('每炮至少有一蚊，發射後會記錄最佳進度', () => {
    let s = newGame();
    s = buy(buy(s, PART.salvage)!, PART.strip)!;
    const r = shoot({ ...s, target: 'visitor' }, 0.1, 0)!;
    expect(r.state.money).toBeGreaterThan(s.money);
    expect(r.state.best.visitor).toBeGreaterThan(0);
  });

  it('損壞的存檔會重開新局', () => {
    expect(load('{oops')).toEqual(newGame());
    expect(load(null)).toEqual(newGame());
    expect(load(JSON.stringify({ ...newGame(), build: { rail: 'nope' } })).build.rail).toBeNull();
  });
});

describe('平衡', () => {
  it('機械人玩家由零開始，能在合理炮數內打穿裝甲鋼', () => {
    const { cleared } = play(160);
    expect(cleared.can).toBeLessThanOrEqual(5);
    expect(cleared.wood).toBeLessThanOrEqual(30);
    expect(cleared.steel).toBeLessThanOrEqual(60);
    expect(cleared.armour).toBeGreaterThan(35);
    expect(cleared.armour).toBeLessThanOrEqual(110);
  });
});
