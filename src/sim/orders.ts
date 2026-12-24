// 訂單：Lab 和政府的委託。跟留言不同，成功條件不只是射穿，而且要連續做到。
// 三種各考一樣東西：speed 考充電準繩和電源穩定，burst 考散熱和耐用，guard 考控制力度。
import type { Build } from './parts';
import { coolDown, fireGun, type FireOptions, type GunResult, type HitResult } from './physics';
import type { Ask } from './requests';
import { ASKS, isDone } from './requests';
import { forecast, type Estimate } from './estimate';

export type JobType = 'speed' | 'burst' | 'guard';
export interface Job {
  type: JobType;
  /** 要成功幾多炮；最多可以射幾多炮 */
  need: number; tries: number;
  hits: number; shots: number;
  /** speed：目標初速 m/s；burst：軌道總損耗上限 %；guard：穿出後速度上限 m/s */
  limit: number;
  /** speed：容許誤差（比例）和彈芯最少重量 kg */
  tol: number; mass: number;
  /** 做到現在的軌道損耗 0..1 */
  wear: number;
  /** 去到總第幾炮仍未開工就過期 */
  until: number;
}
export interface Order extends Ask { job: Job }

export const TYPES: JobType[] = ['speed', 'guard', 'burst'];
export const CLIENT: Record<JobType, string> = { speed: 'Lab', guard: '政府', burst: '政府' };
/** 連射時兩炮之間只有平時四分一的散熱時間 */
export const BURST_PAUSE = 0.25;
/** 每次成功先付片酬的 5%，完成時付餘款 */
const HIT_PAY = 0.05;
const LASTS = 12;

interface Level { from: number; kind: string; n: number; limit: number; tol?: number; mass?: number }
/** from：完成幾多則留言後出現。界線用搜尋腳本定，tests/orders.test.ts 會檢查當時的資金做得到 */
export const LEVELS: Record<JobType, Level[]> = {
  speed: [
    { from: 3, kind: 'gate', n: 1, limit: 60, tol: 0.08, mass: 0.005 }, { from: 5, kind: 'gate', n: 1, limit: 90, tol: 0.06, mass: 0.02 },
    { from: 7, kind: 'gate', n: 1, limit: 200, tol: 0.05, mass: 0.03 }, { from: 9, kind: 'gate', n: 1, limit: 400, tol: 0.05, mass: 0.05 },
    { from: 11, kind: 'gate', n: 1, limit: 700, tol: 0.04, mass: 0.1 }, { from: 13, kind: 'gate', n: 1, limit: 1000, tol: 0.04, mass: 0.1 },
    { from: 15, kind: 'gate', n: 1, limit: 1200, tol: 0.03, mass: 0.1 }, { from: 18, kind: 'gate', n: 1, limit: 1700, tol: 0.03, mass: 0.2 },
    { from: 21, kind: 'gate', n: 1, limit: 3000, tol: 0.03, mass: 0.3 },
  ],
  guard: [
    { from: 5, kind: 'guard', n: 1, limit: 100 }, { from: 7, kind: 'guard', n: 1, limit: 60 }, { from: 9, kind: 'guard', n: 2, limit: 90 },
    { from: 11, kind: 'guard', n: 4, limit: 90 }, { from: 13, kind: 'guard', n: 8, limit: 90 }, { from: 15, kind: 'guard', n: 12, limit: 100 }, { from: 18, kind: 'guard', n: 12, limit: 80 },
  ],
  burst: [
    { from: 7, kind: 'butt', n: 1, limit: 25 }, { from: 9, kind: 'butt', n: 2, limit: 20 }, { from: 11, kind: 'butt', n: 3, limit: 15 },
    { from: 13, kind: 'butt', n: 5, limit: 15 }, { from: 15, kind: 'butt', n: 8, limit: 15 }, { from: 18, kind: 'rha', n: 4, limit: 15 }, { from: 21, kind: 'armour', n: 1, limit: 10 },
  ],
};
/** 單發的單中一次就完成：砌好了再重複射只是苦工。只有連射本身就是考耐用 */
export const ROUNDS: Record<JobType, [need: number, tries: number]> = { speed: [1, 3], guard: [1, 3], burst: [5, 5] };
/** 片酬是同期留言的幾多倍：要多射幾炮，條件也更嚴 */
const PAY: Record<JobType, number> = { speed: 0.8, guard: 0.8, burst: 2 };
const TALK: Record<JobType, [from: string, text: string][]> = {
  speed: [['彈道實驗室', '我哋要校準測速儀，初速一定要準'], ['材料測試中心', '做衝擊實驗，速度差少少都唔得'], ['風洞組', '唔使射爛嘢，射得準速度就得']],
  guard: [['特別行動組', '鋼板後面係人質（今次用花樽代替），唔好傷到佢'], ['文物保護處', '門要射開，後面個古董花樽唔可以爛']],
  burst: [['國防採購處', '連射 5 炮，中途唔准維修。支炮頂唔頂得順？'], ['邊境防衛隊', '我哋要耐用，唔係要靚。5 炮，炮炮要穿']],
};

