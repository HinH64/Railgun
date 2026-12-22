import { PARTS, type Build, type Part } from '../src/sim/parts';
import { TARGETS } from '../src/sim/targets';
import { fireGun, hitTarget } from '../src/sim/physics';
import { bailout, buy, netPrice, newGame, payout, repair, repairCost, shoot, type GameState } from '../src/sim/game';

/** 一支炮的「前途」：各目標進度乘獎金 */
const memo = new Map<string, number>();
const score = (b: Build) => {
  const key = Object.values(b).join();
  if (!memo.has(key)) memo.set(key, rate(b));
  return memo.get(key)!;
};
const rate = (b: Build) => {
  const g = fireGun(b, 1, 1);
  if (!g) return 0;
  const s = TARGETS.reduce((a, t) => a + hitTarget(b, g, t).fraction * t.bounty, 0);
  return s * (1 - Math.min(0.6, g.wear * 2));
};

/** 貪心機械人玩家：買到最有用的就買，否則打最賺錢的目標 */
export function play(maxShots: number, log?: (s: string) => void) {
  let s: GameState = newGame();
  const cleared: Record<string, number> = {};
  while (s.shots < maxShots && !cleared.armour) {
    s = bailout(s) ?? s;
    if (s.health < 0.45 && repairCost(s) <= s.money * 0.6) s = repair(s) ?? s;
    for (let i = 0; i < 12; i++) {
      const now = score(s.build);
      let best: { gain: number; parts: Part[] } | null = null;
      const combos: Part[][] = [];
      for (const a of PARTS) {
        combos.push([a]);
        for (const b of PARTS) if (a.slot < b.slot) combos.push([a, b]);
      }
      for (const parts of combos) {
        const cost = parts.reduce((c, p) => c + netPrice(s, p), 0);
        if (cost > s.money) continue;
        const next = { ...s.build };
        for (const p of parts) next[p.slot] = p.id;
        const gain = score(next) - now;
        if (gain > now * 0.02 && gain / Math.max(20, cost) > (best?.gain ?? 0)) best = { gain: gain / Math.max(20, cost), parts };
      }
      if (!best) break;
      // 先換會退錢的，否則錢可能不夠買另一件
      for (const p of best.parts.sort((a, b) => netPrice(s, a) - netPrice(s, b))) {
        s = buy(s, p) ?? s;
        log?.(`   #${s.shots} 買 ${p.name}  餘 $${Math.round(s.money)}`);
      }
    }
    const g = fireGun(s.build, 1, s.health);
    if (!g) throw new Error('bot stuck');
    const pick = TARGETS.map((t) => ({ t, v: payout(t, hitTarget(s.build, g, t), s.best[t.id] ?? 0).total }))
      .sort((a, b) => b.v - a.v)[0].t;
    const r = shoot({ ...s, target: pick.id }, 1, 0.5)!;
    s = r.state;
    log?.(`#${s.shots} ${pick.name} v=${r.shot.gun.velocity.toFixed(0)} I=${r.shot.gun.currentLoad.toFixed(2)} F=${r.shot.gun.forceLoad.toFixed(2)} wear=${(r.shot.gun.wear * 100).toFixed(1)}% spent=${r.shot.gun.pulseSpent.toFixed(2)} ${(r.shot.hit.fraction * 100).toFixed(0)}% +$${r.shot.pay.total} => $${Math.round(s.money)}`);
    if (r.shot.hit.cleared) cleared[pick.id] ??= s.shots;
  }
  return { state: s, cleared };
}
