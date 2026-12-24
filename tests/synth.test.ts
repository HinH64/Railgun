import { describe, expect, it } from 'vitest';
import * as synth from '../src/synth';

const peak = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const rms = (x: Float32Array, a: number, b: number) => { const p = x.subarray(a * synth.RATE, b * synth.RATE); return Math.sqrt(p.reduce((s, v) => s + v * v, 0) / p.length); };
const MATERIALS = ['paper', 'aluminium', 'flesh', 'wood', 'foam', 'steel', 'concrete', 'ceramic', 'rha'];

describe('巨響合成', () => {
  it('每段聲都有效：沒有壞數、不爆頂、最後收到無聲', () => {
    const all = [synth.gun(0.2), synth.gun(1), synth.bore(0.5), synth.pass(0.6), synth.chase(0.6), synth.hush(0.32), synth.gong(0.8), synth.distant(0.9), ...MATERIALS.flatMap((m) => [synth.strike(m, 0.5), synth.blow(m, 0.8)])];
    for (const sound of all) for (const c of sound) {
      expect(c.every(Number.isFinite)).toBe(true);
      expect(peak(c)).toBeGreaterThan(0.1);
      expect(peak(c)).toBeLessThan(1);
      expect(Math.abs(c[c.length - 1])).toBeLessThan(0.001);
    }
  });
  it('發炮先尖後落，大炮拖得更長', () => {
    const small = synth.gun(0.2)[0], big = synth.gun(1)[0];
    for (const g of [small, big]) expect(rms(g, 0, 0.05)).toBeGreaterThan(3 * rms(g, 0.5, 0.8));
    expect(big.length).toBeGreaterThan(small.length * 1.5);
    expect(rms(big, 0.5, 1.5)).toBeGreaterThan(2 * rms(small, 0.5, 1.5));
  });
  it('左右聲道不同，才有闊度', () => { const [l, r] = synth.gun(0.7); expect(l.some((v, i) => Math.abs(v - r[i]) > 0.1)).toBe(true); });
  it('同一參數永遠一樣，不同材料不一樣', () => {
    expect(synth.strike('steel', 0.5)[0]).toEqual(synth.strike('steel', 0.5)[0]);
    const seen = new Set(MATERIALS.map((m) => rms(synth.strike(m, 0.5)[0], 0, 0.3).toFixed(5)));
    expect(seen.size).toBe(MATERIALS.length);
  });
});
