// 炮身：參考真實電磁炮的結構。長炮管架在托架和耳軸上，炮尾有炮盾或炮塔，電源和電容藏在低底盤。
// 九款炮架共用骨架，換底盤、炮塔、炮管護套和開合方式。座標以炮管中心為原點，炮口朝 +X，正面朝 +Z。
import * as T from 'three';
import type { Slot } from '../sim/parts';
import { M, box, cable, cyl, torus } from './kit';
import { S } from './paint';
import { Kit, bake, bolt, flip, hoop, mirror, plate, range, rods, skin, type Shell, type V3 } from './shell';

export interface Rig {
  len: number;
  /** 軌道級數：決定炮管幾粗 */
  tier: number;
  /** 地面和底盤甲板的高度，相對炮管中心 */
  ground: number; deck: number;
  /** 底盤頭尾和半闊 */
  front: number; rear: number; half: number;
  bays: { zone: Slot; x0: number; x1: number }[];
  /** 炮尾後面的電源拖車 */
  trailer: { x0: number; x1: number; half: number; bed: number; z: number } | null;
  /** 甲板上的冷卻組佔用範圍 */
  cooling: { x0: number; x1: number } | null;
  stands: { zone: Slot; x: number; z: number }[];
}
type P2 = [number, number];
interface Ctx extends Rig { k: Kit; h: number; d: number }
/** 護套的半高、半闊 */
const dims = (t: number) => ({ h: [0.3, 0.3, 0.44, 0.58][t], d: [0.25, 0.25, 0.38, 0.5][t] });

// ---------- 結構件 ----------
/** 側面看是 p→q 的一塊板，闊度由 z0 到 z1；順時針數，厚度向內 */
function slab(p: P2, q: P2, z0: number, z1: number, t: number, mat: T.Material) {
  const dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy), m = box([l, t, z1 - z0], mat, [(p[0] + q[0]) / 2 + (dy / l) * t / 2, (p[1] + q[1]) / 2 - (dx / l) * t / 2, (z0 + z1) / 2]);
  m.rotation.z = Math.atan2(dy, dx);
  return m;
}
/** 側面輪廓的實心板，邊緣有斜切面 */
function cheek(poly: P2[], z: number, t: number, bevel: number, mat: T.Material) {
  return new T.Mesh(new T.ExtrudeGeometry(new T.Shape(poly.map(([x, y]) => new T.Vector2(x, y))), { depth: t, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 1 }).translate(0, 0, z - t / 2), mat);
}
/** 兩點之間的油壓桿：外筒和活塞 */
function ram(p: V3, q: V3, r: number, sleeve: T.Material = S.second) {
  const a = new T.Vector3(...p), b = new T.Vector3(...q), l = a.distanceTo(b), g = new T.Group();
  g.add(cyl(r * 0.6, l, S.iron), cyl(r, l * 0.58, sleeve, [0, -l * 0.19, 0]), cyl(r * 1.15, 0.05, S.trim, [0, l * 0.1, 0]));
  g.position.copy(a).add(b).multiplyScalar(0.5);
  g.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), b.sub(a).normalize());
  return g;
}
const tyre = (x: number, y: number, z: number, r: number) => [cyl(r, 0.2, M.rubber, [x, y, z], 'z', r, 20), cyl(r * 0.55, 0.22, S.iron, [x, y, z], 'z', r * 0.55, 10), cyl(r * 0.2, 0.26, S.trim, [x, y, z], 'z', r * 0.2, 8)];
const spoked = (x: number, y: number, z: number, r: number) => [torus(r - 0.05, 0.05, M.woodDark, [x, y, z]), torus(r, 0.022, S.iron, [x, y, z]), cyl(0.1, 0.18, S.iron, [x, y, z], 'z', 0.1, 10), ...range(5).map((i) => { const m = box([0.055, 2 * r - 0.1, 0.05], M.woodDark, [x, y, z]); m.rotation.z = (i * Math.PI) / 5; return m; })];
/** 外撐腳：由底盤伸出，油壓柱頂住地面 */
const outrigger = ({ ground, deck, half }: Ctx, x: number, s: number, reach = 0.5) => [box([0.2, 0.15, reach + 0.1], S.trim, [x, deck - 0.22, s * (half + reach / 2)]), ram([x, ground + 0.06, s * (half + reach)], [x, deck - 0.02, s * (half + reach)], 0.09), box([0.46, 0.07, 0.46], S.trim, [x, ground + 0.035, s * (half + reach)])];
const bag = (x: number, y: number, z: number, i: number, turn = 0) => { const m = new T.Mesh(new T.SphereGeometry(1, 9, 6), i % 3 ? M.concrete : M.concreteDark); m.scale.set(0.27, 0.11, 0.17); m.position.set(x, y, z); m.rotation.y = turn + ((i * 37) % 11) * 0.03 - 0.15; return m; };

