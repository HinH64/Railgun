import { describe, expect, it } from 'vitest';
import * as synth from '../src/synth';

const peak = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const rms = (x: Float32Array, a: number, b: number) => { const p = x.subarray(a * synth.RATE, b * synth.RATE); return Math.sqrt(p.reduce((s, v) => s + v * v, 0) / p.length); };
const MATERIALS = ['paper', 'aluminium', 'flesh', 'wood', 'foam', 'steel', 'concrete', 'ceramic', 'rha'];

describe('巨響合成', () => {
  const all: [string, () => synth.Stereo][] = [
    ['未過音速的炮', () => synth.gun(0, 0.2)], ['剛過音速的炮', () => synth.gun(1, 0.4)], ['最大的炮', () => synth.gun(1, 1)], ['加速', () => synth.bore(0.5)],
    ['慢速掠過', () => synth.pass(0, 0.3)], ['超音速掠過', () => synth.pass(1, 0.6)], ['追尾', () => synth.chase(0.6)], ['靜下來', () => synth.hush(0.32)], ['障壁', () => synth.gong(0.8)], ['遠處', () => synth.distant(0.9)],
    ...MATERIALS.flatMap((m): [string, () => synth.Stereo][] => [[`擊中 ${m}`, () => synth.strike(m, 0.5)], [`爆開 ${m}`, () => synth.blow(m, 0.8)]]),
  ];
  it.each(all)('%s：沒有壞數、不爆頂、最後收到無聲', (_, make) => {
    for (const c of make()) {
      let top = 0, bad = 0;
      for (const v of c) { if (!Number.isFinite(v)) bad++; top = Math.max(top, Math.abs(v)); }
      expect(bad).toBe(0);
      expect(top).toBeGreaterThan(0.1);
      expect(top).toBeLessThan(1);
      expect(Math.abs(c[c.length - 1])).toBeLessThan(0.001);
    }
  });
  it('發炮先尖後落，大炮拖得更長', () => {
    const small = synth.gun(0, 0.2)[0], big = synth.gun(1, 1)[0];
    for (const g of [small, big]) expect(rms(g, 0, 0.05)).toBeGreaterThan(3 * rms(g, 0.5, 0.8));
    expect(big.length).toBeGreaterThan(small.length * 1.5);
    expect(rms(big, 0.5, 1.5)).toBeGreaterThan(2 * rms(small, 0.5, 1.5));
  });
  it('過了音速：彈芯到之前無聲，之後才有音爆；未過音速就先聽到它逼近', () => {
    const fast = synth.pass(1, 0.6)[0], slow = synth.pass(0, 0.6)[0];
    expect(rms(fast, 0, 0.19)).toBeLessThan(0.001);
    expect(peak(fast.subarray(0.2 * synth.RATE, 0.3 * synth.RATE))).toBeGreaterThan(0.8);
    expect(rms(slow, 0.1, 0.19)).toBeGreaterThan(0.02);
    expect(peak(slow)).toBeLessThan(peak(fast));
  });
  it('左右聲道不同，才有闊度', () => { const [l, r] = synth.gun(1, 0.7); expect(l.some((v, i) => Math.abs(v - r[i]) > 0.1)).toBe(true); });
  it('同一參數永遠一樣，不同材料不一樣', () => {
    expect(synth.strike('steel', 0.5)[0]).toEqual(synth.strike('steel', 0.5)[0]);
    const seen = new Set(MATERIALS.map((m) => rms(synth.strike(m, 0.5)[0], 0, 0.3).toFixed(5)));
    expect(seen.size).toBe(MATERIALS.length);
  });
});
