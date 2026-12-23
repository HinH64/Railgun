// 外殼工具：鋼板、箍、桿和鉸鏈。每塊殼板有自己的彈簧，由炮尾到炮口依次開合；造型在 carriage.ts。
// 座標以炮管中心為原點，炮口朝 +X，正面朝 +Z；整個外殼會放在 y = AXIS。
import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { M, box, cyl } from './kit';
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
export const hoop = (x: number, h: number, d: number, t: number, w: number, mat: T.Material) => [
  box([w, t, 2 * d], mat, [x, h - t / 2, 0]), box([w, t, 2 * d], mat, [x, -h + t / 2, 0]), box([w, 2 * h, t], mat, [x, 0, d - t / 2]), box([w, 2 * h, t], mat, [x, 0, -d + t / 2])];
export const bolt = (x: number, y: number, z: number, r = 0.028) => cyl(r, 0.03, S.iron, [x, y, z], 'z', r, 6);
/** 升降桿：合上時藏在裡面 */
export const rods = (xs: number[], zs: number[], top: number, len: number) => xs.flatMap((x) => zs.map((z) => cyl(0.032, len, S.iron, [x, top - len / 2, z], 'y', 0.032, 8)));
export const beam = (len: number, s: number, mat: T.Material, at: V3) => [box([len, s, s * 0.28], mat, at), ...[-1, 1].map((k) => box([len, s * 0.2, s], mat, [at[0], at[1] + (k * s) / 2, at[2]]))];

const A = new T.Vector3(), B = new T.Vector3(), C = new T.Vector3();
/** 同一塊殼板內的積木按材質合併，減少繪圖次數；主色按位置鋪貼圖，花紋才會跨板連續 */
export function bake(items: T.Object3D[]): T.Mesh[] {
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
