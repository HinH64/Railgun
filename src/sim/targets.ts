export interface Material { name: string; density: number; strength: number; hardness: number; color: string; /** 軟物不磨彈尖，也不會噴火花 */ soft?: boolean; /** 有阻力系數的軟物：彈芯不會磨蝕，靠重量和初速衝進去 */ drag?: number }

// strength：抗穿透強度 (Pa)；hardness：維氏硬度，彈芯比它軟就會變形
export const MATERIALS = {
  paper: { name: '紙皮', density: 120, strength: 0.00035e9, hardness: 1, color: '#c8985c', soft: true },
  aluminium: { name: '鋁', density: 2700, strength: 0.065e9, hardness: 60, color: '#c9ced0', soft: true },
  flesh: { name: '瓜肉', density: 950, strength: 0.0006e9, hardness: 1, color: '#d8402f', soft: true, drag: 0.45 },
  wood: { name: '木', density: 650, strength: 0.035e9, hardness: 5, color: '#b98148', soft: true },
  foam: { name: '隔熱棉', density: 40, strength: 0.0005e9, hardness: 1, color: '#efe3c0', soft: true },
  concrete: { name: '混凝土', density: 2400, strength: 0.4e9, hardness: 100, color: '#a9a298' },
  steel: { name: '普通鋼', density: 7850, strength: 2.4e9, hardness: 150, color: '#7f8f96' },
  ceramic: { name: '陶瓷', density: 3900, strength: 5e9, hardness: 1500, color: '#e9e2d3' },
  rha: { name: '裝甲鋼', density: 7850, strength: 5e9, hardness: 330, color: '#5b6358' },
} satisfies Record<string, Material>;
export const isSoft = (m: keyof typeof MATERIALS) => !!(MATERIALS[m] as Material).soft;

export interface Layer { material: keyof typeof MATERIALS; mm: number }

/** 一件目標 */
export interface Kind {
  id: string; name: string; unit: string; tip: string;
  /** 獎金曲線：1 = 按進度平均，越大越偏重打深 */
  curve: number;
  /** 靶距 m：越遠，風阻和準繩越重要 */
  distance: number;
  layers: Layer[];
  /** 力場：衝擊強度 (J/m²) 低於此值會完全彈開 */
  shield?: number;
  /** 後面放着不可以打爛的東西 */
  behind?: true;
}
/** 一列目標：同一件東西排 n 個，一炮過 */
export interface Target extends Kind { n: number; bounty: number; per: number }

const list: Kind[] = [
  { id: 'paper', name: '紙皮', unit: '塊', tip: '甚麼都射得穿。', curve: 1, distance: 4, layers: [{ material: 'paper', mm: 5 }] },
  { id: 'can', name: '汽水罐', unit: '個', tip: '起步炮加一組電容就夠力。', curve: 1, distance: 4, layers: [{ material: 'aluminium', mm: 0.1 }, { material: 'aluminium', mm: 0.1 }] },
  { id: 'melon', name: '西瓜', unit: '個', tip: '軟但很厚。彈芯要幼，長短適中：太短無力，太長飛不快。', curve: 1, distance: 8, layers: [{ material: 'flesh', mm: 250 }] },
  { id: 'wood', name: '木板', unit: '塊', tip: '彈芯越幼，力越集中。太長太重反而飛不快。', curve: 1.2, distance: 10, layers: [{ material: 'wood', mm: 10 }] },
  { id: 'fridge', name: '雪櫃', unit: '部', tip: '兩層薄鋼夾隔熱棉。', curve: 1.3, distance: 25, layers: [{ material: 'steel', mm: 1 }, { material: 'foam', mm: 40 }, { material: 'steel', mm: 1 }] },
  { id: 'steel', name: '鋼板', unit: '塊', tip: '開始要講初速。', curve: 1.6, distance: 50, layers: [{ material: 'steel', mm: 20 }] },
  { id: 'safe', name: '夾萬', unit: '個', tip: '鋼殼灌滿混凝土。', curve: 1.6, distance: 80, layers: [{ material: 'steel', mm: 10 }, { material: 'concrete', mm: 60 }, { material: 'steel', mm: 10 }] },
  { id: 'ceramic', name: '陶瓷甲', unit: '塊', tip: '軟彈芯會壓扁，要用硬材料。', curve: 1.7, distance: 200, layers: [{ material: 'ceramic', mm: 50 }, { material: 'steel', mm: 40 }] },
  { id: 'rha', name: '裝甲板', unit: '塊', tip: '每過一塊都會磨走彈尖，粗短彈芯最蝕底。', curve: 1.7, distance: 800, layers: [{ material: 'rha', mm: 25 }] },
  { id: 'armour', name: '戰艦裝甲', unit: '塊', tip: '要長、要重、要快。', curve: 1.8, distance: 1500, layers: [{ material: 'rha', mm: 180 }] },
  { id: 'visitor', name: '來訪者', unit: '隻', tip: '有相位障壁，不夠強會完全彈開。要又幼又快。', curve: 1.8, distance: 3000, shield: 400e9, layers: [{ material: 'rha', mm: 2000 }] },
  // 訂單專用的測試靶
  { id: 'gate', name: '測速靶', unit: '座', tip: '不看穿深，只看初速準不準。留意充電時的「估計初速」。', curve: 1, distance: 4, layers: [{ material: 'paper', mm: 1 }] },
  { id: 'butt', name: '鋼靶', unit: '塊', tip: '連續幾炮都要射穿，中途不可以改炮或維修。', curve: 1.4, distance: 30, layers: [{ material: 'steel', mm: 6 }] },
  { id: 'guard', name: '人質靶', unit: '塊', tip: '後面有個古董花樽。要射穿鋼板，但穿出後要夠慢。', curve: 1.4, distance: 15, layers: [{ material: 'steel', mm: 3 }], behind: true },
];
export const KINDS: Record<string, Kind> = Object.fromEntries(list.map((k) => [k.id, k]));

export const stack = (id: string, n = 1, bounty = 0): Target => {
  const k = KINDS[id];
  return { ...k, n, bounty, per: k.layers.length, layers: Array.from({ length: n }, () => k.layers).flat() };
};
export const totalMm = (t: Target) => t.layers.reduce((s, l) => s + l.mm, 0);
/** 「3 個汽水罐」 */
export const label = (t: Pick<Target, 'n' | 'unit' | 'name'>) => `${t.n} ${t.unit}${t.name}`;
/** 打穿了幾多件 */
export const piecesThrough = (t: Target, depth: number) => Math.min(t.n, Math.floor((depth / totalMm(t)) * t.n + 1e-9));
