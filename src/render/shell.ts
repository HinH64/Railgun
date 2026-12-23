// 炮架的外殼：九款各有外形和動作。每塊殼板有自己的鉸鏈和彈簧，由炮尾到炮口依次開合。
// 座標以炮管中心為原點，炮口朝 +X，正面朝 +Z；整個外殼會放在 y = AXIS。
import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { M, box, cyl, torus } from './kit';
import { S, TILE, type Board } from './paint';
import type { Slot } from '../sim/parts';

export type V3 = [number, number, number];
interface Moving {
  /** 揀這個部件時會打開 */
  zone: Slot;
  /** 裝彈時會打開 */
  breech: boolean;
  g: T.Group; home: V3; r: V3; p: V3;
  /** 在炮管上的次序 0..1 */
  at: number;
  /** 平時打開，充電時才合上（夾臂） */
  clamp: boolean;
  x: number; v: number;
}
export interface Shell {
  group: T.Group; moving: Moving[]; boards: Board[];
  /** 充電時只會震，開炮一刻才彈開 */
  loose: boolean;
  fresh: boolean;
}

// ---------- 積木 ----------
const dims = (tier: number) => ({ h: [0.36, 0.36, 0.56, 0.78][tier], d: [0.28, 0.28, 0.44, 0.66][tier] });
export const mirror = (z: number) => [1, -1].map((s) => s * z);
export const range = (n: number) => Array.from({ length: n }, (_, i) => i);

/** 由輪廓拉長的板。profile 是外面的 [y, z]，由正面底部數到背面；厚度向內 */
export function skin(profile: [number, number][], t: number, x0: number, x1: number, mat: T.Material, taper: (x: number) => number = () => 1) {
  const n = profile.length, normals = range(n - 1).map((i) => { const dy = profile[i + 1][0] - profile[i][0], dz = profile[i + 1][1] - profile[i][1], l = Math.hypot(dy, dz); return [dz / l, -dy / l]; });
  const inner = profile.map(([y, z], i) => {
    const a = normals[Math.max(0, i - 1)], b = normals[Math.min(n - 2, i)], m = [a[0] + b[0], a[1] + b[1]], k = (2 * t) / Math.max(0.8, m[0] ** 2 + m[1] ** 2);
    return [y + m[0] * k, z + m[1] * k] as [number, number];
  });
  const b = Math.min(0.012, t * 0.3), shape = new T.Shape([...profile, ...inner.reverse()].map(([y, z]) => new T.Vector2(-z, y)));
  const geo = new T.ExtrudeGeometry(shape, { depth: x1 - x0 - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 1, curveSegments: 1 });
  geo.rotateY(Math.PI / 2).translate(x0 + b, 0, 0);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) { const k = taper(p.getX(i)); p.setY(i, p.getY(i) * k); p.setZ(i, p.getZ(i) * k); }
  return new T.Mesh(geo, mat);
}
export const flip = (p: [number, number][]) => p.map(([y, z]) => [y, -z] as [number, number]).reverse();

/** 切角鋼板，面向 +Z */
export function plate(w: number, h: number, t: number, mat: T.Material, at: V3, cut = 0.05) {
  const x = w / 2, y = h / 2, b = Math.min(0.012, t * 0.3);
  const s = new T.Shape([[-x + cut, -y], [x - cut, -y], [x, -y + cut], [x, y - cut], [x - cut, y], [-x + cut, y], [-x, y - cut], [-x, -y + cut]].map(([a, c]) => new T.Vector2(a, c)));
  const m = new T.Mesh(new T.ExtrudeGeometry(s, { depth: t - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 1 }).translate(0, 0, b - t / 2), mat);
  m.position.set(...at);
  return m;
}
/** 圍住炮管的方框 */
const hoop = (x: number, h: number, d: number, t: number, w: number, mat: T.Material) => [
  box([w, t, 2 * d], mat, [x, h - t / 2, 0]), box([w, t, 2 * d], mat, [x, -h + t / 2, 0]), box([w, 2 * h, t], mat, [x, 0, d - t / 2]), box([w, 2 * h, t], mat, [x, 0, -d + t / 2])];
export const bolt = (x: number, y: number, z: number, r = 0.028) => cyl(r, 0.03, S.iron, [x, y, z], 'z', r, 6);
/** 升降桿：合上時藏在裡面 */
export const rods = (xs: number[], zs: number[], top: number, len: number) => xs.flatMap((x) => zs.map((z) => cyl(0.032, len, S.iron, [x, top - len / 2, z], 'y', 0.032, 8)));
export const beam = (len: number, s: number, mat: T.Material, at: V3) => [box([len, s, s * 0.28], mat, at), ...[-1, 1].map((k) => box([len, s * 0.2, s], mat, [at[0], at[1] + (k * s) / 2, at[2]]))];

