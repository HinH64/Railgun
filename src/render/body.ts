// 全炮艙體：電源、電容、整形器、冷卻和彈藥架，跟炮架外殼同一風格、同一塗裝，連成一架機器。
// 每格分兩截：下半是固定裙板，上半和頂蓋會開。座標以炮管中心為原點，y 由地面起計再減 axis。
import * as T from 'three';
import type { Slot } from '../sim/parts';
import { M, box, cyl } from './kit';
import { S } from './paint';
import { beam, bolt, flip, mirror, plate, range, rods, skin, type Kit, type V3 } from './shell';

export interface Bay { zone: Slot; x0: number; x1: number; cells: number; z: number; half: number; height: number }

type P2 = [number, number];
/** 一格的位置：a..b 是 x 範圍，lo..sp 是裙板，sp..hi 是會動的一截；y 已減去 axis */
interface Cell { k: Kit; a: number; b: number; c: number; w: number; at: number; lo: number; sp: number; hi: number; D: number; zone: Slot }
interface Style {
  t: number;
  /** 腰位向外、頂位向內幾多：決定斜面 */
  bulge: number; inset: number;
  roof: (D: number, hi: number) => P2[];
  /** 正面上截怎樣開 */
  front: (c: Cell, face: P2[]) => void;
  lid?: { r?: V3; p?: V3 };
  /** 頂蓋上的裝飾，跟頂蓋一齊動 */
  top?: (c: Cell) => T.Object3D[];
  skirt?: (c: Cell) => T.Object3D[];
  /** 每條分界線的柱 */
  post: (c: Cell, x: number) => T.Object3D[];
}

const arc = (D: number, hi: number, rise: number, n = 8): P2[] => range(n + 1).map((i) => { const t = (i / n) * Math.PI; return [hi + Math.sin(t) * rise, Math.cos(t) * D]; });
const bag = (x: number, y: number, z: number, i: number) => { const m = new T.Mesh(new T.SphereGeometry(1, 9, 6), i % 3 ? M.concrete : M.concreteDark); m.scale.set(0.27, 0.11, 0.17); m.position.set(x, y, z); m.rotation.y = ((i * 37) % 11) * 0.03 - 0.15; return m; };
const ribs = (a: number, b: number, gap: number) => { const n = Math.max(3, Math.round((b - a) / gap)); return range(n).map((i) => a + ((b - a) * i) / (n - 1)); };

