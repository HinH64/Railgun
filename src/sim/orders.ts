// 訂單：Lab 和政府的委託。跟留言不同，成功條件不只是射穿。做到一次就完成，不用重複。
// 三種各考一樣東西：speed 考充電準繩和電源穩定，burst 考散熱和耐用，guard 考控制力度。
import type { Build } from './parts';
import { coolDown, fireGun, hitTarget, type FireOptions, type GunResult, type HitResult } from './physics';
import type { Ask } from './requests';
import { ASKS, isDone, targetFor } from './requests';
import { forecast, type Estimate } from './estimate';

export type JobType = 'speed' | 'burst' | 'guard';
export interface Job {
  type: JobType;
  /** 失手了幾多次；到 TRIES 次就作廢 */
  shots: number;
  /** speed：目標初速 m/s；burst：軌道總損耗上限 %；guard：穿出後速度上限 m/s */
  limit: number;
  /** speed：容許誤差（比例）和彈芯最少重量 kg */
  tol: number; mass: number;
  /** 去到總第幾炮仍未開工就過期 */
  until: number;
}
export interface Order extends Ask { job: Job }

export const TYPES: JobType[] = ['speed', 'guard', 'burst'];
export const CLIENT: Record<JobType, string> = { speed: 'Lab', guard: '政府', burst: '政府' };
/** 連射時兩炮之間只有平時四分一的散熱時間 */
export const BURST_PAUSE = 0.25;
/** 按一次掣連射幾多炮 */
export const BURST = 5;
/** 每張單可以試幾多次 */
export const TRIES = 3;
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
/** 片酬是同期留言的幾多倍。連射要付五炮電費和軌道損耗，所以高些 */
const PAY: Record<JobType, number> = { speed: 0.8, guard: 0.8, burst: 1.2 };
const TALK: Record<JobType, [from: string, text: string][]> = {
  speed: [['彈道實驗室', '我哋要校準測速儀，初速一定要準'], ['材料測試中心', '做衝擊實驗，速度差少少都唔得'], ['風洞組', '唔使射爛嘢，射得準速度就得']],
  guard: [['特別行動組', '鋼板後面係人質（今次用花樽代替），唔好傷到佢'], ['文物保護處', '門要射開，後面個古董花樽唔可以爛']],
  burst: [['國防採購處', '一口氣連射 5 炮，支炮頂唔頂得順？'], ['邊境防衛隊', '我哋要耐用，唔係要靚。5 炮，炮炮要穿']],
};

export const doneCount = (best: Record<string, number>) => ASKS.filter((a) => isDone(best, a)).length;
/** 由炮數決定的固定亂數：重開頁面不能重抽 */
const roll = (seed: number, salt: number) => { const x = Math.sin(seed * 127.1 + salt * 311.7 + 7.3) * 43758.5453; return x - Math.floor(x); };

export function draw(type: JobType, done: number, seed: number): Order | null {
  const open = LEVELS[type].filter((l) => l.from <= done).slice(-2), salt = TYPES.indexOf(type) * 10;
  if (!open.length) return null;
  const l = open[Math.floor(roll(seed, salt + 1) * open.length)], [from, text] = TALK[type][Math.floor(roll(seed, salt + 2) * TALK[type].length)];
  const pay = ASKS[Math.min(ASKS.length - 1, l.from)].bounty * PAY[type], step = pay < 1000 ? 10 : 100;
  return {
    key: `job-${type}`, kind: l.kind, n: l.n, bounty: Math.round(pay / step) * step, from, text,
    job: { type, shots: 0, limit: l.limit, tol: l.tol ?? 0, mass: l.mass ?? 0, until: seed + LASTS },
  };
}
/** 補滿訂單板：每種一張。做緊的不會過期 */
export function restock(orders: Order[], done: number, shots: number): Order[] {
  return TYPES.map((t) => {
    const o = orders.find((x) => x.job.type === t);
    return o && (o.job.shots || o.job.until > shots) ? o : draw(t, done, shots);
  }).filter((o): o is Order => !!o);
}

/** 一次發射裡的一炮；只有連射會多過一炮 */
export interface Round { gun: GunResult; hit: HitResult }
export const wearOf = (rounds: Round[]) => rounds.reduce((w, r) => w + r.gun.wear, 0);
/** 連射要不要繼續：射不穿或損耗超標就停火 */
export const goOn = (j: Job, rounds: Round[]) => j.type === 'burst' && rounds.length < BURST && rounds.every((r) => r.hit.cleared) && wearOf(rounds) * 100 <= j.limit;

export interface Verdict {
  ok: boolean;
  status: 'going' | 'done' | 'failed';
  pay: number;
  after: Job;
  /** 失手的原因 */
  why: string | null;
}
/** 判定一次發射 */
export function judge(o: Order, rounds: Round[]): Verdict {
  const j = o.job, { gun, hit } = rounds[rounds.length - 1], off = gun.velocity / j.limit - 1;
  const why = j.type === 'speed' ? (gun.slugMass < j.mass ? '彈芯太輕，這次不算數。調長或調粗' : off > j.tol ? '太快，充少一點電' : off < -j.tol ? '太慢，充多一點電，或者減輕彈芯' : null)
    : !hit.cleared ? (rounds.length > 1 ? `第 ${rounds.length} 炮射不穿。軌道越射越蝕，要留多點餘力` : '射不穿')
    : j.type === 'guard' && hit.exitVelocity > j.limit ? '穿出後太快，花樽爛了。充少一點電'
    : j.type === 'burst' && wearOf(rounds) * 100 > j.limit ? `第 ${rounds.length} 炮後損耗超出上限，要停火。加冷卻、加長軌道，或減低電流` : null;
  const ok = !why, after = { ...j, shots: j.shots + 1 };
  return { ok, status: ok ? 'done' : after.shots >= TRIES ? 'failed' : 'going', why, after, pay: ok ? o.bounty : 0 };
}

/** 連射一組：軌道總損耗，和射最後一炮時的軌道狀態 */
export function burstWear(b: Build, { health = 1, heat = 0, charge = 1 }: FireOptions = {}) {
  let wear = 0, last = health;
  for (let i = 0; i < BURST; i++) {
    const g = fireGun(b, { health, heat, charge });
    if (!g) return { wear: Infinity, last };
    wear += g.wear;
    last = health;
    health = Math.max(0, health - g.wear);
    heat = Math.min(3, coolDown(b, heat + g.heatRise, BURST_PAUSE));
  }
  return { wear, last };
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
  // 軌道越射越蝕，所以最後一炮最弱，要連它都射得穿
  const { wear: w, last } = burstWear(b, state), wear = w * 100, end = fireGun(b, { ...state, health: last });
  const fade = end ? hitTarget(b, end, targetFor(o), 0).margin / e.best.hit.margin : 0, short = e.hi * fade < 1;
  return { lo: wear, hi: wear, unit: '%', verdict: short || wear > j.limit ? 'short' : e.lo * fade < 1 ? 'maybe' : 'sure', ...(short && { note: e.verdict === 'short' ? '要先射得穿' : '第 5 炮會射不穿' }) };
}
/** 條件的文字 */
export const terms = (j: Job) => (j.type === 'speed' ? `初速 ${j.limit} m/s ±${Math.round(j.tol * 100)}%，彈芯不輕過 ${Math.round(j.mass * 1000)} g`
  : j.type === 'guard' ? `射穿後低過 ${j.limit} m/s` : `一按連射 ${BURST} 炮，全部射穿，軌道總損耗不過 ${j.limit}%`);
