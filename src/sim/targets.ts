export interface Material { name: string; density: number; strength: number; hardness: number; color: string }

// strength：抗穿透強度 (Pa)；hardness：維氏硬度，彈芯比它軟就會變形
export const MATERIALS = {
  aluminium: { name: '鋁', density: 2700, strength: 0.3e9, hardness: 60, color: '#c9ced0' },
  wood: { name: '木', density: 650, strength: 0.035e9, hardness: 5, color: '#b98148' },
  steel: { name: '普通鋼', density: 7850, strength: 2.4e9, hardness: 150, color: '#7f8f96' },
  ceramic: { name: '陶瓷', density: 3900, strength: 5e9, hardness: 1500, color: '#e9e2d3' },
  rha: { name: '裝甲鋼', density: 7850, strength: 5e9, hardness: 330, color: '#5b6358' },
} satisfies Record<string, Material>;

export interface Layer { material: keyof typeof MATERIALS; mm: number }

export interface Target {
  id: string; name: string; note: string; tip: string;
  bounty: number;
  /** 獎金曲線：1 = 按進度平均，越大越偏重打深 */
  curve: number;
  /** 靶距 m：越遠，風阻和準繩越重要 */
  distance: number;
  layers: Layer[];
  /** 力場：衝擊強度 (J/m²) 低於此值會完全彈開 */
  shield?: number;
}
const plates = (n: number, material: Layer['material'], mm: number): Layer[] => Array.from({ length: n }, () => ({ material, mm }));

export const TARGETS: Target[] = [
  { id: 'can', name: '汽水罐', note: '兩層薄鋁皮', tip: '硬幣都打得穿。', bounty: 120, curve: 1, distance: 4, layers: plates(2, 'aluminium', 0.1) },
  { id: 'wood', name: '木板', note: '三塊實木', tip: '不用快，長身的彈芯最有效。', bounty: 900, curve: 1.2, distance: 10, layers: plates(3, 'wood', 10) },
  { id: 'steel', name: '鋼板', note: '兩層普通鋼', tip: '開始要講初速。', bounty: 5000, curve: 1.6, distance: 50, layers: [{ material: 'steel', mm: 15 }, { material: 'steel', mm: 25 }] },
  { id: 'ceramic', name: '陶瓷甲', note: '陶瓷面加鋼底', tip: '軟彈芯會壓扁，要用硬材料。', bounty: 14000, curve: 1.7, distance: 200, layers: [{ material: 'ceramic', mm: 50 }, { material: 'steel', mm: 40 }] },
  { id: 'spaced', name: '間隔裝甲', note: '六層薄甲', tip: '每過一層都會磨走彈尖，粗短彈芯最蝕底。', bounty: 30000, curve: 1.7, distance: 800, layers: plates(6, 'rha', 25) },
  { id: 'armour', name: '厚裝甲', note: '戰艦級裝甲鋼', tip: '要長、要重、要快。', bounty: 120000, curve: 1.8, distance: 1500, layers: [{ material: 'rha', mm: 120 }, { material: 'rha', mm: 180 }, { material: 'rha', mm: 240 }] },
  { id: 'visitor', name: '來訪者', note: '有相位障壁，不夠強會完全彈開', tip: '看單位面積的衝擊，要又幼又快。', bounty: 1000000, curve: 1.8, distance: 3000, shield: 400e9, layers: [{ material: 'rha', mm: 2000 }] },
];

export const totalMm = (t: Target) => t.layers.reduce((s, l) => s + l.mm, 0);
