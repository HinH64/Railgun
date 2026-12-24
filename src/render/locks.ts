// 揭保險蓋：發射箱的紅蓋揭起，支撐腳壓落地面，最後炮口打開。
// 三級各有炮口蓋：木塞用手拔走、鉸鏈鋼蓋、八瓣花蓋。座標是支炮的座標，地面 y = 0，正面朝 +Z。
import * as T from 'three';
import { M, box, cyl, group, torus } from './kit';
import { hand } from './loader';
import { S } from './paint';
import { bake, mirror, range } from './shell';

type V3 = [number, number, number];
/** 每件事發生的時間 */
export const LOCK_CUES = { guard: 0.05, jack: 0.5, cap: 0.55, ready: 0.92 } as const;
/** 推桿未推到底：只揭起紅蓋 */
export const GUARD = 0.22;
const LIGHT = (color: string) => new T.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.6, roughness: 0.4 });
const SAFE = LIGHT('#6fe08a'), HOT = LIGHT('#ff3a1e');

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const part = (t: number, a: number, b: number) => { const x = clamp((t - a) / (b - a)); return x * x * (3 - 2 * x); };

export interface LockJob {
  rank: number;
  /** 發射箱掛在電壓錶腳架上 */
  post: [number, number];
  /** 炮口：蓋的 x、高度和半徑 */
  muzzle: { x: number; y: number; r: number };
  /** 支撐腳；沒有炮架或者沙包陣地就沒有 */
  jacks: { xs: [number, number]; z: number; deck: number; floor: number } | null;
}

export class Locks {
  readonly group = new T.Group();
  /** 腳掌落地的位置，給沙塵用 */
  readonly feet: V3[] = [];
  /** 炮口的部分會跟炮管後座 */
  private cap = new T.Group();
  private runs: ((t: number) => void)[] = [];
  private button = new T.Group();
  private finger: T.Group;
  private face: V3;

  /** 發射箱的位置 */
  get hub(): V3 { return this.face; }

  constructor(private job: LockJob) {
    const { rank, post: [x, z], muzzle } = job;
    this.face = [x, 0.5, z + 0.2];
    this.box();
    this.finger = hand(1);
    this.finger.visible = false;
    this.cap.position.set(muzzle.x, muzzle.y, 0);
    this.group.add(this.cap, this.finger);
    if (rank > 2) this.petals(muzzle.r); else if (rank === 2) this.lid(muzzle.r); else this.plug(muzzle.r);
    if (job.jacks) this.legs(job.jacks);
    this.pose(0); this.press(0);
  }
  pose(t: number) { for (const r of this.runs) r(t); }
  slide(x: number) { this.cap.position.x = this.job.muzzle.x + x; }
  /** 手按下發射掣，0..1 */
  press(k: number) {
    const [x, y, z] = this.face, down = part(k, 0.1, 0.4);
    this.button.position.z = z + 0.035 - 0.028 * down;
    this.finger.visible = k > 0 && k < 1;
    this.finger.position.set(x, y - 0.02, z + 0.16 - 0.03 * down + (1 - part(k, 0, 0.3)) * 0.4 + part(k, 0.7, 1) * 0.6);
  }

  private box() {
    const { rank } = this.job, [x, y, z] = this.face, wood = rank < 2, w = 0.24 + 0.08 * rank, h = 0.3;
    const lamps = [SAFE, HOT].map((m) => cyl(0.026, 0.03, m, [x + w / 2 - 0.055, y + h / 2 - 0.05, z + 0.015], 'z', 0.026, 10));
    this.button.position.set(x, y, z);
    this.button.add(...bake([cyl(0.062, 0.05, M.red, [0, 0, 0], 'z', 0.055, 16)]));
    this.group.add(...bake([
      box([w, h, 0.16], wood ? M.wood : S.main, [x, y, z - 0.08]), cyl(0.085, 0.02, wood ? M.steel : M.yellow, [x, y, z + 0.008], 'z', 0.085, 18),
      ...mirror(w / 2 - 0.03).flatMap((a) => mirror(h / 2 - 0.03).map((b) => cyl(0.012, 0.02, M.steel, [x + a, y + b, z + 0.005], 'z', 0.012, 6))),
      ...(rank > 2 ? mirror(0.16).map((a) => cyl(0.035, 0.03, M.black, [x + a, y - 0.06, z + 0.01], 'z', 0.035, 12)) : []),
    ]), this.button, ...lamps);
    this.runs.push((t) => { lamps[1].visible = t >= LOCK_CUES.ready; lamps[0].visible = !lamps[1].visible; });
    if (wood) return;
    // 透明紅蓋：上邊有鉸鏈
    const glass = new T.MeshStandardMaterial({ color: '#ff3a24', roughness: 0.2, transparent: true, opacity: 0.62 }), guard = new T.Group();
    guard.add(box([0.2, 0.2, 0.012], glass, [0, -0.1, 0.1]), ...mirror(0.1).map((a) => box([0.012, 0.2, 0.1], M.red, [a, -0.1, 0.05])), box([0.21, 0.014, 0.1], M.red, [0, -0.2, 0.05]), box([0.08, 0.03, 0.03], M.cream, [0, -0.2, 0.115]));
    guard.position.set(x, y + 0.1, z + 0.005);
    this.group.add(guard, ...bake([cyl(0.014, 0.24, M.steel, [x, y + 0.105, z + 0.012], 'x')]));
    // 第 3 級兩條鎖匙一齊轉
    const keys = rank > 2 ? mirror(0.16).map((a) => { const k = group(...bake([box([0.014, 0.07, 0.05], M.cream, [0, 0, 0.03])])); k.position.set(x + a, y - 0.06, z + 0.02); this.group.add(k); return k; }) : [];
    this.runs.push((t) => { guard.rotation.x = -2.35 * part(t, 0, GUARD) + Math.sin(part(t, GUARD, 0.34) * Math.PI) * 0.16; for (const k of keys) k.rotation.z = -1.57 * part(t, GUARD, 0.4); });
  }

