// 43 個零件數值的名稱、格式和好壞方向。介面的零件卡、比較表和測試都讀這裡。
import type { Slot, Stats } from './parts';

export const sig = (n: number, d = 3) => (n === 0 ? '0' : Math.abs(n) >= 1000 ? Math.round(n).toLocaleString('en-US') : String(Number(n.toPrecision(d))));
export const si = (n: number, unit: string) => {
  const a = Math.abs(n), [k, p] = a >= 1e9 ? [1e9, 'G'] : a >= 1e6 ? [1e6, 'M'] : a >= 1e3 ? [1e3, 'k'] : [1, ''];
  return `${sig(n / k)} ${p}${unit}`;
};
export const kg = (n: number) => (n < 1 ? `${sig(n * 1000)} g` : n >= 1000 ? `${sig(n / 1000)} t` : `${sig(n)} kg`);
const pct = (d = 0) => (n: number) => `${Number((n * 100).toFixed(d))}%`;
const micro = (u: string) => (n: number) => `${sig(n * 1e6)} µ${u}`;
const milli = (u: string) => (n: number) => `${sig(n * 1e3)} m${u}`;
const range = (n: [number, number]) => (n[0] === n[1] ? `${sig(n[0] * 1000)} mm` : `${sig(n[0] * 1000)}–${sig(n[1] * 1000)} mm`);

export interface StatInfo<S extends Slot = Slot> {
  key: keyof Stats[S];
  label: string;
  /** 1 越高越好，-1 越低越好，0 視乎設計 */
  better: 1 | -1 | 0;
  help: string;
  format: (v: never) => string;
}
const row = <S extends Slot>(key: keyof Stats[S], label: string, better: 1 | -1 | 0, help: string, format: (v: never) => string): StatInfo<S> => ({ key, label, better, help, format });
const weight = <S extends Slot>() => row<S>('weight' as keyof Stats[S], '重量', -1, '計入炮架承重', kg);

