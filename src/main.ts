import * as audio from './audio';
import { Stage } from './render/stage';
import { addBlock, addOne, askOf, asksOf, bailout, buy, load, marksOf, newGame, planBuy, removeOne, repair, repairCost, resale, sell, setSlug, shoot, targetOf, unitResale, type GameState, type Shot } from './sim/game';
import { PART, PARTS, SLOT, SLOTS, baysTotal, baysUsed, countOf, countable, idOf, mixable, priceOf, qtyOf, statsOf, tierOf, unitsOf, weightOf, type Part, type Slot } from './sim/parts';
import { bankOf, bottleneck, chargeRate, fireGun, hitTarget, impactSpeed, shapeTip, supplyOf, unitFault, type GunResult } from './sim/physics';
import { HEADLINE, STATS, kg, si, sig, type StatInfo } from './sim/statinfo';
import { targetFor, type Ask } from './sim/requests';
import { COLORS, PATTERNS, type Livery } from './sim/livery';
import { STOCK } from './render/paint';
import { MATERIALS, label, piecesThrough, totalMm } from './sim/targets';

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
/** 觀看次數：過萬用「萬」 */
const count = (n: number) => (n < 1e4 ? `${Math.round(n).toLocaleString('en-US')} 次` : n < 1e8 ? `${sig(n / 1e4)} 萬次` : `${sig(n / 1e8)} 億次`);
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
stage.onShell = audio.shell;
stage.onPick = (s) => { if (!busy) { slot = s; render(); openShop(true); } };

function commit(next: GameState | null, sound?: () => void) {
  if (!next) return;
  const help = bailout(next), rebuilt = next.build !== state.build;
  if (help) toast('學校資助你重新砌一支', 2400);
  state = help ?? next;
  write(KEY, JSON.stringify(state));
  sound?.();
  if (rebuilt || help) resetRitual();
  stage.setBuild(state.build);
  render();
}

// ---------- 收起與展開 ----------
/** 手機上商店平時收起，把畫面留給炮；電腦版一直打開，這個 class 沒有作用 */
function openShop(on: boolean) { $('app').classList.toggle('shopping', on); stage.select(focused()); }
const compact = matchMedia('(max-width: 860px), (max-height: 500px)');
/** 正在換哪個部件：它的艙門會打開。手機收起商店就全部合上 */
const focused = () => (compact.matches && !shopping() ? null : slot);
compact.addEventListener('change', () => stage.select(focused()));
const shopping = () => $('app').classList.contains('shopping');
function fold(button: string, panel: string, on: boolean) {
  $(button).setAttribute('aria-expanded', String(on));
  if (panel === 'asks') $(panel).hidden = !on; else $(panel).classList.toggle('open', on);
}
const unfolded = (button: string) => $(button).getAttribute('aria-expanded') === 'true';
for (const [button, panel] of [['job', 'asks'], ['menu', 'tools']]) {
  $(button).addEventListener('click', () => fold(button, panel, !unfolded(button)));
  // 按其他地方或 Esc 就收起
  addEventListener('pointerdown', (e) => { const t = e.target as Node; if (unfolded(button) && !$(button).contains(t) && !$(panel).contains(t)) fold(button, panel, false); }, true);
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && unfolded(button)) { fold(button, panel, false); $(button).focus(); } });
}
$('done').addEventListener('click', () => openShop(false));

// ---------- 畫面 ----------
const simulate = (build = state.build, health = state.health) => fireGun(build, { health, heat: state.heat });

function render() {
  const gun = simulate();
  $('money').textContent = money(state.money);
  renderTargets();
  renderGauges(gun);
  renderShop(gun);
  $('views').textContent = state.views ? `${count(state.views)}觀看` : '';
  $('ritual').classList.toggle('off', !gun || busy);
  paintRitual();
  stage.dress(state.livery, marksOf(state));
  stage.select(focused());
  stage.setTarget(targetOf(state));
}

const AVATAR = ['#e2452b', '#2f7f79', '#c9772e', '#5f7f3a', '#8a4b3a', '#33596b'];
const avatar = (a: Ask) => el('i', { className: 'avatar', css: { '--c': AVATAR[[...a.from].reduce((n, c) => n + c.charCodeAt(0), 0) % AVATAR.length] } }, a.from[0]);

