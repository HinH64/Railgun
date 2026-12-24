// 充電看得見的部分：沿炮管的十格充電條、每組電容正面的電量燈，和炮旁邊的指針電壓錶。
// 座標是支炮的座標，地面 y = 0，正面朝 +Z。
import * as T from 'three';
import { M, box, cyl } from './kit';
import { S } from './paint';
import { bake, range } from './shell';

/** 首 8 格是 0 至 100%，最後 2 格是過充 */
export const CELLS = 10, FULL = 8;
/** 炮管充電條：由炮尾到炮口 */
export interface Bar { x0: number; x1: number; y: number; z: number }
export interface CapSpot { x: number; y: number; z: number; tier: number; scale: number }
/** 每級電容的燈條：位置、每格闊高、格距（電容自己的座標） */
const STRIP = [null, { x: 0.15, y: 0.49, z: 0.37, w: 0.15, h: 0.036, step: 0.05 }, { x: 0, y: 0.24, z: 0.52, w: 0.34, h: 0.1, step: 0.142 }, { x: 0.42, y: 0.34, z: 0.98, w: 0.36, h: 0.13, step: 0.172 }];
const clamp = (x: number) => Math.min(1, Math.max(0, x));

/** 第 i 格亮幾多，0..1 */
export const cell = (i: number, q: number, limit: number) => clamp(i < FULL ? q * FULL - i : ((q - 1) / Math.max(0.01, limit - 1)) * (CELLS - FULL) - (i - FULL));
/** 指針角度：左下 0%，右下是跳掣點 */
export const needle = (q: number, limit: number) => 2.1 - 4.2 * clamp(q / limit);

export class Meter {
  readonly group = new T.Group();
  private cells: T.InstancedMesh;
  private hand = new T.Group();
  private level = 0;
  private swing = 0;
  private speed = 0;
  private color = new T.Color();

  constructor(spots: CapSpot[], readonly limit: number, bar: Bar, [x, z]: [number, number]) {
    this.cells = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), new T.MeshBasicMaterial({ color: '#ffffff' }), (spots.length + 1) * CELLS);
    const m = new T.Matrix4(), q = new T.Quaternion(), back: T.Object3D[] = [];
    spots.forEach((s, j) => {
      const p = STRIP[s.tier]!, at = (v: number) => v * s.scale;
      for (const i of range(CELLS)) this.cells.setMatrixAt(j * CELLS + i, m.compose(new T.Vector3(s.x + at(p.x), s.y + at(p.y + i * p.step), s.z + at(p.z)), q, new T.Vector3(at(p.w), at(p.h), at(0.03))));
      back.push(box([at(p.w + 0.07), at(p.step * CELLS + 0.05), at(0.03)], M.black, [s.x + at(p.x), s.y + at(p.y + ((CELLS - 1) / 2) * p.step), s.z + at(p.z - 0.02)]));
    });
    const w = (bar.x1 - bar.x0) / CELLS, mid = (bar.x0 + bar.x1) / 2;
    for (const i of range(CELLS)) this.cells.setMatrixAt(spots.length * CELLS + i, m.compose(new T.Vector3(bar.x0 + (i + 0.5) * w, bar.y, bar.z), q, new T.Vector3(w - 0.05, 0.12, 0.05)));
    back.push(box([bar.x1 - bar.x0 + 0.08, 0.18, 0.04], M.black, [mid, bar.y, bar.z - 0.025]), ...[0.02, 0.35, 0.65, 0.98].map((f) => box([0.05, 0.17, 0.12], S.trim, [bar.x0 + (bar.x1 - bar.x0) * f, bar.y + 0.02, bar.z - 0.08])));
    this.cells.frustumCulled = false;

    // 電壓錶：腳架、圓錶面、刻度、紅區
    const R = 0.36, face = new T.Group(), lines = range(17).map((i) => {
      const f = i / 16, v = f * limit, a = needle(v, limit), big = i % 4 === 0, len = big ? 0.075 : 0.045, k = box([big ? 0.018 : 0.011, len, 0.008], v > 1 ? M.red : M.black, [0, 0, 0]);
      k.position.set(-Math.sin(a) * (R - 0.035 - len / 2), Math.cos(a) * (R - 0.035 - len / 2), 0.032); k.rotation.z = a;
      return k;
    });
    const a0 = needle(limit, limit), a1 = needle(1, limit), zone = new T.Mesh(new T.RingGeometry(R - 0.125, R - 0.095, 20, 1, a0 + Math.PI / 2, a1 - a0), M.red);
    zone.position.z = 0.03;
    const full = box([0.026, 0.13, 0.01], M.teal, [-Math.sin(a1) * (R - 0.08), Math.cos(a1) * (R - 0.08), 0.034]); full.rotation.z = a1;
    face.add(...bake([cyl(R + 0.045, 0.1, S.main, [0, 0, -0.03], 'z', R + 0.045, 28), cyl(R, 0.02, M.cream, [0, 0, 0.018], 'z', R, 28), ...lines, zone, full, box([0.16, 0.05, 0.01], M.black, [0, -0.15, 0.03])]), this.hand);
    this.hand.add(...bake([box([0.02, 0.23, 0.012], M.red, [0, 0.085, 0.05]), cyl(0.035, 0.03, M.black, [0, 0, 0.05], 'z', 0.035, 12)]));
    face.position.set(x, 1.1, z); face.rotation.set(-0.2, 0.3, 0);
    const legs = range(3).map((i) => { const a = (i * Math.PI * 2) / 3 + 0.5, l = cyl(0.02, 0.62, S.iron, [x + Math.cos(a) * 0.13, 0.3, z + Math.sin(a) * 0.13], 'y', 0.02, 6); l.rotation.set(-Math.sin(a) * 0.42, 0, Math.cos(a) * 0.42); return l; });
    this.group.add(this.cells, ...bake([...back, cyl(0.03, 0.4, S.iron, [x, 0.72, z - 0.03]), cyl(0.06, 0.08, S.trim, [x, 0.58, z - 0.02]), ...legs]), face);
    this.show(0, 0);
  }
  /** 傳回現在滿了幾多格，給聲音用 */
  show(q: number, real: number, time = 0) {
    // 充電即時跟；放電和跳掣很快跌落去
    this.level = q >= this.level ? q : Math.max(q, this.level - real * 4);
    const l = this.level, over = l > 1, hot = over ? clamp((l - 1) / (this.limit - 1)) : 0, blink = over ? 0.72 + 0.28 * Math.sin(time * (18 + 26 * hot)) : 1;
    for (const i of range(CELLS)) {
      const k = cell(i, l, this.limit) * blink, c = this.color;
      if (over) c.setRGB(0.05 + 2 * k, 0.05 + (0.42 - 0.36 * hot) * k, 0.04); else c.setRGB(0.03 + 0.7 * k, 0.07 + 2.6 * k, 0.07 + 2.3 * k);
      for (let j = i; j < this.cells.count; j += CELLS) this.cells.setColorAt(j, c);
    }
    if (this.cells.instanceColor) this.cells.instanceColor.needsUpdate = true;
    // 指針有慣性，過充時會震
    const dt = Math.min(0.03, real), goal = needle(l, this.limit) + (over ? Math.sin(time * 71) * 0.05 * (0.4 + hot) : 0);
    if (!real) this.swing = goal;
    this.speed += ((goal - this.swing) * 260 - this.speed * 22) * dt;
    this.swing += this.speed * dt;
    this.hand.rotation.z = this.swing;
    return Math.floor(Math.min(1, l) * FULL + 1e-6);
  }
}
