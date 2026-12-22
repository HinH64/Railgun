import { TIER_VOLTS, baysTotal, baysUsed, qtyOf, statsOf, tierOf, weightOf, type Build, type Slug } from './parts';
import { MATERIALS, totalMm, type Target } from './targets';

export interface GunResult {
  energy: number; velocity: number; peakCurrent: number; peakForce: number;
  currentLoad: number;    // 峰值電流 / 電樞上限
  forceLoad: number;      // 峰值受力 / 炮架上限
  railLoad: number;       // 峰值受力 / 軌道剛性
  weightLoad: number;     // 總重 / 炮架承重
  slugLoad: number;       // 彈芯彎曲應力 / 韌性，>1 會斷
  speedLoad: number;      // 初速 / 電樞脫離速度
  satLoad: number;        // 峰值電流 / 整形器飽和電流
  shake: number;          // 震動造成的減速 0..0.4
  heatRise: number;       // 今炮升溫（1 = 用盡耐熱量）
  wear: number;           // 軌道損耗 0..1
  mass: number; slugMass: number; kinetic: number; efficiency: number;
  fee: number;            // 電費（已扣回收）
  chargeLimited: boolean; pulseSpent: number;
  faultChance: number;    // 最少一組電容故障的機會
  effectiveLength: number; // 斷裂後剩下的有效長度
}

export interface FireOptions { charge?: number; health?: number; heat?: number; energyFactor?: number }

const over = (x: number, cap = 4) => Math.min(cap, Math.max(0, x - 1));
export const slugMass = (s: Slug & { density: number }) => s.density * Math.PI * (s.diameter / 2) ** 2 * s.length;
export const canFire = (b: Build) => !!(b.parts.power && b.parts.cap && b.parts.rail && b.parts.projectile) && baysUsed(b) <= baysTotal(b);

/** 扣除冷卻耗電後，每炮最多可供電量 */
export function supplyOf(b: Build) {
  const p = statsOf(b, 'power');
  if (!p) return 0;
  return Math.max(0, p.watts * qtyOf(b, 'power') - statsOf(b, 'cooling')!.drain * qtyOf(b, 'cooling')) * p.window;
}

/** 按住充電時每秒升幾多；漏電高的電容越充越慢，甚至升不到超充 */
export const chargeRate = (q: number, seconds: number, leak: number) => (q > 1 ? 0.35 : 1) / seconds - leak * q;

/**
 * 模擬一次發射。電路：電容（並聯）→ 整形器 → 軌道 → 電樞；電容放完後由二極體續流。
 */
