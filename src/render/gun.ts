// 每個部件 × 每一級的 3D 外觀。炮口朝 +X，炮尾在 x=0，炮管中心高度 AXIS。
import * as T from 'three';
import { PART, idOf, qtyOf, tierOf, unitsOf, type Build, type Slot, type Slug, type Stats } from '../sim/parts';
import { M, box, cable, cyl, group, torus } from './kit';
import { buildShell } from './shell';
import { buildBody, type Bay } from './body';

export const AXIS = 1.15;
const range = (n: number) => Array.from({ length: n }, (_, i) => i);

/** 由頭到尾平均分佈，間距約 gap */
const spread = (len: number, gap: number, min: number) => {
  const n = Math.max(min, Math.round((len - 0.4) / gap) + 1);
  return range(n).map((i) => 0.2 + (i * (len - 0.4)) / (n - 1));
};

const models: Record<Slot, ((len: number) => T.Group)[]> = {
  power: [
    () => group(
      box([0.16, 1.9, 1.5], M.cream, [-0.4, 0.95, 0]), box([0.18, 0.12, 1.5], M.woodDark, [-0.39, 0.06, 0]),
      box([0.06, 0.42, 0.42], M.steel, [-0.29, 1.1, 0]), box([0.22, 0.26, 0.26], M.rubber, [-0.17, 1.1, 0]),
      box([0.5, 0.34, 0.62], M.teal, [0.25, 0.17, 0]), box([0.03, 0.12, 0.3], M.lamp, [0.51, 0.2, 0]),
      cable([[-0.08, 1.1, 0], [0.12, 0.95, 0.05], [0.16, 0.6, 0], [0.25, 0.34, 0]]),
    ),
    () => group(
      box([1.3, 0.16, 0.95], M.dark, [0, 0.2, 0]), box([0.75, 0.75, 0.8], M.yellow, [-0.22, 0.66, 0]),
      cyl(0.32, 0.5, M.steel, [0.42, 0.62, 0], 'x'), torus(0.32, 0.04, M.dark, [0.66, 0.62, 0], 'x'),
      cyl(0.07, 0.6, M.dark, [-0.4, 1.3, -0.2]), cyl(0.1, 0.08, M.dark, [-0.4, 1.6, -0.2]),
      ...range(4).map((i) => box([0.5, 0.05, 0.02], M.dark, [-0.22, 0.45 + i * 0.13, 0.41])),
      box([0.16, 0.1, 0.02], M.lamp, [-0.45, 0.94, 0.42]),
      ...[-0.45, 0.45].flatMap((x) => [-0.42, 0.42].map((z) => cyl(0.17, 0.12, M.rubber, [x, 0.17, z], 'z'))),
    ),
    () => group(
      box([1.4, 0.2, 1.7], M.concrete, [0, 0.1, 0]), box([1, 1.15, 1.15], M.teal, [0, 0.78, 0]),
      ...range(6).map((i) => box([0.06, 0.9, 0.18], M.dark, [-0.4 + i * 0.16, 0.75, 0.66])),
      ...range(3).flatMap((i) => [
        cyl(0.07, 0.6, M.cream, [-0.32 + i * 0.32, 1.65, 0]),
        ...range(3).map((j) => cyl(0.13, 0.05, M.brick, [-0.32 + i * 0.32, 1.48 + j * 0.16, 0])),
        cyl(0.05, 0.12, M.copper, [-0.32 + i * 0.32, 2, 0]),
      ]),
      cyl(0.2, 0.9, M.steel, [0, 1.52, -0.42], 'x'), box([0.03, 0.2, 0.3], M.lamp, [0.52, 1.05, 0]),
    ),
  ],
  cap: [
    () => group(
      box([1, 0.1, 0.9], M.wood, [0, 0.42, 0]),
      ...[-0.42, 0.42].flatMap((x) => [-0.36, 0.36].map((z) => box([0.08, 0.38, 0.08], M.woodDark, [x, 0.19, z]))),
      ...range(6).flatMap((i) => {
        const x = -0.3 + (i % 3) * 0.3, z = i < 3 ? -0.2 : 0.2;
        return [cyl(0.12, 0.44, i % 2 ? M.teal : M.black, [x, 0.69, z]), cyl(0.09, 0.03, M.lamp, [x, 0.92, z])];
      }),
      cable([[-0.3, 0.95, 0.2], [0, 1.08, 0.2], [0.3, 0.95, 0.2]], M.red, 0.02),
    ),
    () => group(
      ...[-0.55, 0.55].flatMap((x) => [-0.42, 0.42].map((z) => box([0.08, 1.8, 0.08], M.dark, [x, 0.9, z]))),
      ...[0.12, 0.95, 1.78].map((y) => box([1.2, 0.06, 0.95], M.steel, [0, y, 0])),
      ...range(8).flatMap((i) => {
        const x = i % 2 ? 0.26 : -0.26, z = i % 4 < 2 ? -0.22 : 0.22, y = i < 4 ? 0.45 : 1.28;
        return [cyl(0.19, 0.56, M.cream, [x, y, z]), cyl(0.05, 0.08, M.copper, [x, y + 0.31, z])];
      }),
      box([0.9, 0.06, 0.06], M.lamp, [0, 0.86, 0.46]), box([0.9, 0.06, 0.06], M.lamp, [0, 1.69, 0.46]),
    ),
    () => group(
      box([1.5, 0.14, 2], M.concrete, [0, 0.07, 0]),
      ...range(3).flatMap((i) => {
        const z = -0.62 + i * 0.62;
        return [
          box([1.3, 2, 0.54], M.teal, [0, 1.14, z]), box([1.32, 0.1, 0.56], M.dark, [0, 2.1, z]),
          ...range(4).map((j) => box([0.03, 0.26, 0.4], M.lamp, [0.66, 0.5 + j * 0.42, z])),
        ];
      }),
      ...range(4).map((j) => box([1.05, 0.28, 0.03], M.dark, [0, 0.5 + j * 0.42, 0.9])),
      ...range(4).map((j) => box([0.7, 0.05, 0.03], M.lamp, [0, 0.5 + j * 0.42, 0.92])),
      cyl(0.09, 1.7, M.copper, [0.3, 2.24, 0], 'z'),
    ),
  ],
  shaper: [
    () => group(
      box([0.6, 0.08, 0.6], M.wood, [0, 0.7, 0]), box([0.12, 0.66, 0.12], M.woodDark, [0, 0.33, 0]),
      cyl(0.13, 0.6, M.cream, [0, 0.95, 0], 'x'), ...range(6).map((i) => torus(0.17, 0.035, M.copper, [-0.22 + i * 0.09, 0.95, 0], 'x')),
    ),
    () => group(
      box([0.8, 0.12, 0.9], M.dark, [0, 0.06, 0]), cyl(0.07, 1.4, M.steel, [0, 0.75, 0]),
      ...range(3).map((i) => torus(0.3, 0.12, M.copper, [0, 0.42 + i * 0.4, 0], 'y')),
      cyl(0.12, 0.06, M.lamp, [0, 1.48, 0]),
    ),
    () => group(
      box([1, 0.14, 1.6], M.concrete, [0, 0.07, 0]), box([0.86, 1.1, 1.5], M.dark, [0, 0.68, 0]),
      ...range(3).flatMap((i) => [
        cyl(0.17, 0.5, M.cream, [0, 1.45, -0.5 + i * 0.5]),
        ...range(4).map((j) => torus(0.2, 0.04, M.copper, [0, 1.3 + j * 0.11, -0.5 + i * 0.5], 'y')),
        box([0.4, 0.1, 0.03], M.lamp, [0, 0.95, -0.5 + i * 0.5]).translateZ(i === 2 ? 0.26 : 0),
      ]),
      box([0.6, 0.5, 0.03], M.teal, [0, 0.6, 0.77]), box([0.4, 0.08, 0.03], M.lamp, [0, 0.98, 0.77]),
    ),
  ],
  rail: [
    (len) => group(
      ...[-1, 1].map((s) => box([len, 0.07, 0.2], M.rail, [len / 2, AXIS + s * 0.15, 0])),
      ...spread(len, 0.75, 2).flatMap((x) => {
        return [box([0.14, 0.62, 0.1], M.wood, [x, AXIS, -0.16]), ...[-1, 1].map((s) => box([0.16, 0.1, 0.36], M.wood, [x, AXIS + s * 0.25, 0]))];
      }),
    ),
    (len) => group(
      ...[-1, 1].map((s) => box([len, 0.1, 0.3], M.rail, [len / 2, AXIS + s * 0.17, 0])),
      ...[-1, 1].map((s) => box([len, 0.14, 0.5], M.steel, [len / 2, AXIS + s * 0.3, 0])),
      ...spread(len, 0.55, 2).flatMap((x) => {
        return [box([0.13, 0.9, 0.14], M.dark, [x, AXIS, -0.25]), ...[-1, 1].map((s) => cyl(0.05, 0.08, M.copper, [x, AXIS + s * 0.41, 0.12]))];
      }),
      box([0.12, 0.86, 0.62], M.red, [0, AXIS, 0]),
    ),
    (len) => group(
      ...[-1, 1].map((s) => box([len, 0.13, 0.36], M.rail, [len / 2, AXIS + s * 0.2, 0])),
      ...[-1, 1].map((s) => box([len, 0.24, 0.8], M.dark, [len / 2, AXIS + s * 0.4, 0])),
      box([len, 0.6, 0.14], M.dark, [len / 2, AXIS, -0.33]),
      ...spread(len, 0.62, 2).map((x) => box([0.14, 1.24, 0.94], M.teal, [x, AXIS, -0.02])),
      ...[-1, 1].map((s) => cyl(0.05, len, M.ice, [len / 2, AXIS + s * 0.58, 0.28], 'x')),
      box([0.3, 1.36, 1.06], M.red, [0, AXIS, 0]), box([0.2, 1.3, 1], M.steel, [len, AXIS, 0]),
    ),
  ],
  armature: [
    () => group(box([0.34, 0.26, 0.26], M.steel, [0, 0.86, 0])),
    () => group(box([0.14, 0.42, 0.3], M.steel, [0.16, 0.92, 0]), ...[-1, 1].map((s) => box([0.44, 0.1, 0.3], M.steel, [-0.1, 0.92 + s * 0.16, 0]))),
    () => group(...range(7).map((i) => box([0.07, 0.46, 0.4], i % 2 ? M.copper : M.steel, [-0.22 + i * 0.07, 0.94, 0])),
      ...[-1, 1].map((s) => box([0.4, 0.1, 0.4], M.copper, [-0.4, 0.94 + s * 0.18, 0]))),
  ],
  projectile: [], // 由 slugMesh 按尺寸生成
  frame: [
    (len) => group(...spread(len, 1.4, 2).flatMap((x) => [
      ...[-1, 1].map((s) => { const m = box([0.12, 0.95, 0.12], M.wood, [x, 0.42, s * 0.24]); m.rotation.x = -s * 0.28; return m; }),
      box([0.14, 0.12, 0.62], M.wood, [x, 0.82, 0]),
    ]), box([len, 0.1, 0.12], M.woodDark, [len / 2, 0.36, 0])),
    (len) => group(...[-1, 1].map((s) => box([len + 0.3, 0.14, 0.16], M.red, [len / 2, 0.08, s * 0.42])),
      ...spread(len, 1, 2).flatMap((x) => {
        return [box([0.12, 0.62, 0.12], M.red, [x, 0.4, 0.3]), box([0.12, 0.62, 0.12], M.red, [x, 0.4, -0.3]), box([0.16, 0.1, 0.9], M.red, [x, 0.72, 0])];
      }),
      ...spread(len, 1, 2).slice(1).map((x, i, all) => { const m = box([0.95, 0.07, 0.07], M.red, [x - (len - 0.4) / all.length / 2, 0.4, 0.3]); m.rotation.z = i % 2 ? 0.5 : -0.5; return m; })),
    (len) => group(box([len + 0.7, 0.3, 1.7], M.concreteDark, [len / 2, 0.15, 0]),
      ...spread(len, 1.6, 2).map((x) => box([0.7, 0.5, 1], M.concrete, [x, 0.4, 0])),
      box([0.5, 1.7, 1.5], M.concrete, [-0.38, 0.85, 0]),
      ...spread(len, 0.9, 2).map((x) => cyl(0.07, 0.12, M.steel, [x, 0.34, 0.68]))),
  ],
  cooling: [
    () => { const f = fan(0.42); f.position.set(0, 1.1, 0.25);
      return group(cyl(0.26, 0.06, M.teal, [0, 0.03, 0.2]), cyl(0.04, 1, M.steel, [0, 0.55, 0.2]), f); },
    () => { const f = fan(0.38); f.position.set(0, 0.95, 0.3);
      return group(box([1.1, 1, 0.3], M.teal, [0, 0.95, 0]), box([1.2, 0.3, 0.6], M.dark, [0, 0.25, 0]), f,
        ...[-0.4, 0.4].map((x) => cable([[x, 1.45, 0], [x, 1.7, 0.4], [x * 0.7, 1.6, 1.1], [x * 0.7, AXIS + 0.35, 1.45]], M.ice, 0.05))); },
    () => group(...[-0.45, 0.45].flatMap((x) => [
      cyl(0.36, 1.5, M.cream, [x, 0.95, 0]), cyl(0.36, 0.2, M.cream, [x, 1.8, 0], 'y', 0.12), cyl(0.37, 0.12, M.teal, [x, 1.3, 0]), cyl(0.4, 0.16, M.dark, [x, 0.12, 0]),
      cable([[x, 1.9, 0], [x, 2.3, 0.4], [x * 1.4, 2.2, 1.2], [x * 1.4, AXIS + 0.55, 1.5]], M.ice, 0.06),
    ])),
  ],
};

