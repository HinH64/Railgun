// 每個部件 × 每一級的 3D 外觀。炮口朝 +X，炮尾在 x=0。
// 支炮用自己的座標砌（炮管高 Y），成支再縮到 SCALE 倍，令炮管中心剛好在 AXIS，對正目標。
import * as T from 'three';
import { PART, idOf, qtyOf, tierOf, unitsOf, type Build, type Slot, type Slug, type Stats } from '../sim/parts';
import { M, box, cable, cyl, group, torus } from './kit';
import { buildShell, type Rig } from './carriage';
import { bake, skin } from './shell';
import { OUTLET, fusePower, lead, powerModel } from './power';
import { Breaker, leadWire } from './breaker';
import { Locks } from './locks';
import { Meter, type CapSpot } from './meter';
import { bankOf } from '../sim/physics';
import { CHAMBER, Loader, RACK } from './loader';

/** 場景裡炮管中心的高度，彈道和目標都用它 */
export const AXIS = 1.15;
export const SCALE = 0.66;
const Y = AXIS / SCALE;
const range = (n: number) => Array.from({ length: n }, (_, i) => i);

/** 由頭到尾平均分佈，間距約 gap */
const spread = (len: number, gap: number, min: number) => {
  const n = Math.max(min, Math.round((len - 0.4) / gap) + 1);
  return range(n).map((i) => 0.2 + (i * (len - 0.4)) / (n - 1));
};

interface Look { body: T.Material; clamp: T.Material; strip: T.Material; gap: number; collar: number; plugs: number }
/** h、d 是半高半闊；plugs 是炮尾法蘭接多少條電纜 */
function barrel(len: number, h: number, d: number, o: Look) {
  const ri = BREECH(h), ro = h + 0.01;
  const c = h * 0.3, end = len - 0.16, half = (s: number): [number, number][] => {
    const p: [number, number][] = [[h * 0.2, d], [h - c, d], [h, d - c], [h, -d + c], [h - c, -d], [h * 0.2, -d]];
    return s > 0 ? p : p.map(([y, z]) => [-y, -z]);
  };
  const xs = spread(end, o.gap, 3);
  const g = group(...bake([
    ...[1, -1].map((s) => skin(half(s), h * 0.42, 0, end, o.body)),
    // 絕緣條退入少少；導軌在炮口露出
    box([end - 0.1, h * 0.4, 2 * d - 0.05], M.black, [end / 2, 0, 0]),
    ...[1, -1].map((s) => box([len - 0.06, 0.05, d * 0.9], M.rail, [len / 2, s * h * 0.26, 0])),
    ...xs.slice(1).flatMap((x, i) => { const a = xs[i] + 0.07, w = x - 0.07 - a; return i % 4 === 3 ? [] : [1, -1].map((s) => box([w, h * 0.2, 0.03], o.strip, [a + w / 2, 0, s * (d - 0.015)])); }),
    // 夾板和兩排大螺絲
    ...xs.map((x) => box([0.1, 2 * h + 0.05, 2 * d + 0.05], o.clamp, [x, 0, 0])),
    ...xs.flatMap((x) => [1, -1].flatMap((s) => [cyl(0.032, 0.08, M.steel, [x, h + 0.05, s * d * 0.55], 'y', 0.032, 6), cyl(0.028, 0.05, M.steel, [x, s * h * 0.6, d + 0.04], 'z', 0.028, 6)])),
    // 炮口：端板加圓環
    box([0.12, 2 * h + 0.1, 2 * d + 0.1], o.clamp, [end - 0.02, 0, 0]),
    cyl(o.collar, 0.3, M.steel, [len - 0.08, 0, 0], 'x', o.collar, 20), cyl(o.collar + 0.035, 0.09, o.strip, [len - 0.02, 0, 0], 'x', o.collar + 0.035, 20), cyl(o.collar * 0.6, 0.02, M.black, [len + 0.075, 0, 0], 'x', o.collar * 0.6, 16),
    // 炮尾：圓法蘭和電纜插座
    ring(h + 0.16, ri, 0.13, M.steel, -0.125), ring(ro, ri, 0.24, o.clamp, -0.36), cyl(ri + 0.005, 0.02, M.black, [-0.02, 0, 0], 'x', ri + 0.005, 20),
    // 膛內看得見的兩條導軌，和炮閂的上下滑槽
    ...[1, -1].map((s) => box([0.3, 0.035, ri * 0.9], M.rail, [-0.19, s * ri * 0.86, 0])),
    ...[1, -1].map((s) => box([0.21, 0.05, 4 * ro + 0.1], o.clamp, [-0.45, s * (ri + 0.095), -ro - 0.02])), box([0.21, 2 * ri + 0.24, 0.05], o.clamp, [-0.45, 0, -3 * ro - 0.09]),
    ...plugs(h, o.plugs).map(([y, z]) => cyl(0.05, 0.12, M.copper, [-0.17, y, z], 'x', 0.05, 8)),
  ]));
  g.position.y = Y;
  return group(g);
}
const BREECH = (h: number) => CHAMBER[Math.max(1, BORE.lastIndexOf(h))];
/** 沿 X 的空心環，由 x 開始厚 w */
function ring(R: number, r: number, w: number, mat: T.Material, x: number) {
  const s = new T.Shape().absarc(0, 0, R, 0, Math.PI * 2, false);
  s.holes.push(new T.Path().absarc(0, 0, r, 0, Math.PI * 2, true));
  return new T.Mesh(new T.ExtrudeGeometry(s, { depth: w, bevelEnabled: false, curveSegments: 14 }).rotateY(Math.PI / 2).translate(x, 0, 0), mat);
}
/** 法蘭上插座的位置 */
const plugs = (h: number, n: number): [number, number][] => range(n).map((i) => { const a = ((i + 0.5) / n) * Math.PI * 2; return [Math.sin(a) * (h + 0.07), Math.cos(a) * (h + 0.07)]; });
const BORE = [0.25, 0.25, 0.31, 0.43];