/** 托架、耳軸座、俯仰油壓桿：炮管真正坐着的東西 */
function cradle(c: Ctx, wood = false) {
  const { k, h, d, len, deck, front } = c, under = -h - 0.03, main = wood ? M.woodDark : S.trim, tip = len * 0.56, pin = 0.42;
  k.add(cheek([[-0.35, under], [tip, under], [tip - 0.08, under - 0.12], [pin + 0.55, under - 0.17], [pin + 0.25, under - 0.34], [pin - 0.25, under - 0.34], [-0.35, under - 0.14]], 0, d * 1.15, 0.02, main));
  for (const z of mirror(d + 0.13)) k.add(cheek([[pin - 0.5, deck], [pin + 0.5, deck], [pin + 0.17, 0.02], [pin + 0.08, 0.15], [pin - 0.08, 0.15], [pin - 0.17, 0.02]], z, 0.09, 0.015, wood ? M.woodDark : S.main), cyl(0.12, 0.1, S.iron, [pin, 0, z + Math.sign(z) * 0.07], 'z', 0.12, 12));
  k.add(cyl(d + 0.36, 0.09, S.trim, [pin, deck + 0.045, 0], 'y', d + 0.3, 22), ram([front - 0.1, deck - 0.02, 0], [Math.min(tip - 0.15, front + 0.75), under - 0.1, 0], wood ? 0.05 : 0.09, wood ? M.steel : S.second));
}
/** 炮管上方的駐退筒 */
const recuperator = ({ k, h, d, len }: Ctx) => k.add(...mirror(d * 0.5).flatMap((z) => [cyl(0.075, Math.min(1.7, len * 0.36), S.second, [Math.min(1.7, len * 0.36) / 2 - 0.1, h + 0.07, z], 'x', 0.075, 12), cyl(0.04, 0.5, S.iron, [Math.min(1.7, len * 0.36) + 0.1, h + 0.07, z], 'x', 0.04, 8)]), box([0.1, 0.2, d * 1.6], S.trim, [0, h + 0.05, 0]), box([0.1, 0.2, d * 1.6], S.trim, [Math.min(1.7, len * 0.36) - 0.16, h + 0.05, 0]));

// ---------- 底盤：低身，電容和電源藏在側門後面 ----------
type Door = 'up' | 'down' | 'slide' | 'out' | 'louver' | 'turn';
function hull(c: Ctx, o: { door: Door; t: number; chamfer: number; flare?: number; planks?: boolean; wheels?: boolean; trim?: T.Material }) {
  const { k, ground, deck, front, rear, half: D, bays } = c, lo = ground + 0.1, sp = lo + 0.24, hi = deck - o.chamfer, flare = o.flare ?? 0;
  // 編號貼在最前那道門上，跟門一齊郁
  let host = new T.Group(), plateAt = [front - 0.9, 0.75];
  k.live.push(host);
  // 有零件的位置是門，其餘是死板
  const cells: { zone: Slot; a: number; b: number }[] = [];
  let x = rear;
  const fill = (to: number) => { if (to - x > 0.02) { const n = Math.max(1, Math.round((to - x) / 1)); for (const i of range(n)) cells.push({ zone: 'frame', a: x + ((to - x) * i) / n, b: x + ((to - x) * (i + 1)) / n }); } x = to; };
  for (const b of [...bays].sort((p, q) => p.x0 - q.x0)) {
    fill(b.x0);
    const n = Math.max(1, Math.round((b.x1 - b.x0) / 0.95));
    for (const i of range(n)) cells.push({ zone: b.zone, a: b.x0 + ((b.x1 - b.x0) * i) / n, b: b.x0 + ((b.x1 - b.x0) * (i + 1)) / n });
    x = b.x1;
  }
  fill(front);
  const low: P2[] = [[lo, D - 0.05 + flare], [sp, D + flare]], side: P2[] = [[sp + 0.012, D + flare], [hi, D], [deck, D - o.chamfer]];
  for (const { zone, a, b } of cells) {
    const w = b - a, m = (a + b) / 2, at = 0.26 * Math.min(1, Math.max(0, (m - rear) / (front - rear)));
    k.zone = zone;
    k.add(skin(low, o.t, a + 0.01, b - 0.01, o.trim ?? S.main), skin(flip([[lo, D - 0.05], [hi, D], [deck, D - o.chamfer]]), o.t, a + 0.01, b - 0.01, S.main));
    const face = [skin(side, o.t, a + 0.015, b - 0.015, S.main), ...(o.planks ? [a + 0.12, b - 0.12].map((q) => box([0.07, hi - sp, 0.03], M.woodDark, [q, (hi + sp) / 2, D + 0.02])) : [box([w * 0.34, 0.03, 0.035], S.trim, [m, hi - 0.09, D + 0.012]), ...[a + 0.09, b - 0.09].map((q) => bolt(q, sp + 0.08, D + flare + 0.012, 0.022))])];
    if (zone === 'frame') k.add(...face);
    else if (o.door === 'louver') { const n = 4, sh = (hi - sp) / n; k.add(skin([[hi, D], [deck, D - o.chamfer]], o.t, a + 0.015, b - 0.015, S.main)); for (const j of range(n)) { const y = sp + sh * (j + 0.5); k.hinge(at + j * 0.012, [m, y, D], { r: [-1.25, 0, 0] }, [box([w - 0.06, sh + 0.01, 0.025], S.main, [m, y, D])]); } }
    else plateAt = [a + 0.12, w - 0.24], host = k.hinge(at, ({ up: [m, deck, D - o.chamfer], down: [m, sp, D], slide: [m, sp, D], out: [m, sp, D], turn: [b, sp, D] } as Record<Door, V3>)[o.door as Exclude<Door, 'louver'>], ({ up: { r: [-1.45, 0, 0] }, down: { r: [1.75, 0, 0] }, slide: { p: [-w * 0.8, 0, 0.07] }, out: { p: [0, -0.24, 0.3] }, turn: { r: [0, 1.1, 0] } } as Record<string, { r?: V3; p?: V3 }>)[o.door], face);
  }
  k.zone = 'frame';
  // 甲板和頭尾
  k.add(box([front - rear, 0.05, 2 * (D - o.chamfer)], o.planks ? S.main : S.trim, [(front + rear) / 2, deck - 0.025, 0]), box([front - rear, 0.06, 2 * D - 0.12], S.trim, [(front + rear) / 2, lo + 0.02, 0]));
  const outline = [...low, ...side.slice(1), ...flip([[lo, D - 0.05], [hi, D], [deck, D - o.chamfer]])];
  for (const q of [rear + 0.01, front - 0.05]) k.add(new T.Mesh(new T.ExtrudeGeometry(new T.Shape(outline.map(([y, z]) => new T.Vector2(-z, y))), { depth: 0.045, bevelEnabled: false }).rotateY(Math.PI / 2).translate(q, 0, 0), S.main));
  // 車輪會遮住側門，就貼去炮管
  if (!o.planks && !o.wheels) k.board(host, plateAt[0], hi - 0.13, D + flare + 0.012, plateAt[1], hi - sp - 0.18);
}

