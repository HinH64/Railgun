import { describe, expect, it } from 'vitest';
import { withOnly, type Build } from '../src/sim/parts';
import { ASKS, targetFor } from '../src/sim/requests';
import { FULL_DATA, estimate, forecast } from '../src/sim/estimate';
import { fireGun, hitTarget, supplyOf } from '../src/sim/physics';
import { asksOf, load, newBuild, newGame, shoot, targetOf, type GameState } from '../src/sim/game';
import { stack } from '../src/sim/targets';
import { granted, measure, within } from '../src/sim/wish';
import { rng } from './bot';

const gun = (length = 0.05, diameter = 0.006, caps = 2): Build => ({ ...withOnly(withOnly(newBuild(), 'cap', 'salvage', caps), 'projectile', 'aluslug'), slug: { length, diameter } });
const upTo = (key: string) => Object.fromEntries(ASKS.slice(0, ASKS.findIndex((a) => a.key === key)).map((a) => [a.key, 1]));
const at = (key: string, b: Build): GameState => ({ ...newGame(), build: b, best: upTo(key), wishes: Object.fromEntries(ASKS.map((a) => [a.key, 1])), pick: key });
const ask = (key: string) => ASKS.find((a) => a.key === key)!;

describe('估計穿深', () => {
  it('真實結果一定在範圍內，任何資料量都一樣', () => {
    const rnd = rng(11);
    for (const [kind, n] of [['can', 3], ['wood', 1], ['melon', 1], ['fridge', 1]] as const) for (const b of [gun(), gun(0.12, 0.009, 3), newBuild()]) for (let known = 0; known <= FULL_DATA; known++) {
      const t = stack(kind, n), e = estimate(b, t, known)!;
      for (let i = 0; i < 12; i++) {
        const m = hitTarget(b, fireGun(b, { energyFactor: 1 - (1 - supplyOf(b).stability) * rnd() })!, t, rnd()).margin;
        expect(m).toBeGreaterThanOrEqual(e.lo - 1e-9);
        expect(m).toBeLessThanOrEqual(e.hi + 1e-9);
      }
    }
  });
  it('射得越多越準，電源越穩越準', () => {
    const t = stack('melon'), wide = (b: Build, k: number) => { const e = estimate(b, t, k)!; return e.hi / e.lo; };
    for (let k = 1; k <= FULL_DATA; k++) expect(wide(gun(), k)).toBeLessThan(wide(gun(), k - 1));
    expect(wide(withOnly(gun(), 'power', 'bench'), FULL_DATA)).toBeLessThan(wide(withOnly(gun(), 'power', 'battery'), FULL_DATA));
  });
  it('每炮多一份資料，最多三份，存檔會記住', () => {
    let s = at('melonx1', newBuild());
    for (let i = 1; i <= 5; i++) { const r = shoot(s, 1, () => 0.5)!; s = { ...r.state, pick: 'melonx1' }; expect(s.known.melon).toBe(Math.min(3, i)); expect(r.shot.learned).toBe(i <= 3 ? i : null); }
    expect(load(JSON.stringify(s)).state.known.melon).toBe(3);
    const { known: _, wishes: __, ...old } = at('melonx1', newBuild());
    expect(load(JSON.stringify(old)).state.known).toMatchObject({ can: 3, wood: 3 });
    expect(load(JSON.stringify(old)).state.known.melon).toBeUndefined();
  });
});

describe('加料', () => {
  it('同一個西瓜：幼彈芯射得穿但不夠爆，要另一種砌法', () => {
    const w = ask('melonx1').wish!, t = targetFor(ask('melonx1'));
    const thin = gun(), hit = hitTarget(thin, fireGun(thin)!, t);
    expect(hit.cleared).toBe(true);
    expect(granted(w, fireGun(thin)!, hit)).toBe(false);
  });
  it('做到有獎金；做不到照收原本的錢，之後可以補拍', () => {
    const s = { ...at('woodx1', gun()), wishes: {} }, w = ask('woodx1').wish!;
    const hard = shoot(s, 1, () => 0)!;
    expect(hard.shot.hit.cleared).toBe(true);
    expect(hard.shot.wish!.ok).toBe(false);
    expect(hard.shot.pay.total).toBe(380);
    const again = asksOf(hard.state).find((a) => a.redo)!;
    expect(again).toMatchObject({ key: 'woodx1', bounty: 38 });
    // 充少一點電，剛好穿過
    let soft: ReturnType<typeof shoot> = null;
    for (let q = 0.2; q <= 1 && !soft; q += 0.01) { const r = shoot({ ...hard.state, pick: 'woodx1' }, q, () => 0)!; if (r.shot.wish!.ok) soft = r; }
    expect(soft!.shot.pay.total).toBe(38 + w.bonus);
    expect(asksOf(soft!.state).some((a) => a.redo)).toBe(false);
    expect(soft!.state.pick).not.toBe('woodx1');
  });
  it('估計包住真實數值', () => {
    const rnd = rng(5);
    for (const a of ASKS.filter((x) => x.wish).slice(0, 6)) for (const b of [gun(), gun(0.1, 0.008, 3)]) for (const known of [0, 3]) {
      const t = targetFor(a), f = forecast(a.wish!, estimate(b, t, known)!);
      for (let i = 0; i < 8; i++) {
        const g = fireGun(b, { energyFactor: 1 - (1 - supplyOf(b).stability) * rnd() })!, h = hitTarget(b, g, t, rnd());
        if (!h.cleared) continue;
        const v = measure(a.wish!.kind, g, h);
        // 能量在「剛好射穿」時最高，範圍兩端未必包到，容許一成
        expect(v).toBeGreaterThanOrEqual(f.lo * 0.9 - 1e-6);
        expect(v).toBeLessThanOrEqual(f.hi * 1.1 + 1e-6);
        if (f.verdict === 'sure') expect(within(a.wish!, v)).toBe(true);
      }
    }
  });
  it('目前目標跟補拍一致', () => expect(targetOf({ ...at('melonx1', gun()), wishes: {}, pick: 'woodx1' }).id).toBe('wood'));
});
