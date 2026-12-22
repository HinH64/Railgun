import * as audio from './audio';
import { Stage } from './render/stage';
import { bailout, buy, load, netPrice, newGame, repair, repairCost, resale, sell, shoot, targetOf, type GameState, type Shot } from './sim/game';
import { PARTS, SLOTS, type Part, type Slot, type Stats } from './sim/parts';
import { CHARGE_WINDOW, MAX_CHARGE, bottleneck, fireGun, hitTarget, slugMass, type GunResult } from './sim/physics';
import { MATERIALS, TARGETS, totalMm } from './sim/targets';

const $ = <E extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as E;
const KEY = 'railgun.save.v1';

const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* 私隱模式：不存檔照玩 */ } };

let state: GameState = load(read(KEY));
let slot: Slot = !state.build.cap ? 'cap' : !state.build.rail ? 'rail' : 'projectile';
let busy = false;
let muted = read('railgun.mute') === '1';

// ---------- 數字格式 ----------
const money = (n: number) => '$' + Math.round(n).toLocaleString('en-US');
const sig = (n: number, d = 3) => (n === 0 ? '0' : n >= 1000 ? Math.round(n).toLocaleString('en-US') : String(Number(n.toPrecision(d))));
const si = (n: number, unit: string) => {
  const [k, p] = n >= 1e9 ? [1e9, 'G'] : n >= 1e6 ? [1e6, 'M'] : n >= 1e3 ? [1e3, 'k'] : [1, ''];
  return `${sig(n / k)} ${p}${unit}`;
};
const kg = (n: number) => (n < 1 ? `${sig(n * 1000)} g` : `${sig(n)} kg`);
const mm = (n: number) => (n < 1 ? n.toFixed(2) : n < 100 ? n.toFixed(1) : Math.round(n).toString());

const describe: { [S in Slot]: (s: Stats[S]) => [string, string][] } = {
  power: (s) => [['功率', si(s.watts, 'W')], ['每炮最多', si(s.watts * CHARGE_WINDOW, 'J')]],
  cap: (s) => [['儲電', si(s.energy, 'J')], ['電壓', si(s.volts, 'V')]],
  shaper: (s) => [['電感', `${sig(s.inductance * 1e6)} µH`], ['內阻', `${sig(s.resistance * 1e3)} mΩ`]],
  rail: (s) => [['長度', `${s.length} m`], ['推力係數', `${sig(s.gradient * 1e6)} µH/m`], ['耐熱', si(s.heatCap, 'J')]],
  armature: (s) => [['電流上限', si(s.maxCurrent, 'A')], ['重量', kg(s.mass)], ['接觸電阻', `${sig(s.resistance * 1e3)} mΩ`]],
  projectile: (s) => [['長度', `${sig(s.length * 1000)} mm`], ['重量', kg(slugMass(s))], ['密度', `${sig(s.density / 1000)} g/cm³`]],
  frame: (s) => [['受力上限', si(s.maxForce, 'N')]],
  cooling: (s) => [['耐熱倍率', `×${s.factor}`]],
};

// ---------- 小型 DOM 工具：只用 textContent ----------
type Kid = Node | string | null | false;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> & { css?: Record<string, string> } = {}, ...kids: Kid[]) {
  const { css, ...rest } = props;
  const e = Object.assign(document.createElement(tag), rest);
  for (const [k, v] of Object.entries(css ?? {})) e.style.setProperty(k, v);
  e.append(...kids.filter((x): x is Node | string => !!x));
  return e;
}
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
function render() {
  const gun = fireGun(state.build, 1, state.health);
  $('money').textContent = money(state.money);
  renderTargets();
  renderGauges(gun);
  renderShop(gun);
  $('hint').textContent = bottleneck(state.build, gun, state.health);
  $<HTMLButtonElement>('fire').disabled = !gun || busy;
  stage.select(slot);
  stage.setTarget(targetOf(state));
}

