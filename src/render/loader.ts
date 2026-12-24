// 裝彈：炮閂橫向滑開，托盤升起，彈芯連電樞由側面送上托盤，再頂入膛。
// 三級各有裝法：徒手加木棍、托臂加鏈條推桿、機械臂。座標以炮管中心為原點，炮口朝 +X，正面朝 +Z。
import * as T from 'three';
import { M, box, cyl, group } from './kit';
import { S } from './paint';
import { bake, mirror, range } from './shell';

/** 炮膛入口半徑（按軌道級數），門和炮尾環都跟它 */
export const CHAMBER = [0.19, 0.19, 0.236, 0.327];
/** 彈藥車和舉彈機的位置：在炮尾正面那側 */
export const RACK = { projectile: [-1.25, 2.05] as [number, number], armature: [-0.2, 2.05] as [number, number], arm: [-2.65, 2.1] as [number, number] };
/** 炮閂所在的 x，托盤由 FRONT 開始向後 */
const BLOCK = -0.46, FRONT = -0.6, SEAT = -0.33;

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const part = (t: number, a: number, b: number) => { const x = clamp((t - a) / (b - a)); return x * x * (3 - 2 * x); };
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

export interface LoadJob {
  /** 軌道級數：第幾種裝法 */
  tier: number;
  slug: T.Object3D; len: number; r: number;
  /** 沒有電樞就是 null */
  armature: T.Object3D | null;
  /** 地面高度，相對炮管中心 */
  ground: number;
}
/** 每件事發生的時間，聲音和火花跟它 */
export const CUES = { open: 0.02, set: 0.47, ram: 0.6, shut: 0.95 } as const;

export class Loader {
  readonly group = new T.Group();
  private block = new T.Group();
  private tray = new T.Group();
  private pusher = new T.Group();
  private hands: T.Group[] = [];
  private links: { mesh: T.Object3D; run: (at: T.Vector3) => void }[] = [];
  private tail: number;
  private aLen = 0;
  /** 彈芯放在托盤時的中心 */
  private bed: number;
  private rest: T.Vector3;

  constructor(private job: LoadJob) {
    const { tier, slug, len, r, armature, ground } = job, ri = CHAMBER[tier], s = ri + 0.06, wood = tier < 2;
    // 電樞縮到剛好入膛，貼住彈芯尾
    if (armature) {
      const b = new T.Box3().setFromObject(armature), size = b.getSize(new T.Vector3()), k = (2 * Math.min(ri * 0.95, Math.max(0.12, r * 1.4))) / Math.hypot(size.y, size.z);
      const c = b.getCenter(new T.Vector3());
      armature.position.sub(c);
      const g = group(armature); g.scale.setScalar(k);
      this.aLen = size.x * k;
      job.armature = g;
      this.group.add(g);
    }
    this.group.add(slug);
    this.bed = FRONT - 0.03 - len / 2;
    this.tail = this.bed - len / 2 - this.aLen;
    this.rest = new T.Vector3(RACK.projectile[0], ground + 0.72 + r, RACK.projectile[1]);

    // 炮閂：一塊橫推的方鋼，連把手和指示燈
    this.block.add(...bake([
      box([0.17, 2 * s, 2 * s], M.steel, [BLOCK, 0, 0]), box([0.06, 2 * s - 0.12, 2 * s - 0.12], M.red, [BLOCK - 0.1, 0, 0]), cyl(ri * 0.5, 0.08, M.dark, [BLOCK - 0.15, 0, 0], 'x', ri * 0.42, 12),
      ...mirror(s - 0.05).map((y) => box([0.04, 0.035, s], M.lamp, [BLOCK - 0.12, y, 0])),
      cyl(0.022, ri * 1.3, M.black, [BLOCK - 0.22, 0, 0]), ...mirror(ri * 0.55).map((y) => cyl(0.02, 0.1, M.black, [BLOCK - 0.18, y, 0], 'x')),
    ]));

    // 托盤：平時垂在炮尾下面，裝彈時升平再伸長
    const long = len + this.aLen + 0.16, y = -r - 0.035, body = wood ? M.wood : tier > 2 ? M.tungsten : S.trim, w = Math.max(0.1, r + 0.05);
    this.tray.add(...bake([
      box([long, 0.03, 2 * w], body, [-long / 2, y, 0]),
      ...mirror(w).map((z) => { const m = box([long, 0.03, 0.09], body, [-long / 2, y + 0.03, z]); m.rotation.x = -Math.sign(z) * 0.75; return m; }),
      ...(wood ? range(3).map((i) => box([0.06, 0.05, 2 * w + 0.12], M.woodDark, [-long * (0.15 + 0.35 * i), y - 0.035, 0]))
        : [box([long, 0.05, 0.05], S.iron, [-long / 2, y - 0.04, 0]), ...mirror(w + 0.05).map((z) => box([long, 0.02, 0.02], tier > 2 ? M.lamp : S.second, [-long / 2, y + 0.07, z]))]),
    ]));
    this.tray.position.set(FRONT, 0, 0);

    // 頂彈的：木棍，或者鏈條推桿
    if (wood) this.pusher.add(...bake([cyl(0.03, 1.5, M.wood, [-0.82, 0, 0], 'x', 0.026, 8), cyl(0.075, 0.13, M.cream, [-0.065, 0, 0], 'x', 0.075, 10), cyl(0.05, 0.03, M.red, [-0.15, 0, 0], 'x', 0.05, 10)]));
    else {
      const R = Math.min(ri * 0.7, Math.max(0.08, r * 1.3));
      this.pusher.add(...bake([cyl(R, 0.07, M.copper, [-0.035, 0, 0], 'x', R, 14), box([0.12, 0.09, 0.09], M.dark, [-0.12, 0, 0]),
        ...range(Math.ceil((long + 0.45) / 0.09)).map((i) => box([0.075, i % 2 ? 0.035 : 0.07, i % 2 ? 0.07 : 0.035], M.steel, [-0.2 - i * 0.09, 0, 0]))]));
    }
    this.group.add(this.block, this.tray, this.pusher);

    if (wood) for (const s of [1, -1]) { const h = hand(s); this.hands.push(h); this.group.add(h); }
    else if (tier === 2) this.lift(ground); else this.robot(ground);
    this.pose(0);
  }