// ---------- 炮塔：斜面裝甲包住炮尾和整形器，炮管由前面的窄縫伸出 ----------
/** poly 是側面輪廓，由後下角順時針數；gull：側甲揭起；slide：側甲向後滑 */
function house(c: Ctx, poly: P2[], o: { w: number; bevel: number; open: 'gull' | 'slide' | 'drop'; board: [number, number, number, number]; roof?: (y: number, x0: number, x1: number) => T.Object3D[] }) {
  const { k, h, d, deck } = c, W = Math.max(o.w, d + 0.24), slot = d + 0.09, t = 0.07, top = Math.max(...poly.map((p) => p[1]));
  k.zone = 'shaper';
  // 炮塔尾門：連斜面一塊向背面打開，彈芯和推桿由這裡進出
  const rear: T.Object3D[] = [];
  poly.forEach((p, i) => {
    const q = poly[i + 1];
    if (!q) return;
    const flat = p[1] > top - 0.01 && q[1] > top - 0.01, fwd = q[1] < p[1];
    if (flat) { k.hinge(0.3, [q[0], top, 0], { r: [0, 0, -0.3] }, [slab(p, q, -W, W, t, S.main), ...(o.roof?.(top, p[0], q[0]) ?? [])]); return; }
    if (!fwd) { rear.push(slab(p, q, -W, W, t, S.main)); return; }
    if (q[0] < 0.05) { k.add(slab(p, q, -W, W, t, S.main)); return; }
    // 前斜面：炮管以上是整塊，以下分左右兩塊
    const y = h + 0.12, cut = p[1] > y ? Math.min(1, (p[1] - y) / (p[1] - q[1])) : 0, m: P2 = [p[0] + (q[0] - p[0]) * cut, p[1] + (q[1] - p[1]) * cut];
    if (cut > 0) k.add(slab(p, m, -W, W, t, S.main));
    if (cut < 1) k.add(slab(m, q, slot, W, t, S.main), slab(m, q, -W, -slot, t, S.main), ...mirror(slot + 0.02).map((z) => slab(m, q, z - 0.02, z + 0.02, 0.16, S.trim)));
  });
  k.hinge(0.24, [poly[1][0], 0, -W], { r: [0, 1.95, 0] }, rear);
  for (const s of [1, -1]) {
    const z = s * (W + 0.02 + o.bevel), to: { r?: V3; p?: V3 } = o.open === 'gull' ? { r: [-s * 2.45, 0, 0], p: [0, 0.05, 0] } : o.open === 'slide' ? { p: [1.5, 0, s * 0.12] } : { r: [s * 1.4, 0, 0] };
    const inner = k.hinge(0.28, [0, o.open === 'drop' ? deck : top, s * W], to, [cheek(poly, z, 0.03, o.bevel, S.main), ...(s > 0 ? [box([o.board[2] * 0.9, 0.035, 0.03], S.second, [o.board[0] + o.board[2] / 2, o.board[1] - o.board[3] - 0.05, z + o.bevel + 0.02])] : [])]);
    if (s > 0) k.boards.unshift({ host: inner, x: o.board[0], y: o.board[1], z: z + o.bevel + 0.022, w: o.board[2], h: o.board[3] });
  }
  k.add(...mirror(W - 0.05).map((z) => box([0.1, 0.1, 0.1], M.lamp, [poly[0][0] + 0.12, deck + 0.12, z])));
  k.zone = 'frame';
}
/** 野戰炮盾：兩塊後傾鋼板，中間留縫 */
function shield(c: Ctx, w: number, top: number, low: number) {
  const { k, h, d } = c, x = 0.98, lean = 0.24, at = (y: number): P2 => [x - (y - low) * lean, y];
  for (const s of [1, -1]) {
    const z0 = s > 0 ? d + 0.06 : -w, z1 = s > 0 ? w : -d - 0.06;
    k.add(slab(at(top - 0.12), at(low), z0, z1, 0.045, S.main), ...[0.2, 0.75].flatMap((f) => [0.18, 0.82].map((g) => { const p = at(low + (top - low) * g); return cyl(0.026, 0.06, S.iron, [p[0] + 0.01, p[1], s * (d + 0.06 + (w - d - 0.06) * f)], 'x', 0.026, 6); })));
    const strut = ram([0.1, c.deck, s * (w - 0.18)], [at(top - 0.35)[0] - 0.03, top - 0.35, s * (w - 0.18)], 0.035, S.trim);
    k.add(strut);
  }
  k.add(slab(at(top), at(h + 0.08), -w * 0.72, w * 0.72, 0.045, S.main), slab([at(top)[0] - 0.2, top + 0.05], [at(top)[0], top], -w * 0.72, w * 0.72, 0.04, S.second));
}

