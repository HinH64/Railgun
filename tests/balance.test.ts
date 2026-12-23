import { describe, expect, it } from 'vitest';
import { statsOf } from '../src/sim/parts';
import { stack } from '../src/sim/targets';
import { fireGun, hitTarget } from '../src/sim/physics';
import { newBuild } from '../src/sim/game';
import { optimise, play, rng } from './bot';

const target = (id: string) => (id === 'spaced' ? stack('rha', 6, 30000) : stack(id, 1, 14000));

describe('平衡', () => {
  it('機械人由零開始，能在合理炮數內打穿厚裝甲', () => {
    const { cleared } = play(90, 5);
    expect(cleared.paperx1).toBe(1);
    expect(cleared.canx10).toBeLessThanOrEqual(12);
    expect(cleared.steelx1).toBeLessThanOrEqual(30);
    expect(cleared.armourx3).toBeGreaterThan(25);
  }, 90000);

  it('不同目標需要不同砌法', () => {
    const best = (id: string) => optimise(newBuild(), 12000, [target(id)], rng(3), 700).build;
    const ceramic = best('ceramic'), spaced = best('spaced');
    const swap = fireGun(ceramic)!, right = fireGun(spaced)!;
    expect(statsOf(ceramic, 'projectile')!.hardness).toBeGreaterThan(1000);
    expect(hitTarget(spaced, right, target('spaced')).fraction).toBeGreaterThan(hitTarget(ceramic, swap, target('spaced')).fraction);
  }, 90000);

  it('來訪者的障壁仍然打不穿', () => {
    const { build } = optimise(newBuild(), 5e6, [target('visitor')], rng(4), 900);
    const hit = hitTarget(build, fireGun(build)!, target('visitor'));
    console.log('最強障壁比例', hit.shieldRatio);
    expect(hit.shieldRatio).toBeLessThan(1);
  }, 90000);
});
