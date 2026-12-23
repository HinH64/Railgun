import * as audio from './audio';
import { Stage } from './render/stage';
import { addBlock, addOne, bailout, buy, load, newGame, planBuy, removeOne, repair, repairCost, resale, sell, setSlug, shoot, targetOf, unitResale, type GameState, type Shot } from './sim/game';
import { PART, PARTS, SLOT, SLOTS, baysTotal, baysUsed, countOf, countable, idOf, mixable, priceOf, qtyOf, statsOf, tierOf, unitsOf, weightOf, type Part, type Slot } from './sim/parts';
import { bankOf, bottleneck, chargeRate, fireGun, hitTarget, impactSpeed, supplyOf, unitFault, type GunResult } from './sim/physics';
import { HEADLINE, STATS, kg, si, sig, type StatInfo } from './sim/statinfo';
import { MATERIALS, TARGETS, totalMm } from './sim/targets';

const $ = <E extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as E;
const KEY = 'railgun.save.v1';

const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* 私隱模式：不存檔照玩 */ } };

const saved = load(read(KEY));
let state: GameState = saved.state;
let slot: Slot = qtyOf(state.build, 'cap') && !qtyOf(state.build, 'rail') ? 'rail' : 'cap';
let busy = false;
let muted = read('railgun.mute') === '1';

// ---------- 數字格式 ----------
const money = (n: number) => '$' + Math.round(n).toLocaleString('en-US');
const mm = (n: number) => (n < 1 ? n.toFixed(2) : n < 100 ? n.toFixed(1) : Math.round(n).toString());

// ---------- 小型 DOM 工具：只用 textContent ----------
type Kid = Node | string | null | false;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> & { css?: Record<string, string> } = {}, ...kids: Kid[]) {
  const { css, ...rest } = props;
  const e: HTMLElementTagNameMap[K] = document.createElement(tag);
  Object.assign(e, rest);
  for (const [k, v] of Object.entries(css ?? {})) e.style.setProperty(k, v);
  e.append(...kids.filter((x): x is Node | string => !!x));
  return e;
}
const press = (label: Kid, onclick: () => void, className = 'alt', disabled = false) => el('button', { className, disabled, onclick }, label);
const pair = (k: string, v: Kid, cls = '') => el('div', { className: cls }, el('dt', {}, k), el('dd', {}, v));

let toastTimer = 0;
function toast(text: string, ms = 1800) {
  $('toast').textContent = text;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { $('toast').hidden = true; }, ms);
}

// ---------- 舞台 ----------
let stage: Stage;
try {
  stage = new Stage($<HTMLCanvasElement>('view'));
  if (import.meta.env.DEV) Object.assign(window, { stage }); // 逐格截圖用
} catch (e) {
  $('nogl').hidden = false;
  throw e;
}
stage.onPick = (s) => { if (!busy) { slot = s; render(); } };

function commit(next: GameState | null, sound?: () => void) {
  if (!next) return;
  const help = bailout(next);
  if (help) toast('學校資助你重新砌一支', 2400);
  state = help ?? next;
  write(KEY, JSON.stringify(state));
  sound?.();
  stage.setBuild(state.build);
  render();
}

// ---------- 畫面 ----------
const simulate = (build = state.build, health = state.health) => fireGun(build, { health, heat: state.heat });

function render() {
  const gun = simulate();
  $('money').textContent = money(state.money);
  renderTargets();
  renderGauges(gun);
  renderShop(gun);
  $<HTMLButtonElement>('fire').disabled = !gun || busy;
  stage.select(slot);
  stage.setTarget(targetOf(state));
}

function renderTargets() {
  const nav = $('targets'), at = nav.scrollLeft;
  nav.replaceChildren(...TARGETS.map((t) => {
    const best = state.best[t.id] ?? 0;
    const b = el('button', { title: `${t.note}，${t.distance} m。${t.tip}`, onclick: () => { state = { ...state, target: t.id }; commit(state); } },
      el('b', {}, t.name),
      el('span', {}, el('span', {}, t.shield ? '障壁' : `${Math.round(totalMm(t) * 10) / 10} mm`), el('span', {}, money(t.bounty))),
      el('i', { css: { '--p': `${best * 100}%` } }));
    b.setAttribute('aria-pressed', String(t.id === state.target));
    b.setAttribute('aria-label', `${t.name}，${t.note}，距離 ${t.distance} 米，賞金 ${money(t.bounty)}，最佳進度 ${Math.floor(best * 100)}%`);
    return b;
  }));
  nav.scrollLeft = at;
}