const A = new T.Vector3(), B = new T.Vector3(), C = new T.Vector3();
/** 同一塊殼板內的積木按材質合併，減少繪圖次數；主色按位置鋪貼圖，花紋才會跨板連續 */
function bake(items: T.Object3D[]): T.Mesh[] {
  const by = new Map<T.Material, T.BufferGeometry[]>(), root = new T.Group();
  root.add(...items);
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    const m = o as T.Mesh;
    if (!m.isMesh) return;
    const src = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    for (const k of Object.keys(src.attributes)) if (!['position', 'normal', 'uv'].includes(k)) src.deleteAttribute(k);
    src.applyMatrix4(m.matrixWorld);
    m.geometry.dispose();
    const mat = m.material as T.Material;
    if (mat === S.main) {
      const p = src.attributes.position, uv = src.attributes.uv;
      for (let i = 0; i < p.count; i += 3) {
        A.fromBufferAttribute(p, i); B.fromBufferAttribute(p, i + 1); C.fromBufferAttribute(p, i + 2);
        const n = B.clone().sub(A).cross(C.clone().sub(A)).normalize(), top = Math.abs(n.y) > 0.75;
        [A, B, C].forEach((q, k) => uv.setXY(i + k, q.x / TILE, (top ? q.z : q.y) / TILE + 0.5));
      }
    }
    by.set(mat, [...(by.get(mat) ?? []), src]);
  });
  return [...by].map(([mat, list]) => {
    const m = new T.Mesh(mergeGeometries(list), mat);
    for (const g of list) g.dispose();
    // 螺絲、燈條和飾邊的影看不出來，慳返
    m.castShadow = mat === S.main || mat === S.trim || mat === M.woodDark || mat === M.concrete;
    m.receiveShadow = true;
    return m;
  });
}

export class Kit {
  fixed = new Map<Slot, T.Object3D[]>();
  /** 正在砌哪個部件的艙體；點中它就等於揀那個部件 */
  zone: Slot = 'frame';
  live: T.Object3D[] = [];
  moving: Moving[] = [];
  boards: Board[] = [];
  add(...o: T.Object3D[]) { const list = this.fixed.get(this.zone); if (list) list.push(...o); else this.fixed.set(this.zone, o); }
  /** 會動的殼板：pivot 是鉸鏈位置，r / p 是打開後的轉角和位移。傳回可貼標記的座標系 */
  hinge(at: number, pivot: V3, to: { r?: V3; p?: V3; clamp?: boolean }, items: T.Object3D[]) {
    const g = new T.Group(), inner = new T.Group();
    g.position.set(...pivot);
    inner.position.set(-pivot[0], -pivot[1], -pivot[2]);
    inner.add(...bake(items));
    g.add(inner);
    this.live.push(g);
    g.userData.slot = this.zone;
    this.moving.push({ zone: this.zone, breech: false, g, home: pivot, r: to.r ?? [0, 0, 0], p: to.p ?? [0, 0, 0], at, clamp: !!to.clamp, x: 0, v: 0 });
    return inner;
  }
  board(host: T.Object3D, x: number, y: number, z: number, w: number, h: number) { this.boards.push({ host, x, y, z, w, h }); }
}

interface Ctx { k: Kit; len: number; h: number; d: number; x0: number; x1: number; ground: number; segs: { a: number; b: number; c: number; w: number; at: number }[] }

