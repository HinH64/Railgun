// 全部音效即時合成，不需要音檔
let ctx: AudioContext | null = null;
let out: GainNode | null = null;
let hum: { osc: OscillatorNode; sub: OscillatorNode; gain: GainNode } | null = null;
let muted = false;

function ready() {
  if (muted) return null;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    if (!out) { out = ctx.createGain(); out.gain.value = 0.5; out.connect(ctx.destination); }
    return ctx;
  } catch { return null; }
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

function noise(dur: number, vol: number, from: number, to: number, q = 0.7) {
  const c = ready();
  if (!c) return;
  const buf = c.createBuffer(1, Math.ceil(c.sampleRate * dur), c.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), t = c.currentTime;
  src.buffer = buf; f.type = 'lowpass'; f.Q.value = q;
  f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(f).connect(g).connect(out!);
  src.start();
}

function tone(freq: number, end: number, dur: number, vol: number, type: OscillatorType = 'sine', delay = 0) {
  const c = ready();
  if (!c) return;
  const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + delay;
  o.type = type;
  o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(end, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.006); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(out!);
  o.start(t); o.stop(t + dur + 0.02);
}

/** power 0..1 */
export function fire(power: number) {
  noise(0.35 + power * 0.9, 0.45 + power * 0.5, 7000, 90);
  tone(190 - 90 * power, 28, 0.35 + 0.6 * power, 0.7);
  tone(2600, 160, 0.16, 0.16, 'sawtooth');
}
export function impact(material: string, power: number) {
  if (material === 'shield') { for (const [f, v] of [[1320, 0.4], [1987, 0.25], [2794, 0.16]]) tone(f, f * 0.995, 1.8, v); return; }
  if (material === 'wood') { noise(0.18, 0.7, 1800, 200); tone(210, 90, 0.14, 0.5, 'triangle'); return; }
  if (material === 'aluminium') { tone(1700, 900, 0.18, 0.3, 'triangle'); noise(0.1, 0.4, 6000, 1500); return; }
  noise(0.3 + power * 0.3, 0.6, 5000, 160, 3);
  tone(420, 170, 0.5, 0.35, 'triangle');
}
export const buyClick = () => { noise(0.05, 0.3, 4000, 900); tone(320, 520, 0.09, 0.22, 'triangle', 0.03); };
export const cash = () => { tone(880, 880, 0.12, 0.18, 'triangle'); tone(1320, 1320, 0.3, 0.18, 'triangle', 0.09); };
export const trip = () => { noise(0.08, 0.6, 3000, 400); tone(160, 50, 0.35, 0.4, 'square'); };