// ---------- 炮管護套 ----------
interface Jacket { x0: number; x1: number; seg: number; shape: 'octa' | 'round' | 'sleek' | 'plank'; open: 'lift' | 'flap' | 'slide' | 'scale'; t: number; ring?: T.Material }
function jacket(c: Ctx, o: Jacket) {
  const { k, h, d } = c, n = Math.max(1, Math.round((o.x1 - o.x0) / o.seg)), w = (o.x1 - o.x0) / n;
  const taper = (x: number) => (o.shape === 'sleek' ? 1.14 - 0.26 * T.MathUtils.clamp((x - o.x0) / (o.x1 - o.x0), 0, 1) : 1);
  const arc = (a: number, b: number, m = 7): P2[] => range(m).map((i) => { const q = a + ((b - a) * i) / (m - 1); return [Math.sin(q) * h, Math.cos(q) * h * 0.94]; });
  // 正面、頂、底三塊的截面；背面照反
  const side: P2[] = o.shape === 'round' ? arc(-0.95, 1.15) : o.shape === 'plank' ? [[-h * 0.8, d], [h * 0.8, d]] : [[-h * 0.98, d * 0.62], [-h * 0.58, d], [h * 0.52, d]];
  const roof: P2[] = o.shape === 'round' ? arc(1.19, Math.PI - 1.19, 5) : o.shape === 'plank' ? [[h * 0.86, d + 0.03], [h * 0.86, -d - 0.03]] : o.shape === 'sleek' ? [[h * 0.56, d * 0.98], [h * 0.95, d * 0.5], [h * 1.08, 0], [h * 0.95, -d * 0.5], [h * 0.56, -d * 0.98]] : [[h * 0.56, d], [h, d * 0.56], [h, -d * 0.56], [h * 0.56, -d]];
  for (const i of range(n)) {
    const a = o.x0 + w * i, b = a + w, m = (a + b) / 2, at = n > 1 ? i / (n - 1) : 0, f = taper(m), gap = 0.012;
    const e = o.open === 'scale' ? b + 0.03 : b - gap;
    const to = (s: number): { r?: V3; p?: V3 } => ({ lift: { p: [0, -0.02, s * 0.13] }, flap: { r: [-s * 1.05, 0, 0] }, slide: { p: [-w * 0.42, 0, s * 0.05] }, scale: { r: [0, -s * 0.3, 0], p: [0, 0, s * 0.06] } } as Record<string, { r?: V3; p?: V3 }>)[o.open];
    const pin = (s: number): V3 => (o.open === 'flap' ? [m, h * 0.8, s * d * 0.8] : [a, 0, s * d * taper(a)]);
    const front = k.hinge(at, pin(1), to(1), [skin(side, o.t, a + gap, e, S.main, taper), ...(o.shape === 'plank' ? [a + 0.1, b - 0.1].map((q) => box([0.06, h * 1.6, 0.03], S.iron, [q, 0, d + 0.015])) : o.shape === 'octa' ? [a + 0.09, b - 0.09].flatMap((q) => [-h * 0.42, h * 0.38].map((y) => bolt(q, y, d + 0.01, 0.024))) : [])]);
    k.hinge(at, pin(-1), to(-1), [skin(flip(side), o.t, a + gap, e, S.main, taper)]);
    k.hinge(at + 0.03, [a, h * f, 0], ({ lift: { p: [0, 0.17, 0] }, flap: { p: [0, 0.1, 0] }, slide: { p: [-w * 0.42, 0.05, 0] }, scale: { r: [0, 0, 0.26], p: [0, 0.05, 0] } } as Record<string, { r?: V3; p?: V3 }>)[o.open], [skin(roof, o.t, a + gap, e, S.main, taper), ...(o.open === 'lift' ? rods([m], mirror(d * 0.36), h - 0.02, 0.2) : []), ...(o.shape === 'sleek' ? [skin([[h * 1.09, 0.04], [h * 1.14, 0], [h * 1.09, -0.04]], 0.03, a + 0.08, e - 0.1, S.second, taper)] : [])]);
    if (o.ring) k.add(...(o.shape === 'round' ? [cyl(h + 0.035, 0.09, o.ring, [a, 0, 0], 'x', h + 0.035, 20)] : hoop(a, h * 0.985 * taper(a), d * 0.985 * taper(a), 0.05, 0.06, o.ring)));
    const bh = o.shape === 'round' ? h * 0.7 : h * 0.86;
    k.board(front, a + 0.13, bh / 2 - 0.02, (o.shape === 'round' ? h * 0.94 : d) * taper(a) + 0.008, w - 0.26, bh);
  }
  if (o.ring) k.add(...(o.shape === 'round' ? [cyl(h + 0.035, 0.09, o.ring, [o.x1, 0, 0], 'x', h + 0.035, 20)] : hoop(o.x1, h * 0.985 * taper(o.x1), d * 0.985 * taper(o.x1), 0.05, 0.07, o.ring)));
  // 護套入面的發光線圈，一開就見到
  const [rh, rd] = o.shape === 'plank' ? [0.72, 0.9] : [0.76, 0.76];
  for (let x = o.x0 + 0.12, i = 0; x < o.x1 - 0.05; x += 0.15, i++) k.add(...hoop(x, h * rh * taper(x), d * rd * taper(x), 0.03, i % 2 ? 0.04 : 0.065, i % 2 ? M.lamp : M.copper));
}

