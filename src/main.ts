import * as audio from './audio';
import { Stage } from './render/stage';
import { abandon, addBlock, addOne, askOf, asksOf, bailout, buy, knownOf, load, lockedBy, marksOf, newGame, planBuy, planPrint, removeOne, repair, repairCost, resale, savePrint, sell, setSlug, shoot, targetOf, unitResale, usePrint, type GameState, type Shot } from './sim/game';
import { PART, PARTS, SLOT, SLOTS, baysTotal, baysUsed, countOf, countable, idOf, mixable, priceOf, qtyOf, statsOf, tierOf, unitsOf, weightOf, type Part, type Slot } from './sim/parts';
import { bankOf, bottleneck, chargeRate, fireGun, impactSpeed, shapeTip, supplyOf, unitFault, type GunResult } from './sim/physics';
import { HEADLINE, STATS, kg, si, sig, type StatInfo } from './sim/statinfo';
import { targetFor, type Ask } from './sim/requests';
import { FULL_DATA, estimate, forecast, type Estimate } from './sim/estimate';
import { CLIENT, outlook, terms, type Order } from './sim/orders';
import { RULES, type Wish } from './sim/wish';
import { COLORS, PATTERNS, type Livery } from './sim/livery';
import { STOCK } from './render/paint';
import { KINDS, MATERIALS, label, piecesThrough, type Target } from './sim/targets';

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

/** 一段範圍，兩邊用同一個單位；差不多就只寫一個 */
const span = (lo: number, hi: number, unit: string) => {
  const [k, p] = unit !== 'J' ? [1, ''] : hi >= 1e6 ? [1e6, 'M'] : hi >= 1e3 ? [1e3, 'k'] : [1, ''], [a, b] = [lo / k, hi / k].map((n) => sig(n, n < 10 && unit !== '%' ? 1 : 2));
  return `${a === b ? a : `${a}–${b}`}${unit === '%' ? '' : ' '}${p}${unit}`;
};
const demand = (w: Wish) => { const r = RULES[w.kind]; return `${r.label}${r.sign > 0 ? '高過' : '低過'} ${r.unit === 'J' ? si(w.limit, 'J') : `${w.limit}${r.unit === '%' ? '' : ' '}${r.unit}`}`; };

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
stage.onCell = audio.cell;
stage.onPower = (cue) => audio.breaker(cue, stage.rank);
stage.onLock = (cue) => audio.lock(cue, stage.rank);
stage.onLoad = (cue) => audio.load(cue, tierOf(state.build, 'rail'));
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
const simulate = (build = state.build, health = state.health, charge = 1) => fireGun(build, { health, heat: state.heat, charge });
/** 充電中就按現時電量計，未充就當滿電 */
const charged = () => q || 1;

