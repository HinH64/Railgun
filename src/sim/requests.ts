// 留言：每個任務就是觀眾想看你射甚麼、射幾多個。
import { KINDS, stack, type Target } from './targets';
import type { Wish } from './wish';
import type { Job } from './orders';

export interface Ask { key: string; kind: string; n: number; bounty: number; from: string; text: string; wish?: Wish; /** 射穿過但額外要求未做到，再拍一條 */ redo?: true; /** 訂單才有：成功條件和進度 */ job?: Job }

const ask = (kind: string, n: number, bounty: number, from: string, text: string, wish?: Wish): Ask => ({ key: `${kind}x${n}`, kind, n, bounty, from, text, ...(wish && { wish }) });

/** 由易到難。第一條片是自己拍的，之後全部是留言 */
export const ASKS: Ask[] = [
  ask('paper', 1, 80, '你', '第一條片：用電磁炮射紙皮'),
  ask('can', 1, 120, '阿明', '好正！下次可唔可以射汽水罐？'),
  ask('can', 3, 240, '汽水仔', '一個唔夠喉，一次過射 3 個得唔得？'),
  ask('wood', 1, 380, '木工佬', '我有塊木板唔要，幫我射穿佢', { kind: 'gentle', limit: 25, bonus: 170, text: '後面係我工具箱，穿咗好停喇' }),
  ask('melon', 1, 520, '食瓜群眾', '射西瓜！一定要射西瓜！', { kind: 'burst', limit: 60, bonus: 240, text: '要爆到一地都係先好睇' }),
  ask('can', 10, 680, '強迫症患者', '排 10 個汽水罐，一炮過，拜託', { kind: 'thrifty', limit: 2500, bonus: 300, text: '慳啲電，環保啲' }),
  ask('wood', 3, 850, '空手道教練', '我徒弟一掌劈開 3 塊木板，你呢？'),
  ask('melon', 3, 1100, '果欄強', '我送 3 個西瓜俾你，影靚啲', { kind: 'burst', limit: 300, bonus: 500, text: '越爆越好，我唔使留' }),
  ask('fridge', 1, 1700, '搬屋中', '個雪櫃壞咗冇人收，射爆佢啦', { kind: 'clean', limit: 0.3, bonus: 750, text: '條軌唔好整花，下次仲要借' }),
  ask('fridge', 3, 2600, '電器舖老闆', '回收場有 3 部雪櫃，排埋一齊射', { kind: 'gentle', limit: 60, bonus: 1200, text: '後面停咗我架客貨車㗎' }),
  ask('steel', 1, 4200, '燒焊師傅', '玩嘢啫。夠膽射我塊鋼板？', { kind: 'thrifty', limit: 45000, bonus: 1900, text: '最怕啲人淨係識加電' }),
  ask('safe', 1, 6000, '唔記得密碼', '夾萬開唔到，求下你', { kind: 'gentle', limit: 150, bonus: 2700, text: '入面有嘢，唔好射爛晒' }),
  ask('steel', 3, 8500, '燒焊師傅', '上次嗰塊太薄，今次 3 塊'),
  ask('safe', 2, 11000, '唔記得密碼', '原來我仲有兩個…一齊射開佢', { kind: 'burst', limit: 20000, bonus: 5000, text: '今次入面冇嘢，爆佢！' }),
  ask('ceramic', 1, 14000, '軍事迷阿豪', '陶瓷甲專剋穿甲彈，試下？'),
  ask('rha', 3, 18000, '坦克車長', '3 塊裝甲板，隔開擺，睇你點死', { kind: 'gentle', limit: 400, bonus: 8000, text: '後面仲有塊新板，唔好射埋佢' }),
  ask('safe', 4, 23000, '拆樓判頭', '工地執到 4 個夾萬，入面有冇嘢？', { kind: 'burst', limit: 45000, bonus: 10000, text: '爆碎啲，我好執走' }),
  ask('rha', 4, 28000, '坦克車長', '加多塊，4 塊', { kind: 'thrifty', limit: 180000, bonus: 12000, text: '坦克上面冇咁多電㗎' }),
  ask('ceramic', 2, 34000, '軍事迷阿豪', '雙層陶瓷。今次真係唔得㗎喇'),
  ask('rha', 6, 40000, '坦克車長', '6 塊。穿到我食咗頂帽', { kind: 'thrifty', limit: 550000, bonus: 18000, text: '用一半電都穿到先算勁' }),
  ask('armour', 1, 50000, '退役艦長', '拆船廠有塊戰艦裝甲，有冇興趣', { kind: 'burst', limit: 500000, bonus: 22000, text: '等佢地震咁先好睇' }),
  ask('armour', 2, 80000, '退役艦長', '好嘢！兩塊疊埋呢？'),
  ask('armour', 3, 125000, '退役艦長', '全艦最厚嗰段，3 塊'),
];
export const VISITOR = ask('visitor', 1, 1000000, '深夜觀星人', '後山有隻嘢浮咗喺度三日…你可唔可以射佢？');