// ---------- 九款 ----------
const CARRIAGES: Record<string, (c: Ctx) => void> = {
  /** 木炮車：大木輪、木箱底盤、木夾板 */
  trestle(c) {
    const { k, ground, half, rear, len, deck } = c;
    hull(c, { door: 'up', t: 0.045, chamfer: 0.02, planks: true });
    cradle(c, true);
    for (const z of mirror(half + 0.13)) k.add(...spoked(0.42, ground + 0.72, z, 0.72), ...spoked(rear + 0.5, ground + 0.42, z, 0.42));
    k.add(cyl(0.05, 2 * half + 0.3, S.iron, [0.42, ground + 0.72, 0], 'z', 0.05, 8), box([0.7, 0.12, 0.16], M.woodDark, [rear - 0.3, ground + 0.3, 0]), torus(0.09, 0.025, S.iron, [rear - 0.7, ground + 0.3, 0], 'y'));
    const pole = cyl(0.018, 1.3, S.iron, [rear + 0.15, deck + 0.65, -half + 0.15]), flag = plate(0.42, 0.26, 0.02, S.second, [rear - 0.07, deck + 1.13, -half + 0.15], 0.03);
    k.add(pole, flag);
    jacket(c, { x0: 0.75, x1: len * 0.82, seg: 0.85, shape: 'plank', open: 'flap', t: 0.04, ring: S.iron });
  },
  /** 鐵皮野戰炮：斜炮盾、膠輪、圓鐵皮護套 */
  bench2(c) {
    const { k, ground, half, rear, len, h } = c;
    hull(c, { door: 'up', t: 0.03, chamfer: 0.06, wheels: true });
    cradle(c);
    for (const z of mirror(half + 0.14)) k.add(...tyre(0.42, ground + 0.44, z, 0.44), ...tyre(rear + 0.45, ground + 0.3, z, 0.3), box([1.1, 0.04, 0.3], S.second, [0.42, ground + 0.93, z]));
    shield(c, half + 0.12, h + 0.42, c.deck + 0.1);
    jacket(c, { x0: 1.12, x1: len * 0.84, seg: 0.8, shape: 'round', open: 'flap', t: 0.025, ring: S.second });
  },
  /** 沙包陣地：低矮炮盾、沙包圍邊 */
  sandbag(c) {
    const { k, ground, half, rear, front, len, h } = c;
    hull(c, { door: 'down', t: 0.03, chamfer: 0.08 });
    cradle(c);
    shield(c, half + 0.3, h + 0.34, c.deck - 0.1);
    recuperator(c);
    const n = Math.round((front - rear + 0.5) / 0.46);
    for (const s of [1, -1]) for (const r of range(s > 0 ? 1 : 3)) for (const i of range(n)) k.add(bag(rear + (i + 0.5) * 0.46 + (r % 2) * 0.2, ground + 0.09 + r * 0.17, s * (half + 0.24), i + r));
    for (const r of range(3)) for (const i of range(5 - r)) k.add(bag(front + 0.25 + r * 0.03, ground + 0.09 + r * 0.17, (i - (4 - r) / 2) * 0.46, i + r, Math.PI / 2));
    jacket(c, { x0: 1.75, x1: Math.max(2.1, len * 0.7), seg: 0.8, shape: 'octa', open: 'flap', t: 0.025, ring: S.trim });
  },
  /** 試驗炮床：炮管外露，充電時夾臂逐個鎖緊 */
  welded(c) {
    const { k, ground, half, rear, front, len, h, d, deck } = c;
    hull(c, { door: 'down', t: 0.035, chamfer: 0.03 });
    cradle(c);
    recuperator(c);
    for (const z of mirror(half + 0.09)) k.add(box([front - rear + 0.5, 0.05, 0.22], S.main, [(front + rear) / 2, ground + 0.03, z]), box([front - rear + 0.5, 0.2, 0.05], S.main, [(front + rear) / 2, ground + 0.14, z]), box([front - rear + 0.5, 0.05, 0.22], S.main, [(front + rear) / 2, ground + 0.25, z]));
    // 炮尾防滾架
    // 正面那側留空，彈芯由那裡送入
    for (const x of [-1.35, -0.26]) k.add(...(x > -1 ? mirror(half - 0.12) : [0.12 - half]).map((z) => box([0.09, h + 0.35 - deck, 0.09], S.main, [x, (h + 0.35 + deck) / 2, z])), box([0.09, 0.09, 2 * half - 0.15], S.main, [x, h + 0.35, 0]));
    k.add(...mirror(half - 0.12).map((z) => box([1.12, 0.09, 0.09], S.main, [-0.835, h + 0.35, z])));
    const n = Math.max(2, Math.round((len - 1.3) / 0.62));
    range(n).forEach((i) => {
      const x = 1.0 + ((len - 1.35) * i) / (n - 1), at = i / (n - 1);
      for (const s of [1, -1]) k.hinge(at, [x, -h, s * (d + 0.05)], { r: [s * 0.62, 0, 0], clamp: true }, [box([0.13, h * 1.9, 0.08], S.main, [x, 0.02, s * (d + 0.03)]), box([0.13, 0.09, d * 0.7], S.main, [x, h - 0.02, s * d * 0.72]), cyl(0.045, 0.06, S.second, [x, h * 0.5, s * (d + 0.08)], 'z', 0.045, 8)]);
      k.add(box([0.16, 0.08, 2 * d + 0.16], S.trim, [x, -h - 0.02, 0]));
    });
  },
  /** 拖車炮：參考 Blitzer，圓筒炮管、炮尾法蘭外露 */
  truck(c) {
    const { k, ground, half, rear, front, len, h, deck } = c;
    hull(c, { door: 'louver', t: 0.04, chamfer: 0.05, wheels: true, trim: S.second });
    cradle(c);
    const wheels = Math.max(2, Math.min(5, Math.round((front - rear) / 0.95)));
    for (const i of range(wheels)) for (const z of mirror(half + 0.1)) k.add(...tyre(rear + 0.42 + i * 0.68, ground + 0.3, z, 0.3), box([0.6, 0.04, 0.26], S.trim, [rear + 0.42 + i * 0.68, ground + 0.64, z]));
    for (const s of [1, -1]) k.add(...outrigger(c, front - 0.18, s, 0.42));
    k.add(box([0.7, 0.1, 0.5], S.trim, [rear - 0.3, ground + 0.55, 0]), cyl(0.09, 0.2, S.iron, [rear - 0.55, ground + 0.62, 0]));
    house(c, [[-1.4, deck], [-1.4, h * 0.5], [-1.22, h + 0.12], [-0.24, h + 0.12], [-0.1, h * 0.6], [-0.1, deck]], { w: half - 0.18, bevel: 0.05, open: 'gull', board: [-1.26, h * 0.35, 0.8, 0.5] });
    // 排氣管只放背面，正面要送彈
    k.add(...[0.3 - half].flatMap((z) => [cyl(0.05, 0.75, S.iron, [-1.55, deck + 0.75, z], 'y', 0.05, 10), cyl(0.065, 0.3, S.trim, [-1.55, deck + 0.6, z], 'y', 0.065, 10)]));
    jacket(c, { x0: 0.75, x1: len * 0.88, seg: 0.95, shape: 'round', open: 'slide', t: 0.04, ring: S.second });
  },
  /** 重型陣地炮：四腳外撐，角形炮塔 */
  pile(c) {
    const { k, front, rear, half, len, h, deck } = c;
    hull(c, { door: 'out', t: 0.06, chamfer: 0.12 });
    cradle(c);
    for (const s of [1, -1]) for (const x of [rear + 0.25, front - 0.2]) k.add(...outrigger(c, x, s, 0.6));
    house(c, [[-1.38, deck], [-1.52, -0.1], [-1.2, h + 0.24], [-0.1, h + 0.24], [0.62, h * 0.2], [0.5, deck]], { w: half - 0.1, bevel: 0.09, open: 'drop', board: [-1.2, h * 0.5, 1.15, 0.62], roof: (y, a, b) => [box([(b - a) * 0.55, 0.06, half * 0.7], S.trim, [(a + b) / 2, y + 0.02, 0]), box([(b - a) * 0.4, 0.03, 0.07], M.lamp, [(a + b) / 2, y + 0.06, 0])] });
    jacket(c, { x0: 0.85, x1: len * 0.8, seg: 0.95, shape: 'octa', open: 'slide', t: 0.05, ring: S.trim });
  },
  /** 要塞炮：混凝土炮座、低身楔形炮塔 */
  plinth(c) {
    const { k, ground, front, rear, half, len, h, d, deck } = c;
    hull(c, { door: 'up', t: 0.08, chamfer: 0.16, flare: 0.05 });
    cradle(c);
    k.add(box([front - rear + 0.5, 0.16, 2 * half + 0.6], M.concrete, [(front + rear) / 2, ground + 0.08, 0]), box([front - rear + 0.8, 0.06, 2 * half + 0.95], M.concreteDark, [(front + rear) / 2, ground + 0.03, 0]));
    const y = h + 0.3;
    house(c, [[-1.3, deck], [-1.75, -0.25], [-1.3, y], [-0.25, y], [1.05, -0.2], [0.75, deck]], { w: half - 0.02, bevel: 0.16, open: 'gull', board: [-1.32, h * 0.55, 1.2, 0.62], roof: (q, a, b) => [cyl(0.26, 0.07, S.trim, [a + 0.32, q + 0.02, half * 0.4], 'y', 0.24, 14), box([0.3, 0.16, 0.24], S.main, [b - 0.3, q + 0.07, -half * 0.4]), box([0.02, 0.07, 0.16], M.lamp, [b - 0.14, q + 0.08, -half * 0.4])] });
    k.add(...mirror(d + 0.3).flatMap((z) => range(3).map((i) => { const m = cyl(0.045, 0.2, S.trim, [1.0 - i * 0.02, -0.1 - i * 0.13, z + Math.sign(z) * i * 0.06], 'x', 0.045, 8); m.rotation.z -= 0.35; return m; })));
    jacket(c, { x0: 1.1, x1: len * 0.86, seg: 1.05, shape: 'octa', open: 'lift', t: 0.07, ring: S.second });
  },
  /** 艦炮：參考日本飛鳥號試驗艦的斜面炮塔和八角護套 */
  dock(c) {
    const { k, front, rear, half, len, h, deck, ground } = c;
    hull(c, { door: 'slide', t: 0.05, chamfer: 0.04, trim: S.second });
    cradle(c);
    const y = h + 0.42;
    house(c, [[-1.55, deck], [-1.55, h * 0.75], [-1.2, y], [-0.42, y], [1.0, deck + 0.22], [1.0, deck]], { w: half - 0.1, bevel: 0.08, open: 'slide', board: [-1.38, h * 0.55, 1.15, 0.64], roof: (q, a, b) => [cyl(0.02, 0.6, S.iron, [a + 0.2, q + 0.3, -0.3], 'y', 0.02, 6), box([0.05, 0.1, 0.62], S.iron, [a + 0.2, q + 0.5, -0.3]), new T.Mesh(new T.SphereGeometry(0.17, 12, 8), M.cream).translateX(b - 0.25).translateY(q + 0.12).translateZ(0.3)] });
    k.add(cyl(half + 0.02, 0.1, S.second, [-0.25, deck + 0.03, 0], 'y', half - 0.03, 28), box([front - rear + 0.7, 0.07, 2 * half + 0.8], M.concreteDark, [(front + rear) / 2, ground + 0.035, 0]));
    // 尾甲板欄杆
    const end = -1.75;
    if (end - rear > 0.4) for (const z of mirror(half - 0.07)) k.add(...[0.18, 0.34].map((q) => cyl(0.013, end - rear, S.iron, [(end + rear) / 2, deck + q, z], 'x', 0.013, 6)), ...range(Math.round((end - rear) / 0.4) + 1).map((i, _, l) => cyl(0.015, 0.36, S.iron, [rear + 0.03 + ((end - rear - 0.06) * i) / (l.length - 1), deck + 0.18, z], 'y', 0.015, 6)));
    jacket(c, { x0: 0.75, x1: len * 0.93, seg: 1.05, shape: 'octa', open: 'lift', t: 0.05, ring: S.trim });
  },
  /** 流線炮：碳纖鱗片、油壓腳、分叉炮口 */
  hydraulic(c) {
    const { k, ground, front, rear, half, len, h, d, deck } = c;
    hull(c, { door: 'turn', t: 0.05, chamfer: 0.18, flare: 0.03 });
    cradle(c);
    for (const s of [1, -1]) for (const x of [rear + 0.35, front - 0.3]) k.add(ram([x, ground + 0.08, s * (half + 0.62)], [x, deck - 0.2, s * (half - 0.05)], 0.1), box([0.5, 0.08, 0.4], S.trim, [x, ground + 0.04, s * (half + 0.64)]));
    for (const z of mirror(half + 0.05)) k.add(box([front - rear - 0.1, 0.035, 0.03], M.lamp, [(front + rear) / 2, ground + 0.36, z]));
    const y = h + 0.2;
    house(c, [[-1.35, deck], [-1.95, h * 0.45], [-1.3, y], [-0.35, y], [1.25, h * 0.15], [1.35, -h * 0.5], [0.8, deck]], { w: half - 0.16, bevel: 0.15, open: 'gull', board: [-1.35, h * 0.45, 1.1, 0.58], roof: (q, a, b) => mirror(half * 0.45).map((z) => { const m = cheek([[a + 0.05, q - 0.03], [b - 0.35, q - 0.03], [a - 0.1, q + 0.34], [a - 0.3, q + 0.34]], z, 0.04, 0.01, S.second); return m; }) });
    jacket(c, { x0: 1.3, x1: len * 0.9, seg: 0.85, shape: 'sleek', open: 'scale', t: 0.045 });
    // 分叉炮口
    for (const s of [1, -1]) k.add(cheek([[len * 0.9, 0.06], [len + 0.1, 0.1], [len + 0.55, 0.13], [len + 0.4, h * 0.62], [len * 0.9, h * 0.86]].map(([x, q]) => [x, q * s] as P2), 0, d * 0.9, 0.03, S.main), box([0.42, 0.03, d * 0.92], M.lamp, [len + 0.28, s * 0.11, 0]));
  },
};

