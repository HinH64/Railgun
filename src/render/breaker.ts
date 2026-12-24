// 插電／合閘：第 1 級用手把插頭插入，第 2 級推上閘刀，第 3 級三相主電閘逐相落下。
// 座標是支炮的座標，地面 y = 0，正面朝 +Z。
import * as T from 'three';
import { M, box, cable, cyl, group } from './kit';
import { hand } from './loader';
import { S } from './paint';
import { bake, mirror, range } from './shell';
import { lead, type Lead } from './power';

type V3 = [number, number, number];
/** 真正接通的一刻；之前隨時可以放手退回 */
export const CONTACT = 0.6;
const LIGHT = (color: string) => new T.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.6, roughness: 0.4 });
const OFF = LIGHT('#e2452b'), ON = LIGHT('#6fe08a');

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (t: number, a: number, b: number) => { const x = clamp((t - a) / (b - a)); return x * x * (3 - 2 * x); };

export interface BreakerJob {
  /** 1 = 插頭，2 = 閘刀，3 = 三相主電閘 */
  rank: number;
  /** 立在哪裡（第 2、3 級），或者插頭所屬那部電源的位置（第 1 級） */
  x: number; z: number;
  /** 第 1 級：哪款電源 */
  id: string | null;
}

export class Breaker {
  readonly group = new T.Group();
  /** 接觸點，由尾到頭；火花由這裡來 */
  readonly contacts: V3[] = [];
  /** 每一極接通的時間 */
  readonly phases: number[];
  /** 推桿未推到底時最多去到哪裡 */
  readonly hold: number;
  private run: (t: number) => void = () => {};
  /** 每一極的動觸點現在的位置 */
  private tips: T.Vector3[] = [];

  constructor(job: BreakerJob) {
    this.group.position.set(job.x, 0, job.z);
    this.phases = job.rank > 2 ? [0.44, 0.52, CONTACT] : [CONTACT];
    this.hold = job.rank > 2 ? 0.42 : 0.55;
    if (job.rank > 2) this.main(); else if (job.rank === 2) this.knife(); else if (job.id) this.plug(lead(job.id));
    this.pose(0);
  }
  pose(t: number) { this.run(t); }
  /** 觸點之間只差一線、未接實的極：會拉弧 */
  gaps(t: number): [V3, V3][] {
    return this.contacts.flatMap((c, i) => (t > this.phases[i] - 0.1 && t < this.phases[i] ? [[this.world(c), this.world(this.tips[i].toArray())] as [V3, V3]] : []));
  }
  /** 組內座標換成支炮座標 */
  world([x, y, z]: V3): V3 { const p = this.group.position; return [x + p.x, y + p.y, z + p.z]; }

  private plug(l: Lead) {
    const end = l.make(), h = hand(1), wire = new T.Mesh(new T.BufferGeometry(), l.wire), c = new T.Vector3(...l.contact), out = new T.Vector3(...l.out).normalize(), rest = new T.Vector3(...l.rest), near = c.clone().addScaledVector(out, 0.34), root = new T.Vector3(...l.root);
    wire.castShadow = true;
    this.group.add(end, h, wire);
    this.contacts.push(l.contact); this.tips.push(new T.Vector3());
    this.run = (t) => {
      const lift = smooth(t, 0.06, 0.42), push = clamp((t - 0.44) / (CONTACT - 0.44)) ** 2;
      const at = rest.clone().lerp(near, lift).addScaledVector(out, -0.34 * push * lift);
      at.y += Math.sin(lift * Math.PI) * 0.16;
      // 收尾時插頭震一震
      if (t > CONTACT) at.addScaledVector(out, Math.sin(smooth(t, CONTACT, 0.8) * Math.PI) * 0.012);
      end.position.copy(at);
      this.tips[0].copy(at);
      wire.geometry.dispose();
      wire.geometry = leadWire(at, out, root, l.r);
      const away = smooth(t, 0.7, 0.95);
      h.visible = t > 0 && t < 0.95;
      h.position.copy(at).add(new T.Vector3(l.grip[0], l.grip[1], l.grip[2] + (1 - smooth(t, 0, 0.1)) * 0.6 + away * 1.1));
      h.position.y -= away * 0.2;
    };
  }

