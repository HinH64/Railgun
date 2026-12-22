import { statsOf, type Build } from './parts';
import { MATERIALS, totalMm, type Target } from './targets';

export interface GunResult {
  energy: number;        // 實際充入電量 J
  velocity: number;      // 初速 m/s
  peakCurrent: number;   // A
  peakForce: number;     // N
  currentLoad: number;   // 峰值電流 / 電樞上限
  forceLoad: number;     // 峰值受力 / 炮架上限
  wear: number;          // 軌道損耗 0..1
  mass: number;          // 發射總重 kg
  slugMass: number;      // 彈芯重 kg
  kinetic: number;       // 彈芯動能 J
  railTime: number;      // 在軌時間 s
  chargeLimited: boolean; // 電源供不滿電容
  pulseSpent: number;    // 出膛時電流 / 峰值電流
}

/** 電源在漏電前最多能充入的秒數 */
export const CHARGE_WINDOW = 10;
export const MAX_CHARGE = 1.2;

export const slugMass = (s: { length: number; diameter: number; density: number }) =>
  s.density * Math.PI * (s.diameter / 2) ** 2 * s.length;

export const canFire = (b: Build) => !!(b.power && b.cap && b.rail && b.projectile);

/**
 * 模擬一次發射。電路：電容 → 整形器 → 軌道 → 電樞（電容放完後由二極體續流）。
 * charge：0..1.2，health：軌道健康 0..1
 */
export function fireGun(build: Build, charge = 1, health = 1): GunResult | null {
  if (!canFire(build)) return null;
  const power = statsOf(build, 'power')!, cap = statsOf(build, 'cap')!, shaper = statsOf(build, 'shaper')!;
  const rail = statsOf(build, 'rail')!, arm = statsOf(build, 'armature')!, slug = statsOf(build, 'projectile')!;
  const frame = statsOf(build, 'frame')!, cooling = statsOf(build, 'cooling')!;

  const supply = power.watts * CHARGE_WINDOW;
  const energy = Math.min(cap.energy, supply) * charge;
  const C = (2 * cap.energy) / cap.volts ** 2;
  let V = Math.sqrt((2 * energy) / C);

  const ms = slugMass(slug), mass = ms + arm.mass;
  const gradient = rail.gradient * (0.8 + 0.2 * health);
  const contact = arm.resistance * (1.6 - 0.6 * health);

  let I = 0, x = 0, v = 0, t = 0, heat = 0, peakCurrent = 0, peakForce = 0;
  // 步長跟隨電路週期與彈丸速度，大小炮都準
  const base = Math.sqrt(shaper.inductance * C) / 250;
  for (let i = 0; i < 60000 && x < rail.length; i++) {
    const L = shaper.inductance + rail.gradient * x;
    const R = shaper.resistance + rail.resistance * x + contact;
    const dt = Math.min(base, (0.02 * L) / (R + gradient * v));
    I = Math.max(0, I + ((V - I * (R + gradient * v)) / L) * dt);
    V = Math.max(0, V - (I / C) * dt);
    // 超出電樞上限的電流只變成電弧，推力大減
    const useful = Math.min(I, arm.maxCurrent) + 0.25 * Math.max(0, I - arm.maxCurrent);
    const force = 0.5 * gradient * useful * useful;
    v += (force / mass) * dt;
    x += v * dt;
    t += dt;
    heat += I * I * (rail.resistance * x + contact) * dt;
    peakCurrent = Math.max(peakCurrent, I);
    peakForce = Math.max(peakForce, 0.5 * gradient * I * I);
    if (V === 0 && I < peakCurrent * 0.002) break; // 電流耗盡，靠慣性滑出
  }

  const currentLoad = peakCurrent / arm.maxCurrent;
  const forceLoad = peakForce / frame.maxForce;
  // 炮架頂不住：震動令初速下降
  const shake = Math.min(0.3, Math.max(0, forceLoad - 1) * 0.12);
  const velocity = v * (1 - shake);
  const abuse = 1 + 1.5 * Math.min(4, Math.max(0, currentLoad - 1)) + Math.min(4, Math.max(0, forceLoad - 1))
    + 8 * Math.max(0, charge - 1);
  const wear = Math.min(1, (heat / (rail.heatCap * cooling.factor)) * abuse);

  return {
    energy, velocity, peakCurrent, peakForce, currentLoad, forceLoad, wear, mass,
    slugMass: ms, kinetic: 0.5 * ms * velocity ** 2, railTime: t,
    chargeLimited: supply < cap.energy * 0.98,
    pulseSpent: peakCurrent ? I / peakCurrent : 0,
  };
}

