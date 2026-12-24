import { TIER_VOLTS, baysTotal, baysUsed, idOf, qtyOf, statsOf, unitsOf, weightOf, type Build, type Slug } from './parts';
import { MATERIALS, totalMm, type Target, isSoft } from './targets';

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
export const canFire = (b: Build) => (['power', 'cap', 'rail', 'projectile'] as const).every((s) => qtyOf(b, s) > 0) && baysUsed(b) <= baysTotal(b);

/** 扣除冷卻耗電後，每炮最多可供電量；穩定度按供電量平均 */
export function supplyOf(b: Build) {
  let watts = 0, joules = 0, steady = 0;
  for (const { stats: p, n } of unitsOf(b, 'power')) {
    watts += p.watts * n;
    joules += p.watts * p.window * n;
    steady += p.watts * p.window * n * p.stability;
  }
  const drain = unitsOf(b, 'cooling').reduce((a, u) => a + u.stats.drain * u.n, 0);
  return { energy: watts ? joules * Math.max(0, 1 - drain / watts) : 0, stability: joules ? steady / joules : 1 };
}

/** 整個電容組：超充跟最弱那款，漏電按儲電量平均，故障逐組計 */
export function bankOf(b: Build) {
  const units = unitsOf(b, 'cap'), stored = units.reduce((a, u) => a + u.stats.energy * u.n, 0);
  const share = (u: (typeof units)[number]) => (u.stats.energy * u.n) / stored;
  return {
    stored,
    overcharge: Math.min(...units.map((u) => u.stats.overcharge)),
    leak: units.reduce((a, u) => a + u.stats.leak * share(u), 0),
    esl: units.reduce((a, u) => a + share(u) ** 2 * (u.stats.esl / u.n), 0),
    fault: (charge: number) => 1 - units.reduce((ok, u) => ok * (1 - unitFault(u.stats.fault, charge)) ** u.n, 1),
  };
}
export const unitFault = (fault: number, charge: number) => Math.min(0.5, fault * (charge > 1 ? 1 + 8 * (charge - 1) : charge));

/** 冷卻由最好的開始覆蓋軌道，未覆蓋的節數用 none */
function cooled(b: Build, key: 'factor' | 'rate', none: number) {
  const n = Math.max(1, qtyOf(b, 'rail'));
  let left = n, sum = 0;
  for (const u of unitsOf(b, 'cooling').sort((x, y) => y.stats[key] - x.stats[key])) {
    const take = Math.min(left, u.stats.coverage * u.n);
    sum += take * u.stats[key];
    left -= take;
  }
  return (sum + left * none) / n;
}

interface Bank { C: number; r: number; V: number; y: number }
/** 把電流分給各支路：只有電壓高過匯流排的才導通，所以高壓先放、低壓接力。傳回匯流排電壓 */
function discharge(banks: Bank[], I: number, dt: number) {
  let top = 0;
  for (const k of banks) {
    k.y = 1 / (k.r + (k.V > 0 ? dt / k.C : 0)); // 隱式一步，內阻極低時也穩定
    top = Math.max(top, k.V);
  }
  if (I <= 0) return top;
  // 由全部不導通開始，逐步把高過匯流排的支路接上，直到不變
  let bus = -Infinity, on = -1;
  for (let pass = 0; pass <= banks.length; pass++) {
    let g = 0, gv = 0, count = 0;
    for (const k of banks) if (k.V > bus) { g += k.y; gv += k.y * k.V; count++; }
    if (count === on) break;
    on = count;
    bus = (gv - I) / g;
  }
  for (const k of banks) if (k.V > bus) k.V = Math.max(0, k.V - ((k.V - bus) * k.y * dt) / k.C);
  return bus;
}

/** 按住充電時每秒升幾多；漏電高的電容越充越慢，甚至升不到超充 */
export const chargeRate = (q: number, seconds: number, leak: number) => (q > 1 ? 0.35 : 1) / seconds - leak * q;

/**
 * 模擬一次發射。電路：電容（並聯）→ 整形器 → 軌道 → 電樞；電容放完後由二極體續流。
 */