const STYLES: Record<string, Style> = {
  /** 木棚：窗板向上撐開，人字頂 */
  trestle: {
    t: 0.045, bulge: 0, inset: 0, roof: (D, hi) => [[hi - 0.03, D + 0.1], [hi + 0.2, 0], [hi - 0.03, -D - 0.1]], lid: { r: [-0.35, 0, 0] },
    front({ k, a, b, c, w, at, sp, hi, D }) {
      const n = Math.max(2, Math.round((hi - sp) / 0.21)), th = (hi - sp) / n;
      k.hinge(at, [c, hi, D], { r: [-1.3, 0, 0] }, [...range(n).map((i) => box([w - 0.08, th - 0.018, 0.04], S.main, [c + (i % 2 ? 0.01 : -0.01), sp + th * (i + 0.5), D])), ...[a + 0.16, b - 0.16].map((x) => box([0.07, hi - sp - 0.03, 0.03], M.woodDark, [x, (hi + sp) / 2, D + 0.035]))]);
    },
    top: ({ a, b, c, w, hi, D }) => [box([w, 0.06, 0.12], S.second, [c, hi + 0.21, 0]), ...ribs(a + 0.1, b - 0.1, 0.5).flatMap((x) => mirror(1).map((s) => { const m = box([0.06, 0.03, D + 0.1], M.woodDark, [x, hi + 0.115, (s * (D + 0.1)) / 2]); m.rotation.x = s * Math.atan2(0.23, D + 0.1); return m; }))],
    skirt: ({ c, w, lo, sp, D }) => [box([w - 0.06, 0.05, 0.05], M.woodDark, [c, sp - 0.02, D + 0.03]), box([w - 0.06, 0.012, 0.02], M.woodDark, [c, (lo + sp) / 2, D + 0.004])],
    post: ({ lo, hi, D }, x) => mirror(D + 0.01).map((z) => box([0.09, hi - lo + 0.04, 0.09], M.woodDark, [x, (hi + lo) / 2, z])),
  },
  /** 坑鐵屋：半圓頂 */
  bench2: {
    t: 0.03, bulge: 0, inset: 0, roof: (D, hi) => arc(D + 0.03, hi, Math.min(0.42, D * 0.5)), lid: { r: [-0.4, 0, 0] },
    front({ k, a, b, c, w, at, sp, hi, D }, face) {
      k.hinge(at, [c, hi, D], { r: [-1.25, 0, 0] }, [skin(face, 0.025, a + 0.03, b - 0.03, S.main), ...ribs(a + 0.08, b - 0.08, 0.13).map((x) => box([0.045, hi - sp - 0.02, 0.035], S.main, [x, (hi + sp) / 2, D + 0.01])), box([w * 0.3, 0.03, 0.05], S.trim, [c, sp + 0.08, D + 0.045])]);
    },
    top: ({ a, b, D, hi }) => ribs(a + 0.05, b - 0.05, 0.16).map((x, i, all) => skin(arc(D + 0.055, hi, Math.min(0.42, D * 0.5) + 0.025), 0.03, x - 0.024, x + 0.024, i === 0 || i === all.length - 1 ? S.second : S.main)),
    skirt: ({ a, b, lo, sp, D }) => [a + 0.12, b - 0.12].flatMap((x) => [lo + 0.08, sp - 0.07].map((y) => bolt(x, y, D + 0.015, 0.02))),
    post: ({ lo, hi, D }, x) => mirror(D).map((z) => box([0.06, hi - lo, 0.08], S.trim, [x, (hi + lo) / 2, z])),
  },
  /** 野戰掩體：鐵籠、帆布頂、沙包腳 */
  sandbag: {
    t: 0.03, bulge: 0, inset: 0.05, roof: (D, hi) => [[hi - 0.12, D + 0.16], [hi + 0.03, D * 0.8], [hi + 0.06, D * 0.35], [hi + 0.13, 0], [hi + 0.06, -D * 0.35], [hi + 0.03, -D * 0.8], [hi - 0.12, -D - 0.16]], lid: { p: [0, 0.12, 0] },
    front({ k, a, b, c, w, at, sp, hi, D }) {
      const h = hi - sp - 0.06, bar = (y: number) => cyl(0.018, w - 0.06, S.main, [c, y, D + 0.01], 'x', 0.018, 6);
      k.hinge(at, [c, sp, D], { r: [2.3, 0, 0], p: [0, 0, 0.08] }, [plate(w - 0.2, h * 0.62, 0.035, S.main, [c, sp + h * 0.36, D + 0.02], 0.06), bar(sp + h * 0.8), bar(sp + h), ...ribs(a + 0.1, b - 0.1, 0.32).map((x) => cyl(0.014, h, S.main, [x, sp + h / 2, D], 'y', 0.014, 6))]);
    },
    top: ({ a, b, D, hi }) => [a + 0.12, b - 0.12].flatMap((x) => mirror(D + 0.15).map((z) => cyl(0.012, 0.3, S.second, [x, hi - 0.24, z], 'y', 0.012, 5))),
    skirt: ({ a, w, lo, D, zone }) => (zone === 'cooling' ? [] : range(2).flatMap((r) => range(Math.max(1, Math.round(w / 0.48))).map((i, _, all) => bag(a + (w / all.length) * (i + 0.5) + (r ? 0.05 : -0.05), lo + 0.06 + r * 0.17, D + 0.17, i + r)))),
    post: ({ lo, hi, D }, x) => mirror(D).map((z) => cyl(0.032, hi - lo + 0.05, S.main, [x, (hi + lo) / 2, z], 'y', 0.032, 8)),
  },
  /** 鋼架機房：工字鐵門框，面板向下滑 */
  welded: {
    t: 0.04, bulge: 0, inset: 0, roof: (D, hi) => [[hi, D - 0.04], [hi, -D + 0.04]], lid: { p: [0, 0.2, 0] },
    front({ k, a, b, c, w, at, sp, hi, D }) {
      const h = hi - sp - 0.05;
      k.hinge(at, [c, sp, D], { p: [0, -Math.min(h, sp + 1.05) * 0.86, 0.1] }, [plate(w - 0.2, h, 0.05, S.main, [c, sp + h / 2 + 0.01, D + 0.02], 0.09), ...[a + 0.2, b - 0.2].flatMap((x) => [sp + 0.12, hi - 0.14].map((y) => bolt(x, y, D + 0.05, 0.03))), box([w * 0.4, 0.05, 0.03], S.second, [c, sp + h * 0.62, D + 0.05])]);
    },
    top: ({ c, w, hi, D }) => [box([w - 0.2, 0.05, D * 0.7], S.trim, [c, hi + 0.04, 0]), ...rods([c - w * 0.3, c + w * 0.3], mirror(D * 0.5), hi - 0.05, 0.22)],
    post: ({ lo, hi, D }, x) => [...mirror(D + 0.06).map((z) => box([0.13, hi - lo + 0.16, 0.05], S.main, [x, (hi + lo) / 2 + 0.07, z])), ...mirror(D + 0.06).flatMap((z) => mirror(0.055).map((q) => box([0.03, hi - lo + 0.16, 0.14], S.main, [x + q, (hi + lo) / 2 + 0.07, z]))), box([0.13, 0.12, 2 * D + 0.2], S.main, [x, hi + 0.24, 0]), ...mirror(D + 0.06).map((z) => box([0.3, 0.06, 0.26], S.iron, [x, lo - 0.02, z]))],
  },
  /** 貨櫃車身：百葉窗、車輪 */
  truck: {
    t: 0.05, bulge: 0.02, inset: 0.02, roof: (D, hi) => [[hi, D - 0.01], [hi + 0.1, D - 0.14], [hi + 0.1, -D + 0.14], [hi, -D + 0.01]], lid: { p: [0, 0.14, 0] },
    front({ k, c, w, at, sp, hi, D }) {
      const n = Math.max(3, Math.round((hi - sp) / 0.17)), sh = (hi - sp) / n;
      for (const j of range(n)) { const y = sp + sh * (j + 0.5); k.hinge(at + j * 0.012, [c, y, D], { r: [-1.2, 0, 0] }, [box([w - 0.12, sh + 0.015, 0.025], S.main, [c, y, D]), box([w - 0.12, 0.02, 0.05], S.second, [c, y - sh * 0.45, D + 0.012])]); }
    },
    top: ({ a, b, c, w, hi, D }) => [...ribs(a + 0.12, b - 0.12, 0.3).map((x) => box([0.06, 0.03, 2 * D - 0.4], S.main, [x, hi + 0.11, 0])), ...rods([c - w * 0.32, c + w * 0.32], mirror(D * 0.6), hi, 0.2)],
    skirt: ({ c, w, lo, sp, D, zone, a, b }) => [box([w - 0.05, 0.05, 0.06], S.second, [c, sp - 0.03, D + 0.03]), ...(zone === 'cooling' ? [] : (w > 1.3 ? [a + 0.36, b - 0.36] : [c]).flatMap((x) => [cyl(0.27, 0.16, M.rubber, [x, lo + 0.22, D + 0.1], 'z', 0.27, 18), cyl(0.14, 0.18, S.iron, [x, lo + 0.22, D + 0.1], 'z', 0.14, 8), box([0.66, 0.05, 0.22], S.trim, [x, lo + 0.53, D + 0.1])]))],
    post: ({ lo, hi, D }, x) => mirror(D + 0.01).flatMap((z) => [box([0.08, hi - lo + 0.06, 0.09], S.trim, [x, (hi + lo) / 2, z]), box([0.13, 0.12, 0.13], S.second, [x, hi + 0.01, z]), box([0.13, 0.12, 0.13], S.second, [x, lo + 0.04, z])]),
  },
  /** 鋼樁機庫：厚板向外推開 */
  pile: {
    t: 0.08, bulge: 0.02, inset: 0.14, roof: (D, hi) => [[hi, D - 0.16], [hi + 0.05, D - 0.3], [hi + 0.05, -D + 0.3], [hi, -D + 0.16]], lid: { p: [0, 0.22, 0] },
    front({ k, a, b, c, w, at, sp, hi, D }, face) {
      k.hinge(at, [c, sp, D], { p: [0, -Math.min(hi - sp, sp + 1.05) * 0.85, 0.3] }, [skin(face, 0.08, a + 0.09, b - 0.09, S.main), ...[a + 0.2, b - 0.2].flatMap((x) => [0.18, 0.5].map((q) => bolt(x, sp + (hi - sp) * q, D + 0.03 - 0.16 * q, 0.032))), ...mirror(w * 0.28).map((q) => cyl(0.035, 0.46, S.iron, [c + q, sp + 0.12, D - 0.25], 'z', 0.035, 8))]);
    },
    top: ({ c, w, hi, D }) => [box([w * 0.6, 0.06, D * 0.6], S.trim, [c, hi + 0.09, 0]), box([w * 0.5, 0.03, 0.08], M.lamp, [c, hi + 0.13, 0]), ...rods([c - w * 0.3, c + w * 0.3], mirror(D * 0.4), hi, 0.26)],
    post: ({ lo, hi, D }, x) => [...mirror(D + 0.07).flatMap((z) => [box([0.05, hi - lo + 0.34, 0.16], S.trim, [x, (hi + lo) / 2 + 0.16, z]), box([0.14, hi - lo + 0.34, 0.04], S.trim, [x, (hi + lo) / 2 + 0.16, z]), cyl(0.12, 0.08, S.second, [x, hi + 0.36, z], 'y', 0.08, 8)]), box([0.1, 0.13, 2 * D], S.second, [x, hi + 0.34, 0])],
  },
  /** 碉堡：斜面厚甲，上截像鷗翼揭起 */
  plinth: {
    t: 0.11, bulge: 0.13, inset: 0.16, roof: (D, hi) => [[hi, D - 0.18], [hi + 0.13, D - 0.4], [hi + 0.13, -D + 0.4], [hi, -D + 0.18]], lid: { p: [0, 0.3, 0] },
    front({ k, a, b, c, at, sp, hi, D }, face) {
      const slope = Math.atan2(0.29, hi - sp), n = Math.max(2, Math.round((b - a) / 0.42));
      k.hinge(at, [c, hi, D - 0.16], { r: [-1.2, 0, 0], p: [0, 0.05, 0.05] }, [skin(face, 0.11, a + 0.03, b - 0.03, S.main), ...range(n).map((i) => { const m = box([(b - a) / n - 0.08, (hi - sp) * 0.42, 0.08], S.main, [a + ((b - a) / n) * (i + 0.5), sp + (hi - sp) * 0.55, D + 0.01]); m.rotation.x = -slope; return m; })]);
    },
    top: ({ c, w, hi, D }) => [box([w * 0.6, 0.05, 0.16], S.trim, [c, hi + 0.15, 0]), box([w * 0.5, 0.03, 0.08], M.lamp, [c, hi + 0.18, 0]), ...rods([c - w * 0.32, c + w * 0.32], mirror(D * 0.45), hi + 0.04, 0.36)],
    skirt: ({ a, b, sp, D }) => [a + 0.14, b - 0.14].map((x) => bolt(x, sp - 0.1, D + 0.12, 0.04)),
    post: ({ lo, hi, D }, x) => mirror(D - 0.02).map((z) => box([0.1, hi - lo - 0.05, 0.12], S.trim, [x, (hi + lo) / 2, z])),
  },
  /** 艦橋：舷窗、趟門、欄杆 */
  dock: {
    t: 0.06, bulge: 0, inset: 0.06, roof: (D, hi) => [[hi, D + 0.05], [hi + 0.07, D + 0.05], [hi + 0.07, -D - 0.05], [hi, -D - 0.05]], lid: { p: [0, 0.3, 0] },
    front({ k, c, w, at, sp, hi, D }, face) {
      for (const s of [-1, 1]) {
        const q = c + (s * w) / 4, y = sp + (hi - sp) * 0.62;
        k.hinge(at, [q, sp, D], { p: [s * w * 0.4, 0, s > 0 ? 0.09 : 0.06] }, [skin(face, 0.05, q - w / 4 + 0.02, q + w / 4 - 0.02, S.main), cyl(0.12, 0.05, S.iron, [q, y, D - 0.01], 'z', 0.12, 14), cyl(0.085, 0.06, M.lamp, [q, y, D], 'z', 0.085, 14), box([0.03, 0.16, 0.05], S.trim, [q - s * w * 0.18, sp + (hi - sp) * 0.3, D + 0.03])]);
      }
    },
    top: ({ a, b, c, w, hi, D, zone }) => [...mirror(D).flatMap((z) => [cyl(0.014, w, S.iron, [c, hi + 0.36, z], 'x', 0.014, 6), cyl(0.012, w, S.iron, [c, hi + 0.22, z], 'x', 0.012, 6), ...ribs(a + 0.03, b - 0.03, 0.5).map((x) => cyl(0.016, 0.32, S.iron, [x, hi + 0.21, z], 'y', 0.016, 6))]), ...rods([c - w * 0.34, c + w * 0.34], mirror(D * 0.7), hi + 0.02, 0.36),
      ...(zone === 'power' ? [cyl(0.26, 0.7, S.main, [c, hi + 0.42, 0], 'y', 0.22, 12), cyl(0.235, 0.14, S.second, [c, hi + 0.66, 0], 'y', 0.225, 12), cyl(0.225, 0.08, S.trim, [c, hi + 0.78, 0], 'y', 0.225, 12)] : [box([w * 0.45, 0.16, D * 0.7], S.main, [c, hi + 0.14, 0])])],
    skirt: ({ c, w, sp, D }) => [box([w, 0.05, 0.07], S.second, [c, sp - 0.02, D + 0.03])],
    post: ({ lo, hi, D }, x) => mirror(D - 0.01).map((z) => box([0.06, hi - lo, 0.09], S.main, [x, (hi + lo) / 2, z])),
  },
  /** 流線艙：鱗片由後向前張開，光縫 */
  hydraulic: {
    t: 0.05, bulge: 0.09, inset: 0.16, roof: (D, hi) => [[hi - 0.01, D - 0.17], [hi + 0.13, D * 0.55], [hi + 0.18, 0], [hi + 0.13, -D * 0.55], [hi - 0.01, -D + 0.17]], lid: { r: [0, 0, 0.2], p: [0, 0.12, 0] },
    front({ k, a, b, at, sp, hi, D }, face) {
      const e = b + 0.02, slope = Math.atan2(0.25, hi - sp), line = box([b - a - 0.2, 0.05, 0.03], S.second, [(a + b) / 2, sp + (hi - sp) * 0.4, D - 0.003]);
      line.rotation.x = -slope;
      // 鉸鏈在炮口那邊，向炮尾張開：工作台鏡頭才看得入去
      k.hinge(at, [b, sp, D], { r: [0, 0.85, 0], p: [0, 0, 0.09] }, [skin(face, 0.05, a + 0.015, e, S.main), line]);
    },
    top: ({ a, b, hi }) => [skin([[hi + 0.17, 0.05], [hi + 0.24, 0], [hi + 0.17, -0.05]], 0.03, a + 0.1, b - 0.1, S.second)],
    skirt: ({ a, b, c, sp, D }) => [box([b - a - 0.06, 0.035, 0.03], M.lamp, [c, sp - 0.045, D + 0.075])],
    post: ({ lo, hi, D }, x) => mirror(D - 0.04).map((z) => box([0.05, hi - lo - 0.06, 0.08], S.iron, [x, (hi + lo) / 2, z])),
  },
};