  /** 木塞：用手拔走 */
  private plug(r: number) {
    const cork = group(...bake([cyl(r * 0.8, 0.14, M.wood, [0, 0, 0], 'x', r * 0.95, 14), cyl(r * 0.3, 0.08, M.woodDark, [0.1, 0, 0], 'x', r * 0.3, 10), box([0.02, 0.26, 0.07], M.red, [0.12, -0.16, 0])])), h = hand(1);
    this.cap.add(cork, h);
    this.runs.push((t) => {
      const out = part(t, 0.38, LOCK_CUES.cap), away = part(t, LOCK_CUES.cap, 0.86);
      cork.position.set(out * 0.3, -away * 0.25, away * 1.1);
      cork.rotation.y = -out * 0.3;
      cork.visible = away < 1;
      h.visible = t > 0.12 && away < 1;
      h.position.copy(cork.position).add(new T.Vector3(0.14, -0.05, 0.1 + (1 - part(t, 0.12, 0.38)) * 0.7));
    });
  }
  /** 鋼蓋：向上揭開，去到盡頭彈一彈 */
  private lid(r: number) {
    const lid = new T.Group(), R = r + 0.02;
    lid.add(...bake([cyl(R, 0.05, S.second, [0, -R, 0], 'x', R, 20), cyl(R * 0.62, 0.03, M.cream, [0.035, -R, 0], 'x', R * 0.62, 18), cyl(R * 0.4, 0.034, M.red, [0.04, -R, 0], 'x', R * 0.4, 16), box([0.07, 0.05, 0.16], M.dark, [0.03, -2 * R + 0.02, 0]), box([0.06, 0.09, 0.12], S.trim, [0, 0, 0])]));
    lid.position.y = R + 0.01;
    this.cap.add(lid);
    this.runs.push((t) => { const k = clamp((t - LOCK_CUES.cap) / 0.26); lid.rotation.z = 2.75 * k * k * (3 - 2 * k) - Math.sin(part(t, 0.81, 0.97) * Math.PI) * 0.22; });
  }
  /** 八瓣花蓋：逐瓣向外翻開 */
  private petals(r: number) {
    const n = 8, R = r + 0.03, half = R * Math.tan(Math.PI / n) * 0.96, flaps: T.Group[] = [];
    const leaf = () => new T.ExtrudeGeometry(new T.Shape([[-half, 0], [half, 0], [0.012, -R * 0.96], [-0.012, -R * 0.96]].map(([a, b]) => new T.Vector2(a, b))), { depth: 0.03, bevelEnabled: false }).rotateY(Math.PI / 2);
    for (const i of range(n)) {
      const seat = new T.Group(), flap = new T.Group();
      flap.add(...bake([new T.Mesh(leaf(), i % 2 ? S.main : S.second), box([0.02, R * 0.5, 0.02], M.lamp, [0.035, -R * 0.36, 0])]));
      flap.position.y = R; seat.rotation.x = (i / n) * Math.PI * 2; seat.add(flap); flaps.push(flap); this.cap.add(seat);
    }
    this.cap.add(...bake([torus(R + 0.01, 0.035, S.trim, [0, 0, 0], 'x')]));
    this.runs.push((t) => flaps.forEach((f, i) => { const a = LOCK_CUES.cap + 0.016 * i, k = clamp((t - a) / 0.2), b = 1.7; f.rotation.z = k <= 0 ? 0 : 2.05 * (1 + (b + 1) * (k - 1) ** 3 + b * (k - 1) ** 2); }));
  }

  /** 四隻油壓支撐腳：由底盤頭尾壓落地面 */
  private legs({ xs, z, deck, floor }: NonNullable<LockJob['jacks']>) {
    const rods: T.Group[] = [], up = 0.24;
    xs.forEach((x, i) => { for (const q of mirror(z)) {
      const s = i ? 1 : -1, rod = group(...bake([cyl(0.045, deck - 0.35 - floor, S.iron, [0, (deck - 0.35 - floor) / 2 + 0.05, 0], 'y', 0.045, 10), cyl(0.17, 0.05, S.trim, [0, 0.025, 0], 'y', 0.12, 12)]));
      rod.position.set(x, floor + up, q);
      rods.push(rod); this.feet.push([x, floor, q]);
      this.group.add(rod, ...bake([cyl(0.08, 0.42, S.second, [x, deck - 0.25, q], 'y', 0.08, 12), cyl(0.095, 0.05, S.trim, [x, deck - 0.44, q], 'y', 0.095, 12), box([0.2, 0.2, 0.14], S.trim, [x - s * 0.1, deck - 0.2, q])]));
    } });
    this.runs.push((t) => { const k = clamp((t - 0.24) / (LOCK_CUES.jack - 0.24)) ** 2; for (const r of rods) r.position.y = floor + up * (1 - k); });
  }
}