export function fireGun(b: Build, { charge = 1, health = 1, heat: carry = 0, energyFactor = 1 }: FireOptions = {}): GunResult | null {
  if (!canFire(b)) return null;
  const shaper = statsOf(b, 'shaper')!, rail = statsOf(b, 'rail')!, arm = statsOf(b, 'armature')!;
  const mat = statsOf(b, 'projectile')!, frame = statsOf(b, 'frame')!;
  const nRail = qtyOf(b, 'rail');

  const { stored, esl, fault } = bankOf(b), supply = supplyOf(b).energy;
  const energy = Math.min(stored, supply) * charge * energyFactor;
  // 每款電容一個支路，各有開關（二極體），不會互相倒灌
  const banks = unitsOf(b, 'cap').map(({ part, stats, n }) => {
    const rated = TIER_VOLTS[part.tier];
    return { C: (2 * stats.energy * n) / rated ** 2, r: stats.esr / n, y: 0, V: rated * Math.sqrt(energy / stored) };
  });

  const ms = slugMass({ ...b.slug, density: mat.density }), mass = ms + arm.mass;
  const length = rail.length * nRail;
  const gradient = rail.gradient * (0.8 + 0.2 * health);
  const hot = 1 + 0.35 * Math.min(2, carry);
  const contact = arm.resistance * (1.6 - 0.6 * health);
  const fixedL = shaper.inductance + esl;

  let I = 0, x = 0, v = 0, heat = 0, peakCurrent = 0, peakForce = 0, L = fixedL;
  const base = Math.sqrt(fixedL * Math.min(...banks.map((k) => k.C))) / 120;
  for (let i = 0; i < 40000 && x < length; i++) {
    const sat = (I / shaper.saturation) ** 4;
    L = shaper.inductance * (0.15 + 0.85 / (1 + sat)) + esl + rail.gradient * x;
    const railR = (rail.resistance * x + rail.joint * Math.floor(x / rail.length)) * hot;
    const R = shaper.resistance + railR + contact;
    const raw = 0.5 * gradient * I * I;
    // 軌道被撐開：推力係數下降
    const g = gradient * (1 - 0.3 * Math.min(1, over(raw / rail.stiffness)));
    const dt = Math.min(base, (0.03 * L) / (R + g * v));
    const bus = discharge(banks, I, dt);
    I = Math.max(0, I + ((bus - I * (R + g * v)) / L) * dt);
    // 超出電樞上限的電流只變成電弧；超過脫離速度後推力大減
    const useful = Math.min(I, arm.maxCurrent) + 0.25 * Math.max(0, I - arm.maxCurrent);
    const force = 0.5 * g * useful * useful * (1 - arm.friction) * (v > arm.maxSpeed ? 0.35 : 1);
    v += (force / mass) * dt;
    x += v * dt;
    heat += I * I * (railR + contact) * dt;
    peakCurrent = Math.max(peakCurrent, I);
    peakForce = Math.max(peakForce, 0.5 * gradient * I * I);
    if (I < peakCurrent * 0.004) break;
  }

  const currentLoad = peakCurrent / arm.maxCurrent, forceLoad = peakForce / frame.maxForce, railLoad = peakForce / rail.stiffness;
  const weightLoad = weightOf(b) / frame.load, speedLoad = v / arm.maxSpeed;
  const shake = Math.min(0.4, (over(forceLoad) * 0.14 + over(weightLoad) * 0.2) * (1 - frame.damping));
  const velocity = v * (1 - shake);

  // 彈芯：受力 ÷ 截面 ×（細長比 / 10）²，越幼長越易屈斷
  const area = Math.PI * (b.slug.diameter / 2) ** 2;
  const slugLoad = ((peakForce / area) * Math.max(1, b.slug.length / b.slug.diameter / 10) ** 2) / mat.toughness;
  const effectiveLength = b.slug.length * (slugLoad > 1 ? Math.max(0.15, slugLoad ** -0.6) : 1);

  const heatRise = heat / (rail.heatCap * nRail * cooled(b, 'factor', 1));
  const abuse = 1 + 1.5 * over(currentLoad) + over(railLoad) + over(speedLoad) * 2 + shake * 2 + 6 * Math.max(0, charge - 1);
  // 出膛時電感內剩餘能量會在炮口起弧
  const leftover = 0.5 * L * I * I * (1 - shaper.recovery);
  const muzzle = (0.12 * leftover) / (rail.heatCap * nRail);
  const wear = Math.min(1, (0.8 * (heatRise * (1 + 0.5 * carry) * abuse + muzzle)) / rail.wearResist);

  return {
    energy, velocity, peakCurrent, peakForce, currentLoad, forceLoad, railLoad, weightLoad, slugLoad, speedLoad,
    satLoad: peakCurrent / shaper.saturation, shake, heatRise, wear, mass, slugMass: ms,
    kinetic: 0.5 * ms * velocity ** 2, efficiency: energy ? (0.5 * mass * velocity ** 2) / energy : 0,
    fee: Math.round(unitsOf(b, 'power').reduce((a, u) => a + u.stats.fee * u.n, 0) * charge * (1 - 0.5 * shaper.recovery)),
    chargeLimited: supply < stored * 0.98, pulseSpent: peakCurrent ? I / peakCurrent : 0,
    faultChance: fault(charge),
    effectiveLength,
  };
}