// ---------- 九款外殼 ----------
const SHELLS: Record<string, (c: Ctx) => void> = {
  /** 木板箱：每節一個木箱，箱蓋向後掀，箱邊向外跌 */
  trestle({ k, h, d, segs, x0, x1, len }) {
    const lo = -h * 0.72, hi = h * 0.95, th = (hi - lo) / 3;
    for (const { a, b, c, w, at } of segs) {
      const side = (s: number) => [...range(3).map((i) => box([w - 0.05, th - 0.018, 0.045], S.main, [c + (i % 2 ? 0.012 : -0.008), lo + th * (i + 0.5), s * d])),
        ...[a + 0.1, b - 0.1].flatMap((x) => [box([0.07, hi - lo + 0.03, 0.03], M.woodDark, [x, (hi + lo) / 2, s * (d + 0.036)]), ...[0.2, 0.5, 0.8].map((f) => cyl(0.013, 0.012, S.iron, [x, lo + (hi - lo) * f, s * (d + 0.055)], 'z', 0.013, 6))])];
      const front = k.hinge(at, [c, lo, d], { r: [0.62, 0, 0] }, side(1));
      k.hinge(at, [c, lo, -d], { r: [-0.35, 0, 0] }, side(-1));
      k.hinge(at, [c, hi, -d], { r: [-1.25, 0, 0] }, [...range(3).map((i) => box([w - 0.04, 0.04, (2 * d) / 3 + 0.01], S.main, [c + (i % 2 ? -0.01 : 0.01), hi + 0.03, -d + ((2 * d) / 3) * (i + 0.5)])),
        ...[a + 0.16, b - 0.16].map((x) => box([0.07, 0.035, 2 * d + 0.02], M.woodDark, [x, hi + 0.065, 0]))]);
      k.board(front, a + 0.17, hi - 0.03, d + 0.026, w - 0.34, hi - lo - 0.06);
    }
    for (const x of [x0, ...segs.map((s) => s.b)]) k.add(...mirror(d).map((z) => box([0.05, hi - lo + 0.1, 0.07], M.woodDark, [x, (hi + lo) / 2, z])), box([0.06, 0.06, 2 * d], M.woodDark, [x, lo - 0.02, 0]));
    // 小旗
    k.add(cyl(0.014, 0.75, M.woodDark, [x1, hi + 0.38, -d]), new T.Mesh(new T.ExtrudeGeometry(new T.Shape([[0, 0.12], [0, -0.12], [-0.42, 0]].map(([x, y]) => new T.Vector2(x, y))), { depth: 0.012, bevelEnabled: false }).translate(x1, hi + 0.62, -d), S.second));
    k.add(box([0.03, 0.03, 2 * d], S.iron, [len, h * 0.95, 0]));
  },
  /** 鐵皮罩：半圓坑鐵，像 BBQ 爐蓋一樣向後掀 */
  bench2({ k, h, d, segs, x0, len }) {
    const lo = -h * 0.72, y0 = h * 0.12, R = d + 0.03, arc = (r: number, from = 0, to = 1) => range(9).map((i) => { const t = (from + ((to - from) * i) / 8) * Math.PI; return [y0 + Math.sin(t) * (h - y0 + 0.08 + r - R), Math.cos(t) * r] as [number, number]; });
    for (const { a, b, c, w, at } of segs) {
      const n = Math.max(3, Math.round(w / 0.13));
      k.hinge(at, [c, y0, -R], { r: [-1.15, 0, 0] }, [skin(arc(R), 0.025, a + 0.015, b - 0.015, S.main), ...range(n).map((i) => { const x = a + 0.05 + ((w - 0.1) * i) / (n - 1); return skin(arc(R + 0.022), 0.03, x - 0.022, x + 0.022, i === 0 || i === n - 1 ? S.second : S.main); }),
        box([0.2, 0.03, 0.03], S.trim, [c, y0 + 0.07, R + 0.055]), ...[-0.09, 0.09].map((x) => box([0.025, 0.03, 0.06], S.trim, [c + x, y0 + 0.07, R + 0.03]))]);
      const front = k.hinge(at, [c, lo, R], { r: [0.75, 0, 0] }, [plate(w - 0.03, y0 - lo, 0.03, S.main, [c, (y0 + lo) / 2, R], 0.02), ...[a + 0.07, b - 0.07].flatMap((x) => [lo + 0.05, y0 - 0.05].map((y) => bolt(x, y, R + 0.02, 0.018)))]);
      k.add(plate(w - 0.03, y0 - lo, 0.03, S.main, [c, (y0 + lo) / 2, -R], 0.02));
      k.board(front, a + 0.12, y0 - 0.015, R + 0.018, w - 0.24, y0 - lo - 0.03);
    }
    for (const x of [x0, ...segs.map((s) => s.b)]) k.add(...mirror(R).map((z) => box([0.04, y0 - lo + 0.05, 0.05], S.trim, [x, (y0 + lo) / 2, z])));
    // 煙囪和炮口喇叭
    k.add(cyl(0.05, 0.62, S.trim, [x0 - 0.1, h + 0.12, -d * 0.6]), cyl(0.09, 0.05, S.second, [x0 - 0.1, h + 0.46, -d * 0.6], 'y', 0.03), box([0.14, 0.05, 0.2], S.trim, [x0 - 0.1, h - 0.16, -d * 0.45]), ...hoop(len - 0.03, h * 0.95, d + 0.02, 0.05, 0.08, S.second));
  },
  /** 沙包圍身、鐵籠和盾板：開炮時籠蓋掀起，沙包彈一彈 */
  sandbag({ k, h, d, segs, x0, len, ground }) {
    const R = d + 0.05, bar = (len2: number, x: number, y: number, z: number) => cyl(0.018, len2, S.main, [x, y, z], 'x', 0.018, 6);
    const hoopArc = (x: number, from: number, to: number) => skin(range(8).map((i) => { const t = from + ((to - from) * i) / 7; return [Math.sin(t) * (h + 0.06), Math.cos(t) * R] as [number, number]; }), 0.035, x - 0.02, x + 0.02, S.main);
    for (const { a, b, c, w, at } of segs) {
      k.hinge(at, [c, h * 0.3, -R], { r: [-1.1, 0, 0] }, [...[a + 0.04, c, b - 0.04].map((x) => hoopArc(x, 0.42, Math.PI - 0.3)), ...[0.42, 0.95, Math.PI / 2, 2.2].map((t) => bar(w - 0.06, c, Math.sin(t) * (h + 0.045), Math.cos(t) * (R - 0.015)))]);
      const front = k.hinge(at, [c, -h * 0.75, R], { r: [0.5, 0, 0] }, [plate(w - 0.14, h * 0.86, 0.035, S.main, [c, -h * 0.28, R + 0.01], 0.04), bar(w - 0.06, c, h * 0.27, R), ...[a + 0.04, b - 0.04].map((x) => box([0.036, h, 0.036], S.main, [x, -h * 0.25, R])),
        ...[a + 0.13, b - 0.13].flatMap((x) => [-0.62, 0.06].map((y) => bolt(x, h * y, R + 0.035, 0.016)))]);
      k.board(front, a + 0.19, h * 0.12, R + 0.031, w - 0.38, h * 0.8);
    }
    // 沙包
    const bag = (x: number, y: number, z: number, i: number) => { const m = new T.Mesh(new T.SphereGeometry(1, 9, 6), i % 3 ? M.concrete : M.concreteDark); m.scale.set(0.27, 0.11, 0.17); m.position.set(x, ground + y, z); m.rotation.set(0, ((i * 37) % 11) * 0.03 - 0.15, ((i * 53) % 7) * 0.02 - 0.06); return m; };
    for (const z of mirror(0.56)) {
      const bags: T.Object3D[] = [], rows = z > 0 ? 2 : 3;
      for (let r = 0; r < rows; r++) for (let x = 0.18 + r * 0.22, i = r * 5; x < len - 0.1 - r * 0.14; x += 0.46, i++) bags.push(bag(x, 0.1 + r * 0.17, z + (r % 2 ? 0.03 : -0.02), i));
      if (bags.length) k.hinge(0.2, [len / 2, ground, z], { p: [0, 0.05, z * 0.08], r: [0, 0, 0.012] }, bags);
    }
    // 炮口盾板
    const sx = Math.max(x0 + 0.3, len - 0.28);
    for (const s of [1, -1]) {
      const g = new T.Group();
      g.add(plate(0.5, 1.12, 0.05, S.main, [0, 0, 0], 0.13), plate(0.34, 0.12, 0.02, S.second, [0, 0.4, 0.035], 0.02));
      g.rotation.set(0, Math.PI / 2 + s * 0.3, 0); g.position.set(sx - 0.1, 0.02, s * (R + 0.3));
      k.add(g, box([0.05, 0.05, 0.34], S.trim, [sx, -h * 0.4, s * (R + 0.06)]));
    }
    k.add(...hoop(len - 0.02, h, d, 0.05, 0.06, S.main));
  },
  /** 工字鐵外骨架：平時夾臂張開，充電時由炮尾到炮口逐個鎖緊 */
  welded({ k, h, d, segs, x0, x1, len, ground }) {
    const L = x1 - x0 + 0.1, cx = (x0 + x1) / 2, z = d + 0.2, top = h + 0.24;
    for (const s of mirror(z)) k.add(...beam(L, 0.15, S.main, [cx, -h - 0.02, s]), ...beam(L, 0.11, S.main, [cx, top, s * 0.5]));
    const n = Math.max(2, Math.round(L / 0.5));
    for (const i of range(n)) { const m = box([Math.hypot(L / n, z), 0.05, 0.05], S.trim, [x0 + (L / n) * (i + 0.5) - 0.05, top + 0.02, 0]); m.rotation.y = Math.atan2(z, L / n) * (i % 2 ? 1 : -1); k.add(m); }
    for (const x of [x0, ...segs.map((s) => s.b)]) {
      const at = (x - x0) / Math.max(0.1, x1 - x0);
      for (const s of mirror(1)) {
        k.add(box([0.09, h + top, 0.07], S.main, [x, (top - h) / 2, s * z]), box([0.09, 0.07, z * 0.6], S.main, [x, top, s * z * 0.72]), box([0.1, -ground - h, 0.1], S.main, [x, (ground - h) / 2, s * z]));
        // 夾臂：油壓桿推着紅色夾掌咬住炮管
        k.hinge(at, [x, h * 0.05, s * z], { p: [0, 0, -s * 0.17], clamp: true }, [box([0.17, h * 1.15, 0.09], S.second, [x, h * 0.05, s * (z + 0.02)]), box([0.2, 0.07, 0.17], S.trim, [x, h * 0.5, s * z]), box([0.2, 0.07, 0.17], S.trim, [x, -h * 0.4, s * z])]);
        k.add(cyl(0.045, 0.2, S.iron, [x, h * 0.05, s * (z + 0.13)], 'z'));
      }
    }
    segs.forEach(({ a, b, c, w, at }) => {
      const y = -h * 0.42, ph = h * 0.92, front = k.hinge(at, [c, y, z], { p: [0, -h * 0.62, 0.06], r: [0.12, 0, 0] }, [plate(w - 0.26, ph, 0.05, S.main, [c, y, z + 0.02], 0.07), ...[a + 0.2, b - 0.2].flatMap((x) => [-1, 1].map((q) => bolt(x, y + q * ph * 0.36, z + 0.055)))]);
      k.board(front, a + 0.26, y + ph / 2 - 0.05, z + 0.047, w - 0.52, ph - 0.1);
    });
    k.add(...hoop(len - 0.02, h + 0.05, d + 0.06, 0.1, 0.16, S.second), ...hoop(len - 0.24, h + 0.02, d + 0.03, 0.07, 0.08, S.trim));
  },
  /** 貨車底盤：第一格是車門，其餘是散熱百葉，逐格打開；有車輪、煙囪、頭燈 */
  truck({ k, h, d, segs, x0, x1, len, ground }) {
    const z = d + 0.05, lo = -h * 0.55, hi = h * 0.86;
    for (const x of [x0, ...segs.map((s) => s.b)]) k.add(...mirror(z).map((s) => box([0.07, hi - lo + 0.34, 0.08], S.trim, [x, (hi + lo) / 2 - 0.08, s])));
    segs.forEach(({ a, b, c, w, at }, i) => {
      // 車頂：中間一條格柵
      k.add(skin([[hi, z], [h + 0.09, z - 0.14], [h + 0.09, 0.12]], 0.05, a + 0.02, b - 0.02, S.main), skin(flip([[hi, z], [h + 0.09, z - 0.14], [h + 0.09, 0.12]]), 0.05, a + 0.02, b - 0.02, S.main), ...range(4).map((j) => box([w - 0.1, 0.02, 0.025], S.trim, [c, h + 0.05, -0.09 + j * 0.06])));
      const skirt = plate(w - 0.02, 0.24, 0.06, S.main, [c, lo - 0.14, z + 0.01], 0.03);
      k.add(skirt, plate(w - 0.02, 0.24, 0.06, S.main, [c, lo - 0.14, -z - 0.01], 0.03));
      if (!i) {
        const door = k.hinge(at, [c, hi, z], { r: [-1.35, 0, 0] }, [plate(w - 0.08, hi - lo, 0.05, S.main, [c, (hi + lo) / 2, z], 0.06), box([0.05, 0.03, 0.05], S.iron, [b - 0.14, lo + 0.1, z + 0.04]), box([w - 0.2, 0.025, 0.02], S.trim, [c, hi - 0.07, z + 0.03])]);
        k.board(door, a + 0.1, hi - 0.1, z + 0.027, w - 0.2, hi - lo - 0.16);
      } else {
        const n = 5, sh = (hi - lo) / n;
        for (const j of range(n)) k.hinge(at + j * 0.02, [c, lo + sh * (j + 0.5), z], { r: [-1.2, 0, 0] }, [box([w - 0.1, sh + 0.02, 0.025], S.main, [c, lo + sh * (j + 0.5), z]), box([w - 0.1, 0.02, 0.05], S.second, [c, lo + sh * (j + 0.5) - sh * 0.45, z + 0.012])]);
        k.board(skirtHost(k), a + 0.05, lo - 0.04, z + 0.042, w - 0.1, 0.2);
      }
      k.add(plate(w - 0.1, hi - lo, 0.04, S.main, [c, (hi + lo) / 2, -z], 0.04));
    });
    // 煙囪
    for (const s of [-0.12, 0.12]) k.add(cyl(0.055, 0.95, S.iron, [x0 - 0.13 + s * 0.6, h + 0.02, -z + 0.03]), cyl(0.07, 0.4, S.trim, [x0 - 0.13 + s * 0.6, h + 0.1, -z + 0.03]));
    // 車頭：泵把、頭燈
    k.add(box([0.1, 0.2, 2 * z + 0.3], S.second, [x1 + 0.02, lo - 0.17, 0]), ...hoop(len - 0.03, h + 0.04, d + 0.03, 0.08, 0.1, S.trim));
    for (const s of mirror(z - 0.02)) k.add(cyl(0.085, 0.09, S.trim, [x1 + 0.08, lo - 0.12, s], 'x'), cyl(0.066, 0.03, M.lamp, [x1 + 0.135, lo - 0.12, s], 'x'));
    // 車輪
    const wheels = Math.max(2, Math.min(5, Math.round(len / 1.15)));
    for (const i of range(wheels)) for (const s of mirror(0.74)) { const x = 0.3 + (i * (len - 0.6)) / (wheels - 1); k.add(cyl(0.27, 0.2, M.rubber, [x, ground + 0.27, s], 'z', 0.27, 18), cyl(0.14, 0.22, S.second, [x, ground + 0.27, s], 'z', 0.14, 8), cyl(0.05, 0.25, S.iron, [x, ground + 0.27, s], 'z')); }
  },
  /** 鋼樁座：龍門架夾着厚鋼板，充電時向兩邊滑開 */
  pile({ k, h, d, segs, x0, x1, len, ground }) {
    const p: [number, number][] = [[-h * 0.8, d + 0.05], [h * 0.42, d + 0.05], [h + 0.07, d * 0.5]], out = d * 0.5 + 0.12, post = d + out + 0.2, top = h + 0.5;
    for (const { a, b, c, w, at } of segs) {
      const rivets = (s: number) => [a + 0.1, b - 0.1].flatMap((x) => [-0.65, -0.2, 0.25].map((y) => bolt(x, h * y, s * (d + 0.06))));
      const front = k.hinge(at, [c, 0, d], { p: [0, -0.03, out] }, [skin(p, 0.08, a + 0.015, b - 0.015, S.main), ...rivets(1), box([w * 0.5, 0.05, 0.05], S.second, [c, h * 0.52, d + 0.02])]);
      k.hinge(at, [c, 0, -d], { p: [0, -0.03, -out] }, [skin(flip(p), 0.08, a + 0.015, b - 0.015, S.main), ...rivets(-1)]);
      k.hinge(at, [c, h, 0], { p: [0, 0.2, 0] }, [box([w - 0.03, 0.07, d], S.main, [c, h + 0.05, 0]), box([w * 0.55, 0.05, d * 0.4], S.trim, [c, h + 0.1, 0]), ...rods([c - w * 0.3, c + w * 0.3], [0], h + 0.02, 0.26)]);
      k.board(front, a + 0.17, h * 0.34, d + 0.055, w - 0.34, h * 1.02);
    }
    // 樁柱、橫樑和滑軌
    const n = Math.max(2, Math.round((x1 - x0) / 1.7) + 1);
    for (const i of range(n)) {
      const x = x0 + 0.02 + ((x1 - x0 - 0.04) * i) / (n - 1);
      for (const s of mirror(post)) k.add(...[box([0.13, top - ground, 0.045], S.trim, [x, (top + ground) / 2, s]), box([0.035, top - ground, 0.17], S.trim, [x - 0.06, (top + ground) / 2, s]), box([0.035, top - ground, 0.17], S.trim, [x + 0.06, (top + ground) / 2, s])], cyl(0.13, 0.09, S.second, [x, top + 0.04, s], 'y', 0.09, 8), box([0.34, 0.07, 0.34], S.iron, [x, ground + 0.04, s]));
      k.add(...beam(2 * post, 0.15, S.second, [0, 0, 0]).map((m) => { const g = new T.Group(); g.add(m); g.rotation.y = Math.PI / 2; g.position.set(x, top - 0.1, 0); return g; }), box([0.07, 0.06, 2 * post], S.iron, [x, -h - 0.02, 0]));
    }
    k.add(...hoop(len - 0.05, h + 0.06, d + 0.05, 0.12, 0.2, S.trim), ...hoop(len - 0.05, h + 0.09, d + 0.08, 0.05, 0.05, S.second));
  },
  /** 混凝土炮座：坦克式重裝甲，兩邊向外翻，頂甲升起 */
  plinth({ k, h, d, segs, x0, x1, len }) {
    const p: [number, number][] = [[-h * 0.78, d - 0.02], [h * 0.02, d + 0.14], [h * 0.42, d + 0.12], [h + 0.12, d * 0.45]];
    for (const { a, b, c, w, at } of segs) {
      const extra = (s: number) => [...range(3).map((i) => { const m = box([w / 3 - 0.06, 0.18, 0.07], S.main, [a + (w / 3) * (i + 0.5), h * 0.74, s * (d * 0.83 + 0.06)]); m.rotation.x = -s * 0.72; return m; }), ...[a + 0.1, b - 0.1].map((x) => bolt(x, h * 0.22, s * (d + 0.15), 0.035))];
      const front = k.hinge(at, [c, -h * 0.78, d], { r: [0.8, 0, 0], p: [0, -0.02, 0.05] }, [skin(p, 0.12, a + 0.02, b - 0.02, S.main), ...extra(1)]);
      k.hinge(at, [c, -h * 0.78, -d], { r: [-0.8, 0, 0], p: [0, -0.02, -0.05] }, [skin(flip(p), 0.12, a + 0.02, b - 0.02, S.main), ...extra(-1)]);
      k.hinge(at, [c, h, 0], { p: [0, 0.34, 0] }, [plateFlat(w - 0.04, d * 0.86, 0.12, S.main, [c, h + 0.1, 0]), box([w * 0.62, 0.05, 0.12], S.trim, [c, h + 0.18, 0]), box([w * 0.54, 0.03, 0.06], M.lamp, [c, h + 0.205, 0]), ...rods([c - w * 0.3, c + w * 0.3], [0], h + 0.05, 0.4)]);
      k.board(front, a + 0.16, h * 0.4, d + 0.145, w - 0.32, h * 0.36);
    }
    for (const x of [x0, ...segs.map((s) => s.b)]) k.add(...hoop(x, h - 0.02, d - 0.04, 0.09, 0.09, S.trim));
    // 重型制退器
    k.add(...[0.02, 0.26, 0.5].flatMap((q, i) => hoop(len - q, h + 0.06 - i * 0.02, d + 0.1 - i * 0.02, 0.17, 0.14, i === 1 ? S.second : S.main)), ...mirror(d + 0.02).flatMap((z) => mirror(h * 0.5).map((y) => box([0.6, 0.1, 0.08], S.trim, [len - 0.26, y, z]))));
    k.add(torus(0.1, 0.028, S.iron, [x1, -h * 0.86, d + 0.02], 'x'));
  },
  /** 船塢炮台：炮尾有炮塔，炮管三級套筒；塔頂升起，側門趟開，套筒上下分開 */
  dock({ k, h, d, x0, len, ground }) {
    const hx = Math.max(x0 + 0.8, len * 0.44), z = d + 0.34, hi = h + 0.3, lo = -h - 0.02, a = x0 - 0.12, mid = (a + hx) / 2, w = hx - a;
    // 塔身
    const wall: [number, number][] = [[lo, z - 0.05], [h * 0.35, z], [hi, z - 0.24]];
    k.add(skin(flip(wall), 0.09, a, hx, S.main), box([0.09, hi - lo, 0.16], S.main, [a + 0.04, (hi + lo) / 2 - 0.06, z - 0.2]), ...mirror(z - 0.2).map((q) => box([0.1, hi - lo - 0.12, 0.34], S.main, [hx - 0.05, (hi + lo) / 2 - 0.06, q])));
    for (const s of [-1, 1]) {
      const c = mid + (s * w) / 4, door = k.hinge(0, [c, 0, z], { p: [s * w * 0.36, 0, 0.07] }, [skin(wall, 0.08, c - w / 4 + 0.012, c + w / 4 - 0.012, S.main), box([w * 0.3, 0.07, 0.03], S.trim, [c, h * 0.12, z + 0.005]), ...[-1, 1].map((q) => bolt(c + (q * w) / 5, h * 0.3, z + 0.02, 0.035))]);
      k.board(door, c - w / 4 + 0.08, h * 0.02, z - 0.0, w / 2 - 0.16, h * 0.78);
    }
    // 塔頂：測距儀、雷達、欄杆
    const radar = new T.Group(), dish = new T.Group();
    dish.add(...bake([box([0.07, 0.62, 0.24], S.iron, [0, 0, 0.05]), box([0.03, 0.5, 0.1], S.second, [0.05, 0, 0.05])]));
    dish.userData.spin = true;
    radar.add(dish); radar.rotation.x = -Math.PI / 2; radar.position.set(mid - w * 0.22, hi + 0.55, 0);
    const roof = k.hinge(0, [mid, hi, 0], { p: [0, 0.5, 0], r: [0, 0, 0.05] }, [skin([[hi, z - 0.2], [hi + 0.12, z - 0.42], [hi + 0.12, -z + 0.42], [hi, -z + 0.2]], 0.07, a - 0.03, hx + 0.12, S.main), cyl(0.09, 2 * z + 0.5, S.main, [mid + w * 0.24, hi + 0.24, 0], 'z'), ...mirror(z + 0.27).map((q) => cyl(0.1, 0.05, M.lamp, [mid + w * 0.24, hi + 0.24, q], 'z')), cyl(0.045, 0.45, S.trim, [mid - w * 0.22, hi + 0.32, 0]), ...rods([mid - w * 0.36, mid + w * 0.36], mirror(z - 0.5), hi, 0.62), box([w * 0.3, 0.12, 0.3], S.trim, [mid, hi + 0.16, 0])]);
    roof.add(radar);
    k.add(box([w * 0.8, 0.05, 0.05], M.lamp, [mid, hi - 0.06, z - 0.32]), ...mirror(z - 0.2).map((q) => box([0.06, 0.05, 0.05], M.lamp, [hx, h * 0.6, q])));
    // 炮座
    k.add(cyl(Math.min(1.25, z + 0.35), lo - ground - 0.12, S.trim, [mid, (lo + ground) / 2 - 0.04, 0], 'y', Math.min(1.15, z + 0.22), 20), cyl(z + 0.3, 0.1, S.second, [mid, lo - 0.07, 0], 'y', z + 0.3, 20));
    // 套筒
    const n = Math.max(1, Math.round((len - hx) / 1.1)), step = (len - 0.2 - hx) / n;
    for (const i of range(n)) {
      const f = 1.02 - 0.1 * (i / n), x = hx + step * i + 0.02, e = x + step - 0.04, up: [number, number][] = [[0.015, d + 0.08], [h * 0.55, d + 0.08], [h + 0.08, d * 0.55], [h + 0.08, -d * 0.55], [h * 0.55, -d - 0.08], [0.015, -d - 0.08]].map(([y, q]) => [y * f, q * f]), at = 0.25 + (0.75 * (i + 1)) / n;
      const lower = up.map(([y, q]) => [-y, -q] as [number, number]);
      k.hinge(at, [(x + e) / 2, h, 0], { p: [0, 0.26, 0] }, [skin(up, 0.06, x, e, S.main), skin(up.map(([y, q]) => [y * 1.05, q * 1.05]), 0.05, e - 0.12, e, S.second)]);
      k.hinge(at, [(x + e) / 2, -h, 0], { p: [0, -0.16, 0] }, [skin(lower, 0.06, x, e, S.main), skin(lower.map(([y, q]) => [y * 1.05, q * 1.05]), 0.05, e - 0.12, e, S.second)]);
    }
    k.add(...hoop(len - 0.04, h + 0.05, d + 0.08, 0.16, 0.2, S.second));
  },
  /** 液壓減震座：碳纖整流罩，一節節像鱗片張開 */
  hydraulic({ k, h, d, segs, x0, x1, len, ground }) {
    const taper = (x: number) => 1.16 - 0.24 * T.MathUtils.clamp((x - x0) / (x1 - x0), 0, 1), D = d + 0.06;
    const side: [number, number][] = [[-h * 0.55, D * 0.9], [-h * 0.42, D], [h * 0.42, D], [h * 0.55, D * 0.9]], top: [number, number][] = [[h * 0.6, D * 0.88], [h * 1.02, D * 0.42], [h * 1.1, 0], [h * 1.02, -D * 0.42], [h * 0.6, -D * 0.88]];
    segs.forEach(({ a, b, w, at }) => {
      // 每塊鱗片向炮口伸長少少，蓋住下一塊
      const e = b + 0.03, tp = (taper(a) + taper(b)) / 2;
      const front = k.hinge(at, [a, 0, D * taper(a)], { r: [0, -0.34, 0], p: [0, 0, 0.07] }, [skin(side, 0.045, a + 0.015, e, S.main, taper), skin([[-h * 0.36, D + 0.012], [-h * 0.3, D + 0.012]], 0.02, a + 0.08, e - 0.08, S.second, taper)]);
      k.hinge(at, [a, 0, -D * taper(a)], { r: [0, 0.34, 0], p: [0, 0, -0.07] }, [skin(flip(side), 0.045, a + 0.015, e, S.main, taper)]);
      k.hinge(at + 0.04, [a, h * taper(a), 0], { r: [0, 0, 0.36], p: [0, 0.07, 0] }, [skin(top, 0.045, a + 0.015, e, S.main, taper), skin([[h * 1.12, 0.05], [h * 1.17, 0], [h * 1.12, -0.05]], 0.03, a + 0.1, e - 0.12, S.second, taper)]);
      k.add(skin([[-h * 0.8, -D * 0.6], [-h * 0.95, 0], [-h * 0.8, D * 0.6]].map(([y, q]) => [y, -q] as [number, number]).reverse(), 0.05, a + 0.02, b - 0.02, S.trim, taper), ...hoop(a, h * 0.98 * taper(a), d * 0.98 * taper(a), 0.05, 0.05, S.iron));
      k.board(front, a + 0.12, h * 0.4 * tp, D * taper(a) + 0.006, w - 0.24, h * 0.66 * tp);
    });
    // 尾翼、油壓腳、光環
    for (const s of [-1, 1]) {
      const g = new T.Group(), f = new T.Mesh(new T.ExtrudeGeometry(new T.Shape([[0, 0], [0.75, 0], [0.12, 0.62], [-0.16, 0.62]].map(([x, y]) => new T.Vector2(x, y))), { depth: 0.04, bevelEnabled: false }), S.main), tip = box([0.3, 0.05, 0.06], S.second, [-0.02, 0.62, 0.02]);
      g.add(f, tip); g.position.set(x0 - 0.1, h * 0.95, s * d * 0.55); g.rotation.x = s * 0.5; k.add(g);
      const legs = Math.max(2, Math.round(len / 2.4));
      for (const i of range(legs)) { const x = 0.5 + (i * (len - 1)) / (legs - 1), y1 = -h * 0.7, z0 = s * (D + 0.75), z1 = s * D * 0.75, l = Math.hypot(y1 - ground, z0 - z1);
        const leg = new T.Group(); leg.add(cyl(0.05, l, S.iron, [0, 0, 0]), cyl(0.095, l * 0.55, S.second, [0, -l * 0.2, 0])); leg.position.set(x, (y1 + ground) / 2, (z0 + z1) / 2); leg.rotation.x = Math.atan2(z1 - z0, y1 - ground); k.add(leg, box([0.42, 0.08, 0.36], S.trim, [x, ground + 0.04, z0])); }
    }
    k.add(...hoop(len - 0.02, h * 1, d * 1.02, 0.12, 0.12, S.trim), ...hoop(len - 0.12, h * 1.02, d * 1.05, 0.05, 0.05, M.lamp), ...hoop(len - 0.22, h * 1.03, d * 1.06, 0.12, 0.1, S.main));
  },
};
/** 平放的切角板 */
function plateFlat(w: number, dz: number, t: number, mat: T.Material, at: V3) { const g = new T.Group(); g.add(plate(w, dz, t, mat, [0, 0, 0], 0.07)); g.rotation.x = -Math.PI / 2; g.position.set(...at); return g; }
/** 不會動的面也可以貼標記 */
function skirtHost(k: Kit) { let h = k.live.find((o) => o.userData.still); if (!h) { h = new T.Group(); h.userData.still = true; k.live.push(h); } return h; }

