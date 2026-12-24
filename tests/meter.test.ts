import { InstancedMesh } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { buildMeter, layout, meterKey } from '../src/render/gun';
import { CELLS, FULL, cell, needle } from '../src/render/meter';
import { newBuild } from '../src/sim/game';
import { PARTS } from '../src/sim/parts';
import { bankOf } from '../src/sim/physics';

vi.mock('../src/render/paint', async () => { const { MeshBasicMaterial } = await import('three'); const m = () => new MeshBasicMaterial(); return { S: { main: m(), second: m(), trim: m(), iron: m() }, TILE: 1 }; });

describe('電量燈和電壓錶', () => {
  it('100% 剛好亮滿八格，跳掣點亮滿十格', () => {
    const lit = (q: number) => Array.from({ length: CELLS }, (_, i) => cell(i, q, 1.2));
    expect(lit(0).every((k) => k === 0)).toBe(true);
    expect(lit(0.5).filter((k) => k === 1)).toHaveLength(FULL / 2);
    expect(lit(1).filter((k) => k === 1)).toHaveLength(FULL);
    expect(lit(1).slice(FULL)).toEqual([0, 0]);
    expect(lit(1.2).every((k) => k > 0.999)).toBe(true);
  });
  it('指針一路向同一邊走，到跳掣點停', () => {
    for (let q = 0.05; q <= 1.08; q += 0.05) expect(needle(q, 1.08)).toBeLessThan(needle(q - 0.05, 1.08));
    expect(needle(5, 1.08)).toBe(needle(1.08, 1.08));
  });
  it('升到新一格才回報，跳掣後很快歸零', () => {
    const m = buildMeter(newBuild())!;
    expect(m.show(0.3, 0.016)).toBe(2);
    expect(m.show(1, 0.016)).toBe(FULL);
    expect(m.show(1.05, 0.016)).toBe(FULL);
    let n = FULL;
    for (let t = 0; t < 0.4; t += 0.05) n = m.show(0, 0.05);
    expect(n).toBe(0);
  });
  it.each(PARTS.filter((p) => p.slot === 'cap').map((p) => p.id))('%s：紅區跟超充上限，每列電容都有燈', (id) => {
    for (const frame of [{}, { truck: 1 }] as Record<string, number>[]) {
      const b = newBuild(); b.items.cap = { [id]: 3 }; b.items.frame = frame;
      const m = buildMeter(b)!, rows = new Set(layout(b).cap.filter((c) => c[2]).map((c) => c[0].toFixed(4))).size;
      expect(m.limit).toBe(bankOf(b).overcharge);
      const cells = m.group.children.find((o): o is InstancedMesh => o instanceof InstancedMesh)!;
      expect(cells.count).toBe((rows + 1) * CELLS);
    }
  });
  it('沒有電容就沒有錶；換電容或加炮管會重砌', () => {
    const b = newBuild(), key = meterKey(b);
    b.items.cap = { film: 2 }; const k2 = meterKey(b); expect(k2).not.toBe(key);
    b.items.rail = { bolted: 3 }; expect(meterKey(b)).not.toBe(k2);
    b.items.cap = {}; expect(buildMeter(b)).toBeNull();
  });
});