/** 發射後殘留的熱：散熱越快，下一炮越涼。pause 是兩炮之間的休息，連射時很短 */
export const coolDown = (b: Build, heat: number, pause = 1) => heat / (1 + (cooled(b, 'rate', 0.6) + statsOf(b, 'frame')!.vent) * pause);

/** 單一材料的穿深 (mm)：低速受強度限制，高速趨向流體極限 L√(ρp/ρt)；彈芯比靶軟會打折 */
export function penetration(slug: { length: number; density: number; hardness: number }, velocity: number, mat: { density: number; strength: number; hardness: number; drag?: number }) {
  // 瓜肉這類軟物磨不蝕彈芯：彈芯只受阻力和強度減速，一路衝到停為止，沒有長度上限
  if (mat.drag) return (slug.length * 1000 * slug.density) / (mat.drag * mat.density) * Math.log(1 + (mat.drag * mat.density * velocity ** 2) / (2 * mat.strength));
  const rigid = (slug.density * velocity ** 2) / (2 * mat.strength);
  const hydro = Math.sqrt(slug.density / mat.density);
  if (rigid <= 0) return 0;
  const soft = Math.min(1, (slug.hardness / mat.hardness) ** 0.75);
  return slug.length * 1000 * ((rigid * hydro) / (rigid + hydro)) * soft;
}

export interface HitResult {
  /** 打入幾多 mm，只用來畫坑道和數件數 */
  depth: number; total: number;
  /** 進度 0..1：有的穿透力 ÷ 射穿全部所需的穿透力。不按 mm 計，否則厚而軟的夾層會佔去大部分進度 */
  fraction: number; cleared: boolean;
  /** 同上，但射穿之後的餘力都計，可以大過 1 */
  margin: number;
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
  let budget = 1, depth = 0, needed = 0, shieldRatio: number | null = null;

  if (target.shield) {
    shieldRatio = (0.5 * gun.slugMass * v * v) / (Math.PI * (b.slug.diameter / 2) ** 2) / target.shield;
    if (shieldRatio < 1) return { depth: 0, total, fraction: shieldRatio * 0.3, margin: shieldRatio * 0.3, cleared: false, impactVelocity: v, exitVelocity: 0, shieldRatio };
    budget -= 1 / shieldRatio;
  }
  const power = budget;
  // 每過一層磨走約 0.6 個直徑的彈尖
  const tip = Math.min(0.5, (0.6 * b.slug.diameter) / gun.effectiveLength);
  target.layers.forEach((layer, i) => {
    const worn = i && !isSoft(layer.material) ? tip : 0;
    const reach = penetration({ length: gun.effectiveLength, density: mat.density, hardness: mat.hardness }, v, MATERIALS[layer.material]) / slant;
    const need = layer.mm / reach;
    needed += worn + need;
    budget -= worn;
    if (budget <= 0) return;
    depth += need > budget ? budget * reach : layer.mm;
    budget -= need;
  });
  const cleared = depth >= total - 1e-9, margin = cleared ? Math.max(1, power / needed) : Math.min(0.999, power / needed);
  return {
    depth, total, cleared, shieldRatio, impactVelocity: v, margin,
    fraction: target.shield ? 0.3 + 0.7 * Math.min(1, margin) : Math.min(1, margin),
    exitVelocity: cleared ? v * Math.sqrt(Math.max(0, budget)) : 0,
  };
}