export function fireGun(b: Build, { charge = 1, health = 1, heat: carry = 0, energyFactor = 1 }: FireOptions = {}): GunResult | null {
  if (!canFire(b)) return null;
  const cap = statsOf(b, 'cap')!, shaper = statsOf(b, 'shaper')!, rail = statsOf(b, 'rail')!, arm = statsOf(b, 'armature')!;
  const mat = statsOf(b, 'projectile')!, frame = statsOf(b, 'frame')!, cool = statsOf(b, 'cooling')!, power = statsOf(b, 'power')!;
  const nCap = qtyOf(b, 'cap'), nRail = qtyOf(b, 'rail'), nCool = qtyOf(b, 'cooling');

  const stored = cap.energy * nCap, supply = supplyOf(b);
  const energy = Math.min(stored, supply) * charge * energyFactor;
  const C = (2 * stored) / TIER_VOLTS[tierOf(b, 'cap')] ** 2;
  let V = Math.sqrt((2 * energy) / C);

  const ms = slugMass({ ...b.slug, density: mat.density }), mass = ms + arm.mass;
  const length = rail.length * nRail;
  const gradient = rail.gradient * (0.8 + 0.2 * health);
  const hot = 1 + 0.35 * Math.min(2, carry);
  const contact = arm.resistance * (1.6 - 0.6 * health);
  const fixedL = shaper.inductance + cap.esl / nCap, fixedR = shaper.resistance + cap.esr / nCap;

  let I = 0, x = 0, v = 0, heat = 0, peakCurrent = 0, peakForce = 0, L = fixedL;
  const base = Math.sqrt(fixedL * C) / 120;
  for (let i = 0; i < 40000 && x < length; i++) {
    const sat = (I / shaper.saturation) ** 4;
    L = shaper.inductance * (0.15 + 0.85 / (1 + sat)) + cap.esl / nCap + rail.gradient * x;
    const railR = (rail.resistance * x + rail.joint * Math.floor(x / rail.length)) * hot;
    const R = fixedR + railR + contact;
    const raw = 0.5 * gradient * I * I;
    // 軌道被撐開：推力係數下降
    const g = gradient * (1 - 0.3 * Math.min(1, over(raw / rail.stiffness)));
    const dt = Math.min(base, (0.03 * L) / (R + g * v));
    I = Math.max(0, I + ((V - I * (R + g * v)) / L) * dt);
    V = Math.max(0, V - (I / C) * dt);
    // 超出電樞上限的電流只變成電弧；超過脫離速度後推力大減
    const useful = Math.min(I, arm.maxCurrent) + 0.25 * Math.max(0, I - arm.maxCurrent);
    const force = 0.5 * g * useful * useful * (1 - arm.friction) * (v > arm.maxSpeed ? 0.35 : 1);
    v += (force / mass) * dt;
    x += v * dt;
    heat += I * I * (railR + contact) * dt;
    peakCurrent = Math.max(peakCurrent, I);
    peakForce = Math.max(peakForce, 0.5 * gradient * I * I);
    if (V === 0 && I < peakCurrent * 0.004) break;
  }

  const currentLoad = peakCurrent / arm.maxCurrent, forceLoad = peakForce / frame.maxForce, railLoad = peakForce / rail.stiffness;
  const weightLoad = weightOf(b) / frame.load, speedLoad = v / arm.maxSpeed;
  const shake = Math.min(0.4, (over(forceLoad) * 0.14 + over(weightLoad) * 0.2) * (1 - frame.damping));
  const velocity = v * (1 - shake);

  // 彈芯：受力 ÷ 截面 ×（細長比 / 10）²，越幼長越易屈斷
  const area = Math.PI * (b.slug.diameter / 2) ** 2;
  const slugLoad = ((peakForce / area) * Math.max(1, b.slug.length / b.slug.diameter / 10) ** 2) / mat.toughness;
  const effectiveLength = b.slug.length * (slugLoad > 1 ? Math.max(0.15, slugLoad ** -0.6) : 1);

  const cover = nCool ? Math.min(1, (cool.coverage * nCool) / nRail) : 0;
  const heatRise = heat / (rail.heatCap * nRail * (1 + (cool.factor - 1) * cover));
  const abuse = 1 + 1.5 * over(currentLoad) + over(railLoad) + over(speedLoad) * 2 + shake * 2 + 6 * Math.max(0, charge - 1);
  // 出膛時電感內剩餘能量會在炮口起弧
  const leftover = 0.5 * L * I * I * (1 - shaper.recovery);
  const muzzle = (0.12 * leftover) / (rail.heatCap * nRail);
  const wear = Math.min(1, (0.8 * (heatRise * (1 + 0.5 * carry) * abuse + muzzle)) / rail.wearResist);

  return {
    energy, velocity, peakCurrent, peakForce, currentLoad, forceLoad, railLoad, weightLoad, slugLoad, speedLoad,
    satLoad: peakCurrent / shaper.saturation, shake, heatRise, wear, mass, slugMass: ms,
    kinetic: 0.5 * ms * velocity ** 2, efficiency: energy ? (0.5 * mass * velocity ** 2) / energy : 0,
    fee: Math.round(power.fee * qtyOf(b, 'power') * charge * (1 - 0.5 * shaper.recovery)),
    chargeLimited: supply < stored * 0.98, pulseSpent: peakCurrent ? I / peakCurrent : 0,
    faultChance: 1 - (1 - Math.min(0.5, cap.fault * (charge > 1 ? 1 + 8 * (charge - 1) : charge))) ** nCap,
    effectiveLength,
  };
}

/** 發射後殘留的熱：散熱越快，下一炮越涼 */
export const coolDown = (b: Build, heat: number) => {
  const c = statsOf(b, 'cooling')!, n = qtyOf(b, 'cooling');
  const cover = n ? Math.min(1, (c.coverage * n) / Math.max(1, qtyOf(b, 'rail'))) : 0;
  return heat / (1 + 0.6 + (c.rate - 0.6) * cover);
};

/** 單一材料的穿深 (mm)：低速受強度限制，高速趨向流體極限 L√(ρp/ρt)；彈芯比靶軟會打折 */
export function penetration(slug: { length: number; density: number; hardness: number }, velocity: number, mat: { density: number; strength: number; hardness: number }) {
  const rigid = (slug.density * velocity ** 2) / (2 * mat.strength);
  const hydro = Math.sqrt(slug.density / mat.density);
  if (rigid <= 0) return 0;
  const soft = Math.min(1, (slug.hardness / mat.hardness) ** 0.75);
  return slug.length * 1000 * ((rigid * hydro) / (rigid + hydro)) * soft;
}

