// 零件資料。加新零件只需在 PARTS 加一行；同級各款必須各有長短（tests 會檢查沒有一款全面勝出）。
// 單位：J、W、V、H、Ω、A、N、m、kg、kg/m³、m/s

export type Slot = 'power' | 'cap' | 'shaper' | 'rail' | 'armature' | 'projectile' | 'frame' | 'cooling';
export type Tier = 0 | 1 | 2 | 3;

export interface Stats {
  /** 可加數量，每件獨立計算 */
  power: { watts: number; window: number; stability: number; fee: number; weight: number };
  cap: { energy: number; esr: number; esl: number; leak: number; overcharge: number; fault: number; weight: number };
  shaper: { inductance: number; resistance: number; saturation: number; recovery: number; weight: number };
  /** 每節 */
  rail: { length: number; gradient: number; resistance: number; joint: number; heatCap: number; wearResist: number; stiffness: number; weight: number };
  armature: { maxCurrent: number; mass: number; resistance: number; friction: number; maxSpeed: number };
  /** 長度與直徑由玩家調校，見 Slug；這裡是材料特性與可調範圍 */
  projectile: { density: number; hardness: number; toughness: number; drag: number; lengths: [number, number]; diameters: [number, number] };
  frame: { maxForce: number; load: number; damping: number; accuracy: number; bays: number; style: number; vent: number };
  cooling: { factor: number; rate: number; coverage: number; drain: number; weight: number };
}

export interface Part<S extends Slot = Slot> { id: string; slot: S; tier: Tier; variant: number; name: string; price: number; note: string; stats: Stats[S] }
export interface Slug { length: number; diameter: number }

export const SLOTS: { id: Slot; name: string; job: string; required: boolean; unit: string | null }[] = [
  { id: 'power', name: '電源', job: '決定每炮最多充到幾多電，可混用。', required: true, unit: '部' },
  { id: 'cap', name: '電容', job: '可混用：高壓組先放電，低壓組接力。', required: true, unit: '組' },
  { id: 'shaper', name: '整形器', job: '壓低電流峰值，回收剩餘能量。', required: false, unit: null },
  { id: 'rail', name: '軌道', job: '逐節駁長，每個接口都有電阻。', required: true, unit: '節' },
  { id: 'armature', name: '電樞', job: '導電推彈，太快或電流太大會起弧。', required: false, unit: null },
  { id: 'projectile', name: '彈芯', job: '揀材料，再調長度和直徑。', required: true, unit: null },
  { id: 'frame', name: '炮架', job: '連底盤和炮塔：決定外形、掛位和頂到幾大後座力。', required: false, unit: null },
  { id: 'cooling', name: '冷卻', job: '每部只覆蓋幾節軌道，可混用。', required: false, unit: '部' },
];
export const SLOT = Object.fromEntries(SLOTS.map((s) => [s.id, s])) as Record<Slot, (typeof SLOTS)[number]>;
export const countable = (s: Slot) => SLOT[s].unit !== null;
/** 可以混用不同款式的部件；軌道要整條同款，彈芯才過得到接口 */
export type MixSlot = 'power' | 'cap' | 'cooling';
export const mixable = (s: Slot): s is MixSlot => s === 'power' || s === 'cap' || s === 'cooling';

/** 電容工作電壓按級別固定：試算顯示它對初速影響約 1%，所以不做成玩家數值 */
export const TIER_VOLTS = [0, 900, 4500, 11000];

export const PARTS: Part[] = [];
const seen: Record<string, number> = {};
const add = <S extends Slot>(slot: S, tier: Tier, make: (n: number[]) => Stats[S], rows: [string, string, number, string, number[]][]) => {
  for (const [id, name, price, note, n] of rows) {
    const key = slot + tier;
    PARTS.push({ id, slot, tier, variant: (seen[key] = (seen[key] ?? -1) + 1), name, price, note, stats: make(n) } as Part);
  }
};