  /** 第 2 級：立柱加伸縮托臂 */
  private lift(ground: number) {
    const [x, z] = RACK.arm, top = 0.28, car = new T.Group(), beam = group(box([1, 0.07, 0.1], S.second)), fork = group(...bake([box([0.3, 0.035, 0.2], S.iron), ...mirror(0.13).map((q) => box([0.05, 0.07, 0.2], S.main, [q, 0.03, 0]))]));
    car.add(...bake([box([0.22, 0.26, 0.24], S.main), box([0.14, 0.05, 0.02], M.lamp, [0, 0.06, 0.13])]));
    this.group.add(...bake([box([0.55, 0.08, 0.5], S.trim, [x, ground + 0.04, z]), ...mirror(0.08).map((q) => box([0.05, top - ground, 0.07], S.iron, [x + q, (top + ground) / 2, z])), box([0.26, 0.07, 0.14], S.second, [x, top, z]), cyl(0.1, 0.16, M.red, [x, ground + 0.2, z + 0.16], 'z', 0.1, 12)]), car, beam, fork);
    this.links.push({ mesh: car, run: (at) => {
      const y = at.y - this.job.r - 0.06;
      car.position.set(x, y, z); fork.position.set(at.x, y + 0.02, at.z);
      reach(beam, new T.Vector3(x, y, z), new T.Vector3(at.x, y, at.z));
    } });
  }
  /** 第 3 級：兩節機械臂，由上面夾住彈芯 */
  private robot(ground: number) {
    const [x, z] = RACK.arm, base = new T.Vector3(x, ground + 0.62, z), L = 1.62, hip = new T.Group(), fat = (r: number, mat: T.Material) => group(...bake([box([1, r * 1.7, r * 1.7], mat), box([0.7, r * 0.5, r * 1.9], M.lamp)]));
    const upper = fat(0.11, S.main), fore = fat(0.08, S.second), elbow = group(...bake([cyl(0.15, 0.34, S.trim, [0, 0, 0], 'z', 0.15, 14)])), claw = new T.Group(), r = this.job.r;
    hip.add(...bake([cyl(0.17, 0.4, S.trim, [0, 0, 0], 'z', 0.17, 14)]));
    claw.add(...bake([box([0.3, 0.07, 0.16], S.trim, [0, r + 0.09, 0]), ...mirror(0.11).flatMap((q) => mirror(r + 0.03).map((c) => box([0.05, r + 0.14, 0.025], S.iron, [q, r * 0.5 + 0.03, c])))]));
    this.group.add(...bake([cyl(0.42, 0.1, S.trim, [x, ground + 0.05, z], 'y', 0.4, 18), cyl(0.26, 0.42, S.main, [x, ground + 0.3, z], 'y', 0.2, 14), cyl(0.28, 0.05, M.lamp, [x, ground + 0.16, z], 'y', 0.28, 14)]), hip, upper, fore, elbow, claw);
    this.links.push({ mesh: claw, run: (at) => {
      const wrist = at.clone(); wrist.y += r + 0.12;
      const d = wrist.clone().sub(base), l = Math.min(d.length(), 2 * L - 0.02), mid = base.clone().addScaledVector(d, 0.5);
      // 手肘永遠向上拗
      const flat = new T.Vector3(d.x, 0, d.z).normalize(), up = new T.Vector3(0, 1, 0).multiplyScalar(d.dot(flat)).addScaledVector(flat, -d.y).normalize(), e = mid.addScaledVector(up, Math.sqrt(L * L - (l * l) / 4));
      hip.position.copy(base); elbow.position.copy(e); claw.position.copy(at);
      hip.rotation.y = elbow.rotation.y = Math.atan2(-d.z, d.x);
      reach(upper, base, e); reach(fore, e, wrist);
    } });
  }

