// 全部音效即時合成，不需要音檔。細聲用振盪器砌；巨響在 synth.ts 逐個取樣計好，再由這裡播放
import { RATE } from './synth';
import { render, type Args, type Voice } from './synth.worker';
import Background from './synth.worker?worker&inline';

let ctx: AudioContext | null = null;
let out: GainNode | null = null;
let room: GainNode | null = null;
/** 巨響自己一條線：不經壓縮器，保留爆震波的尖峰 */
let loud: GainNode | null = null;
let hum: { osc: OscillatorNode[]; sub: OscillatorNode; lp: BiquadFilterNode; gain: GainNode } | null = null;
let muted = false;
/** 警號和心跳走這條線，一開炮就剪斷 */
let cue: GainNode | null = null;
let cueing = false;

function ready() {
  if (muted) return null;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    if (!out) build(ctx);
    return ctx;
  } catch { return null; }
}

/** 總線：壓縮器令巨響不會爆音，另加一條山谷回音 */
function build(c: AudioContext) {
  const comp = c.createDynamicsCompressor(), wet = c.createConvolver(), dark = c.createBiquadFilter();
  comp.threshold.value = -16; comp.ratio.value = 7; comp.attack.value = 0.002; comp.release.value = 0.22;
  out = c.createGain(); out.gain.value = 0.75; 
  // 兩條線最後一齊過軟頂，疊埋都不會爆音
  const top = c.createWaveShaper(), curve = new Float32Array(2049);
  for (let i = 0; i < 2049; i++) { const x = i / 1024 - 1, a = Math.abs(x); curve[i] = Math.sign(x) * (a < 0.35 ? a * 2 : 0.7 + 0.3 * Math.tanh((a * 2 - 0.7) / 0.3)); }
  top.curve = curve; top.oversample = '2x';
  const half = c.createGain(); half.gain.value = 0.5; half.connect(top).connect(c.destination);
  loud = c.createGain(); loud.connect(half);
  out.connect(comp).connect(half);
  const n = Math.ceil(c.sampleRate * 2.8), ir = c.createBuffer(2, n, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    for (let i = 0; i < n; i++) { const t = i / c.sampleRate; const bump = (at: number, w: number) => Math.exp(-(((t - at) / w) ** 2)); d[i] = (Math.random() * 2 - 1) * (Math.exp(-t * 5) + 0.3 * bump(0.3 + ch * 0.05, 0.045) + 0.16 * bump(0.72 - ch * 0.07, 0.1) + 0.06 * Math.exp(-t * 1.6)); }
  }
  wet.buffer = ir; dark.type = 'lowpass'; dark.frequency.value = 1500;
  room = c.createGain(); room.gain.value = 0.9; room.connect(wet).connect(dark).connect(out);
}