/** 留言就是任務：平時只顯示正在拍的一則，按一下展開全部 */
function renderTargets() {
  const all = asksOf(state), now = askOf(state), part = (a: Ask) => (a.key === 'encore' ? 0 : state.best[a.key] ?? 0);
  const deal = (a: Ask) => el('span', { className: 'deal' }, el('span', {}, label(targetFor(a))), el('span', {}, money(a.bounty)));
  const bar = (a: Ask) => part(a) > 0 && el('i', { className: 'bar', css: { '--p': `${part(a) * 100}%` } });
  const job = $('job');
  job.replaceChildren(...[avatar(now), el('q', {}, now.text), deal(now), all.length > 1 && el('em', {}, `留言 ${all.length}`), bar(now)].filter((x): x is HTMLElement => !!x));
  job.setAttribute('aria-label', `正在拍：${label(targetFor(now))}，片酬 ${money(now.bounty)}。查看全部 ${all.length} 則留言`);
  $('asks').replaceChildren(...all.map((a) => {
    const b = el('button', { title: targetFor(a).tip, onclick: () => { if (busy) return; commit({ ...state, pick: a.key }); fold('job', 'asks', false); $('job').focus({ preventScroll: true }); } },
      avatar(a), el('span', { className: 'who' }, el('b', {}, a.from), a.key === 'encore' && el('em', {}, '加場')), el('q', {}, a.text), deal(a), bar(a));
    b.setAttribute('aria-pressed', String(a.key === now.key));
    b.setAttribute('aria-label', `${a.from}：${a.text} ${label(targetFor(a))}，片酬 ${money(a.bounty)}，最佳進度 ${Math.floor(part(a) * 100)}%`);
    return b;
  }));
}

/** 目前設計對目標的預計成效 */
function reach(gun: GunResult, build = state.build) {
  const t = targetOf(state), h = hitTarget(build, gun, t);
  return h.shieldRatio !== null && h.shieldRatio < 1
    ? { label: '障壁強度', value: `${(h.shieldRatio * 100).toPrecision(2)}%`, unit: '', part: h.shieldRatio, score: h.fraction }
    : { label: '滿電穿深', value: mm(h.depth), unit: `/ ${mm(h.total)} mm`, part: h.depth / h.total, score: h.fraction };
}

function renderGauges(gun: GunResult | null) {
  $('hint').classList.toggle('must', !gun);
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
    gauge(gun.currentLoad >= gun.forceLoad ? '電流負荷' : '受力負荷', `${Math.round(load * 100)}`, '%', load, 'load ' + (load > 1.05 ? 'bad' : load > 0.85 ? 'warn' : '')),
    gauge('軌道狀態', `${Math.round(state.health * 100)}%`, `每炮 −${(gun.wear * 100).toFixed(1)}`, state.health, state.health < 0.25 ? 'bad' : state.health < 0.5 ? 'warn' : ''),
  );
}