export interface HitResult {
  depth: number; total: number; fraction: number; cleared: boolean;
  impactVelocity: number; exitVelocity: number;
  shieldRatio: number | null;
}

/** 風阻：到靶時的速度 */
export function impactSpeed(b: Build, gun: GunResult, target: Target) {
  const mat = statsOf(b, 'projectile')!, area = Math.PI * (b.slug.diameter / 2) ** 2;
  return gun.velocity * Math.exp((-0.5 * 1.2 * mat.drag * area * target.distance) / gun.slugMass);
}

/** offset：0 = 正中，1 = 今炮偏得最遠；準繩差、距離遠時會斜着打入，等於靶變厚 */
export function hitTarget(b: Build, gun: GunResult, target: Target, offset = 0.4): HitResult {
  const mat = statsOf(b, 'projectile')!, frame = statsOf(b, 'frame')!;
  const total = totalMm(target), v = impactSpeed(b, gun, target);
  const slant = 1 + (1 - frame.accuracy) * offset * (0.5 + Math.log10(target.distance));
  let budget = 1, depth = 0, shieldRatio: number | null = null;

  if (target.shield) {
    shieldRatio = (0.5 * gun.slugMass * v * v) / (Math.PI * (b.slug.diameter / 2) ** 2) / target.shield;
    if (shieldRatio < 1) return { depth: 0, total, fraction: shieldRatio * 0.3, cleared: false, impactVelocity: v, exitVelocity: 0, shieldRatio };
    budget -= 1 / shieldRatio;
  }
  // 每過一層磨走約 0.6 個直徑的彈尖
  const tip = Math.min(0.5, (0.6 * b.slug.diameter) / gun.effectiveLength);
  target.layers.forEach((layer, i) => {
    if (budget <= 0) return;
    if (i) budget -= layer.material === 'wood' || layer.material === 'aluminium' ? 0 : tip;
    if (budget <= 0) return;
    const reach = penetration({ length: gun.effectiveLength, density: mat.density, hardness: mat.hardness }, v, MATERIALS[layer.material]) / slant;
    const need = layer.mm / reach;
    depth += need > budget ? budget * reach : layer.mm;
    budget -= need;
  });
  const cleared = depth >= total - 1e-9, progress = depth / total;
  return {
    depth, total, cleared, shieldRatio, impactVelocity: v,
    fraction: target.shield ? 0.3 + 0.7 * progress : progress,
    exitVelocity: cleared ? v * Math.sqrt(Math.max(0, budget)) : 0,
  };
}

/** 一句瓶頸提示，按嚴重程度排序 */
export function bottleneck(b: Build, gun: GunResult | null, health: number): string {
  if (!gun) {
    const { cap, rail } = b.parts;
    if (baysUsed(b) > baysTotal(b)) return '掛位超出炮架上限，要拆走一些零件。';
    if (!cap && !rail) return '先買電容和軌道，四件齊就能開炮。';
    return !cap ? '欠電容，未能儲電。' : '欠軌道，彈丸無處加速。';
  }
  if (health < 0.25) return '軌道嚴重磨損，推力大減，到「軌道」頁維修。';
  if (gun.energy <= 0) return '冷卻用光了電，沒有電可以充。加電源或減冷卻。';
  if (gun.slugLoad > 1.02) return '彈芯太幼長，在炮管內折斷。加粗、縮短，或換韌性高的材料。';
  if (gun.chargeLimited) return '電源太弱，電容充不滿。加電源。';
  if (gun.currentLoad > 1.05) return b.parts.armature ? '電流超出電樞上限，正在熔蝕。換電樞或用整形器削峰。' : '電流太大，彈芯自己導電頂不住。加電樞。';
  if (gun.speedLoad > 1.02) return '太快，電樞脫離軌道起弧。換脫離速度高的電樞。';
  if (gun.railLoad > 1.05) return '軌道被撐開，推力流失。換剛性高的軌道或削峰。';
  if (gun.forceLoad > 1.05) return b.parts.frame ? '後座力超出炮架上限，震走初速。' : '後座力太大，磚頭頂不住。加炮架。';
  if (gun.weightLoad > 1.02) return '太重，炮架正在搖晃。減件數或換承重高的炮架。';
  if (gun.satLoad > 1.1) return '整形器飽和，削峰失效。';
  if (gun.wear > 0.1) return '軌道損耗很快。加冷卻，或者加長軌道分散熱量。';
  if (gun.pulseSpent > 0.6) return '出膛時電流仍很強，加多幾節軌道會更快。';
  if (gun.pulseSpent < 0.1) return '電流在出膛前已放完，軌道偏長。加電容更有用。';
  return '各部件大致平衡。可以試試調彈芯尺寸。';
}