function fan(r: number) {
  const blades = group(...range(4).map((i) => { const b = box([r * 0.85, r * 0.4, 0.03], M.cream, [0, 0, 0]); b.geometry.translate(r * 0.45, 0, 0); b.rotation.set(0.4, 0, (i * Math.PI) / 2); return b; }));
  blades.userData.spin = true;
  return group(blades, torus(r, 0.03, M.steel, [0, 0, 0]), cyl(0.07, 0.12, M.red, [0, 0, 0.02], 'z'));
}

const SLUG_MAT: Record<string, T.Material> = {
  mild: M.steel, aluslug: M.cream, slug: M.tungsten, nickel: M.copper, carbidetip: M.black, rod: M.tungsten, carbide: M.black, tantalum: M.teal,
};
/** 彈芯在畫面上的長度和半徑：放大並壓縮比例，但長短粗幼仍然分得出 */
export const slugSize = (id: string, s: Slug) => (id === 'coin' ? { len: 0.34, r: 0.17 } : { len: 0.24 + 1.45 * Math.min(1, s.length) ** 0.62, r: 0.022 + s.diameter * 4.2 });

/** 飛行與展示共用的彈芯模型，尖端朝 +X，中心在原點 */
export function slugMesh(id: string, slug: Slug) {
  if (id === 'coin') return group(cyl(0.17, 0.05, M.yellow, [0, 0, 0], 'z', 0.17, 22), torus(0.15, 0.018, M.copper, [0, 0, 0.02]), box([0.04, 0.16, 0.06], M.copper, [0, 0, 0]));
  const { len, r } = slugSize(id, slug), nose = Math.min(len * 0.4, r * 4), body = len - nose, mat = SLUG_MAT[id] ?? M.steel;
  const g = group(cyl(r, body, mat, [-nose / 2, 0, 0], 'x'), cyl(r, nose, id === 'carbidetip' ? M.black : M.red, [len / 2 - nose / 2, 0, 0], 'x', r * 0.06));
  if (slug.length / slug.diameter > 9) for (const i of range(4)) {
    const f = box([0.2, 0.12 + r, 0.02], M.red, [-len / 2 + 0.12, 0, 0]);
    f.geometry.translate(0, r + 0.05, 0);
    f.rotation.x = (i * Math.PI) / 2;
    g.add(f);
  }
  return g;
}