/** 一句瓶頸提示，按嚴重程度排序 */
export function bottleneck(b: Build, gun: GunResult | null, health: number): string {
  if (!gun) {
    const cap = qtyOf(b, 'cap'), rail = qtyOf(b, 'rail');
    if (baysUsed(b) > baysTotal(b)) return '掛位超出炮架上限，要拆走一些零件。';
    if (!cap && !rail) return '先買電容和軌道，四件齊就能開炮。';
    return !cap ? '欠電容，未能儲電。' : '欠軌道，彈丸無處加速。';
  }
  if (health < 0.25) return '軌道嚴重磨損，推力大減，到「軌道」頁維修。';
  if (gun.energy <= 0) return '冷卻用光了電，沒有電可以充。加電源或減冷卻。';
  if (gun.slugLoad > 1.02) return qtyOf(b, 'projectile') && b.items.projectile.coin ? '硬幣頂不住這麼大的推力，會碎開。換一款彈芯。' : '彈芯太幼長，在炮管內折斷。加粗、縮短，或換韌性高的材料。';
  if (gun.chargeLimited) return '電源太弱，電容充不滿。加電源。';
  if (gun.currentLoad > 1.05) return qtyOf(b, 'armature') ? '電流超出電樞上限，正在熔蝕。換電樞或用整形器削峰。' : '電流太大，彈芯自己導電頂不住。加電樞。';
  if (gun.speedLoad > 1.02) return '太快，電樞脫離軌道起弧。換脫離速度高的電樞。';
  if (gun.railLoad > 1.05) return '軌道被撐開，推力流失。換剛性高的軌道或削峰。';
  if (gun.forceLoad > 1.05) return qtyOf(b, 'frame') ? '後座力超出炮架上限，震走初速。' : '後座力太大，磚頭頂不住。加炮架。';
  if (gun.weightLoad > 1.02) return '太重，炮架正在搖晃。減件數或換承重高的炮架。';
  if (gun.satLoad > 1.1) return '整形器飽和，削峰失效。';
  if (gun.wear > 0.1) return '軌道損耗很快。加冷卻，或者加長軌道分散熱量。';
  if (gun.pulseSpent > 0.6) return '出膛時電流仍很強，加多幾節軌道會更快。';
  if (gun.pulseSpent < 0.1) return '電流在出膛前已放完，軌道偏長。加電容更有用。';
  return '各部件大致平衡。可以試試調彈芯尺寸。';
}

/** 射不穿時：同一支炮只改彈芯尺寸（免費）會不會明顯深一點 */
export function shapeTip(b: Build, target: Target, condition: FireOptions = {}): string | null {
  const id = idOf(b, 'projectile'), mat = statsOf(b, 'projectile'), now = fireGun(b, condition);
  if (!id || !mat || !now) return null;
  const was = hitTarget(b, now, target).fraction, full = (condition.charge ?? 1) < 0.95 && fireGun(b, { ...condition, charge: 1 });
  if (full && was < 1 && hitTarget(b, full, target).cleared) return '充滿電就有機會射穿，下次按住久一點。';
  if (id === 'coin') return target.id === 'paper' || target.id === 'can' ? null : '硬幣又薄又輕，衝不深。換一款棒形彈芯，再調長。';
  const [l0, l1] = mat.lengths, [d0, d1] = mat.diameters;
  // 射得穿的話揀改動最少的（只改一樣優先），否則揀最深的
  const step = (x: number, y: number) => (x === y ? 0 : 0.4 + Math.abs(Math.log(x / y))), far = (s: Slug) => step(s.length, b.slug.length) + step(s.diameter, b.slug.diameter);
  let best = b.slug, top = was;
  const lengths = [b.slug.length, ...Array.from({ length: 7 }, (_, i) => l0 * (l1 / l0) ** (i / 6))], widths = [b.slug.diameter, ...Array.from({ length: 5 }, (_, i) => d0 * (d1 / d0) ** (i / 4))];
  for (const length of lengths) for (const diameter of widths) {
    const slug = { length, diameter }, next = { ...b, slug }, gun = fireGun(next, condition);
    if (!gun) continue;
    const f = hitTarget(next, gun, target).fraction;
    if (f > top + 0.005 || (f >= 1 && (top < 1 || far(slug) < far(best)))) { top = f; best = slug; }
  }
  if (top < was * 1.25 && !(top >= 1 && was < 1)) return null;
  // 改完就射得穿的話，少少改動都要講；否則太細的改動不值得提
  const least = top >= 1 && was < 1 ? 0.005 : 0.12;
  const dir = (x: number, y: number, more: string, less: string) => { const by = y / x - 1; return Math.abs(by) <= least ? [] : [(by > 0 ? more : less) + (Math.abs(by) < 0.12 ? '少少' : '')]; };
  const how = [...dir(b.slug.length, best.length, '調長', '縮短'), ...dir(b.slug.diameter, best.diameter, '調粗', '調幼')].join('、');
  return how ? `先試免費的：彈芯${how}，${top >= 1 ? '同一支炮就有機會射穿' : `穿透力大約有 ${(top / was).toFixed(1)} 倍`}。` : null;
}