/** 冷卻組的護欄和散熱格柵 */
function coolingRack({ k, deck, half }: Ctx, { x0, x1 }: { x0: number; x1: number }) {
  k.zone = 'cooling';
  const w = x1 - x0, c = (x0 + x1) / 2, z = half - 0.1;
  k.add(...mirror(z).flatMap((q) => [box([w, 0.16, 0.045], S.main, [c, deck + 0.1, q]), box([w, 0.045, 0.05], S.second, [c, deck + 0.42, q])]), ...[x0 + 0.03, x1 - 0.03].flatMap((x) => [...mirror(z).map((q) => box([0.06, 0.44, 0.06], S.trim, [x, deck + 0.22, q])), box([0.05, 0.05, 2 * z], S.trim, [x, deck + 0.42, 0])]));
}
/** 彈藥車：電樞和彈芯，漆成同色 */
function ammo({ k, ground }: Ctx, s: Rig['stands'][number]) {
  k.zone = s.zone;
  const y = ground + 0.5, w = 0.84;
  k.add(...mirror(0.32).map((z) => plate(w, 0.26, 0.05, S.main, [s.x, y, s.z + z], 0.06)), ...mirror(w / 2 - 0.03).map((x) => box([0.05, 0.26, 0.64], S.main, [s.x + x, y, s.z])), box([w * 0.6, 0.04, 0.02], S.second, [s.x, y, s.z + 0.35]),
    ...mirror(w / 2 - 0.1).flatMap((x) => mirror(0.26).flatMap((z) => [box([0.05, 0.3, 0.05], S.trim, [s.x + x, y - 0.24, s.z + z]), cyl(0.09, 0.05, M.rubber, [s.x + x, ground + 0.09, s.z + z], 'z', 0.09, 10)])));
}