/** 列完之後繼續加碼 */
export const askAt = (i: number): Ask => {
  if (i < ASKS.length) return ASKS[i];
  const n = i - ASKS.length + 4;
  return ask('armour', n, Math.round((125000 * 1.35 ** (n - 3)) / 1000) * 1000, '全網', `${n} 塊戰艦裝甲。全網等緊你`);
};
export const isKey = (k: unknown): k is string => typeof k === 'string' && (k === 'encore' || k.startsWith('job-') || k === VISITOR.key || ASKS.some((a) => a.key === k) || /^armourx\d+$/.test(k));

const NEXT = 3;
const VISITOR_FROM = 12;
export const isDone = (best: Record<string, number>, a: Ask) => (best[a.key] ?? 0) >= 1;

/** 未完成的留言，最多同時三則 */
export function upcoming(best: Record<string, number>): Ask[] {
  // 頻道剛開只有第一條片，出了片才有人留言
  const out: Ask[] = [], limit = Math.min(NEXT, 1 + ASKS.filter((a) => isDone(best, a)).length);
  for (let i = 0; out.length < limit; i++) if (!isDone(best, askAt(i))) out.push(askAt(i));
  return out;
}
/** 射穿了但額外要求未做到的，最近兩則可以補拍 */
export const redos = (best: Record<string, number>, granted: Record<string, number>): Ask[] =>
  ASKS.filter((a) => a.wish && isDone(best, a) && !granted[a.key]).slice(-2).map((a) => ({ ...a, bounty: Math.round(a.bounty * 0.1), redo: true as const }));
export const showVisitor = (best: Record<string, number>) => ASKS.slice(VISITOR_FROM - 1).some((a) => isDone(best, a));

const FANS = ['夜貓', '樓下保安', '小學同學', '阿媽', '慢鏡控', '隔籬舖頭', '新粉絲', '物理老師'];
const LINES = [(x: string) => `重溫咗十次，再射 ${x} 得唔得？`, (x: string) => `想睇慢鏡，${x}，唔該`, (x: string) => `上集太短，加場 ${x}`, (x: string) => `我個仔想再睇你射 ${x}`];
const ENCORE = 0.45;
/** 加場：由最近做得到的種類再抽一單，永遠有錢搵 */
export function drawEncore(best: Record<string, number>, rnd: () => number): Ask | null {
  const done: Ask[] = [];
  for (let i = 0; i < ASKS.length || isDone(best, askAt(i)); i++) if (isDone(best, askAt(i))) done.push(askAt(i));
  if (!done.length) return null;
  const pool = done.slice(-3), a = pool[Math.floor(rnd() * pool.length)], n = Math.max(1, Math.ceil(a.n * (0.5 + rnd() * 0.5))), k = KINDS[a.kind];
  return {
    key: 'encore', kind: a.kind, n, bounty: Math.max(20, Math.round((a.bounty * ENCORE * n) / a.n)),
    from: FANS[Math.floor(rnd() * FANS.length)], text: LINES[Math.floor(rnd() * LINES.length)](`${n} ${k.unit}${k.name}`),
  };
}
export const targetFor = (a: Ask): Target => stack(a.kind, a.n, a.bounty);
