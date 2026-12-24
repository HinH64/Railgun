import { describe, expect, it, vi } from 'vitest';
import { Breaker, CONTACT } from '../src/render/breaker';
import { SCALE, buildBreaker, feedPath, layout } from '../src/render/gun';
import { PARTS } from '../src/sim/parts';
import { newBuild } from '../src/sim/game';

vi.mock('../src/render/paint', async () => { const { MeshBasicMaterial } = await import('three'); const m = () => new MeshBasicMaterial(); return { S: { main: m(), second: m(), trim: m(), iron: m() }, TILE: 1 }; });

const gap = (b: Breaker, t: number) => { b.pose(t); const g = (b as unknown as { tips: { x: number; y: number; z: number }[] }).tips; return b.contacts.map((c, i) => Math.hypot(c[0] - g[i].x, c[1] - g[i].y, c[2] - g[i].z)); };
const first = PARTS.filter((p) => p.slot === 'power' && p.tier === 1).map((p) => p.id);
const jobs = [...first.map((id) => [id, 1] as const), ['閘刀', 2] as const, ['主電閘', 3] as const];

describe.each(jobs)('%s（第 %i 級）', (id, rank) => {
  const make = () => new Breaker({ rank, x: 0, z: 0, id: rank === 1 ? id : null });
  it('平時斷開，到時間才逐極接實', () => {
    const b = make();
    for (const d of gap(b, 0)) expect(d).toBeGreaterThan(0.25);
    b.phases.forEach((p, i) => { expect(gap(b, p - 0.12)[i]).toBeGreaterThan(0.05); expect(gap(b, p)[i]).toBeLessThan(0.06); });
    expect(Math.max(...b.phases)).toBe(CONTACT);
    for (const d of gap(b, 1)) expect(d).toBeLessThan(0.06);
  });
  it('推桿未推到底，任何一極都未接通', () => { const b = make(); expect(b.hold).toBeLessThan(Math.min(...b.phases)); });
});

it('每款電源，電力都由接觸點一路走到炮尾附近', () => {
  for (const p of PARTS.filter((q) => q.slot === 'power')) for (const frame of [{}, { truck: 1 }] as Record<string, number>[]) {
    const b = newBuild(); b.items.power = { [p.id]: 1 }; b.items.frame = frame;
    const s = buildBreaker(b)!, path = feedPath(b), at = layout(b), [x, , z] = s.world(s.contacts[0]);
    expect(path.length).toBeGreaterThan(20);
    for (let i = 1; i < path.length; i++) expect(path[i].distanceTo(path[i - 1])).toBeLessThan(0.45);
    expect(Math.hypot(path[0].x - x * SCALE, path[0].z - z * SCALE)).toBeLessThan(0.6);
    expect(path[path.length - 1].x).toBeGreaterThan(at.breaker[0]);
  }
});
