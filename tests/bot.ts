import { PARTS, SLOTS, baysTotal, baysUsed, countOf, countable, fitSlug, idOf, mixable, priceOf, qtyOf, statsOf, unitsOf, withCount, withOnly, type Build, type Slot } from '../src/sim/parts';
import type { Target } from '../src/sim/targets';
import { targetFor } from '../src/sim/requests';
import { fireGun, hitTarget } from '../src/sim/physics';
import { asksOf, bailout, newBuild, newGame, payout, repair, repairCost, resale, shoot, worth, type GameState } from '../src/sim/game';

export const rng = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

export const costOf = (b: Build) => SLOTS.reduce((c, { id }) => c + priceOf(b, id), 0);

/** 每炮預期收益，扣除磨損與故障 */
export function rate(b: Build, targets: Target[]) {
  const g = fireGun(b);
  if (!g) return 0;
  const gain = targets.reduce((a, t) => a + worth(t, hitTarget(b, g, t).fraction) * t.bounty, 0);
  return gain * (1 - Math.min(0.75, g.wear * 2.5)) * (1 - 0.3 * g.faultChance);
}

const bySlot = Object.fromEntries(SLOTS.map((s) => [s.id, PARTS.filter((p) => p.slot === s.id)]));
const OPTIONAL: Slot[] = ['shaper', 'armature', 'frame', 'cooling'];
const COUNTED = SLOTS.filter((x) => countable(x.id)).map((x) => x.id);

export function mutate(b: Build, rnd: () => number, budget: number): Build {
  let n: Build = { ...b, slug: { ...b.slug } };
  for (let k = 1 + Math.floor(rnd() * 3); k > 0; k--) {
    const r = rnd(), slot = SLOTS[Math.floor(rnd() * SLOTS.length)].id;
    if (r < 0.4) {
      const affordable = bySlot[slot].filter((p) => p.price <= budget), pick = affordable[Math.floor(rnd() * affordable.length)]?.id;
      if (OPTIONAL.includes(slot) && rnd() < 0.12) n = withOnly(n, slot, null);
      else if (pick && mixable(slot) && rnd() < 0.3) n = withCount(n, pick, countOf(n, pick) + 1); // 混用
      else if (pick) n = withOnly(n, slot, pick, countable(slot) ? Math.max(1, qtyOf(n, slot)) : 1);
    } else if (r < 0.75) {
      const s = COUNTED[Math.floor(rnd() * COUNTED.length)], units = unitsOf(n, s);
      if (!units.length) continue;
      const u = units[Math.floor(rnd() * units.length)];
      n = withCount(n, u.part.id, Math.max(units.length > 1 ? 0 : 1, u.n + Math.round((rnd() - 0.45) * 4)));
    } else {
      n.slug = { length: n.slug.length * (0.6 + rnd() * 0.9), diameter: n.slug.diameter * (0.75 + rnd() * 0.6) };
    }
  }
  n.slug = fitSlug(idOf(n, 'projectile')!, n.slug);
  return n;
}

/** 在總資產內找一支好炮：由現有設計和基本設計出發，反覆隨機改良 */
export function optimise(start: Build, budget: number, targets: Target[], rnd: () => number, tries = 1100) {
  const basic = withOnly(withOnly(newBuild(), 'cap', 'salvage', 2), 'rail', 'strip', 2);
  let best = start, top = rate(start, targets);
  for (const from of [start, basic]) {
    let cur = from, score = rate(from, targets);
    for (let i = 0; i < tries; i++) {
      const n = mutate(cur, rnd, budget);
      if (baysUsed(n) > baysTotal(n) || costOf(n) > budget) continue;
      const v = rate(n, targets);
      const accept = v > score || (v > 0 && rnd() < Math.exp((v / (score || 1) - 1) * 25) * (1 - i / tries));
      if (accept) { cur = n; score = v; }
      if (v > top) { best = n; top = v; }
    }
  }
  return { build: best, score: top };
}

export const describeBuild = (b: Build) =>
  SLOTS.map(({ id }) => unitsOf(b, id).map((u) => u.part.id + (u.n > 1 ? '×' + u.n : '')).join('+') || '-').join(' ')
  + ` ${(b.slug.length * 1000).toFixed(0)}x${(b.slug.diameter * 1000).toFixed(1)}`;

/** 自動遊玩：改良 → 打最賺錢的目標 */
export function play(maxShots: number, seed = 5, log?: (s: string) => void) {
  const rnd = rng(seed);
  let s: GameState = newGame(), shopped = 0;
  const cleared: Record<string, number> = {};
  while (s.shots < maxShots && !cleared.armourx3) {
    s = bailout(s) ?? s;
    if (s.health < 0.5 && repairCost(s) <= s.money * 0.7) s = repair(s) ?? s;
    const wealth = s.money + SLOTS.reduce((w, x) => w + resale(s, x.id), 0);
    // 資產多了一成半才重新逛商店
    if (wealth > shopped * 1.15 || s.health < 0.2) {
      const goals = asksOf(s).filter((a) => a.key !== 'encore' && a.kind !== 'visitor').slice(0, 2).map(targetFor);
      const { build } = optimise(s.build, wealth, goals, rnd);
      if (describeBuild(build) !== describeBuild(s.build)) s = { ...s, build, money: wealth - costOf(build), health: 1, heat: 0 };
      shopped = wealth;
    }
    const g = fireGun(s.build, { health: s.health, heat: s.heat });
    if (!g) throw new Error('bot stuck ' + describeBuild(s.build));
    const pick = asksOf(s).map((a) => ({ a, v: payout(targetFor(a), hitTarget(s.build, g, targetFor(a)), a.key === 'encore' ? 0 : s.best[a.key] ?? 0, statsOf(s.build, 'frame')!.style).total })).sort((x, y) => y.v - x.v)[0].a;
    const r = shoot({ ...s, pick: pick.key }, 1, rnd)!;
    s = r.state;
    const x = r.shot;
    log?.(`#${s.shots} ${pick.key} ${pick.kind}x${pick.n} ${describeBuild(s.build)} v=${x.gun.velocity.toFixed(0)} wear=${(x.gun.wear * 100).toFixed(1)}% ${(x.hit.fraction * 100).toFixed(0)}% net$${x.net} => $${Math.round(s.money)}`);
    if (x.hit.cleared) cleared[pick.key] ??= s.shots;
  }
  return { state: s, cleared };
}