// ---------- 巨響 ----------
const bank = new Map<string, AudioBuffer>(), asked = new Set<string>();
let helper: Worker | null | undefined;
let playing: { gain: GainNode; until: number }[] = [];
const step = (p: number) => Math.round(Math.min(1, Math.max(0, p)) * 10) / 10;
const keep = (c: AudioContext, key: string, l: Float32Array, r: Float32Array) => {
  const b = c.createBuffer(2, l.length, RATE);
  b.copyToChannel(l as Float32Array<ArrayBuffer>, 0); b.copyToChannel(r as Float32Array<ArrayBuffer>, 1);
  if (bank.size > 40) { const old = bank.keys().next().value!; bank.delete(old); asked.delete(old); }
  bank.set(key, b);
  return b;
};
/** 背景用不到時的後備：在主線逐段計，趁玩家充電前做完 */
let todo: { key: string; fn: Voice; args: Args }[] = [];
function grind() {
  const x = todo.shift();
  if (!x || !ctx) return;
  if (!bank.has(x.key)) keep(ctx, x.key, ...render(x.fn, x.args));
  setTimeout(grind, 60);
}
function order(fn: Voice, ...args: Args) {
  const c = ready(), key = [fn, ...args].join();
  if (!c || bank.has(key) || asked.has(key)) return;
  const fail = () => { helper = null; const idle = !todo.length; for (const k of asked) if (!bank.has(k)) { const [f, ...r] = k.split(','); todo.push({ key: k, fn: f as Voice, args: r.map((v) => (isNaN(+v) ? v : +v)) }); } if (idle) setTimeout(grind, 60); };
  if (helper === undefined) try {
    helper = new Background();
    helper.onmessage = (e: MessageEvent<{ key: string; l: Float32Array; r: Float32Array }>) => { if (ctx && !bank.has(e.data.key)) keep(ctx, e.data.key, e.data.l, e.data.r); };
    helper.onerror = fail;
  } catch { helper = null; }
  asked.add(key);
  if (helper) helper.postMessage({ key, fn, args }); else { todo.push({ key, fn, args }); if (todo.length === 1) setTimeout(grind, 60); }
}
/** 已計好的聲；差一級威力聽不出分別，好過即場計而卡住 */
function find(c: AudioContext, fn: Voice, args: Args) {
  const key = [fn, ...args].join(), exact = bank.get(key);
  if (exact) return exact;
  const p = args[args.length - 1] as number, head = [fn, ...args.slice(0, -1)].join() + ',';
  for (const d of [-0.1, 0.1, -0.2, 0.2]) { const b = bank.get(head + step(p + d)); if (b && Math.abs(step(p + d) - p) > 0.01) return b; }
  return keep(c, key, ...render(fn, args));
}
function boom(gain: number, fn: Voice, ...args: Args) {
  const c = ready();
  if (!c) return;
  const b = find(c, fn, args), src = c.createBufferSource(), g = c.createGain();
  g.gain.value = gain;
  // 每次快慢差少少，連開幾炮都不會一模一樣
  const rate = 0.97 + Math.random() * 0.06;
  src.playbackRate.value = rate; src.buffer = b; src.connect(g).connect(loud!); src.start();
  playing = playing.filter((x) => x.until > c.currentTime);
  playing.push({ gain: g, until: c.currentTime + b.duration / rate });
}
/** 鏡頭離開了：之前的巨響退到遠處 */
function recede(to: number, seconds = 0.05) { if (ctx) for (const x of playing) x.gain.gain.setTargetAtTime(x.gain.gain.value * to, ctx.currentTime, seconds); }
/** 預先計好一炮要用的聲；power 是充滿時的威力 */
export function prepare(power: number, sonic: boolean, materials: string[], shield: boolean) {
  const p = step(power);
  order('gun', +sonic, p); order('bore', p); order('pass', +sonic, p); order('chase', p); order('hush', SLOW);
  if (shield) order('gong', p); else for (const m of new Set(materials)) order('strike', m, p);
  order('blow', materials[0], p);
  if (p >= 0.6) order('distant', p);
}
/** 觸靶前靜下來的秒數 */
export const SLOW = 0.32;

export function setMuted(m: boolean) { muted = m; if (m) stopCharge(); }

export function charge(raw: number) {
  const level = Math.min(1.2, Math.max(0, raw || 0));
  const c = ready();
  if (!c) return;
  if (!hum) {
    // 變壓器嗡聲：幾條輕微走音的鋸齒波互相拍打；高音是電容的尖嘯
    const osc = [0, 1, 2].map(() => c.createOscillator()), sub = c.createOscillator(), whine = c.createGain(), gain = c.createGain(), lp = c.createBiquadFilter();
    for (const o of osc) { o.type = 'sawtooth'; o.connect(lp); o.start(); }
    sub.type = 'sine'; whine.gain.value = 0.35; gain.gain.value = 0;
    lp.type = 'lowpass'; lp.frequency.value = 300; lp.Q.value = 3;
    sub.connect(whine).connect(gain); lp.connect(gain); gain.connect(out!);
    sub.start();
    hum = { osc, sub, lp, gain };
  }
  hum.osc.forEach((o, i) => o.frequency.setTargetAtTime([50, 100.7, 151.9][i] * (1 + 1.1 * level ** 1.6), c.currentTime, 0.03));
  hum.lp.frequency.setTargetAtTime(260 + 2600 * level ** 2, c.currentTime, 0.04);
  hum.sub.frequency.setTargetAtTime(400 + 3400 * level ** 1.5, c.currentTime, 0.03);
  hum.gain.gain.setTargetAtTime(0.03 + 0.09 * level, c.currentTime, 0.04);
}