const power = ([watts, window, stability, fee, weight]: number[]): Stats['power'] => ({ watts, window, stability, fee, weight });
add('power', 1, power, [
  ['socket', '家用插座', 0, '學校 lab 牆上那個，永遠免費。現實切勿模仿。', [800, 10, 0.96, 0, 4]],
  ['battery', '舊車電池', 70, '電量足但輸出飄忽。', [1500, 8, 0.88, 1, 18]],
  ['bench', '實驗室穩壓電源', 120, '輸出不大，但每炮都一樣準。', [900, 13, 0.995, 1, 9]],
]);
add('power', 2, power, [
  ['diesel', '柴油發電機', 900, '車房必備，嘈到隔籬投訴。', [16e3, 10, 0.92, 15, 180]],
  ['gas', '燃氣發電機', 1300, '供電時間長，較穩定。', [13e3, 15, 0.96, 26, 140]],
  ['three', '三相工業插座', 1700, '功率大又輕，但電費貴。', [25e3, 8, 0.985, 48, 50]],
]);
add('power', 3, power, [
  ['grid', '工業變壓站', 24000, '開炮時全區燈光會暗一暗。', [600e3, 10, 0.97, 500, 2400]],
  ['flywheel', '飛輪儲能組', 30000, '瞬間供電極強，但又重又貴。', [1.7e6, 5, 0.99, 950, 3200]],
  ['turbine', '燃氣輪機', 21000, '較輕，輸出有少少飄。', [450e3, 12, 0.92, 350, 1500]],
]);

const cap = ([energy, esr, esl, leak, overcharge, fault, weight]: number[]): Stats['cap'] => ({ energy, esr, esl, leak, overcharge, fault, weight });
add('cap', 1, cap, [
  ['salvage', '舊電器電容', 45, '拆出來循環再用，平衡。', [3.2e3, 1.1e-3, 0.5e-6, 0.08, 1.15, 0.03, 3]],
  ['camera', '閃光燈電容', 70, '放電快，超充都頂得順，容量細。', [2.4e3, 0.5e-3, 0.2e-6, 0.04, 1.3, 0.01, 1.5]],
  ['desktop', '電腦火牛電容', 65, '容量最大，但漏電又容易爆。', [4.6e3, 1.7e-3, 0.8e-6, 0.14, 1.08, 0.05, 4]],
]);
add('cap', 2, cap, [
  ['rack', '脈衝電容架', 600, '油浸電容，可靠耐用。', [45e3, 0.5e-3, 0.5e-6, 0.04, 1.2, 0.012, 60]],
  ['film', '薄膜電容組', 950, '內阻極低，可大幅超充。', [34e3, 0.18e-3, 0.2e-6, 0.02, 1.35, 0.004, 38]],
  ['surplus', '軍用剩餘油罐', 420, '平、大容量，但漏電兼間中爆。', [52e3, 0.9e-3, 0.8e-6, 0.12, 1.08, 0.05, 95]],
]);
add('cap', 3, cap, [
  ['bank', '兆焦電容庫', 8000, '國家實驗室級標準配置。', [1.1e6, 0.15e-3, 0.9e-6, 0.03, 1.2, 0.01, 700]],
  ['ceramic', '高密度陶瓷庫', 13000, '輕巧、放電極快。', [1.0e6, 0.05e-3, 0.35e-6, 0.015, 1.4, 0.003, 420]],
  ['super', '超級電容塔', 9500, '容量驚人，但放電慢。', [1.9e6, 0.32e-3, 1.7e-6, 0.07, 1.1, 0.02, 900]],
]);

const shaper = ([inductance, resistance, saturation, recovery, weight]: number[]): Stats['shaper'] => ({ inductance, resistance, saturation, recovery, weight });
add('shaper', 1, shaper, [
  ['coil', '手繞電感', 60, '銅線繞水喉管，夠用。', [1.5e-6, 0.4e-3, 100e3, 0.1, 3]],
  ['ironcore', '鐵芯線圈', 45, '電感高，但電流一大就飽和。', [2.6e-6, 0.35e-3, 55e3, 0.15, 6]],
  ['stub', '粗線短圈', 90, '電阻低、不怕大電流，削峰較弱。', [0.7e-6, 0.15e-3, 180e3, 0.05, 4]],
]);
add('shaper', 2, shaper, [
  ['toroid', '環形電感組', 700, '各方面平均。', [2.6e-6, 0.2e-3, 550e3, 0.3, 45]],
  ['aircore', '空芯大線圈', 850, '幾乎不會飽和。', [1.8e-6, 0.16e-3, 1.4e6, 0.15, 60]],
  ['regen', '回能模組', 1200, '回收出膛剩餘能量，保護炮口。', [3.2e-6, 0.3e-3, 420e3, 0.7, 50]],
]);
add('shaper', 3, shaper, [
  ['pfn', '脈衝成形網路', 15000, '分段放電，全程都有推力。', [3.4e-6, 0.06e-3, 2.4e6, 0.4, 600]],
  ['smes', '超導儲能環', 26000, '近乎零損耗，但會飽和又重。', [5e-6, 0.01e-3, 1.6e6, 0.85, 900]],
  ['fast', '快放網路', 12000, '追求最高初速，不理峰值。', [1.4e-6, 0.08e-3, 4.5e6, 0.2, 420]],
]);