/** 單一材料的穿深 (mm)：低速受強度限制，高速趨向流體極限 L√(ρp/ρt) */
export function penetration(slug: { length: number; density: number }, velocity: number, mat: { density: number; strength: number }) {
  const rigid = (slug.density * velocity ** 2) / (2 * mat.strength);
  const hydro = Math.sqrt(slug.density / mat.density);
  return rigid <= 0 ? 0 : slug.length * 1000 * ((rigid * hydro) / (rigid + hydro));
}

export interface HitResult {
  depth: number;       // 穿入 mm
  total: number;       // 目標總厚 mm
  fraction: number;    // 計獎金用的進度 0..1
  cleared: boolean;
  exitVelocity: number;
  shieldRatio: number | null; // 衝擊強度 / 力場門檻；沒有力場為 null
}

export function hitTarget(build: Build, gun: GunResult, target: Target): HitResult {
  const slug = statsOf(build, 'projectile')!;
  const total = totalMm(target);
  let budget = 1, depth = 0, shieldRatio: number | null = null;

  if (target.shield) {
    const area = Math.PI * (slug.diameter / 2) ** 2;
    shieldRatio = gun.kinetic / area / target.shield;
    if (shieldRatio < 1) {
      return { depth: 0, total, fraction: shieldRatio * 0.3, cleared: false, exitVelocity: 0, shieldRatio };
    }
    budget -= 1 / shieldRatio;
  }
  for (const layer of target.layers) {
    const reach = penetration(slug, gun.velocity, MATERIALS[layer.material]);
    const need = layer.mm / reach;
    if (need > budget) {
      depth += budget * reach;
      budget = 0;
      break;
    }
    budget -= need;
    depth += layer.mm;
  }
  const cleared = depth >= total - 1e-9;
  const progress = depth / total;
  return {
    depth, total, cleared, shieldRatio,
    fraction: target.shield ? 0.3 + 0.7 * progress : progress,
    exitVelocity: cleared ? gun.velocity * Math.sqrt(budget) : 0,
  };
}

/** 給新手看的一句瓶頸提示，按嚴重程度排序 */
export function bottleneck(build: Build, gun: GunResult | null, health: number): string {
  if (!gun) {
    if (!build.cap && !build.rail) return '先買電容和軌道，四件齊就能開炮。';
    if (!build.cap) return '欠電容，未能儲電。';
    if (!build.rail) return '欠軌道，彈丸無處加速。';
    return '零件未齊。';
  }
  if (health < 0.25) return '軌道嚴重磨損，推力大減，到「軌道」頁維修。';
  if (gun.chargeLimited) return '電源太弱，電容充不滿。換電源。';
  if (gun.currentLoad > 1.05) return build.armature ? '電流超出電樞上限，正在熔蝕。換電樞或整形器。' : '電流太大，彈丸自己導電頂不住。加電樞。';
  if (gun.forceLoad > 1.05) return build.frame ? '後座力超出炮架上限。換炮架。' : '後座力太大，磚頭頂不住。加炮架。';
  if (gun.wear > 0.09) return '軌道發熱太快。加強冷卻或換軌道。';
  if (gun.pulseSpent > 0.55) return '彈丸出膛時電流仍很強，軌道太短。';
  if (gun.pulseSpent < 0.12) return '電流在出膛前已放完。加電容或整形器。';
  return '各部件大致平衡，可以加大電容或換彈芯。';
}
