export interface Material { name: string; density: number; strength: number; color: string }

// strength：抗穿透強度 (Pa)
export const MATERIALS = {
  aluminium: { name: '鋁', density: 2700, strength: 0.3e9, color: '#c9ced0' },
  wood: { name: '木', density: 650, strength: 0.035e9, color: '#b98148' },
  steel: { name: '普通鋼', density: 7850, strength: 2.4e9, color: '#7f8f96' },
  rha: { name: '裝甲鋼', density: 7850, strength: 5e9, color: '#5b6358' },
} satisfies Record<string, Material>;

export interface Layer { material: keyof typeof MATERIALS; mm: number }

export interface Target {
  id: string;
  name: string;
  note: string;
  bounty: number;
  layers: Layer[];
  /** 力場：衝擊強度 (J/m²) 低於此值會完全彈開 */
  shield?: number;
}

export const TARGETS: Target[] = [
  { id: 'can', name: '汽水罐', note: '兩層薄鋁皮', bounty: 120,
    layers: [{ material: 'aluminium', mm: 0.1 }, { material: 'aluminium', mm: 0.1 }] },
  { id: 'wood', name: '木板', note: '三塊實木', bounty: 900,
    layers: [{ material: 'wood', mm: 6 }, { material: 'wood', mm: 6 }, { material: 'wood', mm: 6 }] },
  { id: 'steel', name: '鋼板', note: '兩層普通鋼', bounty: 6500,
    layers: [{ material: 'steel', mm: 12 }, { material: 'steel', mm: 18 }] },
  { id: 'armour', name: '裝甲鋼', note: '戰車級厚裝甲', bounty: 90000,
    layers: [{ material: 'rha', mm: 60 }, { material: 'rha', mm: 90 }, { material: 'rha', mm: 110 }] },
  { id: 'visitor', name: '來訪者', note: '有相位障壁，不夠強會完全彈開', bounty: 1000000,
    shield: 120e9, layers: [{ material: 'rha', mm: 2000 }] },
];

export const totalMm = (t: Target) => t.layers.reduce((s, l) => s + l.mm, 0);