  /** 石板面閘刀開關：三片銅刀，紅色橫把 */
  private knife() {
    const pivot = 0.72, L = 0.46, zs = 0.06, xs = [-0.18, 0, 0.18], arm = new T.Group(), h = hand(1), red = cyl(0.045, 0.05, OFF, [0.27, 1.36, 0.05], 'z'), green = cyl(0.045, 0.05, ON, [0.27, 1.36, 0.05], 'z');
    this.group.add(...bake([
      ...mirror(0.3).map((x) => box([0.07, 1.5, 0.07], S.trim, [x, 0.75, -0.05])), ...mirror(0.3).map((x) => box([0.09, 0.06, 0.5], S.trim, [x, 0.03, 0])),
      box([0.72, 0.98, 0.06], S.main, [0, 0.98, -0.01]), box([0.6, 0.82, 0.03], M.black, [0, 0.98, 0.03]), box([0.76, 0.05, 0.2], S.second, [0, 1.5, 0.03]),
      ...xs.flatMap((x) => [box([0.08, 0.1, 0.07], M.copper, [x, pivot - 0.03, zs + 0.01]), ...mirror(0.024).map((q) => box([0.014, 0.12, 0.1], M.copper, [x + q, pivot + L - 0.03, zs + 0.03])), box([0.08, 0.05, 0.03], M.copper, [x, pivot + L + 0.05, zs]), cyl(0.02, 0.34, M.rubber, [x, 0.42, 0.02])]),
      box([0.5, 0.16, 0.14], M.dark, [0, 0.22, 0]),
    ]), arm, h, red, green);
    arm.add(...bake([...xs.map((x) => box([0.022, L, 0.075], M.copper, [x, L / 2, 0])), box([0.46, 0.05, 0.06], M.woodDark, [0, L * 0.8, 0.06]), cyl(0.035, 0.24, M.red, [0, L * 0.8, 0.2], 'z', 0.045, 10)]));
    arm.position.set(0, pivot, zs + 0.03);
    for (const x of xs.slice(1)) { this.contacts.push([x, pivot + L - 0.03, zs + 0.05]); this.tips.push(new T.Vector3()); }
    this.contacts.length = this.tips.length = 1;
    this.run = (t) => {
      const k = clamp((t - 0.12) / (CONTACT - 0.12)) ** 2.4, a = (1 - k) * 1.75, away = smooth(t, 0.68, 0.95);
      arm.rotation.x = a;
      const at = (l: number, z: number) => new T.Vector3(0, pivot + Math.cos(a) * l - Math.sin(a) * z, zs + 0.03 + Math.sin(a) * l + Math.cos(a) * z);
      this.tips[0].copy(at(L, 0));
      const g = at(L * 0.8, 0.26);
      h.visible = t > 0 && t < 0.95;
      h.position.set(0, g.y - 0.07 - away * 0.2, g.z + 0.04 + away * 1.1 + (1 - smooth(t, 0, 0.12)) * 0.6);
      red.visible = t < CONTACT; green.visible = !red.visible;
    };
  }

  /** 三相主電閘：六支瓷瓶，三支長臂由摩打逐相放低 */
  private main() {
    const top = 0.86, L = 0.62, zs = [-0.24, 0, 0.24], arms = zs.map(() => new T.Group()), lamps = zs.map((_, i) => [OFF, ON].map((m) => cyl(0.04, 0.04, m, [-0.16 + i * 0.16, 0.62, 0.345], 'z')));
    const crank = group(...bake([cyl(0.12, 0.05, S.second, [0, 0, 0], 'z', 0.12, 16), box([0.2, 0.04, 0.03], S.iron, [0, 0, 0.04]), box([0.04, 0.2, 0.03], S.iron, [0, 0, 0.04])]));
    crank.position.set(0.2, 0.3, 0.35);
    this.group.add(...bake([
      box([0.96, 0.08, 0.76], M.concrete, [0, 0.04, 0]), box([0.84, 0.72, 0.64], S.main, [0, 0.44, 0]), box([0.9, 0.05, 0.7], S.trim, [0, 0.82, 0]), box([0.62, 0.14, 0.02], M.black, [0, 0.62, 0.325]),
      ...range(4).map((i) => box([0.24, 0.025, 0.02], S.trim, [-0.22, 0.24 + i * 0.055, 0.325])), box([0.8, 0.05, 0.02], S.second, [0, 0.48, 0.325]),
      ...zs.flatMap((z) => mirror(L / 2).flatMap((x) => [cyl(0.05, 0.3, M.cream, [x, top + 0.13, z]), ...range(3).map((j) => cyl(0.09, 0.03, M.brick, [x, top + 0.05 + j * 0.09, z], 'y', 0.07)), cyl(0.045, 0.07, M.copper, [x, top + 0.31, z])])),
      // 靜觸點的夾口
      ...zs.flatMap((z) => mirror(0.035).map((q) => box([0.13, 0.1, 0.014], M.copper, [L / 2, top + 0.38, z + q]))),
    ]), ...arms, ...lamps.flat(), crank);
    arms.forEach((a, i) => {
      a.add(...bake([box([L + 0.06, 0.045, 0.04], M.copper, [L / 2, 0, 0]), box([0.16, 0.07, 0.07], M.dark, [-0.02, 0, 0]), box([L * 0.6, 0.03, 0.06], S.second, [L * 0.42, 0.02, 0])]));
      a.position.set(-L / 2, top + 0.37, zs[i]);
      this.contacts.push([L / 2, top + 0.38, zs[i]]); this.tips.push(new T.Vector3());
    });
    this.run = (t) => {
      crank.rotation.z = -smooth(t, 0, 0.62) * 9;
      arms.forEach((arm, i) => {
        const shut = this.phases[i], k = clamp((t - 0.04 - 0.05 * i) / (shut - 0.04 - 0.05 * i)) ** 2.2, bounce = t > shut ? Math.sin(clamp((t - shut) / 0.1) * Math.PI) * 0.05 : 0, a = (1 - k) * 1.25 + bounce;
        arm.rotation.z = a;
        this.tips[i].set(-L / 2 + Math.cos(a) * L, top + 0.37 + Math.sin(a) * L, zs[i]);
        lamps[i][0].visible = t < shut; lamps[i][1].visible = t >= shut;
      });
    };
  }
}

/** 插頭後面垂落的電線 */
export function leadWire(at: T.Vector3, out: T.Vector3, root: T.Vector3, r: number) {
  const back = at.clone().addScaledVector(out, 0.26), mid = back.clone().lerp(root, 0.5);
  mid.y = Math.max(0.05, Math.min(back.y, root.y) - 0.12);
  return cable([at.clone().addScaledVector(out, 0.08), back, mid, root].map((p) => p.toArray() as V3), M.rubber, r).geometry;
}
