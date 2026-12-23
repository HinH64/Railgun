// 全部音效即時合成，不需要音檔
let ctx: AudioContext | null = null;
let out: GainNode | null = null;
let room: GainNode | null = null;
let hum: { osc: OscillatorNode; sub: OscillatorNode; gain: GainNode } | null = null;
let muted = false;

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
  out = c.createGain(); out.gain.value = 0.75; out.connect(comp).connect(c.destination);
  const n = Math.ceil(c.sampleRate * 2.8), ir = c.createBuffer(2, n, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    for (let i = 0; i < n; i++) { const t = i / c.sampleRate; d[i] = (Math.random() * 2 - 1) * (Math.exp(-t * 2.4) + (t > 0.32 && t < 0.42 ? 0.7 : 0) + (t > 0.74 && t < 0.88 ? 0.35 : 0)); }
  }
  wet.buffer = ir; dark.type = 'lowpass'; dark.frequency.value = 1500;
  room = c.createGain(); room.gain.value = 0.9; room.connect(wet).connect(dark).connect(out);
}

export function setMuted(m: boolean) { muted = m; if (m) stopCharge(); }

export function charge(raw: number) {
  const level = Math.min(1.2, Math.max(0, raw || 0));
  const c = ready();
  if (!c) return;
  if (!hum) {
    const osc = c.createOscillator(), sub = c.createOscillator(), gain = c.createGain();
    osc.type = 'sawtooth'; sub.type = 'sine'; gain.gain.value = 0;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1100;
    osc.connect(lp); sub.connect(gain); lp.connect(gain); gain.connect(out!);
    osc.start(); sub.start();
    hum = { osc, sub, gain };
  }
  hum.osc.frequency.setTargetAtTime(70 + 480 * level ** 1.6, c.currentTime, 0.03);
  hum.sub.frequency.setTargetAtTime(140 + 1500 * level ** 2, c.currentTime, 0.03);
  hum.gain.gain.setTargetAtTime(0.03 + 0.09 * level, c.currentTime, 0.04);
}

export function stopCharge() {
  if (!hum || !ctx) return;
  const h = hum;
  hum = null;
  h.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
  h.osc.stop(ctx.currentTime + 0.15);
  h.sub.stop(ctx.currentTime + 0.15);
}

interface Opt { delay?: number; wet?: number; attack?: number; type?: BiquadFilterType; q?: number }
let white: AudioBuffer | null = null;
/** 把聲音接到總線，wet 是送去回音的份量 */
function send(g: AudioNode, wet: number) {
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
/** 碎屑落地：一串越來越疏的小聲響 */
function rubble(n: number, vol: number, pitch: number, over: number, delay = 0) {
  for (let i = 0; i < n; i++) { const p = pitch * (0.6 + Math.random()); tone(p, p * 0.7, 0.05 + Math.random() * 0.08, vol * Math.random(), 'triangle', delay + over * Math.random() ** 0.7, 0.2); }
}

/** 彈芯在膛內加速：尖嘯急升 */
export function rail(power: number) {
  noise(0.5, 0.35 + 0.3 * power, 300, 7000, { attack: 0.45, type: 'bandpass', q: 2.5, wet: 0.2 });
  tone(90, 1500 + 1500 * power, 0.5, 0.12, 'sawtooth');
}
/** power 0..1 */
export function fire(power: number) {
  noise(0.05, 1, 12000, 3000, { type: 'highpass', wet: 0.5 }); // 音爆尖峰
  noise(0.5 + power * 1.4, 0.7 + power * 0.6, 6000, 60, { wet: 0.5 });
  tone(170 - 70 * power, 24, 0.5 + 0.9 * power, 1.1, 'sine', 0, 0.25);
  tone(70, 22, 0.4 + 1.2 * power, 0.5 + 0.5 * power, 'triangle', 0.02);
  noise(1 + power * 1.6, 0.25 * power + 0.05, 500, 45, { delay: 0.12, attack: 0.15, wet: 0.6 });
}
/** 追尾鏡頭：貼着彈芯的風聲，觸靶前收細 */
export function whoosh(power: number) {
  noise(0.85, 0.3 + 0.3 * power, 500, 5200, { attack: 0.7, type: 'bandpass', q: 1.2 });
  tone(260, 520 + 500 * power, 0.85, 0.06, 'sawtooth');
}
export function impact(material: string, power: number) {
  if (material === 'shield') {
    noise(0.6, 0.8, 9000, 200, { wet: 0.6 }); tone(110, 30, 1.4, 1, 'sine', 0, 0.4);
    for (const [f, v] of [[660, 0.3], [1320, 0.35], [1987, 0.25], [2794, 0.18], [3730, 0.1]]) tone(f, f * 0.985, 2.6, v, 'sine', 0, 0.7);
    return;
  }
  if (material === 'wood') { noise(0.16, 0.9, 2600, 200, { wet: 0.2 }); tone(190, 70, 0.18, 0.8, 'triangle'); rubble(8, 0.12, 700, 0.6, 0.05); return; }
  if (material === 'aluminium') { tone(1700, 900, 0.18, 0.4, 'triangle'); noise(0.12, 0.6, 7000, 1500); noise(0.6, 0.18, 5000, 2500, { type: 'highpass', delay: 0.05 }); return; }
  noise(0.04, 0.9, 9000, 3000, { type: 'highpass', wet: 0.4 });
  noise(0.4 + power * 0.6, 0.8, 4500, 110, { q: 2, wet: 0.4 });
  tone(130, 30, 0.6 + 0.5 * power, 0.9, 'sine', 0, 0.2);
  for (const [f, v] of [[430, 0.3], [713, 0.2], [1180, 0.12]]) tone(f, f * 0.94, 0.7 + power, v, 'triangle', 0, 0.5); // 鋼板共鳴
  noise(0.9, 0.12 + 0.12 * power, 5200, 1800, { type: 'bandpass', q: 3, attack: 0.1 }); // 金屬撕裂
  if (material === 'ceramic') rubble(20, 0.14, 2600, 0.8);
}
/** 貫穿：整塊目標爆開 */
export function burst(material: string, power: number) {
  if (material === 'aluminium') { noise(0.5, 0.5, 6000, 900); tone(900, 300, 0.25, 0.3, 'triangle', 0, 0.3); return; }
  const wood = material === 'wood';
  noise(0.05, 1, 10000, 3000, { type: 'highpass', wet: 0.5 });
  noise(0.6 + 1.3 * power, wood ? 0.7 : 1.1, wood ? 2500 : 5000, 55, { wet: 0.6 });
  if (!wood) tone(110, 22, 0.8 + 0.8 * power, 1.1, 'sine', 0, 0.3);
  rubble(wood ? 14 : 26, 0.16, wood ? 600 : 1500, 1.8, 0.25);
}
/** 遠處山壁中彈 */
export function far(power: number) {
  noise(1.8, 0.5 * power, 420, 40, { delay: 0.12, attack: 0.04, wet: 0.9 });
  tone(58, 20, 1.5, 0.7 * power, 'sine', 0.12, 0.4);
}
export const buyClick = () => { noise(0.05, 0.3, 4000, 900); tone(320, 520, 0.09, 0.22, 'triangle', 0.03); };
export const cash = () => { tone(880, 880, 0.12, 0.18, 'triangle'); tone(1320, 1320, 0.3, 0.18, 'triangle', 0.09); };
export const trip = () => { noise(0.08, 0.6, 3000, 400); tone(160, 50, 0.35, 0.4, 'square'); };