function render() {
  const gun = simulate();
  $('money').textContent = money(state.money);
  renderTargets();
  $('hint').classList.toggle('must', !gun);
  $('hint').textContent = bottleneck(state.build, gun, state.health);
  renderGauges();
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
  const comments = asksOf(state), all = [...state.orders, ...comments], now = askOf(state), locked = lockedBy(state);
  const part = (a: Ask) => (a.job ? a.job.hits / a.job.need : a.key === 'encore' ? 0 : state.best[a.key] ?? 0);
  const deal = (a: Ask) => el('span', { className: 'deal' }, el('span', {}, task(a)), el('span', {}, money(a.bounty)));
  const bar = (a: Ask) => part(a) > 0 && !a.redo && el('i', { className: 'bar', css: { '--p': `${part(a) * 100}%` } });
  const job = $('job');
  job.replaceChildren(...[avatar(now), el('q', {}, now.redo ? now.wish!.text : now.text), deal(now), all.length > 1 && el('em', {}, `${state.orders.length ? '任務' : '留言'} ${all.length}`), bar(now)].filter((x): x is HTMLElement => !!x));
  job.setAttribute('aria-label', `正在做：${task(now)}，片酬 ${money(now.bounty)}。查看全部 ${all.length} 個任務`);
  const row = (a: Ask) => {
    const b = el('button', { title: targetFor(a).tip, onclick: () => { if (busy) return; if (locked) { toast('連射測試未完，不可以轉做其他'); return; } commit({ ...state, pick: a.key }); fold('job', 'asks', false); $('job').focus({ preventScroll: true }); } },
      avatar(a), el('span', { className: 'who' }, el('b', {}, a.from), !!a.job && el('em', { className: 'client' }, CLIENT[a.job.type]), a.key === 'encore' && el('em', {}, '加場'), !!a.redo && el('em', {}, '補拍')), el('q', {}, a.redo ? a.wish!.text : a.wish ? `${a.text}　${a.wish.text}` : a.text), deal(a), !!a.wish && el('span', { className: 'extra' }, el('span', {}, `加料：${demand(a.wish)}`), el('span', {}, `+${money(a.wish.bonus)}`)), !!a.job && el('span', { className: 'extra' }, el('span', {}, terms(a.job)), el('span', {}, tally(a as Order))), bar(a));
    b.setAttribute('aria-pressed', String(a.key === now.key));
    b.setAttribute('aria-label', `${a.from}：${a.text} ${label(targetFor(a))}，片酬 ${money(a.bounty)}${a.wish ? `，加料：${demand(a.wish)}，加 ${money(a.wish.bonus)}` : ''}${a.job ? `，條件：${terms(a.job)}，${tally(a as Order)}` : ''}，最佳進度 ${Math.floor(part(a) * 100)}%`);
    return b;
  };
  $('asks').replaceChildren(...(state.orders.length ? [el('h3', {}, '訂單', el('small', {}, '保密或內部測試，不出片')), ...state.orders.map(row), ...(locked ? [quitButton()] : []), el('h3', {}, '觀眾留言')] : []), ...comments.map(row));
}
/** 任務的短名 */
const task = (a: Ask) => (a.job?.type === 'speed' ? `測速 ${a.job.limit} m/s` : a.job?.type === 'burst' ? `連射 ${label(targetFor(a))}` : label(targetFor(a)));
/** 訂單進度 */
const tally = ({ job: j }: Order) => (j.need === 1 ? `${j.shots ? '剩' : '最多'} ${j.tries - j.shots} 炮` : j.shots ? `成功 ${j.hits} / ${j.need}，剩 ${j.tries - j.shots} 炮` : `${j.need} 炮全中`);
const quitButton = () => press('放棄連射測試', () => { if (!busy) commit(abandon(state)); });

/** 目前設計對目標的估計；同一支炮只計一次 */
const seen = new WeakMap<GunResult, ReturnType<typeof look>>();
function look(build: typeof state.build, health: number, charge: number) {
  const e = estimate(build, targetOf(state), knownOf(state), { health, heat: state.heat, charge })!, h = e.best.hit;
  if (h.shieldRatio !== null && h.shieldRatio < 1) return { e, name: '障壁強度', value: `${(h.shieldRatio * 100).toPrecision(2)}%`, unit: '', from: h.shieldRatio, to: h.shieldRatio, score: h.fraction };
  // 100% 就是剛好射穿全部。未夠的向下取整，免得 99.6% 寫成 100%
  const [a, b] = [e.lo, e.hi].map((m) => (m >= 10 ? '999' : m < 0.1 ? (m * 100).toFixed(1) : String(Math.floor(m * 100 + 1e-6))));
  return { e, name: '穿透力', value: a === b ? a : `${a}–${b}`, unit: '%', from: e.lo, to: e.hi, score: e.lo + e.hi };
}
function reach(gun: GunResult, build = state.build, health = state.health, charge = 1) {
  let r = seen.get(gun);
  if (!r) seen.set(gun, r = look(build, health, charge));
  return r;
}
const TONE = { sure: '', maybe: 'warn', short: 'bad' };

