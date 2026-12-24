import { Raycaster, Vector3, type Group, type Mesh, type Object3D } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { GUARD, LOCK_CUES } from '../src/render/locks';
import { buildLocks, locksKey } from '../src/render/gun';
import { newBuild } from '../src/sim/game';
import { PARTS } from '../src/sim/parts';

vi.mock('../src/render/paint', async () => { const { MeshBasicMaterial } = await import('three'); const m = () => new MeshBasicMaterial(); return { S: { main: m(), second: m(), trim: m(), iron: m() }, TILE: 1 }; });

const make = (power: string, rail: string, frame?: string) => { const b = newBuild(); b.items.power = { [power]: 1 }; b.items.rail = { [rail]: 1 }; b.items.frame = frame ? { [frame]: 1 } : {}; return b; };
/** 由炮口外面向炮膛射幾條線，數有幾多條被蓋擋住 */
const blocked = (l: ReturnType<typeof buildLocks>) => {
  const { cap, job } = l as unknown as { cap: Group; job: { muzzle: { x: number; y: number; r: number } } }, { x, y, r } = job.muzzle, solid: Object3D[] = [];
  l!.group.updateMatrixWorld(true);
  cap.traverseVisible((o) => { if ((o as Mesh).isMesh) solid.push(o); });
  return [0, 1, 2, 3, 4, 5].filter((i) => new Raycaster(new Vector3(x + 5, y + Math.sin(i + 0.3) * r * 0.5, Math.cos(i + 0.3) * r * 0.5), new Vector3(-1, 0, 0)).intersectObjects(solid, false).length).length;
};

describe.each([['socket', 'strip'], ['diesel', 'bolted'], ['turbine', 'composite']])('%s：揭蓋', (power, rail) => {
  it('平時封住炮口，做完就完全打開', () => {
    const l = buildLocks(make(power, rail, 'welded'))!;
    expect(blocked(l)).toBe(6);
    l.pose(GUARD); expect(blocked(l)).toBe(6);
    l.pose(LOCK_CUES.cap); expect(blocked(l)).toBe(6);
    l.pose(1); expect(blocked(l)).toBe(0);
  });
  it('還原後回到原狀', () => { const l = buildLocks(make(power, rail, 'welded'))!; l.pose(1); l.pose(0); expect(blocked(l)).toBe(6); });
});
it('每款炮架的支撐腳都企在地面；沙包陣地和冇炮架就沒有', () => {
  for (const p of PARTS.filter((q) => q.slot === 'frame')) {
    const l = buildLocks(make('diesel', 'bolted', p.id))!;
    expect(l.feet).toHaveLength(p.id === 'sandbag' ? 0 : 4);
    for (const f of l.feet) { expect(f[1]).toBeGreaterThanOrEqual(0); expect(f[1]).toBeLessThan(0.2); }
  }
  expect(buildLocks(make('diesel', 'bolted'))!.feet).toHaveLength(0);
});
it('換炮管、電源或炮架會重砌；沒有炮管就沒有', () => {
  const keys = [make('diesel', 'bolted'), make('turbine', 'bolted'), make('diesel', 'strip'), make('diesel', 'bolted', 'truck')].map(locksKey);
  expect(new Set(keys).size).toBe(4);
  const b = make('diesel', 'bolted'); b.items.rail = {}; expect(buildLocks(b)).toBeNull();
});