const GHOST: Record<Slot, [number, number, number]> = {
  power: [1, 1, 1], cap: [1, 1.2, 0.9], shaper: [0.6, 0.9, 0.6], rail: [1.8, 0.5, 0.35],
  armature: [0.4, 0.35, 0.35], projectile: [0.4, 0.3, 0.3], frame: [1.8, 0.7, 0.7], cooling: [0.8, 1.2, 0.5],
};

function ghost(slot: Slot) {
  const [w, h, d] = GHOST[slot];
  const y = slot === 'rail' ? AXIS : slot === 'armature' ? 0.9 : h / 2;
  const x = slot === 'rail' || slot === 'frame' ? w / 2 : 0;
  const m = new T.Mesh(new T.BoxGeometry(w, h, d), M.ghost);
  m.position.set(x, y, 0);
  const e = new T.LineSegments(new T.EdgesGeometry(m.geometry), M.ghostEdge);
  e.position.copy(m.position);
  return group(m, e);
}

// ---------- 佈局：數量越多，支炮越大 ----------
/** id 為 null 代表未安裝的虛影 */
type Spot = [x: number, z: number, id: string | null];
interface Grid { w: number; d: number; per: number }
const CAP_GRID: Grid[] = [{ w: 1, d: 1, per: 1 }, { w: 1.12, d: 1.02, per: 3 }, { w: 1.36, d: 1.1, per: 3 }, { w: 1.72, d: 2.12, per: 2 }];
const POWER_GRID: Grid[] = [{ w: 1, d: 1, per: 1 }, { w: 1.25, d: 1.6, per: 2 }, { w: 1.55, d: 1.15, per: 3 }, { w: 1.7, d: 1.85, per: 2 }];
const COOL_STEP = [1, 1.05, 1.4, 1.95];
const SECTION = [0.9, 0.95, 1.1, 1.3];
const STD_LENGTH = [1, 0.3, 1, 1.5];