/** 目前設計對目標的預計成效 */
function reach(gun: GunResult, build = state.build) {
  const t = targetOf(state), h = hitTarget(build, gun, t);
  return h.shieldRatio !== null && h.shieldRatio < 1
    ? { label: '障壁強度', value: `${(h.shieldRatio * 100).toPrecision(2)}%`, unit: '', part: h.shieldRatio, score: h.fraction }
    : { label: '滿電穿深', value: mm(h.depth), unit: `/ ${mm(h.total)} mm`, part: h.depth / h.total, score: h.fraction };
}

function renderGauges(gun: GunResult | null) {
  $('hint').textContent = bottleneck(state.build, gun, state.health);
  const gauge = (label: string, value: string, unit: string, p: number, tone = '') => {
    const g = pair(label, el('span', {}, value, ' ', el('small', {}, unit)), tone);
    g.append(el('i', { css: { '--p': `${p * 100}%` } }));
    return g;
  };
  if (!gun) { $('gauges').replaceChildren(...['滿電初速', '滿電穿深', '電流／受力', '軌道狀態'].map((l) => gauge(l, '–', '', 0))); return; }
  const r = reach(gun), load = Math.max(gun.currentLoad, gun.forceLoad);
  $('gauges').replaceChildren(
    gauge('滿電初速', sig(gun.velocity), 'm/s', Math.log10(gun.velocity + 1) / 3.7),
    gauge(r.label, r.value, r.unit, r.part, r.part < 1 ? 'warn' : ''),
    gauge(gun.currentLoad >= gun.forceLoad ? '電流負荷' : '受力負荷', `${Math.round(load * 100)}`, '%', load, load > 1.05 ? 'bad' : load > 0.85 ? 'warn' : ''),
    gauge('軌道狀態', `${Math.round(state.health * 100)}%`, `每炮 −${(gun.wear * 100).toFixed(1)}`, state.health, state.health < 0.25 ? 'bad' : state.health < 0.5 ? 'warn' : ''),
  );
}

function renderShop(gun: GunResult | null) {
  $('slots').replaceChildren(...SLOTS.map((s) => {
    const units = unitsOf(state.build, s.id), id = units.length > 0, tier = tierOf(state.build, s.id), n = qtyOf(state.build, s.id);
    const b = el('button', { className: s.required && !id ? 'need' : '', onclick: () => { slot = s.id; render(); $('cards').scrollTop = 0; } },
      s.name, n > 1 && el('em', {}, `×${n}`), el('b', {}, ...[1, 2, 3].map((k) => el('i', { className: k <= tier ? 'on' : '' }))));
    b.setAttribute('aria-pressed', String(s.id === slot));
    b.setAttribute('aria-label', `${s.name}，${id ? units.map((u) => u.part.name + (u.n > 1 ? ` ${u.n} ${s.unit}` : '')).join('、') : '未安裝'}`);
    return b;
  }));

  const info = SLOT[slot], current = idOf(state.build, slot);
  const cards: Kid[] = [el('p', {}, el('b', {}, info.name), info.job)];
  if (countable(slot) || slot === 'frame') cards.push(bays());
  if (mixable(slot) && current) cards.push(el('p', { className: 'combo' }, '現有組合：', ...unitsOf<Slot>(state.build, slot).map((u, i, all) => el('b', {}, `${u.part.name} ×${u.n}${i < all.length - 1 ? '、' : ''}`))));
  if (slot === 'rail' && current) cards.push(stepper(PART[current]));
  if (slot === 'projectile') cards.push(workshop());
  if (slot === 'rail' && current && state.health < 0.995) {
    const cost = repairCost(state);
    cards.push(press(`維修軌道至 100%：${money(cost)}`, () => commit(repair(state), audio.buyClick), 'alt', cost > state.money));
  }
  // 現用級數排最前，之後是更高級，最後才是舊級
  const mine = Math.max(1, tierOf(state.build, slot));
  // 混用的部件：裝了的排最前，方便加減
  const inUse: Part[] = mixable(slot) ? unitsOf<Slot>(state.build, slot).map((u) => u.part) : [];
  if (inUse.length) cards.push(el('h2', {}, '使用中'), ...inUse.map((p) => card(p, gun)));
  for (const tier of [1, 2, 3].sort((a, b) => Number(a < mine) - Number(b < mine) || a - b)) {
    const parts = PARTS.filter((p) => p.slot === slot && p.tier === tier && !inUse.includes(p));
    if (parts.length) cards.push(el('h2', {}, `第 ${tier} 級`), ...parts.map((p) => card(p, gun)));
  }
  if (current && resale(state, slot) > 0) {
    const next = sell(state, slot);
    cards.push(next
      ? press(`全部拆走並賣回：+${money(resale(state, slot))}`, () => commit(next, audio.buyClick))
      : press('先減少件數，才可拆走炮架', () => {}, 'alt', true));
  }
  $('cards').replaceChildren(...cards.filter((c): c is Node => !!c));
}