/** len 是炮管長度，railTier 決定要包住幾粗；ground 是地面高度 */
export function buildShell(id: string, len: number, railTier: number, axis: number, body: (k: Kit) => void): Shell {
  const { h, d } = dims(railTier), k = new Kit(), x0 = Math.min(0.42, len * 0.24), x1 = len - 0.12;
  const n = Math.max(id === 'truck' ? 2 : 1, Math.round((x1 - x0) / (railTier === 3 ? 1.15 : 0.95)));
  const segs = range(n).map((i) => { const a = x0 + ((x1 - x0) * i) / n, b = x0 + ((x1 - x0) * (i + 1)) / n; return { a, b, c: (a + b) / 2, w: b - a, at: n > 1 ? i / (n - 1) : 0 }; });
  SHELLS[id]({ k, len, h, d, x0, x1, ground: -axis, segs });
  // 裡面的線圈：銅線和發光線相間，外殼一開就見到
  for (let x = x0 + 0.16, i = 0; x < x1 - 0.05; x += 0.17, i++) k.add(...hoop(x, h - 0.075, d - 0.075, 0.035, i % 2 ? 0.045 : 0.075, i % 2 ? M.lamp : M.copper));
  // 充電次序：先是炮尾的艙體，然後才到炮管
  for (const m of k.moving) { m.zone = 'rail'; m.breech = m.at < 0.12 && !m.clamp; m.at = 0.3 + 0.7 * m.at; }
  body(k);
  const group = new T.Group();
  for (const [slot, items] of k.fixed) { const g = new T.Group(); g.userData.slot = slot; g.add(...bake(items)); group.add(g); }
  group.add(...k.live);
  group.position.y = axis;
  return { group, moving: k.moving, boards: k.boards, loose: ['trestle', 'bench2', 'sandbag'].includes(id), fresh: true };
}