export interface Layout { muzzle: number; left: number; right: number; back: number; front: number; cap: Spot[]; power: Spot[]; cooling: Spot[] }

/** 畫面上的炮管長度：節數多時稍為壓縮，免得走出工作台 */
export function railLength(b: Build) {
  const t = tierOf(b, 'rail');
  if (!t) return 1.8;
  const each = (PART[idOf(b, 'rail')!].stats as Stats['rail']).length / STD_LENGTH[t];
  return Math.max(1.3, 0.45 + SECTION[t] * each ** 0.6 * qtyOf(b, 'rail') ** 0.88);
}

/** 由右至左逐款排成一列列；高級的靠近炮管 */
function columns(b: Build, slot: 'cap' | 'power', grids: Grid[], right: number): { at: Spot[]; left: number } {
  const at: Spot[] = [], units = unitsOf(b, slot).map((u) => ({ id: u.part.id as string | null, tier: u.part.tier as number, n: u.n }));
  for (const { id, tier, n } of units.length ? units : [{ id: null, tier: 0, n: 1 }]) {
    const { w, d, per } = grids[tier], cols = Math.ceil(n / per);
    for (let c = 0; c < cols; c++) {
      const rows = Math.min(per, n - c * per);
      for (let r = 0; r < rows; r++) at.push([right - w * (c + 0.5), (r - (rows - 1) / 2) * d, id]);
    }
    right -= w * cols;
  }
  return { at, left: right };
}