/** 電源拖車：平板、矮圍欄、車輪和拖桿，漆成同色 */
function wagon({ k, ground, rear }: Ctx, { x0, x1, half, bed, z: mid }: NonNullable<Rig['trailer']>) {
  k.zone = 'power';
  const w = x1 - x0, m = (x0 + x1) / 2, axles = Math.max(2, Math.round(w / 1.1));
  k.add(box([w, 0.06, 2 * half], S.trim, [m, bed - 0.03, mid]), ...mirror(half - 0.02).map((z) => plate(w + 0.04, 0.16, 0.05, S.main, [m, bed - 0.05, mid + z], 0.03)), ...[x0, x1].map((x) => box([0.05, 0.16, 2 * half - 0.06], S.main, [x, bed - 0.05, mid])), box([w * 0.7, 0.03, 0.02], S.second, [m, bed - 0.05, mid + half + 0.01]));
  for (const i of range(axles)) for (const z of mirror(half - 0.14)) { const x = x0 + 0.26 + ((w - 0.52) * i) / (axles - 1); k.add(cyl(0.15, 0.12, M.rubber, [x, ground + 0.15, mid + z], 'z', 0.15, 14), cyl(0.07, 0.14, S.second, [x, ground + 0.15, mid + z], 'z', 0.07, 8)); }
  // 後面和尾端有圍欄，正面留空
  k.add(...[0.2, 0.38].map((q) => cyl(0.014, w, S.iron, [m, bed + q, mid - half + 0.03], 'x', 0.014, 6)), ...range(axles + 1).map((i) => cyl(0.018, 0.42, S.iron, [x0 + 0.03 + ((w - 0.06) * i) / axles, bed + 0.21, mid - half + 0.03], 'y', 0.018, 6)));
  for (const s of [1, -1]) k.add(cable([[x1, bed - 0.06, mid + s * half * 0.6], [rear - 0.45, ground + 0.32, mid * 0.45]], S.iron, 0.028));
  k.add(cable([[rear - 0.45, ground + 0.32, mid * 0.45], [rear + 0.05, ground + 0.32, 0]], S.iron, 0.035));
}

export function buildShell(id: string, rig: Rig): Shell {
  const k = new Kit(), c: Ctx = { ...rig, k, ...dims(rig.tier) };
  // 充電次序：底盤、炮塔，然後沿炮管去到炮口
  const arm = (from: number) => { for (const m of k.moving.slice(from)) if (m.zone === 'frame') { m.zone = 'rail'; m.at = 0.34 + 0.66 * m.at; } else m.breech = m.zone === 'shaper'; };
  CARRIAGES[id](c);
  arm(0);
  if (!k.moving.some((m) => m.breech)) for (const m of k.moving) m.breech = m.zone === 'rail' && m.at < 0.36 && !m.clamp;
  if (rig.cooling) coolingRack(c, rig.cooling);
  for (const s of rig.stands) ammo(c, s);
  if (rig.trailer) wagon(c, rig.trailer);
  const group = new T.Group();
  for (const [slot, items] of k.fixed) { const g = new T.Group(); g.userData.slot = slot; g.add(...bake(items)); group.add(g); }
  group.add(...k.live);
  group.position.y = -rig.ground;
  return { group, moving: k.moving, boards: k.boards, loose: ['trestle', 'bench2', 'sandbag'].includes(id), fresh: true };
}