export const doneCount = (best: Record<string, number>) => ASKS.filter((a) => isDone(best, a)).length;
/** 由炮數決定的固定亂數：重開頁面不能重抽 */
const roll = (seed: number, salt: number) => { const x = Math.sin(seed * 127.1 + salt * 311.7 + 7.3) * 43758.5453; return x - Math.floor(x); };

export function draw(type: JobType, done: number, seed: number): Order | null {
  const open = LEVELS[type].filter((l) => l.from <= done).slice(-2), salt = TYPES.indexOf(type) * 10;
  if (!open.length) return null;
  const l = open[Math.floor(roll(seed, salt + 1) * open.length)], [from, text] = TALK[type][Math.floor(roll(seed, salt + 2) * TALK[type].length)];
  const pay = ASKS[Math.min(ASKS.length - 1, l.from)].bounty * PAY[type], step = pay < 1000 ? 10 : 100, [need, tries] = ROUNDS[type];
  return {
    key: `job-${type}`, kind: l.kind, n: l.n, bounty: Math.round(pay / step) * step, from, text,
    job: { type, need, tries, hits: 0, shots: 0, limit: l.limit, tol: l.tol ?? 0, mass: l.mass ?? 0, wear: 0, until: seed + LASTS },
  };
}
/** 補滿訂單板：每種一張。做緊的不會過期 */
export function restock(orders: Order[], done: number, shots: number): Order[] {
  return TYPES.map((t) => {
    const o = orders.find((x) => x.job.type === t);
    return o && (o.job.shots || o.job.until > shots) ? o : draw(t, done, shots);
  }).filter((o): o is Order => !!o);
}

export interface Verdict {
  ok: boolean;
  status: 'going' | 'done' | 'failed';
  /** 今炮收到的錢 */
  pay: number;
  after: Job;
  /** 失手的原因 */
  why: string | null;
}
/** 判定一炮 */
export function judge(o: Order, gun: GunResult, hit: HitResult): Verdict {
  const j = o.job, wear = j.wear + gun.wear, off = gun.velocity / j.limit - 1;
  const why = j.type === 'speed' ? (gun.slugMass < j.mass ? '彈芯太輕，這次不算數。調長或調粗' : off > j.tol ? '太快，充少一點電' : off < -j.tol ? '太慢，充多一點電，或者減輕彈芯' : null)
    : !hit.cleared ? '射不穿'
    : j.type === 'guard' && hit.exitVelocity > j.limit ? '穿出後太快，花樽爛了。充少一點電'
    : j.type === 'burst' && wear * 100 > j.limit ? '軌道損耗超出上限。加冷卻、加長軌道，或減低電流' : null;
  const ok = !why, after = { ...j, hits: j.hits + Number(ok), shots: j.shots + 1, wear };
  const status = after.hits >= j.need ? 'done' : j.need - after.hits > j.tries - after.shots ? 'failed' : 'going';
  const part = Math.round(o.bounty * HIT_PAY);
  return { ok, status, why, after, pay: !ok ? 0 : status === 'done' ? o.bounty - part * j.hits : part };
}

/** 連射餘下各炮後的軌道總損耗 */
export function burstWear(b: Build, j: Job, { health = 1, heat = 0, charge = 1 }: FireOptions = {}) {
  let wear = j.wear;
  for (let i = j.shots; i < j.tries; i++) {
    const g = fireGun(b, { health, heat, charge });
    if (!g) return Infinity;
    wear += g.wear;
    health = Math.max(0, health - g.wear);
    heat = Math.min(3, coolDown(b, heat + g.heatRise, BURST_PAUSE));
  }
  return wear;
}

export interface Outlook { lo: number; hi: number; unit: 'm/s' | '%'; verdict: 'sure' | 'maybe' | 'short'; note?: string }
/** 開炮前：這張單的條件估計做不做到 */
export function outlook(o: Order, b: Build, e: Estimate, state: FireOptions): Outlook {
  const j = o.job;
  if (j.type === 'speed') {
    const lo = e.worst.gun.velocity, hi = e.best.gun.velocity, a = j.limit * (1 - j.tol), z = j.limit * (1 + j.tol), light = e.best.gun.slugMass < j.mass;
    return { lo, hi, unit: 'm/s', verdict: light || hi < a || lo > z ? 'short' : lo >= a && hi <= z ? 'sure' : 'maybe', ...(light && { note: '彈芯太輕' }) };
  }
  if (j.type === 'guard') return { ...forecast({ kind: 'gentle', limit: j.limit, bonus: 0, text: '' }, e), unit: 'm/s', ...(e.verdict === 'short' && { note: '要先射得穿' }) };
  const wear = burstWear(b, j, state) * 100;
  return { lo: wear, hi: wear, unit: '%', verdict: e.verdict === 'short' || wear > j.limit ? 'short' : e.verdict, ...(e.verdict === 'short' && { note: '要先射得穿' }) };
}
/** 條件的文字 */
export const terms = (j: Job) => (j.type === 'speed' ? `初速 ${j.limit} m/s ±${Math.round(j.tol * 100)}%，彈芯不輕過 ${Math.round(j.mass * 1000)} g`
  : j.type === 'guard' ? `射穿後低過 ${j.limit} m/s` : `連射 ${j.tries} 炮，軌道總損耗不過 ${j.limit}%`);