function renderTargets() {
  const nav = $('targets'), at = nav.scrollLeft;
  nav.replaceChildren(...TARGETS.map((t) => {
    const best = state.best[t.id] ?? 0;
    const b = el('button', { title: t.note, onclick: () => { state = { ...state, target: t.id }; commit(state); } },
      el('b', {}, t.name),
      el('span', {}, el('span', {}, t.shield ? '障壁' : `${mm(totalMm(t))} mm`), el('span', {}, money(t.bounty))),
      el('i', { css: { '--p': `${best * 100}%` } }));
    b.setAttribute('aria-pressed', String(t.id === state.target));
    b.setAttribute('aria-label', `${t.name}，${t.note}，賞金 ${money(t.bounty)}，最佳進度 ${Math.floor(best * 100)}%`);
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
    const id = state.build[s.id], tier = PARTS.find((p) => p.id === id)?.tier ?? 0;
    const b = el('button', { className: s.required && !id ? 'need' : '', onclick: () => { slot = s.id; render(); $('cards').scrollTop = 0; } },
      s.name, el('b', {}, ...[1, 2, 3].map((n) => el('i', { className: n <= tier ? 'on' : '' }))));
    b.setAttribute('aria-pressed', String(s.id === slot));
    b.setAttribute('aria-label', `${s.name}，${tier ? `第 ${tier} 級` : '未安裝'}`);
    return b;
  }));

  const info = SLOTS.find((s) => s.id === slot)!, current = state.build[slot];
  const cards: Kid[] = [el('p', {}, el('b', {}, info.name), info.job)];
  if (slot === 'rail' && current && state.health < 0.995) {
    const cost = repairCost(state);
    cards.push(el('button', { className: 'alt', disabled: cost > state.money, onclick: () => commit(repair(state), audio.buyClick) }, `維修軌道至 100%：${money(cost)}`));
  }
  for (const part of PARTS.filter((p) => p.slot === slot)) cards.push(card(part, gun));
  if (current && resale(state, slot) > 0) {
    cards.push(el('button', { className: 'alt', onclick: () => commit(sell(state, slot), audio.buyClick) }, `拆走並賣回：+${money(resale(state, slot))}`));
  }
  $('cards').replaceChildren(...cards.filter((c): c is Node => !!c));
}

function card(part: Part, gun: GunResult | null) {
  const own = state.build[part.slot] === part.id, net = netPrice(state, part);
  const rows = (describe[part.slot] as (s: Stats[Slot]) => [string, string][])(part.stats);
  const label = own ? '使用中' : net > state.money ? `欠 ${money(net - state.money)}` : net < 0 ? `退 ${money(-net)}` : net === 0 ? '免費' : money(net);
  const btn = el('button', { className: net < 0 ? 'buy back' : 'buy', disabled: own || net > state.money, onclick: () => commit(buy(state, part), audio.buyClick) }, label);
  btn.setAttribute('aria-label', `${part.name}：${label}`);
  return el('article', { className: own ? 'own' : '' },
    el('div', {}, el('h3', {}, part.name), el('p', {}, part.note)), btn,
    el('dl', {}, ...rows.map(([k, v]) => pair(k, v))),
    !own && effect(part, gun));
}

/** 裝上後會怎樣：直接算給玩家看 */
function effect(part: Part, gun: GunResult | null): Kid {
  const next = { ...state.build, [part.slot]: part.id };
  const g = fireGun(next, 1, part.slot === 'rail' ? 1 : state.health);
  if (!g || !gun) return null;
  const a = reach(gun), b = reach(g, next);
  const arrow = (x: number, y: number, better = y > x) => (Math.abs(y - x) < Math.abs(x) * 0.005 ? '' : better ? 'up' : 'down');
  return el('p', { className: 'effect' }, '裝上後：初速 ',
    el('b', { className: arrow(gun.velocity, g.velocity) }, sig(g.velocity)), ' m/s，',
    b.label === '障壁強度' ? '障壁 ' : '穿深 ', el('b', { className: arrow(a.score, b.score) }, b.value), b.unit ? ' mm' : '', '，每炮損耗 ',
    el('b', { className: arrow(gun.wear, g.wear, g.wear < gun.wear) }, `${(g.wear * 100).toFixed(1)}%`));
}