/** 電容又滿一格：一下繼電器聲，越滿越高音；第 8 格即是充滿，響兩聲 */
export function cell(i: number) {
  noise(0.022, 0.32, 5200, 1800, { wet: 0.15 }); tone(300 + i * 55, 240 + i * 45, 0.045, 0.16, 'triangle');
  if (i === 8) for (const [f, d] of [[880, 0.03], [1320, 0.12]]) tone(f, f, 0.22, 0.2, 'sine', d, 0.35);
}

export function stopCharge() {
  if (!hum || !ctx) return;
  const h = hum;
  hum = null;
  h.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
  for (const o of h.osc) o.stop(ctx.currentTime + 0.15);
  h.sub.stop(ctx.currentTime + 0.15);
}

interface Opt { delay?: number; wet?: number; attack?: number; type?: BiquadFilterType; q?: number }
let white: AudioBuffer | null = null;
/** 把聲音接到總線，wet 是送去回音的份量 */
function send(g: AudioNode, wet: number) {
  if (cueing) { g.connect(cue!); return; }
  g.connect(out!);
  if (wet) { const w = ctx!.createGain(); w.gain.value = wet; g.connect(w).connect(room!); }
}
function noise(dur: number, vol: number, from: number, to: number, { delay = 0, wet = 0, attack = 0.002, type = 'lowpass', q = 0.7 }: Opt = {}) {
  const c = ready();
  if (!c) return;
  if (!white) { white = c.createBuffer(1, c.sampleRate * 3, c.sampleRate); const d = white.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), t = c.currentTime + delay;
  src.buffer = white; src.loop = true; f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
  src.connect(f).connect(g); send(g, wet);
  src.start(t, Math.random() * 2); src.stop(t + dur + 0.02);
}

function tone(freq: number, end: number, dur: number, vol: number, type: OscillatorType = 'sine', delay = 0, wet = 0) {
  const c = ready();
  if (!c) return;
  const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + delay;
  o.type = type;
  o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(end, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.006); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); send(g, wet);
  o.start(t); o.stop(t + dur + 0.02);
}