const rail = ([length, gradient, resistance, joint, heatCap, wearResist, stiffness, weight]: number[]): Stats['rail'] => ({ length, gradient, resistance, joint, heatCap, wearResist, stiffness, weight });
add('rail', 1, rail, [
  ['strip', '銅條軌', 30, '五金舖銅條，木夾固定。', [0.3, 0.4e-6, 0.5e-3, 0.05e-3, 17e3, 1, 2.5e3, 2]],
  ['angle', '鋁角條', 28, '又長又輕，但軟身易蝕。', [0.42, 0.36e-6, 0.8e-3, 0.04e-3, 11e3, 0.7, 1.6e3, 1]],
  ['slab', '實心銅塊軌', 55, '短而粗，推力大又耐用。', [0.24, 0.44e-6, 0.3e-3, 0.09e-3, 30e3, 1.4, 4.5e3, 5]],
]);
add('rail', 2, rail, [
  ['bolted', '標準鋼殼軌', 440, '銅軌加鋼殼，全能。', [1, 0.45e-6, 0.2e-3, 0.03e-3, 100e3, 1, 140e3, 45]],
  ['light', '輕量長軌', 520, '每節最長，適合低電流長炮管。', [1.4, 0.42e-6, 0.26e-3, 0.02e-3, 60e3, 0.7, 80e3, 30]],
  ['heavy', '重型耐熱軌', 780, '短管大電流的首選。', [0.8, 0.48e-6, 0.15e-3, 0.05e-3, 180e3, 1.5, 220e3, 90]],
]);
add('rail', 3, rail, [
  ['composite', '複合約束軌', 7500, '內藏冷卻槽，平均。', [1.5, 0.5e-6, 0.05e-3, 0.01e-3, 1.5e6, 1.1, 1.6e6, 400]],
  ['carbon', '碳纖長軌', 9000, '每節兩米多，重量減半。', [2.1, 0.46e-6, 0.07e-3, 0.006e-3, 0.9e6, 0.75, 0.9e6, 210]],
  ['tungcu', '鎢銅厚軌', 12500, '燒不爛、撐不開，重到離譜。', [1.2, 0.54e-6, 0.04e-3, 0.015e-3, 2.6e6, 1.7, 2.8e6, 820]],
]);

const armature = ([maxCurrent, mass, resistance, friction, maxSpeed]: number[]): Stats['armature'] => ({ maxCurrent, mass, resistance, friction, maxSpeed });
add('armature', 1, armature, [
  ['block', '鋁塊電樞', 40, '一粒鋁塊，簡單可靠。', [150e3, 0.002, 0.3e-3, 0.08, 500]],
  ['brush', '銅刷電樞', 55, '頂得大電流，但摩擦大、怕高速。', [200e3, 0.005, 0.15e-3, 0.15, 340]],
  ['foil', '鋁箔摺片', 35, '極輕，適合高速輕彈。', [100e3, 0.0006, 0.4e-3, 0.05, 750]],
]);
add('armature', 2, armature, [
  ['ushape', 'U 形鋁電樞', 600, '電流越大，兩臂貼得越緊。', [600e3, 0.02, 0.12e-3, 0.06, 1800]],
  ['fibre', '銅纖維刷', 750, '大電流專用，速度受限。', [900e3, 0.045, 0.06e-3, 0.11, 1300]],
  ['cshape', '輕量 C 形', 680, '輕、快，但電流不能太大。', [420e3, 0.009, 0.17e-3, 0.04, 2500]],
]);
add('armature', 3, armature, [
  ['laminate', '疊層銅鋁', 12000, '兆安級標準。', [2.4e6, 0.09, 0.03e-3, 0.05, 3400]],
  ['plasma', '電漿混合', 17000, '超高速都不脫離，電流上限較低。', [1.7e6, 0.03, 0.06e-3, 0.015, 7000]],
  ['moly', '重型鉬銅', 14000, '電流幾大都頂得住，但又重又慢。', [4.2e6, 0.22, 0.015e-3, 0.09, 2600]],
]);