/** open：整體開合 0..1；service：正在換零件的部件，艙門打開；hatch：裝彈時只開炮尾；rattle：震動幅度 */
export function moveShell(s: Shell, open: number, service: Slot | null, hatch: number, rattle: number, dt: number, time: number) {
  const SPREAD = 1.1, steps = Math.max(1, Math.ceil(dt / 0.012)), h = dt / steps;
  s.moving.forEach((m, i) => {
    let goal = Math.min(1, Math.max(0, open * (1 + SPREAD) - m.at * SPREAD));
    if (m.breech) goal = Math.max(goal, hatch);
    if (m.zone === service && !m.clamp) goal = 1;
    if (s.fresh) m.x = goal; // 剛重砌：直接到位，不用由關上再開
    for (let k = 0; k < steps; k++) { m.v += ((goal - m.x) * 190 - m.v * 17) * h; m.x += m.v * h; }
    if (m.x < 0) { m.x = 0; m.v *= -0.3; }
    const q = m.x, j = rattle * Math.sin(time * (61 + (i % 5) * 7) + i * 1.9);
    m.g.position.set(m.home[0] + m.p[0] * q, m.home[1] + m.p[1] * q + Math.abs(j) * 0.012, m.home[2] + m.p[2] * q);
    m.g.rotation.set(m.r[0] * (q + j * 0.05), m.r[1] * (q + j * 0.05), m.r[2] * (q + j * 0.05));
  });
  s.fresh = false;
}