/** 冷卻沿炮管背後排開，一行排滿就排後一行 */
function coolingRows(b: Build, muzzle: number): Spot[] {
  const units: (string | null)[] = unitsOf(b, 'cooling').flatMap((u) => Array(u.n).fill(u.part.id));
  if (!units.length) units.push(null);
  const rows: { id: string | null; w: number }[][] = [[]];
  let used = 0;
  for (const id of units) {
    const w = COOL_STEP[id ? PART[id].tier : 0];
    if (used && used + w > muzzle - 0.2) { rows.push([]); used = 0; }
    rows[rows.length - 1].push({ id, w });
    used += w;
  }
  return rows.flatMap((row, line) => {
    let x = muzzle / 2 - row.reduce((a, u) => a + u.w, 0) / 2;
    return row.map(({ id, w }): Spot => { x += w; return [x - w / 2, -1.6 - line * 1.05, id]; });
  });
}

export function layout(b: Build): Layout {
  const muzzle = railLength(b);
  const cap = columns(b, 'cap', CAP_GRID, tierOf(b, 'shaper') === 3 ? -1.75 : -1.6);
  const power = columns(b, 'power', POWER_GRID, cap.left - 0.25);
  const cooling = coolingRows(b, muzzle);
  const zs = [...cap.at, ...power.at].map((p) => Math.abs(p[1]));
  return {
    muzzle, left: power.left, right: muzzle, cap: cap.at, power: power.at, cooling,
    back: Math.max(2.6, ...cooling.map((c) => -c[1] + 0.8), ...zs.map((z) => z + 1.1)), front: Math.max(2.5, ...zs.map((z) => z + 1.1)),
  };
}

