// 每張訂單第一次出現時，用當時賺到的錢，一定砌得出「穩陣」做到的炮。
import { describe, expect, it } from 'vitest';
import { baysTotal, baysUsed, withOnly, type Build } from '../src/sim/parts';
import { ASKS } from '../src/sim/requests';
import { stack } from '../src/sim/targets';
import { bankOf } from '../src/sim/physics';
import { FULL_DATA, estimate } from '../src/sim/estimate';
import { LEVELS, TYPES, outlook, type JobType, type Order } from '../src/sim/orders';
import { newBuild } from '../src/sim/game';
import { costOf, mutate, rng } from './bot';

/** 越接近做到分數越高，做到是 0 */
function gap(o: Order, b: Build, charge: number) {
  const e = estimate(b, stack(o.kind, o.n), FULL_DATA, { charge });
  if (!e) return -99;
  const x = outlook(o, b, e, { charge });
  if (x.verdict === 'sure') return 0;
  const pierce = Math.min(0, e.lo - 1) * 4;
  if (o.job.type === 'speed') return -0.01 - Math.abs(Math.log((x.lo + x.hi) / 2 / o.job.limit)) - Math.max(0, Math.log(o.job.mass / e.best.gun.slugMass)) * 2;
  return -0.01 + pierce - (pierce > -0.2 ? Math.max(0, Math.log((x.hi + 0.1) / o.job.limit)) * 0.3 : 1);
}
function solve(o: Order, money: number) {
  const rnd = rng(17), basic = withOnly(withOnly(newBuild(), 'cap', 'salvage', 2), 'rail', 'strip', 2);
  let top = -99;
  for (let run = 0; run < 8; run++) {
    let cur = basic, q = 1, score = -99;
    for (let i = 0; i < 700; i++) {
      const n = i ? mutate(cur, rnd, money) : cur;
      if (baysUsed(n) > baysTotal(n) || costOf(n) > money) continue;
      const c = Math.min(1, bankOf(n).overcharge, Math.max(0.2, q + (rnd() - 0.5) * 0.3)), s = gap(o, n, c);
      if (s >= score || rnd() < Math.exp((s - score) * 25) * (1 - i / 700)) { cur = n; q = c; score = s; }
      top = Math.max(top, s);
      if (top === 0) return 0;
    }
  }
  return top;
}

const order = (type: JobType, l: (typeof LEVELS)[JobType][number]): Order => ({ key: 'job-' + type, kind: l.kind, n: l.n, bounty: 1, from: '', text: '',
  job: { type, need: 1, tries: type === 'burst' ? 5 : 1, hits: 0, shots: 0, limit: l.limit, tol: l.tol ?? 0, mass: l.mass ?? 0, wear: 0, until: 0 } });

describe('訂單平衡', () => {
  for (const t of TYPES) for (const l of LEVELS[t]) it(`${t} 第 ${l.from} 則後：${l.kind}x${l.n} ≤ ${l.limit}`, () => {
    expect(solve(order(t, l), ASKS.slice(0, l.from).reduce((a, x) => a + x.bounty, 0))).toBe(0);
  }, 60000);
});
