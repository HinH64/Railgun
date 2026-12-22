// 零件資料。要加新零件，只需在這裡加一行；3D 外觀由 tier 決定（見 render/gun.ts）。
// 單位：能量 J、功率 W、電壓 V、電感 H、電阻 Ω、電流 A、力 N、長度 m、密度 kg/m³

export type Slot = 'power' | 'cap' | 'shaper' | 'rail' | 'armature' | 'projectile' | 'frame' | 'cooling';

export interface Stats {
  power: { watts: number };
  cap: { energy: number; volts: number };
  shaper: { inductance: number; resistance: number };
  rail: { length: number; gradient: number; resistance: number; heatCap: number };
  armature: { maxCurrent: number; mass: number; resistance: number };
  projectile: { length: number; diameter: number; density: number };
  frame: { maxForce: number };
  cooling: { factor: number };
}

export interface Part<S extends Slot = Slot> {
  id: string;
  slot: S;
  tier: 0 | 1 | 2 | 3;
  name: string;
  price: number;
  note: string;
  stats: Stats[S];
}

export const SLOTS: { id: Slot; name: string; job: string; required: boolean }[] = [
  { id: 'power', name: '電源', job: '決定每炮最多充到幾多電', required: true },
  { id: 'cap', name: '電容', job: '儲電，一次過放出', required: true },
  { id: 'shaper', name: '整形器', job: '拉長電流，令長軌有用', required: false },
  { id: 'rail', name: '軌道', job: '加速彈丸，會磨損', required: true },
  { id: 'armature', name: '電樞', job: '導電推彈，電流過大會熔', required: false },
  { id: 'projectile', name: '彈芯', job: '越長穿得越深，但越重越慢', required: true },
  { id: 'frame', name: '炮架', job: '頂住後座力', required: false },
  { id: 'cooling', name: '冷卻', job: '減少軌道磨損', required: false },
];

const p = <S extends Slot>(
  slot: S, tier: 1 | 2 | 3, id: string, name: string, price: number, note: string, stats: Stats[S],
): Part<S> => ({ id, slot, tier, name, price, note, stats });

export const PARTS: Part[] = [
  p('power', 1, 'socket', '家用插座', 0, '學校 lab 牆上那個，永遠免費。現實切勿模仿。', { watts: 800 }),
  p('power', 2, 'diesel', '柴油發電機', 900, '車房必備，嘈到隔籬投訴。', { watts: 20e3 }),
  p('power', 3, 'grid', '工業變壓站', 24000, '開炮時全區燈光會暗一暗。', { watts: 600e3 }),

  p('cap', 1, 'salvage', '舊電器電容堆', 80, '從舊電器拆出來並聯，勉強夠用。', { energy: 6e3, volts: 900 }),
  p('cap', 2, 'rack', '脈衝電容架', 1200, '八罐油浸電容並聯。', { energy: 160e3, volts: 4500 }),
  p('cap', 3, 'bank', '兆焦電容庫', 32000, '國家實驗室級，容量追上真實原型炮。', { energy: 5e6, volts: 11000 }),

  p('shaper', 1, 'coil', '手繞電感', 60, '銅線繞水喉管，有效但發熱。', { inductance: 1.5e-6, resistance: 0.7e-3 }),
  p('shaper', 2, 'toroid', '環形電感組', 700, '電流更平，損耗更低。', { inductance: 2.6e-6, resistance: 0.35e-3 }),
  p('shaper', 3, 'pfn', '脈衝成形網路', 15000, '分段放電，全程都有推力。', { inductance: 4.2e-6, resistance: 0.1e-3 }),

  p('rail', 1, 'strip', '銅條軌', 60, '五金舖兩條銅條，木夾固定。', { length: 0.6, gradient: 0.4e-6, resistance: 0.5e-3, heatCap: 34e3 }),
  p('rail', 2, 'bolted', '螺栓鋼殼軌', 1100, '銅軌加鋼殼，兩米半長。', { length: 2.5, gradient: 0.45e-6, resistance: 0.2e-3, heatCap: 260e3 }),
  p('rail', 3, 'composite', '複合約束軌', 30000, '六米長，內藏冷卻槽。', { length: 6, gradient: 0.5e-6, resistance: 0.05e-3, heatCap: 6e6 }),

  p('armature', 1, 'block', '鋁塊電樞', 40, '一粒鋁塊，接觸比硬幣好。', { maxCurrent: 150e3, mass: 0.002, resistance: 0.3e-3 }),
  p('armature', 2, 'ushape', 'U 形鋁電樞', 600, '電流越大，兩臂貼得越緊。', { maxCurrent: 700e3, mass: 0.02, resistance: 0.15e-3 }),
  p('armature', 3, 'laminate', '疊層銅鋁電樞', 12000, '多層導電，兆安級都頂得住。', { maxCurrent: 2.6e6, mass: 0.08, resistance: 0.03e-3 }),

  p('projectile', 1, 'coin', '硬幣', 0, '一蚊。永遠免費。', { length: 0.002, diameter: 0.0255, density: 8900 }),
  p('projectile', 2, 'slug', '淬硬鋼芯', 260, '車床車出來的尖頭鋼棒。', { length: 0.04, diameter: 0.01, density: 7850 }),
  p('projectile', 3, 'rod', '鎢合金長桿', 18000, '又長又重，專打厚裝甲。', { length: 0.22, diameter: 0.01, density: 17600 }),

  p('frame', 1, 'trestle', '木架', 50, '二乘四木方釘成。', { maxForce: 6e3 }),
  p('frame', 2, 'welded', '焊接鋼架', 800, '工字鐵加斜撐。', { maxForce: 140e3 }),
  p('frame', 3, 'plinth', '混凝土炮座', 20000, '錨入地基，紋風不動。', { maxForce: 1.8e6 }),

  p('cooling', 1, 'fan', '家用風扇', 45, '有好過冇。', { factor: 1.5 }),
  p('cooling', 2, 'water', '水冷循環', 650, '每炮之間沖走熱量。', { factor: 2.4 }),
  p('cooling', 3, 'cryo', '液氮冷卻', 14000, '白煙四起，軌道壽命大增。', { factor: 4 }),
];

export const PART = Object.fromEntries(PARTS.map((x) => [x.id, x])) as Record<string, Part>;

export type Build = Record<Slot, string | null>;

/** 沒裝零件時的代用數值 */
export const EMPTY: Pick<Stats, 'shaper' | 'armature' | 'frame' | 'cooling'> = {
  shaper: { inductance: 0.7e-6, resistance: 1.4e-3 },
  armature: { maxCurrent: 90e3, mass: 0, resistance: 0.6e-3 },
  frame: { maxForce: 2e3 },
  cooling: { factor: 1 },
};

export function statsOf<S extends Slot>(build: Build, slot: S): Stats[S] | null {
  const id = build[slot];
  if (id) return PART[id].stats as Stats[S];
  return ((EMPTY as Partial<Stats>)[slot] as Stats[S] | undefined) ?? null;
}