function bays() {
  const used = baysUsed(state.build), total = baysTotal(state.build);
  return el('div', { className: used >= total ? 'bays full' : 'bays' },
    el('span', {}, `掛位 ${used} / ${total}`), el('i', { css: { '--p': `${(used / total) * 100}%` } }),
    used >= total && el('small', {}, '已滿。換掛位多的炮架，或拆走其他件。'));
}

/** 數量加減：每加一件都要付錢 */
function stepper(part: Part) {
  const n = countOf(state.build, part.id), { unit } = SLOT[part.slot], block = addBlock(state, part), less = removeOne(state, part);
  const step = (sign: string, note: string, next: () => GameState | null, off: boolean, id: string) => {
    const b = el('button', { id, disabled: off, onclick: () => { commit(next(), audio.buyClick); document.getElementById(id)?.focus({ preventScroll: true }); } }, el('b', {}, sign), el('small', {}, note));
    b.setAttribute('aria-label', `${sign === '＋' ? '加' : '減'}一${unit}${part.name}，${note}`);
    return b;
  };
  const price = part.price ? money(part.price) : '免費';
  return el('div', { className: 'stepper' },
    step('−', less ? `退 ${money(unitResale(state, part))}` : '最少 1', () => less, !less, `less-${part.id}`),
    el('div', {}, el('b', {}, String(n), el('span', {}, ` ${unit}`)), el('small', {}, part.name)),
    step('＋', block === 'bays' ? '掛位已滿' : block === 'money' ? `欠 ${money(part.price - state.money)}` : price, () => addOne(state, part), !!block, `more-${part.id}`));
}

/** 彈芯工房：長度和直徑免費調校 */
function workshop() {
  const m = statsOf(state.build, 'projectile')!, note = el('p', {});
  const paint = () => {
    const g = simulate();
    renderGauges(g);
    note.textContent = g ? `重 ${kg(g.slugMass)}，受力是折斷上限的 ${Math.round(g.slugLoad * 100)}%${g.slugLoad > 1 ? '，會斷' : ''}` : '';
    note.className = g && g.slugLoad > 1 ? 'down' : '';
  };
  const slider = (label: string, key: 'length' | 'diameter', [lo, hi]: [number, number]) => {
    const out = el('output', {}), show = () => { out.textContent = `${sig(state.build.slug[key] * 1000)} mm`; };
    const input = el('input', { type: 'range', min: '0', max: '100', step: '0.5', disabled: lo === hi });
    // 對數刻度，短的一端也容易調
    input.value = String(lo === hi ? 0 : (Math.log(state.build.slug[key] / lo) / Math.log(hi / lo)) * 100);
    input.addEventListener('input', () => {
      state = setSlug(state, { ...state.build.slug, [key]: lo * (hi / lo) ** (Number(input.value) / 100) });
      stage.setBuild(state.build);
      show();
      paint();
    });
    input.addEventListener('change', () => commit(state));
    show();
    const row = el('label', {}, el('span', {}, label, out));
    row.append(input);
    return row;
  };
  const box = el('div', { className: 'workshop' }, slider('長度', 'length', m.lengths), slider('直徑', 'diameter', m.diameters), note);
  paint();
  return box;
}

type Row = StatInfo & { format: (v: unknown) => string };
const rowsOf = (s: Slot) => STATS[s] as unknown as Row[];
const statOf = (p: Part | null, key: string) => (p ? (p.stats as unknown as Record<string, number>)[key] : undefined);

