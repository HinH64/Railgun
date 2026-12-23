// 額外要求：射穿之外再加一個條件，做到有獎金。四種各看一個不同的數值，所以沒有一套砌法通吃。
import type { GunResult, HitResult } from './physics';

export type WishKind = 'gentle' | 'burst' | 'thrifty' | 'clean';
export interface Wish { kind: WishKind; limit: number; bonus: number; text: string }

interface Rule {
  /** 要高過（1）還是低過（-1）界線 */
  sign: 1 | -1;
  label: string; unit: 'm/s' | 'J' | '%';
  /** 做不到時的方向 */
  tip: string;
}
export const RULES: Record<WishKind, Rule> = {
  gentle: { sign: -1, label: '穿出後速度', unit: 'm/s', tip: '剛好夠力就好，充少一點電試試' },
  burst: { sign: 1, label: '留在目標的能量', unit: 'J', tip: '用粗一點、重一點的彈芯，力留在目標裡面' },
  thrifty: { sign: -1, label: '每炮用電', unit: 'J', tip: '減電容或充少一點電，靠彈芯形狀補回' },
  clean: { sign: -1, label: '軌道損耗', unit: '%', tip: '加冷卻、加長軌道，或減低電流' },
};

/** 留在目標的能量 = 到靶動能 − 穿出後動能 */
export const spent = (gun: GunResult, hit: HitResult) => 0.5 * gun.slugMass * (hit.impactVelocity ** 2 - hit.exitVelocity ** 2);
export const measure = (kind: WishKind, gun: GunResult, hit: HitResult) =>
  kind === 'gentle' ? hit.exitVelocity : kind === 'burst' ? spent(gun, hit) : kind === 'thrifty' ? gun.energy : gun.wear * 100;
export const within = (w: Wish, value: number) => (value - w.limit) * RULES[w.kind].sign >= 0;
/** 要射穿先算數 */
export const granted = (w: Wish, gun: GunResult, hit: HitResult) => hit.cleared && within(w, measure(w.kind, gun, hit));