/** 每個艙體要包住的範圍：同款的一組電容或電源一個艙 */
function baysOf(b: Build, at: Layout): Bay[] {
  const out: Bay[] = [], rail = tierOf(b, 'rail');
  const banks = (zone: 'cap' | 'power', spots: Spot[], grids: Grid[], half: number[], height: number[]) => {
    for (const id of new Set(spots.map((q) => q[2]))) {
      const tier = id ? PART[id].tier : 0;
      if (!id || (zone === 'power' && tier < 2)) continue; // 牆上的插座不是炮的一部分
      const mine = spots.filter((q) => q[2] === id), xs = [...new Set(mine.map((q) => q[0]))].sort((x, y) => x - y), w = grids[tier].w;
      out.push({ zone, x0: xs[0] - w / 2, x1: xs[xs.length - 1] + w / 2, cells: xs.length, z: 0, half: Math.max(...mine.map((q) => Math.abs(q[1]))) + half[tier], height: height[tier] });
    }
  };
  banks('power', at.power, POWER_GRID, [0, 0, 0.56, 0.94], [0, 0, 1.78, 2.2]);
  banks('cap', at.cap, CAP_GRID, [0, 0.54, 0.58, 1.1], [0, 1.25, 1.95, 2.5]);
  // 電源艙伸長少少，貼住電容艙
  const plant = out.filter((q) => q.zone === 'power').sort((x, y) => y.x1 - x.x1)[0];
  if (plant) plant.x1 += 0.25;
  // 電容和炮管之間：整形器和主電纜
  const s = tierOf(b, 'shaper'), right = Math.max(...at.cap.map((q) => q[0] + CAP_GRID[q[2] ? PART[q[2]].tier : 0].w / 2));
  out.push({ zone: 'shaper', x0: right, x1: -0.2, cells: 1, z: 0, half: Math.max([0.42, 0.42, 0.5, 0.86][s], [0.42, 0.42, 0.55, 0.8][rail]), height: Math.max([0, 1.3, 1.65, 1.85][s], [1.55, 1.55, 1.8, 2][rail]) });
  // 冷卻逐行一個艙，向炮管那面留空走喉管
  for (const z of new Set(at.cooling.filter((q) => q[2]).map((q) => q[1]))) {
    const row = at.cooling.filter((q) => q[1] === z), w = (q: Spot) => COOL_STEP[PART[q[2]!].tier] / 2, tier = Math.max(...row.map((q) => PART[q[2]!].tier));
    out.push({ zone: 'cooling', x0: Math.min(...row.map((q) => q[0] - w(q))), x1: Math.max(...row.map((q) => q[0] + w(q))), cells: Math.max(1, Math.round(row.reduce((a, q) => a + 2 * w(q), 0) / 1.3)), z, half: 0.48, height: [0, 1.62, 1.75, 2.38][tier] });
  }
  for (const [zone, x] of [['armature', 0.35], ['projectile', 1.75]] as const) out.push({ zone, x0: x - 0.42, x1: x + 0.42, cells: 1, z: 1.75, half: 0.32, height: 0.66 });
  return out;
}

/** 同級不同款用不同色，一眼分得出 */
const RECOLOR = [new Map<T.Material, T.Material>(),
  new Map<T.Material, T.Material>([[M.teal, M.yellow], [M.yellow, M.teal], [M.cream, M.ice], [M.wood, M.steel], [M.woodDark, M.dark], [M.concrete, M.steel], [M.dark, M.tungsten]]),
  new Map<T.Material, T.Material>([[M.teal, M.brick], [M.yellow, M.red], [M.cream, M.copper], [M.wood, M.concreteDark], [M.red, M.dark], [M.steel, M.tungsten], [M.concreteDark, M.dark]])];
function paint(g: T.Object3D, variant: number) {
  const map = RECOLOR[variant];
  if (map?.size) g.traverse((o) => { const m = o as T.Mesh; if (m.isMesh) m.material = map.get(m.material as T.Material) ?? m.material; });
  return g;
}

/** 只有這串字變了才需要重砌該部件 */
export function slotKey(b: Build, slot: Slot): string {
  const own = unitsOf(b, slot).map((u) => `${u.part.id}×${u.n}`).join();
  if (slot === 'projectile') return own + b.slug.length + '/' + b.slug.diameter;
  // 外殼包住全炮，任何一件搬位都要重砌
  if (slot === 'frame') { const at = layout(b); return own ? [own, at.muzzle, tierOf(b, 'rail'), tierOf(b, 'shaper'), ...at.cap, ...at.power, ...at.cooling].join() : own + at.muzzle; }
  if (slot === 'cooling') return own + railLength(b);
  if (slot === 'power') return own + layout(b).power[0][0];
  if (slot === 'cap') return own + tierOf(b, 'shaper');
  return own;
}