function renderShop(gun: GunResult | null) {
  $('slots').replaceChildren(...SLOTS.map((s) => {
    const units = unitsOf(state.build, s.id), id = units.length > 0, tier = tierOf(state.build, s.id), n = qtyOf(state.build, s.id);
    const b = el('button', { className: s.required && !id ? 'need' : '', onclick: () => { const again = slot === s.id && shopping(); slot = s.id; render(); $('cards').scrollTop = 0; openShop(!again); } },
      s.name, n > 1 && el('em', {}, `×${n}`), el('b', {}, ...[1, 2, 3].map((k) => el('i', { className: k <= tier ? 'on' : '' }))));
    b.setAttribute('aria-pressed', String(s.id === slot));
    b.setAttribute('aria-label', `${s.name}，${id ? units.map((u) => u.part.name + (u.n > 1 ? ` ${u.n} ${s.unit}` : '')).join('、') : '未安裝'}`);
    return b;
  }));

  const info = SLOT[slot], current = idOf(state.build, slot);
  const cards: Kid[] = [el('p', { className: 'job' }, el('b', {}, info.name), info.job)];
  if (countable(slot) || slot === 'frame') cards.push(bays());
  if (slot === 'rail' && current) cards.push(stepper(PART[current]));
  if (slot === 'projectile') cards.push(workshop());
  if (slot === 'frame' && current) cards.push(paintBooth(current));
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
  // 單件的部件在卡上拆；多件的才需要一次過全拆
  const all = countable(slot) && qtyOf(state.build, slot) > 1 ? sell(state, slot) : null;
  if (all) cards.push(press(`全部拆走並賣回：+${money(resale(state, slot))}`, () => commit(all, audio.buyClick)));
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

/** 噴漆房：免費，即按即見 */
let boothOpen = false;
function paintBooth(frame: string) {
  const l = state.livery, stock = STOCK[frame];
  const set = (change: Partial<Livery>, id: string) => {
    commit({ ...state, livery: { ...l, ...change } });
    document.getElementById(id)?.focus({ preventScroll: true });
  };
  const choice = (id: string, name: string, on: boolean, change: Partial<Livery>, kid: Kid, css?: Record<string, string>) => {
    const b = el('button', { id, title: name, css, onclick: () => set(change, id) }, kid);
    b.setAttribute('aria-pressed', String(on));
    b.setAttribute('aria-label', name);
    return b;
  };
  const colours = (label: string, key: 'main' | 'second') => {
    const row = el('div', { className: 'swatches' }, choice(`${key}-stock`, `${label}：原廠`, !l[key], { [key]: null }, '原廠', { '--c': stock[key] }),
      ...COLORS.map((c) => choice(`${key}-${c.id}`, `${label}：${c.name}`, l[key] === c.id, { [key]: c.id }, null, { '--c': c.hex })));
    row.setAttribute('role', 'group'); row.setAttribute('aria-label', label);
    return [el('p', {}, label), row];
  };
  const now = l.pattern ?? stock.pattern;
  const patterns = el('div', { className: 'patterns' }, ...PATTERNS.map((p) => choice(`pattern-${p.id}`, p.name, now === p.id, { pattern: p.id }, p.name)));
  const turn = (d: number, id: string, sign: string) => { const b = el('button', { id, onclick: () => set({ number: (l.number + d + 100) % 100 }, id) }, sign); b.setAttribute('aria-label', d > 0 ? '編號加一' : '編號減一'); return b; };
  const booth = el('details', { className: 'booth', open: boothOpen },
    el('summary', {}, el('b', {}, '塗裝'), el('span', {}, `免費，擊破標記 ${marksOf(state).length} 個`)),
    ...colours('主色', 'main'), ...colours('副色', 'second'), el('p', {}, '花紋'), patterns,
    el('div', { className: 'number' }, el('p', {}, '編號'), turn(-1, 'num-less', '−'), el('output', {}, String(l.number).padStart(2, '0')), turn(1, 'num-more', '＋')));
  booth.addEventListener('toggle', () => { boothOpen = booth.open; });
  return booth;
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
      if (step !== STEP.load) resetRitual();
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

/** 使用中的零件：直接在卡上拆走退錢。軌道用加減掣，免費的彈芯沒有得退 */
function removeButton(part: Part): Kid {
  const back = resale(state, part.slot), next = part.slot === 'rail' ? null : sell(state, part.slot);
  if (part.slot === 'rail' || !back) return null;
  const b = press(next ? '拆走' : '先減件數', () => commit(next, audio.buyClick), 'buy back', !next);
  if (next) b.append(el('small', {}, `退 ${money(back)}`));
  b.setAttribute('aria-label', next ? `拆走${part.name}，退 ${money(back)}` : `先減少件數，才可拆走${part.name}`);
  return b;
}

/** 某部件裝了幾多款 */
const qtyKinds = (s: Slot) => unitsOf(state.build, s).length;

function card(part: Part, gun: GunResult | null) {
  const own = countOf(state.build, part.id) > 0, mix = mixable(part.slot);
  const rows = HEADLINE[part.slot].map((k) => rowsOf(part.slot).find((r) => r.key === k)!);
  return el('article', { className: own ? 'own' : '' },
    el('div', {}, el('h3', {}, part.name), el('p', {}, part.note)), !(own && mix) && (own ? removeButton(part) : null) || (!(own && mix) && buyButton(part)),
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
      line(r.label, `${r.value} ${r.unit}`, `目標：${label(t)}，共 ${mm(totalMm(t))} mm`, h.cleared ? 'up' : ''), line('炮口動能', si(gun.kinetic, 'J')),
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

// ---------- 發射程序：裝彈 → 合閘 → 充電 → 揭蓋 → 發射 ----------
const STEP = { load: 0, power: 1, charge: 2, cover: 3, fire: 4 };
const controls = ['r-load', 'r-power', 'r-charge', 'r-fire'].map((id) => $<HTMLButtonElement>(id));
const [loadBtn, powerBtn, chargeBtn, fireBtn] = controls;
let step = STEP.load, q = 0, limit = 1.2, holding = false, raf = 0;

const caption = (b: HTMLElement, text: string) => { b.querySelector('b')!.textContent = text; };
function paintRitual() {
  const at = [STEP.load, STEP.power, STEP.charge, STEP.cover];
  controls.forEach((b, i) => {
    const now = i === 3 ? step >= STEP.cover : step === at[i], done = i < 3 && step > at[i];
    b.className = now ? 'now' : done ? 'done' : '';
    b.style.setProperty('--p', done ? '1' : '0');
    b.setAttribute('aria-disabled', String(!now && !(i === 2 && done)));
  });
  // 插蘇年代沒有保險蓋
  const bare = stage.rank < 2, open = bare || step === STEP.fire;
  fireBtn.classList.toggle('open', open);
  fireBtn.style.setProperty('--p', open ? '1' : '0');
  caption(loadBtn, step > STEP.load ? '已裝彈' : '裝彈');
  caption(powerBtn, step > STEP.power ? (bare ? '已通電' : '已合閘') : bare ? '插電' : stage.rank === 3 ? '合主電閘' : '合閘');
  caption(chargeBtn, step > STEP.charge ? '再按可補電' : '按住充電');
  caption(fireBtn, open ? '發射' : '揭保險蓋');
  $('ritual').dataset.rank = String(stage.rank);
  paintDial();
}
function paintDial() {
  limit = simulate() ? bankOf(state.build).overcharge : 1.2;
  chargeBtn.style.setProperty('--a', `${-90 + 180 * Math.min(1, q / limit)}deg`);
  chargeBtn.style.setProperty('--safe', String(100 / limit));
  chargeBtn.querySelector('output')!.textContent = `${Math.round(q * 100)}%`;
  chargeBtn.classList.toggle('over', q > 1);
  chargeBtn.classList.toggle('held', holding);
}
function advance(to: number) {
  const inside = $('ritual').contains(document.activeElement);
  step = to;
  paintRitual();
  if (inside) controls[Math.min(3, step)].focus({ preventScroll: true });
}
function resetRitual() {
  stopHold();
  q = 0;
  stage.reset();
  audio.stopCharge();
  audio.hush();
  advance(STEP.load);
}
const ready = () => !busy && !document.querySelector('dialog[open]') && !$('ritual').classList.contains('off') && $('ritual').offsetParent !== null;

function doLoad() { if (!ready() || step !== STEP.load) return; stage.load(); audio.load(stage.rank); advance(STEP.power); }
function doPower() { if (!ready() || step !== STEP.power) return; stage.breaker(); audio.breaker(stage.rank); advance(STEP.charge); }
function doCover() { if (!ready() || step !== STEP.cover) return; stage.arm(); audio.arm(stage.rank); advance(STEP.fire); }
function doFire() {
  if (!ready() || step !== STEP.fire) return;
  const r = shoot(state, q, Math.random);
  if (r) launch(r.state, r.shot);
}

function startCharge() {
  if (holding || !ready() || step < STEP.charge) return;
  const gun = simulate();
  if (!gun) return;
  const cap = bankOf(state.build);
  holding = true;
  limit = cap.overcharge;
  // 越大的炮充得越久，但不會悶
  const seconds = 0.9 + clamp01(Math.log10(gun.energy / 5e3) / 3) * 1.3;
  let last = performance.now();
  const tick = (now: number) => {
    if (!holding) return;
    // 首格的 now 可能早於 last；慢機掉格時每格最多計 0.1 秒
    const was = q;
    q = Math.max(0, q + clamp(now - last, 0, 100) / 1000 * chargeRate(q, seconds, cap.leak));
    // 漏電追上充電：停在 100%
    if (was <= 1 && q > 1 && chargeRate(1.001, seconds, cap.leak) <= 0) q = 1;
    last = now;
    if (q >= limit) {
      // 跳掣：電閘彈開，要重新合閘；彈芯仍在膛內
      stopHold();
      q = 0;
      stage.trip();
      audio.stopCharge();
      audio.trip();
      toast('跳掣！充電過頭，要重新合閘');
      advance(STEP.power);
      return;
    }
    stage.charge = q;
    audio.charge(q);
    paintDial();
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
}
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const clamp01 = (x: number) => clamp(x, 0, 1);

function stopHold() { holding = false; cancelAnimationFrame(raf); }
function release() {
  if (!holding) return;
  stopHold();
  paintDial();
  if (q < 0.12) { toast('按住耐一點，充夠電才放手'); return; }
  if (step === STEP.charge) {
    if (stage.rank < 2) { stage.arm(); audio.arm(1); }
    advance(stage.rank < 2 ? STEP.fire : STEP.cover);
  }
}

function launch(next: GameState, shot: Shot) {
  busy = true;
  document.body.classList.add('firing');
  // 先存檔：中途關頁也不會失去獎金
  state = next;
  write(KEY, JSON.stringify(state));
  q = 0;
  audio.stopCharge();
  $('ritual').classList.add('off');
  for (const id of ['targets', 'hint', 'summary']) $(id).hidden = true;
  fold('job', 'asks', false);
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
      if (!bounced) { $('depth').hidden = false; big.textContent = '0'; small.textContent = ''; }
    },
    depth: (d) => { big.textContent = shot.target.n > 1 ? `${piecesThrough(shot.target, d)} / ${shot.target.n}` : `${mm(d)} mm`; },
    layer: (i) => {
      const l = shot.target.layers[i];
      small.textContent = `${MATERIALS[l.material].name} ${l.mm} mm`;
      if (i) audio.impact(l.material, power);
    },
    burst: () => audio.burst(shot.target.layers[0].material, power),
    far: () => audio.far(power),
    end: () => finish(shot),
  });
}

function finish(shot: Shot) {
  const { hit, gun, pay, target, fee, fault, blown, net, fresh } = shot;
  const box = $('result');
  const bounced = hit.shieldRatio !== null && hit.shieldRatio < 1, through = piecesThrough(target, hit.depth);
  $('depth').hidden = true;
  box.querySelector('h2')!.textContent = bounced ? '叮！完全彈開' : hit.cleared ? (target.n > 1 ? `一炮穿 ${target.n} ${target.unit}！` : '射穿了！')
    : target.n > 1 ? `射穿 ${through} / ${target.n} ${target.unit}` : `打入 ${mm(hit.depth)} mm`;
  box.querySelector('.why')!.textContent = bounced
    ? `衝擊強度只有${target.name}障壁的 ${(hit.shieldRatio! * 100).toPrecision(2)}%。`
    : hit.cleared ? `初速 ${sig(gun.velocity)} m/s，穿出後仍有 ${sig(hit.exitVelocity)} m/s。`
      : `初速 ${sig(gun.velocity)} m/s，還差 ${mm(hit.total - hit.depth)} mm 才全部射穿。`;
  if (!hit.cleared && !bounced) box.querySelector('.why')!.textContent += (state.health > 0.25 && shapeTip(shot.build, target, { charge: shot.charge, health: state.health })) || bottleneck(shot.build, gun, state.health);
  if (fault) box.querySelector('.why')!.textContent += '有一組「' + blown + '」爆了，今炮少了電。';
  box.querySelector('dl')!.replaceChildren(...([
    pair('影片觀看', count(shot.views)),
    pay.clear > 0 && pair('完成留言', money(pay.clear)),
    pay.clear === 0 && pair(pay.fresh > 0 ? '有進步，廣告費' : '重複的片，廣告費', money(pay.total - pay.style)),
    pay.style > 0 && pair('炮夠型，多人看', `+${money(pay.style)}`),
    fee > 0 && pair('電費', `−${money(fee)}`),
    fault > 0 && pair('更換電容', `−${money(fault)}`),
    pair('淨收入', net < 0 ? `−${money(-net)}` : money(net)),
  ] as (Node | false)[]).filter((x): x is Node => !!x));
  const reply = $('reply');
  reply.hidden = !fresh;
  if (fresh) reply.replaceChildren(avatar(fresh), el('p', {}, el('b', {}, fresh.from), el('span', {}, fresh.text)));
  $('again').textContent = fresh ? '接！拍下一條' : hit.cleared ? '拍下一條' : '返回工作台';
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
  resetRitual();
  render();
}

/** 推桿、電閘、保險蓋：可以拖，輕按亦可 */
function lever(b: HTMLButtonElement, axis: 'x' | 'y', sign: 1 | -1, travel: number, want: () => boolean, run: () => void) {
  let from: number | null = null, moved = 0;
  const at = (e: PointerEvent) => (axis === 'x' ? e.clientX : e.clientY);
  b.addEventListener('pointerdown', (e) => {
    if (e.button || !want()) return;
    b.setPointerCapture(e.pointerId);
    from = at(e); moved = 0;
  });
  b.addEventListener('pointermove', (e) => {
    if (from === null) return;
    moved = Math.max(0, (at(e) - from) * sign) / travel;
    b.classList.add('drag');
    b.style.setProperty('--p', String(Math.min(1, moved)));
    if (moved >= 1) { from = null; b.classList.remove('drag'); run(); }
  });
  const end = () => {
    if (from === null) return;
    from = null;
    b.classList.remove('drag');
    // 幾乎沒動 = 輕按；拖過一半也算完成
    if (moved < 0.08 || moved > 0.5) run(); else paintRitual();
  };
  b.addEventListener('pointerup', end);
  b.addEventListener('pointercancel', () => { from = null; b.classList.remove('drag'); paintRitual(); });
  // 讀屏軟件只會送出 click
  b.addEventListener('click', (e) => { if (e.detail === 0 && want()) run(); });
}
lever(loadBtn, 'x', 1, 60, () => ready() && step === STEP.load, doLoad);
lever(powerBtn, 'y', 1, 44, () => ready() && step === STEP.power, doPower);
lever(fireBtn, 'y', -1, 40, () => ready() && step === STEP.cover, doCover);
fireBtn.addEventListener('pointerdown', (e) => { if (e.button === 0 && step === STEP.fire) doFire(); });
fireBtn.addEventListener('click', (e) => { if (e.detail === 0 && step === STEP.fire) doFire(); });
chargeBtn.addEventListener('pointerdown', (e) => { if (e.button === 0) { chargeBtn.setPointerCapture(e.pointerId); startCharge(); } });
chargeBtn.addEventListener('pointerup', release);
chargeBtn.addEventListener('pointercancel', release);
// 讀屏軟件按不住：啟動一次開始充，再啟動一次停
chargeBtn.addEventListener('click', (e) => { if (e.detail === 0) { if (holding) release(); else startCharge(); } });
$('ritual').addEventListener('contextmenu', (e) => e.preventDefault());
$('ritual').addEventListener('pointerdown', (e) => {
  const i = controls.indexOf((e.target as HTMLElement).closest('button') as HTMLButtonElement);
  if (ready() && i > Math.min(step, 3)) toast(['先裝彈', '先合閘', '先充電'][Math.min(step, 2)]);
});
// 空白鍵：一直按就順序做完整套程序，充電那步要按住
const isRitualKey = (e: KeyboardEvent) => e.code === 'Space' && !(e.target instanceof HTMLButtonElement && !controls.includes(e.target));
addEventListener('keydown', (e) => {
  if (!isRitualKey(e) || document.querySelector('dialog[open]')) return;
  e.preventDefault();
  if (!e.repeat) [doLoad, doPower, startCharge, doCover, doFire][step]();
});
addEventListener('keyup', (e) => { if (isRitualKey(e)) { e.preventDefault(); release(); } });
addEventListener('blur', release);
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
$('reset').addEventListener('click', () => { fold('menu', 'tools', false); dialog.showModal(); });
$('no').addEventListener('click', () => dialog.close());
sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.close(); });
$('yes').addEventListener('click', () => { dialog.close(); slot = 'cap'; commit(newGame()); openShop(false); });

paintMute();
stage.setBuild(state.build);
paintRitual();
render();
// 零件未齊，第一件事就是買
openShop(!simulate());
if (saved.note) { write(KEY, JSON.stringify(state)); toast(saved.note, 6000); }