/** 電源每款各有外形，在 power.ts */
const models: Record<Exclude<Slot, 'power'>, ((len: number) => T.Group)[]> = {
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
  // 真炮的炮管是一條用螺絲夾緊的方柱：兩條導軌藏在裡面，兩側露出絕緣條，炮口有圓環
  rail: [
    (len) => barrel(len, 0.25, 0.17, { body: M.wood, clamp: M.steel, strip: M.lamp, gap: 0.42, collar: 0.13, plugs: 4 }),
    (len) => barrel(len, 0.31, 0.25, { body: M.tungsten, clamp: M.dark, strip: M.lamp, gap: 0.3, collar: 0.19, plugs: 8 }),
    (len) => barrel(len, 0.43, 0.34, { body: M.dark, clamp: M.teal, strip: M.lamp, gap: 0.36, collar: 0.25, plugs: 12 }),
  ],
  armature: [
    () => group(box([0.34, 0.26, 0.26], M.steel, [0, 0.86, 0])),
    () => group(box([0.14, 0.42, 0.3], M.steel, [0.16, 0.92, 0]), ...[-1, 1].map((s) => box([0.44, 0.1, 0.3], M.steel, [-0.1, 0.92 + s * 0.16, 0]))),
    () => group(...range(7).map((i) => box([0.07, 0.46, 0.4], i % 2 ? M.copper : M.steel, [-0.22 + i * 0.07, 0.94, 0])),
      ...[-1, 1].map((s) => box([0.4, 0.1, 0.4], M.copper, [-0.4, 0.94 + s * 0.18, 0]))),
  ],
  projectile: [], // 由 slugMesh 按尺寸生成
  frame: [], // 整個炮身在 carriage.ts
  cooling: [
    () => { const f = fan(0.42); f.position.set(0, 1.1, 0.25);
      return group(cyl(0.26, 0.06, M.teal, [0, 0.03, 0.2]), cyl(0.04, 1, M.steel, [0, 0.55, 0.2]), f); },
    () => { const f = fan(0.38); f.position.set(0, 0.95, 0.3);
      return group(box([1.1, 1, 0.3], M.teal, [0, 0.95, 0]), box([1.2, 0.3, 0.6], M.dark, [0, 0.25, 0]), f); },
    () => group(...[-0.45, 0.45].flatMap((x) => [
      cyl(0.36, 1.5, M.cream, [x, 0.95, 0]), cyl(0.36, 0.2, M.cream, [x, 1.8, 0], 'y', 0.12), cyl(0.37, 0.12, M.teal, [x, 1.3, 0]), cyl(0.4, 0.16, M.dark, [x, 0.12, 0]),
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
  const y = slot === 'rail' ? Y : slot === 'armature' ? 0.9 : h / 2;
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
/** 真炮的電源組又低又扁：各部件縮到放得入底盤 */
const SIZE: Record<'cap' | 'power' | 'shaper' | 'cooling', number[]> = { cap: [0.7, 0.72, 0.44, 0.36], power: [0.8, 1, 1.18, 1.15], shaper: [0.8, 0.66, 0.58, 0.52], cooling: [0.6, 0.56, 0.5, 0.44] };
const CAP_GRID: Grid[] = [{ w: 0.8, d: 0.8, per: 1 }, { w: 0.8, d: 0.74, per: 2 }, { w: 0.62, d: 0.5, per: 3 }, { w: 0.64, d: 0.78, per: 2 }];
const POWER_GRID: Grid[] = [{ w: 0.9, d: 0.9, per: 1 }, { w: 1.24, d: 1.6, per: 2 }, { w: 1.38, d: 0.92, per: 2 }, { w: 1.38, d: 1.28, per: 2 }];
const COOL_STEP = [0.7, 0.62, 0.68, 0.86];
const SECTION = [0.9, 1.05, 1.25, 1.5];
const STD_LENGTH = [1, 0.3, 1, 1.5];
/** 底盤半闊、甲板高度、炮塔尾 */
const HALF = 0.9, DECK = 1, HOUSE = -1.7;
/** 電源拖車：離炮尾多遠、車板多高、向正面偏多少（免得被炮塔擋住） */
const HITCH = 1.3, BED = 0.42, ASIDE = 0.85;

export interface Layout { muzzle: number; left: number; right: number; back: number; front: number; cap: Spot[]; power: Spot[]; cooling: Spot[]; armature: [number, number]; projectile: [number, number]; /** 電閘立在哪裡；第 1 級是要插電那部電源 */ breaker: [number, number] }
interface Plan extends Layout { deck: boolean; nose: number; tail: number; trailer: Rig['trailer'] }

/** 場景裡的炮管長度：節數多時稍為壓縮，免得走出工作台 */
export function railLength(b: Build) {
  const t = tierOf(b, 'rail');
  if (!t) return 1.8;
  const each = (PART[idOf(b, 'rail')!].stats as Stats['rail']).length / STD_LENGTH[t];
  return Math.max(1.9, 0.75 + SECTION[t] * each ** 0.6 * qtyOf(b, 'rail') ** 0.88);
}

/** 由右至左逐款排成一列列；高級的靠近炮管 */
function columns(units: { id: string | null; tier: number; n: number }[], grids: Grid[], right: number): { at: Spot[]; left: number } {
  const at: Spot[] = [];
  for (const { id, tier, n } of units) {
    const { w, d, per } = grids[tier], cols = Math.ceil(n / per);
    for (let c = 0; c < cols; c++) {
      const rows = Math.min(per, n - c * per);
      for (let r = 0; r < rows; r++) at.push([right - w * (c + 0.5), (r - (rows - 1) / 2) * d, id]);
    }
    right -= w * cols;
  }
  return { at, left: right };
}
const stock = (b: Build, slot: 'cap' | 'power') => {
  const u = unitsOf(b, slot).map((q) => ({ id: q.part.id as string | null, tier: q.part.tier as number, n: q.n }));
  return u.length ? u : [{ id: null, tier: 0, n: 1 }];
};

/** 由炮管下面開始向後排：電容在底盤內，冷卻在炮塔後的甲板上；電源在炮尾後面的拖車上，看得見。第 1 級電源放在地上，不上車 */
function plan(b: Build): Plan {
  const muzzle = railLength(b) / SCALE, deck = !!idOf(b, 'frame'), nose = Math.min(1.9, Math.max(1.05, muzzle * 0.3));
  const cap = columns(stock(b, 'cap'), CAP_GRID, deck ? nose - 0.12 : -0.75), source = stock(b, 'power');
  const units: (string | null)[] = unitsOf(b, 'cooling').flatMap((u) => Array(u.n).fill(u.part.id));
  if (!units.length) units.push(null);
  // 冷卻兩部一排，靠兩邊放，中間留給裝彈
  let x = deck ? HOUSE : muzzle * 0.3;
  const cooling: Spot[] = [];
  for (let i = 0; i < units.length; i += 2) {
    const pair = units.slice(i, i + 2), w = Math.max(...pair.map((id) => COOL_STEP[id ? PART[id].tier : 0]));
    pair.forEach((id, j) => cooling.push(deck ? [x - w / 2, pair.length > 1 ? 0.58 - j * 1.16 : -0.58, id] : [x + w / 2, -1.1 - j * 0.7, id]));
    x += deck ? -w : w;
  }
  const tail = Math.min(cap.left - 0.12, deck && units[0] ? x - 0.08 : 0, -1.65), heavy = source.filter((u) => u.tier > 1);
  const power = columns(source.filter((u) => u.tier !== 1), POWER_GRID, deck ? tail - HITCH : cap.left - (heavy.length ? 1.15 : 0.35));
  const wall = columns(source.filter((u) => u.tier === 1), POWER_GRID, deck ? (heavy.length ? power.left - 0.25 : tail - 0.7) : Math.min(tail, power.left) - 0.35);
  const trailer = deck && heavy.length ? { x0: power.left, x1: tail - HITCH, half: Math.max(...power.at.map((q) => Math.abs(q[1]) + POWER_GRID[PART[q[2]!].tier].d / 2)), bed: BED - Y, z: ASIDE } : null;
  if (trailer) for (const q of power.at) q[1] += ASIDE;
  const at = [...power.at, ...wall.at], depth = Math.max(...at.map((q) => Math.abs(q[1])));
  const first = [...wall.at].sort((p, q) => q[1] - p[1] || q[0] - p[0])[0];
  const breaker: [number, number] = heavy.length ? [(deck ? tail : cap.left) - 0.68, deck ? 1 : 0.6] : first ? [first[0], first[1]] : [0, 0];
  return { breaker, muzzle, deck, nose, tail, trailer, left: Math.min(tail - 0.5, power.left - 0.1, wall.left), right: muzzle, cap: cap.at, power: at, cooling, armature: RACK.armature, projectile: RACK.projectile, back: Math.max(2.3, depth + 1.2), front: Math.max(3, depth + 1.2) };
}
/** 給場景用：換成場景的單位 */
export function layout(b: Build): Layout {
  const p = plan(b), k = (v: number) => v * SCALE, spot = ([x, z, id]: Spot): Spot => [k(x), k(z), id], xz = ([x, z]: [number, number]): [number, number] => [k(x), k(z)];
  return { muzzle: k(p.muzzle), left: k(p.left), right: k(p.right), back: k(p.back), front: k(p.front), cap: p.cap.map(spot), power: p.power.map(spot), cooling: p.cooling.map(spot), armature: xz(p.armature), projectile: xz(p.projectile), breaker: xz(p.breaker) };
}

/** 炮身要遷就的尺寸：同款的一組電容一段側門 */
function rigOf(b: Build, at: Plan): Rig {
  const bays: Rig['bays'] = [];
  for (const id of new Set(at.cap.map((q) => q[2]))) {
    if (!id) continue;
    const xs = at.cap.filter((q) => q[2] === id).map((q) => q[0]), w = CAP_GRID[PART[id].tier].w;
    bays.push({ zone: 'cap', x0: Math.min(...xs) - w / 2, x1: Math.max(...xs) + w / 2 });
  }
  const cool = at.cooling.filter((q) => q[2]), step = (q: Spot) => COOL_STEP[PART[q[2]!].tier] / 2;
  return { len: at.muzzle, tier: tierOf(b, 'rail'), ground: -Y, deck: DECK - Y, front: at.nose, rear: at.tail, half: HALF, bays, trailer: at.trailer,
    cooling: cool.length ? { x0: Math.min(...cool.map((q) => q[0] - step(q))), x1: Math.max(...cool.map((q) => q[0] + step(q))) } : null,
    stands: [{ zone: 'armature', x: at.armature[0], z: at.armature[1] }, { zone: 'projectile', x: at.projectile[0], z: at.projectile[1] }] };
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
  if (slot === 'projectile') return own + b.slug.length + '/' + b.slug.diameter + '/' + plan(b).projectile;
  // 任何一件搬位都要重砌
  const at = plan(b);
  if (slot === 'frame') return own + JSON.stringify(own ? rigOf(b, at) : at.muzzle);
  if (slot === 'cooling' || slot === 'power' || slot === 'cap' || slot === 'armature') return own + at.deck + at[slot].join();
  if (slot === 'shaper') return own + at.deck;
  return own;
}

export function buildSlot(slot: Slot, build: Build): T.Group {
  const single = idOf(build, slot), tier = tierOf(build, slot), at = plan(build), len = at.muzzle, g = new T.Group();
  const spots: Spot[] = slot === 'cap' ? at.cap : slot === 'power' ? at.power : slot === 'cooling' ? at.cooling
    : slot === 'shaper' ? [at.deck ? [-1.05, -0.46, single] : [-0.5, -1.15, single]] : slot === 'armature' || slot === 'projectile' ? [[...at[slot], single]] : [[0, 0, single]];
  // 有炮身時：整形器和冷卻在甲板上，電容離地少少，電源在拖車上
  const lift = !at.deck ? 0 : slot === 'shaper' || slot === 'cooling' ? DECK : slot === 'cap' ? 0.13 : slot === 'power' ? BED : 0;
  for (const [x, z, id] of slot === 'frame' && single ? [] : spots) {
    const t = id ? PART[id].tier : 0;
    let one: T.Object3D;
    if (slot === 'projectile') { one = slugMesh(id!, build.slug); one.position.y = 0.72 + (id === 'coin' ? 0.17 : slugSize(id!, build.slug).r); one = group(one); }
    else if (slot === 'frame' && qtyOf(build, 'rail')) {
      // 沒有炮架：用磚頭墊住
      one = group(...[0.35, Math.max(1.1, len * 0.62)].flatMap((bx) => [...range(9).flatMap((i) => (i % 2 ? [box([0.26, 0.14, 0.46], M.brick, [bx - 0.14, 0.07 + i * 0.15, 0]), box([0.26, 0.14, 0.46], M.brick, [bx + 0.14, 0.07 + i * 0.15, 0])] : [box([0.54, 0.14, 0.22], M.brick, [bx, 0.07 + i * 0.15, 0.12]), box([0.54, 0.14, 0.22], M.brick, [bx + 0.02, 0.07 + i * 0.15, -0.12])])), box([0.5, 0.1, 0.5], M.wood, [bx, Y - BORE[tierOf(build, 'rail')] - 0.06, 0])]));
    } else if (slot === 'power') one = id ? powerModel(id) : ghost(slot);
    else one = id ? paint(models[slot][t - 1](len), PART[id].variant) : ghost(slot);
    if (slot === 'cap' || slot === 'power' || slot === 'shaper' || slot === 'cooling') one.scale.setScalar(SIZE[slot][t]);
    one.position.set(x, one.position.y + (slot === 'power' && t < 2 ? 0 : lift), z);
    // 最闊那款打橫放，讓出裝彈的通道
    if (slot === 'shaper' && t === 3 && at.deck) one.rotation.y = Math.PI / 2;
    g.add(one);
  }
  if (slot === 'power' && single) g.add(...fusePower([...g.children]));
  // 每節軌道的接口
  const sections = qtyOf(build, 'rail'), r = tierOf(build, 'rail');
  if (slot === 'rail' && tier) for (let i = 1; i < sections; i++) g.add(box([0.09, 2 * BORE[r] + 0.09, [0, 0.4, 0.58, 0.77][r]], M.copper, [(i * len) / sections, Y, 0]));
  if (slot === 'armature' || slot === 'projectile') {
    const [x, z] = at[slot], w = slot === 'projectile' ? Math.max(0.6, slugSize(single!, build.slug).len * 0.8) : 0.6;
    g.add(...(at.deck ? [] : [cyl(0.3, 0.12, M.dark, [x, 0.06, z])]), cyl(0.05, 0.6, M.steel, [x, 0.36, z]), box([w, 0.06, 0.5], M.wood, [x, 0.69, z]));
  }
  if (slot === 'frame' && single) { const shell = buildShell(single, rigOf(build, at)); g.add(shell.group); g.userData.shell = shell; }
  g.userData.slot = slot;
  return g;
}

/** 裝彈機構：炮閂、托盤、舉彈機；沒有炮管或彈芯就沒有 */
export const loaderKey = (b: Build) => [idOf(b, 'rail') && tierOf(b, 'rail'), idOf(b, 'projectile'), idOf(b, 'armature'), b.slug.length, b.slug.diameter].join();
export function buildLoader(b: Build): Loader | null {
  const id = idOf(b, 'projectile'), arm = idOf(b, 'armature');
  if (!id || !tierOf(b, 'rail')) return null;
  const armature = arm ? group(...bake([paint(models.armature[PART[arm].tier - 1](0), PART[arm].variant)])) : null;
  const l = new Loader({ tier: tierOf(b, 'rail'), slug: slugMesh(id, b.slug), ...slugSize(id, b.slug), armature, ground: -Y });
  l.group.position.y = Y;
  l.group.userData.slot = 'rail';
  return l;
}

/** 電壓錶和發射箱共用的腳架 */
const postOf = (at: Plan): [number, number] => [at.deck ? at.nose + 1 : 1.9, 1.35];
/** 發射箱、支撐腳和炮口蓋 */
export const locksKey = (b: Build) => { const at = plan(b); return [idOf(b, 'frame'), tierOf(b, 'power'), tierOf(b, 'rail'), at.muzzle, at.tail].join(); };
export function buildLocks(b: Build): Locks | null {
  const at = plan(b), r = tierOf(b, 'rail'), id = idOf(b, 'frame'), fork = id === 'hydraulic';
  if (!r) return null;
  const l = new Locks({ rank: Math.max(1, tierOf(b, 'power')), post: postOf(at), muzzle: { x: at.muzzle + (fork ? 0.62 : 0.12), y: Y, r: fork ? 0.42 : [0, 0.13, 0.19, 0.25][r] + 0.03 },
    jacks: id && id !== 'sandbag' ? { xs: [at.tail - 0.14, at.nose + 0.14], z: HALF - 0.24, deck: DECK, floor: ({ plinth: 0.16, dock: 0.07 } as Record<string, number>)[id] ?? 0 } : null });
  l.group.userData.slot = 'frame';
  return l;
}
/** 電量燈和電壓錶；沒有電容就沒有。燈只裝在每列最前那組，後面的看不見 */
export const meterKey = (b: Build) => [...plan(b).cap, !!idOf(b, 'frame'), tierOf(b, 'rail'), railLength(b)].join();
export function buildMeter(b: Build): Meter | null {
  const at = plan(b), r = tierOf(b, 'rail'), front = new Map<number, CapSpot>();
  if (!tierOf(b, 'cap')) return null;
  for (const [x, z, id] of at.cap) if (id && z >= (front.get(x)?.z ?? -Infinity)) front.set(x, { x, z, y: at.deck ? 0.13 : 0, tier: PART[id].tier, scale: SIZE.cap[PART[id].tier] });
  const m = new Meter([...front.values()], bankOf(b).overcharge, { x0: at.deck ? 1.35 : 0.2, x1: at.muzzle - 0.35, y: Y - [0.3, 0.3, 0.44, 0.58][r] - 0.08, z: [0.25, 0.25, 0.38, 0.5][r] + 0.15 }, postOf(at));
  m.group.userData.slot = 'cap';
  return m;
}

/** 電閘或者插頭；沒有電源就沒有 */
export const breakerKey = (b: Build) => [tierOf(b, 'power'), mainUnit(b), plan(b).breaker].join();
const mainUnit = (b: Build) => { const at = plan(b); return at.power.find((q) => q[2] && q[0] === at.breaker[0] && q[1] === at.breaker[1])?.[2] ?? null; };
export function buildBreaker(b: Build): Breaker | null {
  const rank = tierOf(b, 'power'), [x, z] = plan(b).breaker;
  if (!rank) return null;
  const s = new Breaker({ rank, x, z, id: mainUnit(b) });
  s.group.userData.slot = 'power';
  return s;
}
/** 電力行的路線：由接觸點沿電纜去到炮尾或電容，場景單位 */
export function feedPath(b: Build): T.Vector3[] {
  const at = plan(b), rank = tierOf(b, 'power'), routes = feeds(b), v = (l: V3[]) => new T.CatmullRomCurve3(l.map((p) => new T.Vector3(...p).multiplyScalar(SCALE))).getPoints(24);
  if (!rank) return [];
  if (rank > 1) return v(routes.out!);
  const i = at.power.findIndex((q) => q[0] === at.breaker[0] && q[1] === at.breaker[1]), l = lead(mainUnit(b)!), [x, z] = at.breaker, on = ([a, y, c]: V3): V3 => [a + x, y, c + z];
  return [...v([on(l.contact), on([l.contact[0] + l.out[0] * 0.26, l.contact[1], l.contact[2] + l.out[2] * 0.26]), on(l.root)]), ...v(routes.each[i])];
}
type V3 = [number, number, number];
/** 每部電源的電纜；有電閘就先入電閘，再由一條粗纜入炮 */
function feeds(b: Build): { each: V3[][]; out: V3[] | null } {
  const at = plan(b), last = at.cap[at.cap.length - 1], main = tierOf(b, 'power') > 1, [bx, bz] = at.breaker;
  const gunEnd = (z: number): V3 => (at.deck ? [at.tail + 0.06, 0.42, z] : [last[0] - 0.2, 0.2, last[1] * 0.5 + z * 0.2]);
  const each = at.power.filter((q) => q[2]).map(([x, z, id]): V3[] => {
    const [ox, oy, oz] = OUTLET[id!].map((v) => v * SIZE.power[PART[id!].tier]), up = at.deck && PART[id!].tier > 1 ? BED : 0, sx = x + ox, sz = z + oz;
    const end: V3 = main ? [bx - 0.2, 0.2, bz + Math.max(-0.15, Math.min(0.15, sz - bz))] : gunEnd(at.deck ? sz * 0.4 : z);
    return [[sx, up + oy, sz], [sx + (end[0] - sx) * 0.35, up + 0.05, sz + (end[2] - sz) * 0.2], [sx + (end[0] - sx) * 0.75, at.deck && !main ? 0.2 : 0.06, (sz + end[2]) / 2], end];
  });
  const end = gunEnd(at.deck ? bz * 0.4 : bz);
  return { each, out: main ? [[bx + 0.2, 0.2, bz], [bx + (end[0] - bx) * 0.55, 0.07, bz], [bx + (end[0] - bx) * 0.8, 0.12, (bz + end[2]) / 2], end] : null };
}

/** 電纜：炮尾法蘭接一大束，在炮閂前面貼住兩側落到甲板；電源和冷卻各自拉線 */
export function buildCables(build: Build): T.Group {
  const g = new T.Group(), at = plan(build), parts: T.Object3D[] = [];
  const c = tierOf(build, 'cap'), r = tierOf(build, 'rail'), base = at.deck ? DECK : 0.05;
  const { each, out } = feeds(build);
  parts.push(...each.map((l) => cable(l, M.rubber, 0.045)));
  if (out) parts.push(cable(out, M.rubber, 0.075));
  // 其餘的第 1 級電源平時已經插好；要用手插的那一部在 breaker.ts
  for (const [x, z, id] of at.power) if (id && PART[id].tier === 1 && !(tierOf(build, 'power') === 1 && x === at.breaker[0] && z === at.breaker[1])) {
    const l = lead(id), end = l.make(), c = new T.Vector3(...l.contact);
    end.position.copy(c);
    const one = group(end, new T.Mesh(leadWire(c, new T.Vector3(...l.out).normalize(), new T.Vector3(...l.root), l.r), l.wire));
    one.position.set(x, 0, z);
    parts.push(one);
  }
  if (c && r) {
    const n = [0, 4, 8, 12][r];
    plugs(BORE[r], n).forEach(([y, z], i) => {
      const s = Math.sign(z), out = Math.abs(z);
      parts.push(cable([[-0.2, Y + y, z], [-0.27, Y + y * 1.12, z * 1.2], [-0.25, Y - 0.3 + y * 0.5, s * (out + 0.24)], [-0.2 - 0.05 * (i % 3), base, s * (0.34 + 0.5 * out)]], i % 3 ? M.rubber : M.red, 0.026 + 0.006 * r));
    });
    if (!at.deck) for (const [x, z] of at.cap) parts.push(cable([[x + 0.2, 0.68, z], [Math.min(-0.65, x + 0.5), 0.75, z * 0.6], [-0.55, 0.06, z * 0.3]], M.red, 0.03));
  }
  // 冷卻喉：沿甲板去到炮尾上面
  if (r) for (const [x, z, id] of at.cooling) if (id && PART[id].tier > 1) parts.push(cable(at.deck ? [[x, base + 0.55, z], [x + 0.35, base + 0.3, z * 1.08], [-0.5, base + 0.3, z * 1.1], [0.1, Y + BORE[r] * 0.3, Math.sign(z) * (BORE[r] + 0.02)]] : [[x, 0.7, z], [x, 1.2, z + 0.3], [x, Y + BORE[r], -0.1]], M.ice, 0.032));
  if (parts.length) g.add(...bake(parts));
  return g;
}
