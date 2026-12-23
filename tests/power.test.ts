import { expect, it, vi } from 'vitest';
import { PARTS } from '../src/sim/parts';
import { OUTLET, powerModel } from '../src/render/power';

// 油漆要用畫布，測試環境沒有；電源不用主色，換成空的就可以
vi.mock('../src/render/paint', () => ({ S: {}, TILE: 1 }));

it('九款電源各有外形，不是同級換色', () => {
  const shape = (id: string) => { const l: string[] = []; powerModel(id).traverse((o) => { const g = (o as { geometry?: { attributes: { position: { count: number } } } }).geometry; if (g) l.push(g.attributes.position.count + '@' + o.position.toArray().map((v) => v.toFixed(2))); }); return l.sort().join(); };
  const ids = PARTS.filter((p) => p.slot === 'power').map((p) => p.id);
  expect(ids).toHaveLength(9);
  expect(new Set(ids.map(shape)).size).toBe(9);
  for (const id of ids) expect(OUTLET[id]).toHaveLength(3);
});