const material = ([density, hardness, toughness, drag, l0, l1, d0, d1]: number[]): Stats['projectile'] => ({ density, hardness, toughness: toughness * 1e9, drag, lengths: [l0 / 1000, l1 / 1000], diameters: [d0 / 1000, d1 / 1000] });
add('projectile', 1, material, [
  ['coin', '硬幣', 0, '一蚊。永遠免費，尺寸不能改。', [8900, 120, 1, 1.1, 2, 2, 25.5, 25.5]],
  ['mild', '軟鋼棒', 120, '夠韌，但打硬嘢會壓扁。', [7850, 160, 1.6, 0.4, 10, 160, 6, 20]],
  ['aluslug', '鋁合金棒', 90, '好輕，容易射得快，穿力弱。', [2800, 150, 0.9, 0.35, 10, 160, 6, 24]],
]);
add('projectile', 2, material, [
  ['slug', '淬硬鋼芯', 420, '夠硬，但太幼長會斷。', [7850, 620, 1.3, 0.32, 20, 260, 6, 22]],
  ['nickel', '鎳鉻韌鋼', 650, '可以做得很幼長，硬度中等。', [7900, 380, 4, 0.3, 20, 320, 5, 22]],
  ['carbidetip', '碳化物尖頭', 900, '專打陶瓷，十分脆。', [9200, 1300, 0.8, 0.28, 20, 220, 6, 22]],
]);
add('projectile', 3, material, [
  ['rod', '鎢合金', 9000, '又重又穩定，全能。', [17600, 450, 12, 0.2, 40, 800, 6, 32]],
  ['carbide', '碳化鎢', 11000, '極硬，但不能太幼長。', [15000, 1600, 5, 0.22, 40, 600, 6, 32]],
  ['tantalum', '鉭鎢韌桿', 16000, '可以做到超長桿，硬度最低。', [16800, 330, 30, 0.18, 40, 1000, 5, 32]],
]);

const frame = ([maxForce, load, damping, accuracy, bays, style, vent]: number[]): Stats['frame'] => ({ maxForce, load, damping, accuracy, bays, style, vent });
add('frame', 1, frame, [
  ['trestle', '木架', 50, '大木輪炮車，一開炮木板就彈開。', [5e3, 90, 0.2, 0.9, 7, 0.03, 0.1]],
  ['bench2', '鐵檯架', 95, '膠輪野戰炮，斜鐵皮炮盾。準確，掛位最多，但焗熱。', [4e3, 140, 0.1, 0.93, 9, 0.06, -0.1]],
  ['sandbag', '沙包座', 70, '低身炮盾加沙包，通風。吸震一流，準繩一般。', [8e3, 260, 0.5, 0.84, 6, 0.05, 0.2]],
]);
add('frame', 2, frame, [
  ['welded', '焊接鋼架', 800, '試驗炮床，炮管外露，充電時夾臂逐個鎖緊。', [140e3, 1300, 0.2, 0.93, 11, 0.08, 0.3]],
  ['truck', '貨車底盤', 1100, '圓筒拖車炮，百葉側門，最涼。掛位多，但會搖。', [90e3, 2400, 0.35, 0.87, 15, 0.12, 0.5]],
  ['pile', '鋼樁座', 1300, '四腳外撐加角形炮塔。準而硬淨，掛位少。', [280e3, 1700, 0.3, 0.97, 9, 0.14, -0.1]],
]);
add('frame', 3, frame, [
  ['plinth', '混凝土炮座', 20000, '要塞炮塔，厚甲像翼一樣揭起，密封焗熱。', [1.8e6, 16000, 0.5, 0.97, 16, 0.18, -0.2]],
  ['dock', '船塢炮台', 27000, '斜面艦炮塔，充電時側甲向後滑開。', [1.3e6, 30000, 0.4, 0.93, 22, 0.25, 0]],
  ['hydraulic', '液壓減震座', 32000, '碳纖流線炮，護套像鱗片張開，最型。', [3.6e6, 14000, 0.8, 0.98, 14, 0.3, 0.2]],
]);

const cooling = ([factor, rate, coverage, drain, weight]: number[]): Stats['cooling'] => ({ factor, rate, coverage, drain, weight });
add('cooling', 1, cooling, [
  ['fan', '家用風扇', 45, '有好過冇。', [1.4, 1.2, 3, 40, 2]],
  ['towel', '濕毛巾', 12, '平到冇朋友，每條只包一節。', [1.7, 0.5, 1, 0, 1]],
  ['icebox', '冰桶水泵', 85, '最凍，但食電。', [2, 1.6, 2, 110, 14]],
]);
add('cooling', 2, cooling, [
  ['water', '水冷循環', 650, '標準工業水冷。', [2.2, 1.6, 3, 600, 60]],
  ['heatsink', '散熱片陣列', 420, '不用電，但散熱慢。', [1.7, 0.9, 4, 0, 50]],
  ['freon', '冷媒壓縮機', 1150, '極凍，但食電又只覆蓋兩節。', [3, 2.4, 2, 2200, 90]],
]);
add('cooling', 3, cooling, [
  ['cryo', '液氮冷卻', 14000, '白煙四起，軌道壽命大增。', [3.4, 2.6, 4, 14e3, 500]],
  ['helium', '液氦系統', 23000, '低溫極限，耗電驚人。', [4.8, 3.6, 3, 50e3, 800]],
  ['heatpipe', '熱管牆', 9000, '零耗電，覆蓋最廣。', [2.3, 1.7, 6, 0, 450]],
]);