// ---------- 充電與發射 ----------
const fireBtn = $<HTMLButtonElement>('fire');
const [fireBar, fireText, fireSub] = ['i', 'span', 'small'].map((s) => fireBtn.querySelector<HTMLElement>(s)!);
let q = 0, holding = false, raf = 0;

function paintFire(on: boolean) {
  fireBtn.classList.toggle('on', on);
  fireBtn.classList.toggle('over', on && q > 1);
  fireBar.style.setProperty('--q', String(on ? q / MAX_CHARGE : 1));
  fireText.textContent = on ? `${Math.round(q * 100)}%` : '按住充電';
  fireSub.textContent = !on ? '放手發射' : q > 1 ? '超充中，更傷軌道' : '放手發射';
}

function startCharge() {
  if (holding || busy || fireBtn.disabled) return;
  const gun = fireGun(state.build, 1, state.health);
  if (!gun) return;
  holding = true;
  q = 0;
  // 越大的炮充得越久，但不會悶
  const seconds = 0.9 + clamp01(Math.log10(gun.energy / 5e3) / 3) * 1.3;
  let last = performance.now();
  const step = (now: number) => {
    if (!holding) return;
    // 首格的 now 可能早於 last
    q += (Math.max(0, now - last) / 1000 / seconds) * (q > 1 ? 0.35 : 1);
    last = now;
    if (q >= MAX_CHARGE) {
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
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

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
  const r = shoot(state, level, Math.random());
  if (r) launch(r.state, r.shot);
}

function launch(next: GameState, shot: Shot) {
  busy = true;
  document.body.classList.add('firing');
  // 先存檔：中途關頁也不會失去獎金
  state = next;
  write(KEY, JSON.stringify(state));
  fireBtn.disabled = true;
  for (const id of ['targets', 'hint']) $(id).hidden = true;
  $('shop').inert = true;
  $<HTMLButtonElement>('reset').disabled = true;
  const power = clamp01(Math.log10(shot.gun.kinetic + 1) / 6.2);
  const bounced = shot.hit.shieldRatio !== null && shot.hit.shieldRatio < 1;
  const [big, small] = [$('depth').querySelector('b')!, $('depth').querySelector('span')!];
  stage.play(shot, {
    launch: () => audio.fire(power),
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
    end: () => finish(shot),
  });
}

function finish(shot: Shot) {
  const { hit, gun, pay, target } = shot;
  const box = $('result');
  const bounced = hit.shieldRatio !== null && hit.shieldRatio < 1;
  $('depth').hidden = true;
  box.querySelector('h2')!.textContent = bounced ? '叮！完全彈開' : hit.cleared ? '貫穿！' : `打入 ${mm(hit.depth)} mm`;
  box.querySelector('.why')!.textContent = bounced
    ? `衝擊強度只有${target.name}障壁的 ${(hit.shieldRatio! * 100).toPrecision(2)}%。`
    : hit.cleared ? `初速 ${sig(gun.velocity)} m/s，穿出後仍有 ${sig(hit.exitVelocity)} m/s。`
      : `初速 ${sig(gun.velocity)} m/s，還差 ${mm(hit.total - hit.depth)} mm 才貫穿。`;
  box.querySelector('dl')!.replaceChildren(...([
    pay.fresh > 0 && pair('新紀錄', money(pay.fresh)),
    pay.repeat > 0 && pair('重複深度', money(pay.repeat)),
    pay.clear > 0 && pair('首次貫穿獎金', money(pay.clear)),
    pair('收入', money(pay.total)),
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
  for (const id of ['targets', 'hint']) $(id).hidden = false;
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
  if (!isFireKey(e) || $<HTMLDialogElement>('confirm').open) return;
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
$('yes').addEventListener('click', () => { dialog.close(); slot = 'cap'; commit(newGame()); });

paintMute();
paintFire(false);
stage.setBuild(state.build);
render();