/** 價錢按鈕：可混用的部件是加一件；其他是換款式，按總價顯示 */
function buyButton(part: Part, verb = '', after?: () => void) {
  const p = planBuy(state, part), own = !mixable(part.slot) && countOf(state.build, part.id) > 0;
  const cost = 'cost' in p ? p.cost : 0, want = part.slot === 'rail' ? qtyOf(state.build, part.slot) : 1;
  const label = own ? '使用中' : p.n ? (cost < 0 ? `${verb && '換上，'}退 ${money(-cost)}` : `${verb}${cost === 0 ? '免費' : money(cost)}`) : 'reason' in p && p.reason === 'bays' ? '掛位不足' : `欠 ${money('short' in p ? p.short : 0)}`;
  const count = mixable(part.slot) && p.n ? `加一${SLOT[part.slot].unit}` : !own && p.n > 0 && (p.n > 1 || want > 1) ? `${p.n} ${SLOT[part.slot].unit}${p.n < want ? '（減量）' : ''}` : '';
  const b = press(label, () => { commit(buy(state, part), audio.buyClick); after?.(); }, cost < 0 ? 'buy back' : 'buy', own || !p.n);
  if (count) b.append(el('small', {}, count));
  b.setAttribute('aria-label', `${part.name}：${label}${count}`);
  return b;
}

/** 某部件裝了幾多款 */
const qtyKinds = (s: Slot) => unitsOf(state.build, s).length;

function card(part: Part, gun: GunResult | null) {
  const own = countOf(state.build, part.id) > 0, mix = mixable(part.slot);
  const rows = HEADLINE[part.slot].map((k) => rowsOf(part.slot).find((r) => r.key === k)!);
  return el('article', { className: own ? 'own' : '' },
    el('div', {}, el('h3', {}, part.name), el('p', {}, part.note)), !(own && mix) && buyButton(part),
    el('dl', {}, ...rows.map((r) => pair(r.label, r.format(statOf(part, r.key as string))))),
    own && mix && stepper(part),
    el('footer', {}, own && !mix ? el('span', {}) : effect(part, gun) || el('span', {}), press(own && qtyKinds(part.slot) < 2 ? '全部數值' : '詳細比較', () => openCompare(part), 'more')));
}

/** 裝上後會怎樣：直接算給玩家看 */
function effect(part: Part, gun: GunResult | null): Kid {
  const p = planBuy(state, part);
  if (!gun) return null;
  if (!('build' in p)) return null;
  const g = simulate(p.build, part.slot === 'rail' ? 1 : state.health);
  if (!g) return null;
  const a = reach(gun), b = reach(g, p.build);
  const arrow = (x: number, y: number, better = y > x) => (Math.abs(y - x) < Math.abs(x) * 0.005 ? '' : better ? 'up' : 'down');
  return el('p', {}, mixable(part.slot) ? '加一件：初速 ' : '初速 ', el('b', { className: arrow(gun.velocity, g.velocity) }, sig(g.velocity)), '，',
    b.label === '障壁強度' ? '障壁 ' : '穿深 ', el('b', { className: arrow(a.score, b.score) }, b.value), '，損耗 ',
    el('b', { className: arrow(gun.wear, g.wear, g.wear < gun.wear) }, `${(g.wear * 100).toFixed(1)}%`));
}

// ---------- 比較表與總表 ----------
const sheet = $<HTMLDialogElement>('sheet');
function openSheet(title: string, sub: string, body: Node[], actions: Node[] = []) {
  sheet.querySelector('h2')!.textContent = title;
  sheet.querySelector('header p')!.textContent = sub;
  sheet.querySelector('.body')!.replaceChildren(...body);
  sheet.querySelector('.row')!.replaceChildren(...actions, press('關閉', () => sheet.close(), 'quiet'));
  if (!sheet.open) sheet.showModal();
  sheet.querySelector('.body')!.scrollTop = 0;
}

