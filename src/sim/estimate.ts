// 開炮前的估計：電源飄忽和炮架不準令結果本身有浮動；未試過的目標再加上未知的誤差，射過幾炮就會收窄。
import { fireGun, hitTarget, supplyOf, type FireOptions, type GunResult, type HitResult } from './physics';
import type { Build } from './parts';
import type { Target } from './targets';
import { RULES, within, type Wish } from './wish';

/** 對一種目標試射幾多炮之後，資料就齊 */
export const FULL_DATA = 3;
const DOUBT = [0.45, 0.2, 0.08, 0];
/** 誤差偏向哪邊因目標而異，免得一看中間就知答案 */
const lean = (id: string) => 0.3 + 0.4 * (([...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 997, 7) % 100) / 100);

export interface Estimate {
  /** 最差和最好：可以穿到目標厚度的幾多倍 */
  lo: number; hi: number;
  /** 穩穿、有機會、不夠力 */
  verdict: 'sure' | 'maybe' | 'short';
  worst: { gun: GunResult; hit: HitResult }; best: { gun: GunResult; hit: HitResult };
}
export function estimate(b: Build, target: Target, known: number, options: FireOptions = {}): Estimate | null {
  const low = fireGun(b, { ...options, energyFactor: supplyOf(b).stability }), high = fireGun(b, options);
  if (!low || !high) return null;
  const worst = { gun: low, hit: hitTarget(b, low, target, 1) }, best = { gun: high, hit: hitTarget(b, high, target, 0) };
  const doubt = DOUBT[Math.min(FULL_DATA, known)], k = lean(target.id);
  const a = Math.min(worst.hit.margin, best.hit.margin), z = Math.max(worst.hit.margin, best.hit.margin);
  const lo = a * (1 - doubt * k), hi = z * (1 + doubt * (1 - k));
  return { lo, hi, verdict: lo >= 1 ? 'sure' : hi >= 1 ? 'maybe' : 'short', worst, best };
}

export interface Forecast { lo: number; hi: number; verdict: 'sure' | 'maybe' | 'short' }
/** 額外要求的估計。穿出後和留低的能量都跟穿深有關，所以一樣有未知 */
export function forecast(w: Wish, e: Estimate): Forecast {
  const at = ({ gun, hit }: Estimate['worst'], margin: number) => {
    const v = hit.impactVelocity, left = Math.max(0, 1 - 1 / margin);
    if (w.kind === 'gentle') return v * Math.sqrt(left);
    if (w.kind === 'burst') return 0.5 * gun.slugMass * v * v * (1 - left);
    return w.kind === 'thrifty' ? gun.energy : gun.wear * 100;
  };
  // 剛好射穿時留低的能量最多，未必在兩端
  const xs = [at(e.worst, e.lo), at(e.best, e.hi), ...(w.kind === 'burst' && e.lo < 1 && e.hi > 1 ? [at(e.best, 1)] : [])], lo = Math.min(...xs), hi = Math.max(...xs);
  const [good, bad] = RULES[w.kind].sign > 0 ? [hi, lo] : [lo, hi];
  return { lo, hi, verdict: e.verdict === 'short' || !within(w, good) ? 'short' : e.verdict === 'sure' && within(w, bad) ? 'sure' : 'maybe' };
}