export function buildSlot(slot: Slot, build: Build): T.Group {
  const single = idOf(build, slot), tier = tierOf(build, slot), at = layout(build), len = at.muzzle, g = new T.Group();
  const spots: Spot[] = slot === 'cap' ? at.cap : slot === 'power' ? at.power : slot === 'cooling' ? at.cooling
    : slot === 'shaper' ? [[-1.05, 0, single]] : slot === 'armature' ? [[0.35, 1.75, single]] : slot === 'projectile' ? [[1.75, 1.75, single]] : [[0, 0, single]];
  for (const [x, z, id] of spots) {
    let one: T.Object3D;
    if (slot === 'projectile') { one = slugMesh(id!, build.slug); one.position.y = 0.72 + (id === 'coin' ? 0.17 : slugSize(id!, build.slug).r); one = group(one); }
    else if (slot === 'frame' && !tier && qtyOf(build, 'rail')) {
      // 沒有炮架：用磚頭墊住
      one = group(...spread(len, 2.2, 2).flatMap((bx) => range(5).map((i) => box([0.42, 0.14, 0.26], M.brick, [bx + (i % 2 ? 0.03 : -0.02), 0.07 + i * 0.15, 0]))));
    } else one = id ? paint(models[slot][PART[id].tier - 1](len), PART[id].variant) : ghost(slot);
    one.position.x += x;
    one.position.z += z;
    g.add(one);
  }
  // 每節軌道的接口
  const sections = qtyOf(build, 'rail');
  if (slot === 'rail' && tier) for (let i = 1; i < sections; i++) g.add(box([0.05, [0, 0.46, 0.74, 1.1][tier], [0, 0.24, 0.54, 0.86][tier]], M.copper, [(i * len) / sections, AXIS, 0]));
  if (slot === 'armature' || slot === 'projectile') {
    const [x, z] = spots[0], w = slot === 'projectile' ? Math.max(0.6, slugSize(single!, build.slug).len * 0.8) : 0.6;
    g.add(cyl(0.3, 0.12, M.dark, [x, 0.06, z]), cyl(0.05, 0.6, M.steel, [x, 0.36, z]), box([w, 0.06, 0.5], M.wood, [x, 0.69, z]));
  }
  if (slot === 'frame' && single) { const shell = buildShell(single, len, tierOf(build, 'rail'), AXIS, (k) => buildBody(k, single, AXIS, baysOf(build, at))); g.add(shell.group); g.userData.shell = shell; }
  g.userData.slot = slot;
  return g;
}

/** 連接各部件的電纜：每一排電容都接到匯流排 */
export function buildCables(build: Build): T.Group {
  const g = new T.Group(), at = layout(build);
  const p = tierOf(build, 'power'), c = tierOf(build, 'cap'), s = tierOf(build, 'shaper'), r = tierOf(build, 'rail');
  const capLeft = Math.min(...at.cap.map((q) => q[0]));
  if (p && c) for (const [x, z] of at.power) g.add(cable([[x + 0.35, 0.25, z + 0.2], [x + 0.7, 0.05, z * 0.8 + 0.3], [capLeft - 0.5, 0.05, z * 0.5 + 0.2], [capLeft, 0.4, z * 0.4]]));
  if (c && r) {
    const thick = 0.03 + 0.01 * c;
    for (const [x, z] of at.cap) g.add(cable([[x + 0.3, 0.95, z], [Math.min(-1.7, x + 0.8), 1.15, z * 0.7], [-1.5, 0.8, z * 0.25]], z > 0 ? M.red : M.rubber, thick * 0.8));
    for (const k of [-1, 1]) {
      const mid: [number, number, number][] = s ? [[-1.05, 0.95, k * 0.2], [-0.6, 0.9, k * 0.15]] : [[-1, 0.6, k * 0.18], [-0.6, 0.7, k * 0.15]];
      g.add(cable([[-1.5, 0.8, k * 0.2], ...mid, [-0.15, AXIS + k * 0.1, k * 0.1], [0.12, AXIS + k * 0.17, 0]], k > 0 ? M.red : M.rubber, thick));
    }
  }
  return g;
}