function openCompare(part: Part) {
  // 混用時跟裝得最多的另一款比較
  const others = unitsOf(state.build, part.slot).filter((u) => u.part.id !== part.id).sort((a, b) => b.n - a.n);
  const own = countOf(state.build, part.id) > 0, now = (!own || mixable(part.slot)) && others.length ? (others[0].part as Part) : null, unit = SLOT[part.slot].unit;
  const cell = (r: Row, v: number | undefined) => (v === undefined ? '–' : r.format(v));
  const head = el('tr', {}, el('th', { scope: 'col' }, '數值'), now && el('th', { scope: 'col' }, now.name), el('th', { scope: 'col' }, part.name));
  const body = rowsOf(part.slot).map((r) => {
    const a = statOf(now, r.key as string), b = statOf(part, r.key as string), diff = now && r.better && a !== b ? Math.sign((b! - a!) * r.better) : 0;
    return el('tr', {}, el('th', { scope: 'row' }, r.label, el('small', {}, r.help)), now && el('td', {}, cell(r, a)),
      el('td', { className: diff > 0 ? 'up' : diff < 0 ? 'down' : '' }, cell(r, b), diff !== 0 && el('i', {}, diff > 0 ? ' ▲' : ' ▼')));
  });
  const price = el('tr', {}, el('th', { scope: 'row' }, `售價${unit ? `（每${unit}）` : ''}`), now && el('td', {}, money(now.price)), el('td', {}, money(part.price)));
  openSheet(part.name, now ? `與使用中的「${now.name}」比較${unit ? `，數值按每${unit}計` : ''}` : part.note,
    [el('table', {}, el('thead', {}, head), el('tbody', {}, ...body, price))], own && !mixable(part.slot) ? [] : [buyButton(part, '買入 ', () => sheet.close())]);
}

function openSummary() {
  const b = state.build, gun = simulate(), t = targetOf(state);
  const line = (k: string, v: string, help = '', cls = '') => el('tr', {}, el('th', { scope: 'row' }, k, help && el('small', {}, help)), el('td', { className: cls }, v));
  const parts = SLOTS.flatMap((s) => {
    const units = unitsOf(b, s.id);
    if (!units.length) return [el('tr', {}, el('th', { scope: 'row' }, s.name), el('td', {}, '未安裝'), el('td', {}, '–'))];
    return units.map(({ part: p, n }, i) => el('tr', {}, el('th', { scope: 'row' }, i ? '' : s.name), el('td', {}, p.name + (n > 1 ? ` ×${n}` : '')), el('td', {}, money(p.price * n))));
  });
  const bodyNodes: Node[] = [];
  if (gun) {
    const h = hitTarget(b, gun, t), r = reach(gun);
    const worn = priceOf(b, 'rail') * 0.4 * gun.wear, risk = unitsOf(b, 'cap').reduce((a, u) => a + u.part.price * 0.3 * unitFault(u.stats.fault, 1) * u.n, 0);
    bodyNodes.push(el('h3', {}, '性能'), el('table', {}, el('tbody', {},
      line('初速', `${sig(gun.velocity)} m/s`), line(`到靶速度（${t.distance} m）`, `${sig(impactSpeed(b, gun, t))} m/s`),
      line(r.label, `${r.value} ${r.unit}`, `目標：${t.name}`, h.cleared ? 'up' : ''), line('炮口動能', si(gun.kinetic, 'J')),
      line('每炮充電', si(gun.energy, 'J')), line('效率', `${(gun.efficiency * 100).toFixed(1)}%`, '電能變成動能的比例'),
      line('發熱', `${(gun.heatRise * 100).toFixed(1)}%`, '每炮用去的軌道耐熱量'), line('穩定度', `${sig(supplyOf(b).stability * 100)}%`, '電源最差時仍有的能量'),
      line('每炮成本', money(gun.fee + worn + risk), `電費 ${money(gun.fee)}，軌道磨損約 ${money(worn)}，故障風險約 ${money(risk)}`))));
    const load = (k: string, v: number, bad: string) => {
      const tr = line(k, `${Math.round(v * 100)}%`, v > 1 ? bad : '', v > 1 ? 'down' : '');
      tr.append(el('td', { className: 'bar' }, el('i', { className: v > 1 ? 'bad' : '', css: { '--p': `${Math.min(1, v) * 100}%` } })));
      return tr;
    };
    bodyNodes.push(el('h3', {}, '負荷（超過 100% 就會出事）'), el('table', {}, el('tbody', {},
      load('電樞電流', gun.currentLoad, '電樞熔蝕，傷軌道'), load('炮架受力', gun.forceLoad, '後座震走初速'), load('軌道剛性', gun.railLoad, '軌道撐開，推力流失'),
      load(`承重 ${kg(weightOf(b))}`, gun.weightLoad, '炮架搖晃，震走初速'), load('彈芯折斷', gun.slugLoad, '彈芯斷開，穿深減少'), load('電樞脫離', gun.speedLoad, '離軌起弧，傷軌道'),
      load('整形器飽和', gun.satLoad, '削峰失效'))));
  }
  bodyNodes.push(el('h3', {}, '零件'), el('table', { className: 'parts' }, el('tbody', {}, ...parts)));
  openSheet('全炮總表', gun ? `滿電，軌道 ${Math.round(state.health * 100)}%` : '零件未齊，未能計算性能', bodyNodes);
}
$('summary').addEventListener('click', openSummary);