/** 頭尾封板：沿外形剪出來 */
function cap(outline: P2[], x: number, t: number) {
  const g = new T.ExtrudeGeometry(new T.Shape(outline.map(([y, z]) => new T.Vector2(-z, y))), { depth: t, bevelEnabled: false });
  return new T.Mesh(g.rotateY(Math.PI / 2).translate(x, 0, 0), S.main);
}

export function buildBody(k: Kit, id: string, axis: number, bays: Bay[]) {
  const st = STYLES[id], boards: typeof k.boards = [];
  const left = Math.min(...bays.map((b) => b.x0)), wide = (q: Bay) => q.zone === 'cap' || q.zone === 'power' || q.zone === 'shaper';
  for (const bay of bays) {
    k.zone = bay.zone;
    if (bay.zone === 'armature' || bay.zone === 'projectile') { rack(k, bay, axis); continue; }
    // 冷卻艙在炮管背後：面向炮管的一面留空，背板固定
    const from = k.live.length, fixed: T.Object3D[] = [], keep = k.fixed.get(bay.zone) ?? [];
    k.fixed.set(bay.zone, fixed);
    const lo = 0.04 - axis, hi = bay.height - axis, sp = lo + (hi - lo) * 0.36, D = bay.half, w = (bay.x1 - bay.x0) / bay.cells;
    const low: P2[] = [[lo, D], [sp - 0.012, D + st.bulge]], face: P2[] = [[sp + 0.012, D + st.bulge], [hi, D - st.inset]], roof = st.roof(D, hi), open = bay.zone !== 'cooling';
    const cells = range(bay.cells).map((i): Cell => { const a = bay.x0 + w * i, c = a + w / 2; return { k, a, b: a + w, c, w, lo, sp, hi, D, zone: bay.zone, at: open ? 0.28 * Math.min(1, Math.max(0, (c - left) / -left)) : 0.3 }; });
    for (const c of cells) {
      const a = c.a + 0.02, b = c.b - 0.02;
      if (open) { k.add(skin(low, st.t, a, b, S.main), ...(st.skirt?.(c) ?? [])); st.front(c, face); }
      k.add(skin(flip([[lo, D], [sp, D + st.bulge], [hi, D - st.inset]]), st.t, a, b, S.main));
      k.hinge(c.at + 0.02, [c.c, hi, -D], st.lid ?? {}, [skin(roof, st.t, a, b, S.main), ...(st.top?.(c) ?? [])]);
    }
    for (const x of [bay.x0, ...cells.map((c) => c.b)]) k.add(...st.post(cells[0], x));
    const outline: P2[] = [...low, face[1], ...roof, ...flip([low[0], low[1], face[1]])];
    k.add(cap(outline, bay.x0 + 0.02, 0.045));
    if (open || id !== 'sandbag') k.add(cap(outline, bay.x1 - 0.065, 0.045));
    if (id === 'welded') k.add(...mirror(D + 0.06).flatMap((z) => beam(bay.x1 - bay.x0, 0.13, S.main, [(bay.x0 + bay.x1) / 2, hi + 0.24, z])));
    // 冷卻艙整個搬去炮管背後
    if (bay.z) {
      const moved = new T.Group();
      moved.add(...fixed); moved.position.z = bay.z;
      k.fixed.set(bay.zone, [...keep, moved]);
      for (const g of k.live.slice(from)) { g.position.z += bay.z; const m = k.moving.find((q) => q.g === g); if (m) m.home = [m.home[0], m.home[1], m.home[2] + bay.z]; }
    } else k.fixed.set(bay.zone, [...keep, ...fixed]);
    // 裙板貼編號和標記；沙包和車輪會遮住，就貼高一點或跳過
    if (open && wide(bay) && id !== 'sandbag' && id !== 'truck') for (const c of cells) { const host = new T.Group(); host.userData.slot = bay.zone; k.live.push(host); boards.push({ host, x: c.a + 0.14, y: sp - 0.08, z: D + st.bulge + st.t * 0.1 + (id === 'plinth' || id === 'hydraulic' ? 0.012 : 0.03), w: c.w - 0.28, h: Math.min(0.62, sp - lo - 0.14) }); }
  }
  // 編號寫在電容艙，標記先貼滿炮管
  const main = boards.find((b) => b.host.userData.slot === 'cap');
  k.boards = main ? [main, ...k.boards, ...boards.filter((b) => b !== main)] : k.boards;
}

/** 彈芯和電樞的展示架：漆成同色的彈藥車 */
function rack(k: Kit, b: Bay, axis: number) {
  const c = (b.x0 + b.x1) / 2, w = b.x1 - b.x0, top = b.height - axis;
  k.add(plate(w, 0.3, 0.05, S.main, [c, top - 0.16, b.z + b.half], 0.06), plate(w, 0.3, 0.05, S.main, [c, top - 0.16, b.z - b.half], 0.06), ...mirror(w / 2 - 0.03).map((x) => box([0.05, 0.3, 2 * b.half], S.main, [c + x, top - 0.16, b.z])),
    box([w * 0.6, 0.05, 0.02], S.second, [c, top - 0.16, b.z + b.half + 0.03]), ...mirror(w / 2 - 0.08).flatMap((x) => mirror(b.half - 0.06).flatMap((z) => [box([0.05, 0.26, 0.05], S.trim, [c + x, top - 0.42, b.z + z]), cyl(0.07, 0.05, M.rubber, [c + x, 0.07 - axis, b.z + z], 'z', 0.07, 10), box([0.03, 0.1, 0.03], S.iron, [c + x, 0.14 - axis, b.z + z])])));
}