function renderGauges() {
  const gun = simulate(state.build, state.health, charged()), full = q ? '現時' : '滿電';
  const gauge = (label: Kid, value: string, unit: string, p: number, tone = '', to = p) => {
    const g = el('div', { className: tone }, el('dt', {}, label), el('dd', {}, el('span', {}, value, ' ', el('small', {}, unit))));
    g.append(el('i', { css: { '--p': `${p * 100}%`, '--q': `${to * 100}%` } }));
    return g;
  };
  if (!gun) { $('gauges').replaceChildren(...['滿電初速', '穿透力', '電流／受力', '軌道狀態'].map((l) => gauge(l, '–', '', 0))); $('wish').hidden = true; return; }
  const r = reach(gun, state.build, state.health, charged()), load = Math.max(gun.currentLoad, gun.forceLoad), data = knownOf(state);
  const dots = el('span', { className: 'data', title: `試射資料 ${data} / ${FULL_DATA}，越多越準` }, '●'.repeat(data) + '○'.repeat(FULL_DATA - data));
  dots.setAttribute('role', 'img');
  dots.setAttribute('aria-label', `試射資料 ${data} / ${FULL_DATA}`);
  const ask = askOf(state), o = ask.job && outlook(ask as Order, state.build, r.e, { health: state.health, heat: state.heat, charge: charged() });
  $('gauges').replaceChildren(
    gauge(`${full}初速`, sig(gun.velocity), 'm/s', Math.log10(gun.velocity + 1) / 3.7),
    ask.job?.type === 'speed' && o ? gauge('估計初速', [o.lo, o.hi].map((n) => sig(n)).join('–'), `/ ${ask.job.limit} m/s`, o.lo / ask.job.limit, 'depth ' + TONE[o.verdict], o.hi / ask.job.limit)
      : gauge(el('span', {}, r.name, ' ', dots), r.value, r.unit, r.from, 'depth ' + TONE[r.e.verdict], r.to),
    gauge(gun.currentLoad >= gun.forceLoad ? '電流負荷' : '受力負荷', `${Math.round(load * 100)}`, '%', load, 'load ' + (load > 1.05 ? 'bad' : load > 0.85 ? 'warn' : '')),
    gauge('軌道狀態', `${Math.round(state.health * 100)}%`, `每炮 −${(gun.wear * 100).toFixed(1)}`, state.health, state.health < 0.25 ? 'bad' : state.health < 0.5 ? 'warn' : ''),
  );
  renderWish(r.e);
}
/** 額外要求：一行講清條件、獎金和估計 */
function renderWish(e: Estimate) {
  const { wish: w, job } = askOf(state), p = $('wish');
  if (job) {
    const ask = askOf(state) as Order, o = outlook(ask, state.build, e, { health: state.health, heat: state.heat, charge: charged() });
    p.hidden = false;
    p.className = TONE[o.verdict];
    p.replaceChildren(el('b', {}, tally(ask)), el('span', {}, terms(job)), el('span', {}, o.note ?? `估計 ${span(o.lo, o.hi, o.unit)}`));
    return;
  }
  p.hidden = !w;
  if (!w) return;
  const f = forecast(w, e), through = e.verdict !== 'short';
  p.className = TONE[f.verdict];
  p.replaceChildren(el('b', {}, `加料 +${money(w.bonus)}`), el('span', {}, demand(w)),
    el('span', {}, through ? `估計 ${span(f.lo, f.hi, RULES[w.kind].unit)}` : '要先射得穿'));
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
  const locked = lockedBy(state);
  if (locked) {
    $('cards').replaceChildren(el('div', { className: 'lock' }, el('h3', {}, '連射測試中'), el('p', {}, `${tally(locked)}。做完之前不可以改炮或維修。放棄的話，這張單作廢，已收的錢不用退。`), quitButton()));
    return;
  }
  cards.unshift(printBooth());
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

/** 藍圖：記低整支炮，一按換上。零件原價買賣，所以只付差價 */
let printsOpen = false;
function printBooth() {
  const used = state.prints.filter(Boolean).length, gun = simulate();
  const rows = state.prints.map((p, i) => {
    const plan = planPrint(state, i), same = !!p && JSON.stringify([p.build.items, p.build.slug]) === JSON.stringify([state.build.items, state.build.slug]);
    const cost = plan?.cost ?? 0, short = Math.ceil(cost - state.money);
    const swap = p && press(same ? '使用中' : short > 0 ? `欠 ${money(short)}` : '換上', () => { commit(usePrint(state, i), audio.buyClick); toast(`已換上「${p.name}」`); }, 'buy', same || short > 0);
    if (swap && !same && short <= 0) swap.append(el('small', {}, cost > 0 ? `付 ${money(cost)}` : cost < 0 ? `退 ${money(-cost)}` : '免費'));
    const save = press(p ? '覆寫' : '儲存現時的炮', () => {
      commit(savePrint(state, i, `${KINDS[askOf(state).kind].name} ${sig(gun!.velocity)} m/s`));
      toast(`已存入藍圖 ${i + 1}`);
    }, 'alt', !gun || same);
    return el('div', { className: 'print' }, el('b', {}, String(i + 1)), el('span', {}, p ? p.name : '空'), save, swap);
  });
  const booth = el('details', { className: 'booth', open: printsOpen }, el('summary', {}, el('b', {}, '藍圖'), el('span', {}, used ? `已存 ${used} / ${state.prints.length}` : '記低不同的炮，一按換上')), ...rows);
  booth.addEventListener('toggle', () => { printsOpen = booth.open; });
  return booth;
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
    renderGauges();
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
  const a = reach(gun), b = reach(g, p.build, part.slot === 'rail' ? 1 : state.health);
  const arrow = (x: number, y: number, better = y > x) => (Math.abs(y - x) < Math.abs(x) * 0.005 ? '' : better ? 'up' : 'down');
  return el('p', {}, mixable(part.slot) ? '加一件：初速 ' : '初速 ', el('b', { className: arrow(gun.velocity, g.velocity) }, sig(g.velocity)), '，',
    b.name === '障壁強度' ? '障壁 ' : '穿透力 ', el('b', { className: arrow(a.score, b.score) }, b.unit ? b.value + b.unit : b.value), '，損耗 ',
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
    const r = reach(gun), wish = askOf(state).wish, f = wish && forecast(wish, r.e);
    const worn = priceOf(b, 'rail') * 0.4 * gun.wear, risk = unitsOf(b, 'cap').reduce((a, u) => a + u.part.price * 0.3 * unitFault(u.stats.fault, 1) * u.n, 0);
    bodyNodes.push(el('h3', {}, '性能'), el('table', {}, el('tbody', {},
      line('初速', `${sig(gun.velocity)} m/s`), line(`到靶速度（${t.distance} m）`, `${sig(impactSpeed(b, gun, t))} m/s`),
      line(r.name, `${r.value}${r.unit}`, `目標：${label(t)}，100% 就是剛好射穿。試射資料 ${knownOf(state)} / ${FULL_DATA}，射多幾炮就更準；電源越穩、炮架越準，範圍越窄`, r.e.verdict === 'sure' ? 'up' : r.e.verdict === 'short' ? 'down' : ''),
      ...(wish && f ? [line(`加料：${demand(wish)}`, r.e.verdict === 'short' ? '要先射得穿' : `估計 ${span(f.lo, f.hi, RULES[wish.kind].unit)}`, RULES[wish.kind].tip, f.verdict === 'sure' ? 'up' : f.verdict === 'short' ? 'down' : '')] : []), line('炮口動能', si(gun.kinetic, 'J')),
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

function doLoad() { if (!ready() || step !== STEP.load) return; stage.load(); advance(STEP.power); }
function doPower() { if (!ready() || step !== STEP.power) return; stage.breaker(); advance(STEP.charge); }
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
  let last = performance.now(), told = last;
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
      audio.hush();
      audio.trip();
      toast('跳掣！充電過頭，要重新合閘');
      advance(STEP.power);
      renderGauges();
      return;
    }
    stage.charge = q;
    audio.charge(q);
    paintDial();
    if (now - told > 90) { told = now; renderGauges(); }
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
  renderGauges();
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
    trigger: () => audio.trigger(stage.rank),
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
    smash: () => audio.impact('ceramic', 0.3),
    end: () => finish(shot),
  });
  // 同一張單的第二炮起，動畫快一倍
  if (shot.job && shot.job.after.shots > 1) stage.speed = 2;
}

/** 停在哪裡：多層目標講明是哪一層 */
function stuckAt(t: Target, depth: number) {
  if (t.per < 2) return '';
  let left = depth;
  const i = t.layers.findIndex((l) => (left -= l.mm) < 0), at = Math.max(0, i) % t.per;
  return `，停在第 ${at + 1} 層「${MATERIALS[t.layers[Math.max(0, i)].material].name}」`;
}
function finish(shot: Shot) {
  const { hit, gun, pay, target, fee, fault, blown, net, fresh, ask, wish, learned, job } = shot;
  const box = $('result');
  const bounced = hit.shieldRatio !== null && hit.shieldRatio < 1, through = piecesThrough(target, hit.depth);
  $('depth').hidden = true;
  box.querySelector('h2')!.textContent = bounced ? '叮！完全彈開' : hit.cleared ? (target.n > 1 ? `一炮穿 ${target.n} ${target.unit}！` : '射穿了！')
    : target.n > 1 ? `射穿 ${through} / ${target.n} ${target.unit}` : `打入 ${mm(hit.depth)} mm`;
  box.querySelector('.why')!.textContent = bounced
    ? `衝擊強度只有${target.name}障壁的 ${(hit.shieldRatio! * 100).toPrecision(2)}%。`
    : hit.cleared ? `初速 ${sig(gun.velocity)} m/s，穿出後仍有 ${sig(hit.exitVelocity)} m/s。`
      : `初速 ${sig(gun.velocity)} m/s，穿透力是所需的 ${Math.floor(hit.fraction * 100)}%${stuckAt(target, hit.depth)}。`;
  if (!hit.cleared && !bounced) box.querySelector('.why')!.textContent += (state.health > 0.25 && shapeTip(shot.build, target, { charge: shot.charge, health: state.health })) || bottleneck(shot.build, gun, state.health);
  if (job) {
    const { after: j, status, why } = job;
    box.querySelector('h2')!.textContent = status === 'done' ? '訂單完成！' : status === 'failed' ? '訂單失敗' : j.type === 'burst' ? `第 ${j.shots} / ${j.tries} 炮：射穿` : '這炮不算';
    const measured = j.type === 'speed' ? `初速 ${sig(gun.velocity)} m/s，目標 ${j.limit} ±${Math.round(j.tol * 100)}%。`
      : j.type === 'guard' ? (hit.cleared ? `穿出後 ${sig(hit.exitVelocity)} m/s，上限 ${j.limit}。` : `穿透力是所需的 ${Math.floor(hit.fraction * 100)}%。`)
      : `軌道總損耗 ${sig(j.wear * 100, 2)}%，上限 ${j.limit}%。${hit.cleared ? '' : `穿透力是所需的 ${Math.floor(hit.fraction * 100)}%。`}`;
    box.querySelector('.why')!.textContent = measured + (why ? why + '。' : '') + (status === 'going' ? `剩 ${j.tries - j.shots} 炮。` : status === 'failed' ? '客戶會再發新單。' : '');
  }
  if (fault) box.querySelector('.why')!.textContent += '有一組「' + blown + '」爆了，今炮少了電。';
  if (wish && hit.cleared && !wish.ok) {
    const w = ask.wish!, { unit, label: what, tip } = RULES[w.kind];
    box.querySelector('.why')!.textContent += `加料未做到：${what}是 ${span(wish.value, wish.value, unit)}，要${RULES[w.kind].sign > 0 ? '高過' : '低過'} ${span(w.limit, w.limit, unit)}。${tip}。${ask.redo ? '' : '可以在留言補拍。'}`;
  }
  box.querySelector('dl')!.replaceChildren(...([
    !job && pair('影片觀看', count(shot.views)),
    !!job && pay.total > 0 && pair(job.status !== 'done' ? '訂金' : job.after.need > 1 ? '訂單餘款' : '訂單報酬', money(pay.total)),
    !job && pay.clear > 0 && pair(ask.redo ? '重複的片，廣告費' : '完成留言', money(pay.clear)),
    pay.wish > 0 && pair(`加料做到：${demand(ask.wish!)}`, `+${money(pay.wish)}`, 'up'),
    !job && pay.clear === 0 && pair(pay.fresh > 0 ? '有進步，廣告費' : '重複的片，廣告費', money(pay.total - pay.style)),
    pay.style > 0 && pair('炮夠型，多人看', `+${money(pay.style)}`),
    fee > 0 && pair('電費', `−${money(fee)}`),
    fault > 0 && pair('更換電容', `−${money(fault)}`),
    learned !== null && pair('試射資料', `${learned} / ${FULL_DATA}，估計更準`),
    pair('淨收入', net < 0 ? `−${money(-net)}` : money(net)),
  ] as (Node | false)[]).filter((x): x is Node => !!x));
  const reply = $('reply');
  reply.hidden = !fresh;
  if (fresh) reply.replaceChildren(avatar(fresh), el('p', {}, el('b', {}, fresh.from), el('span', {}, fresh.text)));
  $('again').textContent = job ? (job.status === 'going' ? '下一炮' : '返回工作台') : fresh ? '接！拍下一條' : hit.cleared ? '拍下一條' : '返回工作台';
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
function lever(b: HTMLButtonElement, axis: 'x' | 'y', sign: 1 | -1, travel: number, want: () => boolean, run: () => void, follow: (p: number) => void = () => {}) {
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
    follow(moved);
    if (moved >= 1) { from = null; b.classList.remove('drag'); run(); }
  });
  const end = () => {
    if (from === null) return;
    from = null;
    b.classList.remove('drag');
    // 幾乎沒動 = 輕按；拖過一半也算完成
    if (moved < 0.08 || moved > 0.5) run(); else { follow(0); paintRitual(); }
  };
  b.addEventListener('pointerup', end);
  b.addEventListener('pointercancel', () => { if (from !== null) follow(0); from = null; b.classList.remove('drag'); paintRitual(); });
  // 讀屏軟件只會送出 click
  b.addEventListener('click', (e) => { if (e.detail === 0 && want()) run(); });
}
lever(loadBtn, 'x', 1, 60, () => ready() && step === STEP.load, doLoad, (p) => stage.pull(p));
lever(powerBtn, 'y', 1, 44, () => ready() && step === STEP.power, doPower, (p) => stage.throwTo(p));
lever(fireBtn, 'y', -1, 40, () => ready() && step === STEP.cover, doCover, (p) => stage.guard(p));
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