// ---------- 充電與發射 ----------
const fireBtn = $<HTMLButtonElement>('fire');
const [fireBar, fireText, fireSub] = ['i', 'span', 'small'].map((s) => fireBtn.querySelector<HTMLElement>(s)!);
let q = 0, limit = 1.2, holding = false, raf = 0;

function paintFire(on: boolean) {
  fireBtn.classList.toggle('on', on);
  fireBtn.classList.toggle('over', on && q > 1);
  fireBar.style.setProperty('--q', String(on ? q / limit : 1));
  fireText.textContent = on ? `${Math.round(q * 100)}%` : '按住充電';
  fireSub.textContent = !on ? '放手發射' : q > 1 ? '超充中，更傷軌道' : '放手發射';
}

function startCharge() {
  if (holding || busy || fireBtn.disabled) return;
  const gun = simulate();
  if (!gun) return;
  const cap = bankOf(state.build);
  holding = true;
  limit = cap.overcharge;
  fireBtn.style.setProperty('--full', `${100 / limit}%`);
  q = 0;
  // 越大的炮充得越久，但不會悶
  const seconds = 0.9 + clamp01(Math.log10(gun.energy / 5e3) / 3) * 1.3;
  let last = performance.now();
  const step = (now: number) => {
    if (!holding) return;
    // 首格的 now 可能早於 last；慢機掉格時每格最多計 0.1 秒
    const was = q;
    q = Math.max(0, q + clamp(now - last, 0, 100) / 1000 * chargeRate(q, seconds, cap.leak));
    // 漏電追上充電：停在 100%
    if (was <= 1 && q > 1 && chargeRate(1.001, seconds, cap.leak) <= 0) q = 1;
    last = now;
    if (q >= limit) {
      cancelCharge();
      audio.trip();
      toast('跳掣！充電過頭，今次沒有發射');
      return;
    }
    stage.charge = q;
    audio.charge(q);
    paintFire(true);
    raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
}
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const clamp01 = (x: number) => clamp(x, 0, 1);

function cancelCharge() {
  holding = false;
  cancelAnimationFrame(raf);
  stage.charge = 0;
  audio.stopCharge();
  paintFire(false);
}

function release() {
  if (!holding) return;
  const level = q;
  cancelCharge();
  if (level < 0.12) { toast('按住耐一點，充夠電才放手'); return; }
  const r = shoot(state, level, Math.random);
  if (r) launch(r.state, r.shot);
}

function launch(next: GameState, shot: Shot) {
  busy = true;
  document.body.classList.add('firing');
  // 先存檔：中途關頁也不會失去獎金
  state = next;
  write(KEY, JSON.stringify(state));
  fireBtn.disabled = true;
  for (const id of ['targets', 'hint', 'summary']) $(id).hidden = true;
  $('shop').inert = true;
  $<HTMLButtonElement>('reset').disabled = true;
  const power = clamp01(Math.log10(shot.gun.kinetic + 1) / 6.2);
  const bounced = shot.hit.shieldRatio !== null && shot.hit.shieldRatio < 1;
  const [big, small] = [$('depth').querySelector('b')!, $('depth').querySelector('span')!];
  stage.play(shot, {
    rail: () => audio.rail(power),
    launch: () => audio.fire(power),
    near: () => audio.whoosh(power),
    impact: () => {
      audio.impact(bounced ? 'shield' : shot.target.layers[0].material, power);
      if (!bounced) { $('depth').hidden = false; big.textContent = '0'; }
    },
    depth: (d) => { big.textContent = `${mm(d)} mm`; },
    layer: (i) => {
      const l = shot.target.layers[i];
      small.textContent = `第 ${i + 1} 層：${MATERIALS[l.material].name} ${l.mm} mm`;
      if (i) audio.impact(l.material, power);
    },
    burst: () => audio.burst(shot.target.layers[0].material, power),
    far: () => audio.far(power),
    end: () => finish(shot),
  });
}

function finish(shot: Shot) {
  const { hit, gun, pay, target, fee, fault, blown, net } = shot;
  const box = $('result');
  const bounced = hit.shieldRatio !== null && hit.shieldRatio < 1;
  $('depth').hidden = true;
  box.querySelector('h2')!.textContent = bounced ? '叮！完全彈開' : hit.cleared ? '貫穿！' : `打入 ${mm(hit.depth)} mm`;
  box.querySelector('.why')!.textContent = bounced
    ? `衝擊強度只有${target.name}障壁的 ${(hit.shieldRatio! * 100).toPrecision(2)}%。`
    : hit.cleared ? `初速 ${sig(gun.velocity)} m/s，穿出後仍有 ${sig(hit.exitVelocity)} m/s。`
      : `初速 ${sig(gun.velocity)} m/s，還差 ${mm(hit.total - hit.depth)} mm 才貫穿。`;
  if (fault) box.querySelector('.why')!.textContent += '有一組「' + blown + '」爆了，今炮少了電。';
  box.querySelector('dl')!.replaceChildren(...([
    pay.fresh > 0 && pair('新紀錄', money(pay.fresh)),
    pay.repeat > 0 && pair('重複深度', money(pay.repeat)),
    pay.clear > 0 && pair('首次貫穿獎金', money(pay.clear)),
    !pay.fresh && !pay.repeat && !pay.clear && pair('安慰獎', money(pay.total)),
    fee > 0 && pair('電費', `−${money(fee)}`),
    fault > 0 && pair('更換電容', `−${money(fault)}`),
    pair('淨收入', net < 0 ? `−${money(-net)}` : money(net)),
  ] as (Node | false)[]).filter((x): x is Node => !!x));
  box.hidden = false;
  $('money').textContent = money(state.money);
  audio.cash();
  $('again').focus({ preventScroll: true });
}

function goHome() {
  if ($('result').hidden) return;
  $('result').hidden = true;
  busy = false;
  document.body.classList.remove('firing');
  for (const id of ['targets', 'hint', 'summary']) $(id).hidden = false;
  $('shop').inert = false;
  $<HTMLButtonElement>('reset').disabled = false;
  stage.home();
  render();
}

fireBtn.addEventListener('pointerdown', (e) => { if (e.button === 0) { fireBtn.setPointerCapture(e.pointerId); startCharge(); } });
fireBtn.addEventListener('pointerup', release);
fireBtn.addEventListener('pointercancel', cancelCharge);
fireBtn.addEventListener('contextmenu', (e) => e.preventDefault());
const isFireKey = (e: KeyboardEvent) => e.code === 'Space' && !(e.target instanceof HTMLButtonElement && e.target !== fireBtn);
addEventListener('keydown', (e) => {
  if (!isFireKey(e) || document.querySelector('dialog[open]')) return;
  e.preventDefault();
  if (!e.repeat) startCharge();
});
addEventListener('keyup', (e) => { if (isFireKey(e)) { e.preventDefault(); release(); } });
addEventListener('blur', cancelCharge);
$('view').addEventListener('pointerdown', () => { if (busy) stage.speed = 3; });
$('again').addEventListener('click', goHome);

// ---------- 靜音、重開 ----------
function paintMute() {
  audio.setMuted(muted);
  $('mute').textContent = muted ? '開聲' : '靜音';
  $('mute').setAttribute('aria-pressed', String(muted));
}
$('mute').addEventListener('click', () => { muted = !muted; write('railgun.mute', muted ? '1' : '0'); paintMute(); });
const dialog = $<HTMLDialogElement>('confirm');
$('reset').addEventListener('click', () => dialog.showModal());
$('no').addEventListener('click', () => dialog.close());
sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.close(); });
$('yes').addEventListener('click', () => { dialog.close(); slot = 'cap'; commit(newGame()); });

paintMute();
paintFire(false);
stage.setBuild(state.build);
render();
if (saved.note) { write(KEY, JSON.stringify(state)); toast(saved.note, 6000); }
