// 留言：每個任務就是觀眾想看你射甚麼、射幾多個。
import { KINDS, stack, type Target } from './targets';

export interface Ask { key: string; kind: string; n: number; bounty: number; from: string; text: string }

const ask = (kind: string, n: number, bounty: number, from: string, text: string): Ask => ({ key: `${kind}x${n}`, kind, n, bounty, from, text });

/** 由易到難。第一條片是自己拍的，之後全部是留言 */
export const ASKS: Ask[] = [
  ask('paper', 1, 80, '你', '第一條片：用電磁炮射紙皮'),
  ask('can', 1, 120, '阿明', '好正！下次可唔可以射汽水罐？'),
  ask('can', 3, 240, '汽水仔', '一個唔夠喉，一次過射 3 個得唔得？'),
  ask('wood', 1, 380, '木工佬', '我有塊木板唔要，幫我射穿佢'),
  ask('melon', 1, 520, '食瓜群眾', '射西瓜！一定要射西瓜！'),
  ask('can', 10, 680, '強迫症患者', '排 10 個汽水罐，一炮過，拜託'),
  ask('wood', 3, 850, '空手道教練', '我徒弟一掌劈開 3 塊木板，你呢？'),
  ask('melon', 3, 1100, '果欄強', '我送 3 個西瓜俾你，影靚啲'),
  ask('fridge', 1, 1700, '搬屋中', '個雪櫃壞咗冇人收，射爆佢啦'),
  ask('fridge', 3, 2600, '電器舖老闆', '回收場有 3 部雪櫃，排埋一齊射'),
  ask('steel', 1, 4200, '燒焊師傅', '玩嘢啫。夠膽射我塊鋼板？'),
  ask('safe', 1, 6000, '唔記得密碼', '夾萬開唔到，求下你'),
  ask('steel', 3, 8500, '燒焊師傅', '上次嗰塊太薄，今次 3 塊'),
  ask('safe', 2, 11000, '唔記得密碼', '原來我仲有兩個…一齊射開佢'),
  ask('ceramic', 1, 14000, '軍事迷阿豪', '陶瓷甲專剋穿甲彈，試下？'),
  ask('rha', 3, 18000, '坦克車長', '3 塊裝甲板，隔開擺，睇你點死'),
  ask('safe', 4, 23000, '拆樓判頭', '工地執到 4 個夾萬，入面有冇嘢？'),
  ask('rha', 4, 28000, '坦克車長', '加多塊，4 塊'),
  ask('ceramic', 2, 34000, '軍事迷阿豪', '雙層陶瓷。今次真係唔得㗎喇'),
  ask('rha', 6, 40000, '坦克車長', '6 塊。穿到我食咗頂帽'),
  ask('armour', 1, 50000, '退役艦長', '拆船廠有塊戰艦裝甲，有冇興趣'),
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
export const isKey = (k: string) => k === 'encore' || k === VISITOR.key || ASKS.some((a) => a.key === k) || /^armourx\d+$/.test(k);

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