  /** 炮閂和托盤跟炮管後座 */
  slide(x: number) { this.block.position.x = x; this.tray.position.x = FRONT + x; }
  /** t：0 未裝，1 已鎖上。傳回電樞尾的位置，給火花用 */
  pose(t: number) {
    const { job, bed } = this, { slug, len, armature, r, tier } = job, idle = t <= 0 || t >= 1;
    const open = part(t, 0, 0.15) * (1 - part(t, 0.84, CUES.shut));
    const s = CHAMBER[tier] + 0.06;
    this.block.position.set(0, 0, -open * (2 * s + 0.04));
    const up = part(t, 0.04, 0.24) * (1 - part(t, 0.8, 0.95));
    this.tray.rotation.z = (1 - up) * 1.35;
    this.tray.scale.x = mix(0.24, 1, up);
    this.tray.position.y = (1 - up) * -(s + 0.02);

    // 彈芯：由車上升起，橫移到炮尾後面，放低，再被頂入去
    const rise = part(t, 0.08, 0.3), over = part(t, 0.2, 0.42), down = part(t, 0.41, CUES.set), push = part(t, 0.56, 0.78), hop = part(t, 0.01, 0.13);
    const at = new T.Vector3(mix(this.rest.x, bed, over), mix(this.rest.y, 0.09, rise) - 0.09 * down, mix(this.rest.z, 0, over));
    const go = push * (SEAT - this.tail);
    slug.position.set(at.x + go, at.y, at.z);
    slug.visible = t > 0 && t < 0.98;
    if (armature) {
      const [ax, az] = RACK.armature, tail = at.x - len / 2 - this.aLen / 2;
      armature.position.set(mix(ax, tail, hop) + go, mix(job.ground + 0.86, at.y, hop) + Math.sin(hop * Math.PI) * 0.3, mix(az, at.z, hop));
      armature.visible = slug.visible;
    }
    // 推桿
    const show = part(t, 0.46, 0.55), gone = part(t, 0.78, 0.86), p = this.pusher;
    p.visible = show > 0 && gone < 1;
    p.position.set(this.tail + go - (1 - show) * 0.5 - gone * (SEAT - this.tail + 0.6), tier < 2 ? 0.02 : 0, tier < 2 ? (1 - show) * 0.6 + gone * 0.5 : 0);
    p.scale.x = tier < 2 ? 1 : Math.max(0.05, show * (1 - gone));

    // 手、托臂或機械臂：放低彈芯之後退回車上
    const back = part(t, CUES.set, 0.66), grip = new T.Vector3(mix(at.x, this.rest.x, back), at.y + Math.sin(back * Math.PI) * 0.25 + (this.rest.y + 0.3 - at.y) * back - (tier === 2 ? 0.12 * part(t, 0.44, 0.5) * (1 - back) : 0), mix(at.z, this.rest.z, back));
    // 不用時收埋在外側，不擋住電閘
    const [ax, az] = RACK.arm, park = tier > 2 ? new T.Vector3(ax - 1.1, job.ground + 0.75, az + 0.5) : new T.Vector3(ax - 0.2, job.ground + 0.42, az + 0.05);
    grip.lerp(park, idle ? 1 : Math.max(1 - part(t, 0, 0.09), part(t, 0.68, 0.98)));
    for (const l of this.links) l.run(grip);
    this.hands.forEach((h, i) => {
      const first = i === 0, away = part(t, 0.86, 0.95), take = part(t, CUES.set, 0.55), side = first ? 1 : -1;
      h.visible = !idle && away < 1;
      // 一手推木棍，另一手扶住
      const x = p.position.x - (first ? 1.15 : 0.6);
      h.position.set(mix(at.x + side * len * 0.27, x, take), mix(at.y - r - 0.03, -0.05, take), mix(at.z + 0.02, 0.02 + p.position.z, take) + away * 1.2 + (1 - part(t, 0, 0.06)) * 0.5);
    });
    return this.tail + go;
  }
}

/** 把長度 1 的桿拉到兩點之間 */
function reach(o: T.Object3D, a: T.Vector3, b: T.Vector3) {
  const d = b.clone().sub(a), l = d.length();
  o.position.copy(a).addScaledVector(d, 0.5);
  o.scale.x = Math.max(0.01, l);
  o.quaternion.setFromUnitVectors(new T.Vector3(1, 0, 0), d.divideScalar(l || 1));
}
/** 工作手套和一截衫袖，掌心向上 */
export function hand(s: number) {
  const arm = cyl(0.062, 0.62, M.teal, [0, -0.13, 0.46], 'z', 0.078, 10); arm.rotation.x += 0.32;
  const cuff = cyl(0.075, 0.1, M.red, [0, -0.045, 0.16], 'z', 0.075, 10); cuff.rotation.x += 0.32;
  const thumb = box([0.05, 0.11, 0.045], M.cream, [s * 0.09, 0.04, 0.03]); thumb.rotation.z = -s * 0.35;
  return group(...bake([box([0.16, 0.055, 0.19], M.cream), ...range(4).map((i) => { const f = box([0.034, 0.12, 0.035], M.cream, [-0.06 + i * 0.04, 0.045, -0.1]); f.rotation.x = 0.3; return f; }), thumb, cuff, arm]));
}