export const PART = Object.fromEntries(PARTS.map((x) => [x.id, x])) as Record<string, Part>;

/** 每個部件裝了哪些款式、各幾多件。只有 MixSlot 會多於一款 */
export type Items = Record<Slot, Record<string, number>>;
export type Build = { items: Items; slug: Slug };

export const COIN: Slug = { length: 0.002, diameter: 0.0255 };

/** 沒裝零件時的代用數值；炮架用磚頭頂住 */
export const EMPTY: Pick<Stats, 'shaper' | 'armature' | 'frame'> = {
  shaper: { inductance: 0.3e-6, resistance: 0.7e-3, saturation: 1e12, recovery: 0, weight: 0 },
  armature: { maxCurrent: 90e3, mass: 0, resistance: 0.6e-3, friction: 0.12, maxSpeed: 260 },
  frame: { maxForce: 2e3, load: 45, damping: 0, accuracy: 0.86, bays: 5, style: 0, vent: 0 },
};

/** 某部件的所有款式，高級在前 */
export function unitsOf<S extends Slot>(b: Build, slot: S): { part: Part<S>; stats: Stats[S]; n: number }[] {
  return Object.entries(b.items[slot]).filter(([, n]) => n > 0)
    .map(([id, n]) => ({ part: PART[id] as Part<S>, stats: PART[id].stats as Stats[S], n }))
    .sort((x, y) => y.part.tier - x.part.tier || x.part.variant - y.part.variant);
}
/** 裝着的（最高級）款式 */
export const idOf = (b: Build, slot: Slot): string | null => unitsOf(b, slot)[0]?.part.id ?? null;
export const countOf = (b: Build, id: string) => b.items[PART[id].slot][id] ?? 0;
export const withCount = (b: Build, id: string, n: number): Build => {
  const { slot } = PART[id], { [id]: _, ...rest } = b.items[slot];
  return { ...b, items: { ...b.items, [slot]: n > 0 ? { ...rest, [id]: n } : rest } };
};
/** 整個部件換成單一款式；id 為 null 就清空 */
export const withOnly = (b: Build, slot: Slot, id: string | null, n = 1): Build => ({ ...b, items: { ...b.items, [slot]: id ? { [id]: n } : {} } });

/** 單一款式部件的數值；可混用的部件要用 unitsOf */
export function statsOf<S extends Exclude<Slot, MixSlot>>(b: Build, slot: S): Stats[S] | null {
  const id = idOf(b, slot);
  if (id) return PART[id].stats as Stats[S];
  return ((EMPTY as Partial<Stats>)[slot] as Stats[S] | undefined) ?? null;
}
export const qtyOf = (b: Build, s: Slot) => Object.values(b.items[s]).reduce((a, n) => a + n, 0);
export const tierOf = (b: Build, s: Slot): Tier => { const id = idOf(b, s); return id ? PART[id].tier : 0; };

export const baysTotal = (b: Build) => statsOf(b, 'frame')!.bays;
export const baysUsed = (b: Build) => SLOTS.reduce((n, s) => n + (s.unit ? qtyOf(b, s.id) : 0), 0);
export const weightOf = (b: Build) => SLOTS.reduce((w, { id }) => w + unitsOf(b, id).reduce((a, u) => a + ((u.stats as { weight?: number }).weight ?? 0) * u.n, 0), 0);
export const priceOf = (b: Build, s: Slot) => unitsOf(b, s).reduce((a, u) => a + u.part.price * u.n, 0);

/** 換材料後把尺寸夾回可調範圍 */
export function fitSlug(id: string, s: Slug): Slug {
  const m = PART[id].stats as Stats['projectile'];
  const c = (x: number, [a, b]: [number, number]) => Math.min(b, Math.max(a, x));
  return { length: c(s.length, m.lengths), diameter: c(s.diameter, m.diameters) };
}