export const STATS: { [S in Slot]: StatInfo<S>[] } = {
  power: [
    row<'power'>('watts', '輸出功率', 1, '乘供電時間就是每炮最多供電', (n: number) => si(n, 'W')),
    row<'power'>('window', '供電時間', 1, '每炮可以充幾耐', (n: number) => `${n} s`),
    row<'power'>('stability', '穩定度', 1, '越低，每炮能量越飄', pct(1)),
    row<'power'>('fee', '每炮電費', -1, '每次發射都要付', (n: number) => `$${n}`),
    weight(),
  ],
  cap: [
    row<'cap'>('energy', '儲電量', 1, '每組可儲的能量', (n: number) => si(n, 'J')),
    row<'cap'>('esr', '內阻', -1, '多組並聯會攤薄', milli('Ω')),
    row<'cap'>('esl', '內部電感', -1, '越低放電越快', micro('H')),
    row<'cap'>('leak', '漏電率', -1, '充電期間每秒流失，太高會升不到超充；混用時按儲電量平均', (n: number) => `${sig(n * 100)}%/s`),
    row<'cap'>('overcharge', '超充上限', 1, '充過這個百分比就跳掣；混用時跟最低那款', pct()),
    row<'cap'>('fault', '故障率', -1, '每組每炮爆掉的機會，超充會升', pct(1)),
    weight(),
  ],
  shaper: [
    row<'shaper'>('inductance', '電感', 0, '高：電流峰值低而長；低：猛而短', micro('H')),
    row<'shaper'>('resistance', '內阻', -1, '白白變熱的部分', milli('Ω')),
    row<'shaper'>('saturation', '飽和電流', 1, '超過後削峰失效', (n: number) => si(n, 'A')),
    row<'shaper'>('recovery', '能量回收率', 1, '減少炮口起弧和電費', pct()),
    weight(),
  ],
  rail: [
    row<'rail'>('length', '每節長度', 1, '越長加速越久', (n: number) => `${n} m`),
    row<'rail'>('gradient', '推力係數', 1, '同樣電流下的推力', (n: number) => `${sig(n * 1e6)} µH/m`),
    row<'rail'>('resistance', '電阻', -1, '每米發熱', (n: number) => `${sig(n * 1e3)} mΩ/m`),
    row<'rail'>('joint', '接口電阻', -1, '每多駁一節就多一個', milli('Ω')),
    row<'rail'>('heatCap', '耐熱量', 1, '每節可吸收的熱', (n: number) => si(n, 'J')),
    row<'rail'>('wearResist', '耐磨度', 1, '直接除低損耗', (n: number) => sig(n * 100)),
    row<'rail'>('stiffness', '剛性', 1, '受力超過就被撐開，推力流失', (n: number) => si(n, 'N')),
    weight(),
  ],
  armature: [
    row<'armature'>('maxCurrent', '電流上限', 1, '超過會熔蝕，傷軌道', (n: number) => si(n, 'A')),
    row<'armature'>('mass', '質量', -1, '不穿甲的死重', kg),
    row<'armature'>('resistance', '接觸電阻', -1, '接觸面發熱', milli('Ω')),
    row<'armature'>('friction', '摩擦', -1, '直接抵銷推力', pct(1)),
    row<'armature'>('maxSpeed', '脫離速度', 1, '再快就會離開軌道起弧', (n: number) => `${sig(n)} m/s`),
  ],
  projectile: [
    row<'projectile'>('lengths', '長度範圍', 0, '越長穿得越深，但越重越易斷', range),
    row<'projectile'>('diameters', '直徑範圍', 0, '越幼越集中，但越易斷', range),
    row<'projectile'>('density', '密度', 0, '重的穿得深，輕的射得快', (n: number) => `${sig(n / 1000)} g/cm³`),
    row<'projectile'>('hardness', '硬度', 1, '比目標軟就會壓扁', (n: number) => `${sig(n)} HV`),
    row<'projectile'>('toughness', '韌性', 1, '越高越可以做得幼長', (n: number) => sig(n / 1e9)),
    row<'projectile'>('drag', '風阻', -1, '遠靶會減速', (n: number) => sig(n)),
  ],
  frame: [
    row<'frame'>('maxForce', '受力上限', 1, '後座力超過就會震', (n: number) => si(n, 'N')),
    row<'frame'>('load', '承重', 1, '其他零件總重超過就會搖', kg),
    row<'frame'>('damping', '減震', 1, '超標時減輕影響', pct()),
    row<'frame'>('accuracy', '精準度', 1, '越低越容易斜着命中', pct()),
    row<'frame'>('bays', '掛位', 1, '電源、電容、軌道和冷卻合共可裝幾多件', (n: number) => String(n)),
    row<'frame'>('style', '上鏡度', 1, '炮越型越多人看，每條片的收入額外加成', (n: number) => `+${Math.round(n * 100)}%`),
    row<'frame'>('vent', '外殼通風', 1, '加到軌道的散熱速度；負數代表焗熱', (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '') + sig(Math.abs(n))),
  ],
  cooling: [
    row<'cooling'>('factor', '耐熱倍率', 1, '覆蓋到的軌道耐熱提升', (n: number) => `×${n}`),
    row<'cooling'>('rate', '散熱速度', 1, '越快，下一炮越涼', (n: number) => sig(n)),
    row<'cooling'>('coverage', '覆蓋節數', 1, '每部可冷卻幾節軌道', (n: number) => `${n} 節`),
    row<'cooling'>('drain', '耗電', -1, '會搶走充電用的電', (n: number) => si(n, 'W')),
    weight(),
  ],
};

/** 零件卡上預設顯示的三項 */
export const HEADLINE: Record<Slot, string[]> = {
  power: ['watts', 'window', 'stability'], cap: ['energy', 'esr', 'overcharge'], shaper: ['inductance', 'saturation', 'recovery'],
  rail: ['length', 'gradient', 'heatCap'], armature: ['maxCurrent', 'mass', 'maxSpeed'], projectile: ['density', 'hardness', 'toughness'],
  frame: ['bays', 'maxForce', 'load', 'style', 'vent', 'accuracy'], cooling: ['factor', 'coverage', 'drain'],
};