/** 彈芯在膛內加速：尖嘯急升 */
export function rail(power: number) { hush(); boom(0.5 + 0.2 * power, 'bore', step(power)); }
/** power 0..1；sonic：初速過了音速，才有音爆 */
export function fire(power: number, sonic: boolean) {
  recede(0.1, 0.01);
  boom((sonic ? 0.55 : 0.5) + 0.55 * power, 'gun', +sonic, step(power));
  // 震耳一刻：其他聲音都聽不到
  if (ctx && out) { out.gain.cancelScheduledValues(ctx.currentTime); out.gain.setValueAtTime(0.12, ctx.currentTime); out.gain.setTargetAtTime(0.75, ctx.currentTime + 0.25, 0.5); }
}
/** 飛行：先在靶道旁邊掠過，再跟在彈芯後面 */
export function pass(power: number, sonic: boolean) { recede(sonic ? 0.3 : 0.5); boom((sonic ? 0.45 : 0.3) + 0.5 * power, 'pass', +sonic, step(power)); }
/** 過了音速，跟着彈芯就聽不到自己的炮聲，只剩風切 */
export function chase(power: number, sonic: boolean) { recede(sonic ? 0.12 : 0.7, sonic ? 0.03 : 0.05); boom(0.4 + 0.4 * power, 'chase', step(power)); }
/** 觸靶前一刻，四周靜下來 */
export function slow() { recede(0.12, 0.03); boom(0.8, 'hush', SLOW); }
// ---------- 開炮儀式 ----------
/** 裝彈每一步：開閂、放上托盤、入膛、關閂、鎖緊 */
export function load(cue: 'open' | 'set' | 'ram' | 'shut' | 'lock', tier: number) {
  const low = 1 - 0.18 * (tier - 1);
  if (cue === 'open') { noise(0.05, 0.5, 4000, 900, { wet: 0.3 }); tone(240 * low, 150, 0.09, 0.4, 'triangle'); noise(0.3, 0.22, 700, 1700, { type: 'bandpass', q: 2, attack: 0.08, delay: 0.04, wet: 0.2 }); if (tier > 2) tone(180, 520, 0.8, 0.05, 'sawtooth', 0.1); }
  if (cue === 'set') { noise(0.05, 0.55, tier < 2 ? 1400 : 3600, 500, { wet: 0.3 }); tone((tier < 2 ? 190 : 420) * low, 120, 0.12, 0.45, 'triangle', 0, 0.25); }
  if (cue === 'ram') {
    noise(0.42, 0.34, 900, 3000, { type: 'bandpass', q: 1.6, attack: 0.3, wet: 0.2 });
    if (tier === 2) for (let i = 0; i < 9; i++) { noise(0.02, 0.3, 5000, 2000, { delay: i * 0.045 }); tone(620, 400, 0.03, 0.12, 'square', i * 0.045); }
    if (tier > 2) tone(140, 620, 0.42, 0.09, 'sawtooth');
  }
  if (cue === 'shut') noise(0.12, 0.3, 1600, 700, { type: 'bandpass', q: 2, attack: 0.05 });
  if (cue === 'lock') {
    tone(70 - 8 * tier, 34, 0.35, 0.95, 'sine', 0, 0.2); noise(0.07, 0.85, 3500, 500, { wet: 0.35 });
    for (const [f, v] of [[310, 0.25], [742, 0.16], [1290, 0.08]]) tone(f * low, f * low * 0.96, 0.4 + 0.15 * tier, v, 'triangle', 0, 0.4);
    noise(0.04, 0.55, 5000, 1500, { delay: 0.12 }); tone(190, 120, 0.1, 0.45, 'triangle', 0.12);
  }
}
/** 插電／合閘：推動、逐相接通、最後一下重擊，之後變壓器嗡嗡聲 */
export function breaker(cue: 'throw' | 'phase' | 'contact', rank: number) {
  if (cue === 'throw') {
    noise(0.28, 0.16, 500, 1500, { type: 'bandpass', q: 1.5, attack: 0.1, wet: 0.1 });
    if (rank === 2) tone(210, 330, 0.3, 0.07, 'sawtooth');
    if (rank > 2) for (let i = 0; i < 8; i++) { noise(0.025, 0.25, 4500, 1500, { delay: i * 0.075 }); tone(300 + i * 14, 240, 0.04, 0.12, 'square', i * 0.075); }
    return;
  }
  if (cue === 'phase') { noise(0.05, 0.7, 5000, 900, { wet: 0.4 }); tone(150, 60, 0.16, 0.7, 'triangle', 0, 0.3); noise(0.12, 0.25, 9000, 4000, { type: 'highpass', delay: 0.01 }); return; }
  noise(0.06, 0.9, 5000, 700, { wet: 0.4 }); tone(95 - 15 * rank, 30, 0.3 + 0.15 * rank, 1, 'sine', 0, 0.35);
  noise(0.3, 0.35, 9000, 3000, { type: 'highpass', delay: 0.03 });
  // 電容逐組接通
  for (let i = 0; i < 2 * rank; i++) { const d = 0.42 + (i * 0.3) / (2 * rank); noise(0.04, 0.4, 3000, 700, { delay: d, wet: 0.3 }); tone(240, 130, 0.07, 0.3, 'triangle', d); }
  charge(0);
}
/** 解鎖：警號兩聲，然後突然靜下來 */
export function arm(rank: number) {
  noise(0.05, 0.6, 4000, 900); tone(420, 260, 0.06, 0.4, 'triangle');
  if (hum && ctx) hum.gain.gain.setTargetAtTime(0.008, ctx.currentTime + (rank > 1 ? 0.95 : 0.1), 0.04);
  if (!ready()) return;
  hush();
  cue = ctx!.createGain(); cue.connect(out!); cueing = true;
  if (rank > 1) for (let i = 0; i < 2; i++) { tone(520, 830, 0.36, 0.3, 'sawtooth', 0.1 + i * 0.44, 0.5); tone(260, 415, 0.36, 0.25, 'square', 0.1 + i * 0.44, 0.4); }
  // 靜下來之後的心跳
  for (let i = 0; i < 4; i++) { tone(52, 36, 0.16, 0.6, 'sine', 1.25 + i * 0.95); tone(48, 34, 0.16, 0.4, 'sine', 1.47 + i * 0.95); }
  cueing = false;
}
/** 揭蓋之後：支撐腳落地、炮口打開、可以發射 */
export function lock(cue: 'guard' | 'jack' | 'cap' | 'ready', rank: number) {
  if (cue === 'guard') { noise(0.03, 0.4, 5200, 1800); tone(700, 460, 0.05, 0.2, 'triangle'); noise(0.5, 0.16 + 0.05 * rank, 700, 260, { type: 'bandpass', q: 2, attack: 0.3, delay: 0.12 }); }
  if (cue === 'jack') { noise(0.14, 0.6, 1100, 120, { wet: 0.4 }); tone(82, 34, 0.26, 0.5 + 0.14 * rank, 'sine', 0, 0.25); }
  if (cue === 'cap') {
    if (rank < 2) { tone(210, 620, 0.07, 0.5, 'sine'); noise(0.05, 0.3, 1800, 700); }
    else if (rank === 2) { noise(0.05, 0.5, 4200, 1200, { wet: 0.3 }); noise(0.07, 0.6, 2600, 300, { delay: 0.32, wet: 0.4 }); tone(330, 180, 0.2, 0.35, 'triangle', 0.32, 0.4); }
    else for (let i = 0; i < 8; i++) { noise(0.025, 0.34, 5600, 1800, { delay: i * 0.03, wet: 0.3 }); tone(380 + i * 34, 260, 0.05, 0.16, 'square', i * 0.03, 0.3); }
  }
  if (cue === 'ready') for (const d of [0, 0.11]) tone(rank > 1 ? 1180 : 880, rank > 1 ? 1180 : 880, 0.07, 0.2, 'square', d, 0.25);
}
/** 按下發射掣：掣聲、電容一下過放電 */
export function trigger(rank: number) {
  hush();
  noise(0.03, 0.7, 4800, 1200); tone(300, 150, 0.05, 0.5, 'square');
  tone(1100, 60, 0.28, 0.2 + 0.06 * rank, 'sawtooth', 0.05, 0.3); noise(0.24, 0.35, 5200, 400, { delay: 0.06, type: 'bandpass', q: 1.5 });
}
/** 外殼：打開是一連串鎖扣鬆開，合上是噴氣加一下悶響 */
export function shell(open: boolean, loose: boolean) {
  if (loose) { for (let i = 0; i < 4; i++) { noise(0.05, open ? 0.3 : 0.4, 1600, 300, { delay: i * 0.07 }); tone(190 - i * 14, 90, 0.07, 0.25, 'triangle', i * 0.07); } return; }
  if (open) { for (let i = 0; i < 5; i++) { noise(0.03, 0.35, 5200, 1400, { delay: i * 0.12 }); tone(340 + i * 26, 210, 0.05, 0.22, 'square', i * 0.12, 0.3); } return; }
  noise(0.7, 0.32, 8000, 1800, { type: 'highpass' }); noise(0.09, 0.6, 1400, 160, { wet: 0.4 }); tone(90, 38, 0.28, 0.7, 'sine', 0, 0.3);
}
export function hush() { if (cue && ctx) cue.gain.setTargetAtTime(0, ctx.currentTime, 0.02); cue = null; }
/** 擊中；first 是第一下，之後每層輕一點 */
export function impact(material: string, power: number, first = true) {
  if (first) recede(0.05, 0.008);
  if (material === 'shield') boom(0.6 + 0.4 * power, 'gong', step(power)); else boom((first ? 0.5 : 0.36) + 0.5 * power, 'strike', material, step(power));
}
/** 貫穿：整塊目標爆開 */
export function burst(material: string, power: number) { recede(0.3, 0.02); boom(0.5 + 0.5 * power, 'blow', material, step(power)); }
/** 遠處山壁中彈 */
export function far(power: number) { boom(0.8 * power, 'distant', step(power)); }
export const buyClick = () => { noise(0.05, 0.3, 4000, 900); tone(320, 520, 0.09, 0.22, 'triangle', 0.03); };
export const cash = () => { tone(880, 880, 0.12, 0.18, 'triangle'); tone(1320, 1320, 0.3, 0.18, 'triangle', 0.09); };
export const trip = () => { noise(0.08, 0.6, 3000, 400); tone(160, 50, 0.35, 0.4, 'square'); };
