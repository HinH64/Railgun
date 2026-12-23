// 塗裝：免費，只影響外觀。null 代表用該炮架的原廠色。
export type Pattern = 'plain' | 'two' | 'race' | 'hazard' | 'camo';
export interface Livery { main: string | null; second: string | null; pattern: Pattern | null; number: number }

export const COLORS: { id: string; name: string; hex: string }[] = [
  { id: 'red', name: '朱紅', hex: '#d8412a' }, { id: 'orange', name: '安全橙', hex: '#ec8a2c' }, { id: 'yellow', name: '工程黃', hex: '#e8b03a' }, { id: 'green', name: '軍綠', hex: '#6d7846' },
  { id: 'teal', name: '深青', hex: '#2c7a7c' }, { id: 'blue', name: '海軍藍', hex: '#2f4f7d' }, { id: 'white', name: '米白', hex: '#f1e6cf' }, { id: 'black', name: '啞黑', hex: '#262d31' },
];
export const PATTERNS: { id: Pattern; name: string }[] = [
  { id: 'plain', name: '純色' }, { id: 'two', name: '雙色' }, { id: 'race', name: '賽車條' }, { id: 'hazard', name: '警示斜紋' }, { id: 'camo', name: '迷彩' },
];
export const hexOf = (id: string | null) => COLORS.find((c) => c.id === id)?.hex ?? null;
export const stock = (): Livery => ({ main: null, second: null, pattern: null, number: 1 });

/** 存檔內容不可信，逐項檢查 */
export function readLivery(x: unknown): Livery {
  const l = (x && typeof x === 'object' ? x : {}) as Partial<Livery>, n = Math.round(Number(l.number));
  return {
    main: hexOf(l.main ?? null) ? l.main! : null, second: hexOf(l.second ?? null) ? l.second! : null,
    pattern: PATTERNS.some((p) => p.id === l.pattern) ? l.pattern! : null, number: n >= 0 && n <= 99 ? n : 1,
  };
}
