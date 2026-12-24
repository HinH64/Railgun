// 巨響合成：逐個取樣計出爆震波、火球、金屬共鳴和山谷回聲，不用音檔。
// 全部是純函數，同一組參數永遠得出同一段聲音，所以可以測試。
export const RATE = 32000;
export type Stereo = [Float32Array, Float32Array];

const TAU = Math.PI * 2;
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
function random(seed: number) { let s = (seed * 2654435761) >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
const blank = (seconds: number): Stereo => { const n = Math.ceil(seconds * RATE); return [new Float32Array(n), new Float32Array(n)]; };

/** 隨時間變化截止頻率的二階濾波器；傳回低通和帶通 */
function filter(q = 0.7) {
  let a = 0, b = 0, last = -1, g = 0, d = 0;
  const k = 1 / q, r = { low: 0, band: 0, high: 0 };
  return (x: number, f: number) => {
    if (f !== last) { last = f; g = Math.tan((Math.PI * Math.min(f, RATE * 0.45)) / RATE); d = 1 / (1 + g * (g + k)); }
    const v3 = x - b, v1 = d * (a + g * v3), v2 = b + g * v1;
    a = 2 * v1 - a; b = 2 * v2 - b;
    r.low = v2; r.band = v1 * k; r.high = x - k * v1 - v2;
    return r;
  };
}
/** 加一層聲音：f(t) 每個取樣叫一次；pan −1..1 */
function layer(out: Stereo, from: number, seconds: number, f: (t: number) => number, pan = 0) {
  const o = Math.round(from * RATE), n = Math.min(out[0].length - o, Math.ceil(seconds * RATE)), l = Math.cos(((pan + 1) * Math.PI) / 4) * 1.414, r = Math.sin(((pan + 1) * Math.PI) / 4) * 1.414;
  for (let i = 0; i < n; i++) { const v = f(i / RATE); out[0][o + i] += v * l; out[1][o + i] += v * r; }
}
/** 左右聲道用不同雜訊，聽落才有闊度 */
function wide(out: Stereo, seed: number, from: number, seconds: number, make: (rnd: () => number) => (t: number) => number) {
  layer(out, from, seconds, make(random(seed)), -0.75); layer(out, from, seconds, make(random(seed + 77)), 0.75);
}
/** 爆震波：壓力一瞬間升到頂，再跌穿負壓 */
const shock = (width: number) => (t: number) => (1 - t / width) * Math.exp((-1.6 * t) / width);
/** 滑音：頻率由 a 跌到 b，過載之後多了泛音，手機喇叭都聽得到 */
function drop(a: number, b: number, fall: number, decay: number, drive: number) {
  let p = 0;
  return (t: number) => { p += (TAU * (b + (a - b) * Math.exp(-t / fall))) / RATE; return Math.tanh(Math.sin(p) * drive) * Math.min(1, t / 0.0015) * Math.exp(-t / decay); };
}
/** 噼啪：疏落的小爆震，巨大火球和火箭都有這種聲 */
function crackle(out: Stereo, seed: number, from: number, seconds: number, rate: number, level: number, decay: number) {
  const rnd = random(seed);
  for (let t = 0; t < seconds; t += -Math.log(1 - rnd()) / (rate * Math.exp(-t / decay) + 8)) {
    const a = level * rnd() ** 3 * Math.exp(-t / decay), w = mix(0.0004, 0.0025, rnd());
    layer(out, from + t, w * 5, (u) => a * shock(w)(u), rnd() * 1.6 - 0.8);
  }
}
/** 金屬共鳴：[頻率, 響度, 衰減秒數] */
function ring(out: Stereo, from: number, modes: [number, number, number][], seed = 5) {
  const rnd = random(seed);
  // 逐個模態用遞迴計正弦，比 Math.sin 快得多
  for (const [f, a, d] of modes) if (f < RATE * 0.45) {
    const w = TAU * f / RATE, k = Math.exp(-1 / (d * RATE)), c = 2 * Math.cos(w) * k, kk = k * k;
    let y1 = 0, y2 = -a * Math.sin(w) / k;
    layer(out, from, Math.min(d * 6, 4), () => { const y = c * y1 - kk * y2; y2 = y1; y1 = y; return y; }, rnd() * 1.4 - 0.7);
  }
}
/** 一塊鋼板的共鳴頻率：不成倍數，所以聽落是「噹」而不是音符 */
function plate(base: number, level: number, decay: number, seed: number, n = 5): [number, number, number][] {
  const rnd = random(seed), all: [number, number, number][] = [];
  for (let i = 1; i <= n; i++) for (let j = 1; j <= n; j++) { const f = (base * (i * i + 1.37 * j * j)) / 2.37 * mix(0.97, 1.03, rnd()); all.push([f, (level * mix(0.3, 1, rnd())) / (1 + f / 2600), decay / (1 + f / 1700)]); }
  return all;
}
/** 山谷回聲：每下遲一點、暗一點、散一點，左右輪流 */
function canyon(out: Stereo, amount: number, bounce: [number, number, number][]) {
  const n = out[0].length, dry = new Float32Array(n);
  for (let i = 0; i < n; i++) dry[i] = (out[0][i] + out[1][i]) * 0.5;
  bounce.forEach(([delay, gain, cut], j) => {
    const lp = filter(0.6), hp = filter(0.7), soft = new Float32Array(n), rnd = random(31 + j), side = j % 2 ? 0.55 : -0.55;
    for (let i = 0; i < n; i++) soft[i] = hp(lp(dry[i], cut).low, 95).high;
    for (let k = 0; k < 9; k++) {
      const o = Math.round((delay + rnd() ** 1.5 * (0.03 + 0.12 * delay)) * RATE), g = (amount * gain * (rnd() < 0.5 ? -1 : 1) * mix(0.5, 1, rnd())) / 1.95, p = side + rnd() * 0.8 - 0.4, l = g * (1 - Math.max(0, p)), r = g * (1 + Math.min(0, p));
      for (let i = o; i < n; i++) { const v = soft[i - o]; out[0][i] += v * l; out[1][i] += v * r; }
    }
  });
}
const ECHO: [number, number, number][] = [[0.24, 0.5, 2200], [0.52, 0.42, 1300], [0.95, 0.34, 850], [1.5, 0.24, 560], [2.2, 0.15, 380]];
/** 收尾：去除直流，令最響的 80 毫秒去到指定響度；更尖的爆震波留在上面，只輕輕壓頂 */
function finish(out: Stereo, body: number): Stereo {
  const n = out[0].length, w = Math.min(n, Math.round(0.08 * RATE));
  for (const c of out) { let x1 = 0, y = 0; for (let i = 0; i < n; i++) { y = 0.9935 * (y + c[i] - x1); x1 = c[i]; c[i] = y; } }
  let sum = 0, top = 1e-9;
  for (let i = 0; i < n; i++) { sum += out[0][i] ** 2 + out[1][i] ** 2; if (i >= w) sum -= out[0][i - w] ** 2 + out[1][i - w] ** 2; top = Math.max(top, sum); }
  const g = body / Math.sqrt(top / (2 * w)), fade = Math.round(Math.min(0.25, (n / RATE) * 0.2) * RATE);
  for (const c of out) for (let i = 0; i < n; i++) c[i] = 0.97 * Math.tanh(c[i] * g) * Math.min(1, (n - 1 - i) / fade);
  return out;
}

/** 音爆的 N 形波：彈尖一下、彈尾一下，中間壓力直線下跌，所以聽到「啪啪」兩個尖 */
function crack(out: Stereo, from: number, width: number, level: number, pan = 0) {
  const edge = 0.00012 + width * 0.04, tail = width * 0.25;
  layer(out, from, width + tail * 6, (t) => level * (t < edge ? t / edge : t < width ? 1 - (2 * (t - edge)) / (width - edge) : -Math.exp(-(t - width) / tail)), pan);
}
/** 近距離的音爆：前後兩個壓力尖各有一下極短的「啪」，手機喇叭都聽得清 */
function boomAt(out: Stereo, from: number, width: number, level: number, pan = 0) {
  crack(out, from, width, level, pan);
  for (const [at, k] of [[0, 1.5], [width, -1.1]]) crack(out, from + at, 0.00034, level * k, pan);
  wide(out, 61, from, 0.05, (r) => { const f = filter(); return (t) => f(r() * 2 - 1, 1500).high * level * 0.62 * Math.exp(-t / 0.0075); });
}
/** 撕裂長空：彈丸沿路不停拋出衝擊波，越遠的越遲到、越闊越悶，連成一條滾動的雷 */
function tear(out: Stereo, seed: number, from: number, seconds: number, p: number, level: number) {
  const rnd = random(seed);
  for (let t = 0; t < seconds; t += -Math.log(1 - rnd()) / (25 + 240 * Math.exp((-t / seconds) * 4))) {
    const far = t / seconds, roll = 0.55 + 0.45 * Math.sin(t * 9 + 2 * Math.sin(t * 3.7));
    crack(out, from + t, (0.0003 + 0.0006 * p) * (1 + 11 * far) * mix(0.6, 1.5, rnd()), level * (0.3 + 0.7 * rnd()) * roll * Math.exp(-4.2 * far), rnd() * 1.8 - 0.9);
  }
}

/**
 * 發炮。磁軌炮沒有火藥，炮聲來自兩樣東西：炮口電弧，和彈丸突破音速的衝擊波。
 * sonic 1 = 初速過了音速：先一下音爆，再一路撕裂到遠處；0 = 未過音速，只有電弧「啪」和炮身一震。
 */
export function gun(sonic: number, p: number): Stereo {
  const out = blank(sonic ? 2 + 2.6 * p : 1.1 + p), end = out[0].length / RATE;
  // 電弧：電流突然切斷，又乾又脆
  wide(out, 3, 0, 0.12, (r) => { const f = filter(); return (t) => f(r() * 2 - 1, 2400).high * (sonic ? 1.6 : 2.6) * Math.exp(-t / 0.012); });
  { let a = 0, b = 0; const r = random(8); layer(out, 0, 0.22, (t) => { a += TAU * (140 + 2900 * Math.exp(-t / 0.035)) / RATE; b += TAU * 173 / RATE; return Math.sin(a + 5 * Math.sin(b)) * (0.5 + r()) * (sonic ? 0.3 : 0.55) * Math.exp(-t / 0.045); }, -0.2); }
  // 炮身後座
  ring(out, 0.002, plate(mix(330, 128, p), sonic ? 0.13 : 0.24, 0.35 + 0.5 * p, 9, 4));
  layer(out, 0, 1.2, ((f) => (t: number) => f(t) * (sonic ? 0.6 : 0.8))(drop(220 - 50 * p, 74 - 24 * p, 0.03 + 0.02 * p, 0.07 + 0.15 * p, 3.2)));
  if (!sonic) {
    layer(out, 0, 0.02, (t) => 3.4 * shock(0.0011 + 0.002 * p)(t));
    crackle(out, 21, 0.01, 0.25 + 0.4 * p, 300, 0.9, 0.09);
    canyon(out, 0.4 + 0.2 * p, ECHO.slice(0, 3));
    return finish(out, 0.55);
  }
  // 音爆：直達的一下，加地面反射；大彈丸的 N 形波更闊，聽落更沉
  const w = 0.0016 + 0.0062 * p;
  boomAt(out, 0, w, 6, -0.15); crack(out, 0.0045 + 0.004 * p, w * 0.7, -3, 0.35);
  // 膛口氣浪：緊貼在音爆後面，比火藥炮短得多
  wide(out, 11, 0.004, 1.2, (r) => { const f = filter(0.8); return (t) => Math.tanh(f(r() * 2 - 1, 260 + 6500 * Math.exp(-t / 0.055)).low * (3 + 2 * p)) * (0.7 + 0.4 * p) * Math.exp(-t / (0.05 + 0.07 * p)) * Math.min(1, t / 0.001); });
  tear(out, 21, 0.02, end - 0.3, p, 2.2 + 0.7 * p);
  // 山壁彈回來的第二下音爆：「啪——嘭」
  for (const [at, k, pan] of [[0.13, 0.62, 0.6], [0.31, 0.4, -0.7], [0.62, 0.24, 0.5]]) crack(out, at + 0.07 * p, w * (1.6 + at * 4), 7 * k * (0.5 + 0.5 * p), pan);
  canyon(out, 0.4 + 0.12 * p, ECHO);
  // 遠處滾動的悶雷
  wide(out, 51, 0.25, end - 0.25, (r) => { const f = filter(0.9), m = filter(); return (t) => f(r() * 2 - 1, 240 - 30 * t).low * 1.1 * p * (0.6 + 6 * Math.abs(m(r() * 2 - 1, 4).low)) * (1 - Math.exp(-t / 0.2)) * Math.exp(-t / 0.95); });
  return finish(out, 0.62);
}

/** 爆炸：爆震波 → 火球翻滾 → 山谷回聲。目標整件爆開時用 */
function blast(p: number): Stereo {
  const out = blank(1.7 + 2.7 * p), end = out[0].length / RATE;
  // 爆震波，之後幾毫秒是地面反射
  layer(out, 0, 0.03, (t) => 5.2 * shock(0.0016 + 0.0036 * p)(t));
  layer(out, 0.005 + 0.004 * p, 0.03, (t) => -2.4 * shock(0.0022 + 0.005 * p)(t), 0.3);
  wide(out, 3, 0, 0.09, (r) => { const f = filter(); return (t) => f(r() * 2 - 1, 3200).high * 3 * Math.exp(-t / 0.013); });
  // 尖銳的一下撕裂聲
  { let a = 0, b = 0; const r = random(8); layer(out, 0, 0.22, (t) => { a += TAU * (140 + 2900 * Math.exp(-t / 0.035)) / RATE; b += TAU * 173 / RATE; return Math.sin(a + 5 * Math.sin(b)) * (0.5 + r()) * 0.42 * Math.exp(-t / 0.055); }, -0.2); }
  // 火球：由光亮急速變暗的過載雜訊
  wide(out, 11, 0, end, (r) => { const f = filter(0.8), slow = 0.16 + 0.4 * p; return (t) => Math.tanh(f(r() * 2 - 1, 170 + 6500 * Math.exp(-t / 0.05) + (900 + 1500 * p) * Math.exp(-t / 0.34)).low * (3 + 3 * p)) * (1.5 * Math.exp(-t / 0.06) + (0.4 + 0.42 * p) * Math.exp(-t / slow)) * Math.min(1, t / 0.001); });
  // 胸口的一下重擊
  layer(out, 0, 1.6, ((f) => (t: number) => f(t) * (1 + 0.35 * p))(drop(230 - 50 * p, 70 - 20 * p, 0.032 + 0.02 * p, 0.11 + 0.2 * p, 3.4)));
  layer(out, 0.012, 2.4, ((f) => (t: number) => f(t) * 0.42 * p)(drop(82, 38, 0.2, 0.25 + 0.3 * p, 2.2)));
  crackle(out, 21, 0.012, 0.35 + 1.3 * p, 520 + 700 * p, 1.3 + 1.1 * p, 0.12 + 0.3 * p);
  // 火球翻滾
  if (p > 0.25) wide(out, 41, 0.06, end - 0.06, (r) => { const f = filter(1.1), m = filter(); return (t) => { const wob = 1 + 5 * m(r() * 2 - 1, 11).low; return f(r() * 2 - 1, 190 + 700 * Math.exp(-t / 0.5)).low * 3 * p * wob * (1 - Math.exp(-t / 0.09)) * Math.exp(-t / (0.3 + 0.5 * p)); }; });
  canyon(out, 0.46 + 0.36 * p, ECHO);
  // 遠處滾動的悶雷
  wide(out, 51, 0.3, end - 0.3, (r) => { const f = filter(0.9), m = filter(); return (t) => f(r() * 2 - 1, 230 - 30 * t).low * 1.7 * p * (0.6 + 6 * Math.abs(m(r() * 2 - 1, 4).low)) * (1 - Math.exp(-t / 0.25)) * Math.exp(-t / 0.95); });
  return finish(out, 0.68);
}

/** 膛內加速：電流聲由低扯高，到尾段一刻收窄 */
export function bore(p: number, seconds = 0.5): Stereo {
  const out = blank(seconds + 0.02), r0 = random(4); let a = 0, b = 0;
  const up = (t: number) => (t / seconds) ** 2;
  layer(out, 0, seconds, (t) => { const f = 70 + (500 + 900 * p) * up(t); a += TAU * f / RATE; b += TAU * f * 1.503 / RATE; return (Math.tanh(4 * Math.sin(a + 2.2 * Math.sin(b))) * 0.34 + (r0() - 0.5) * 0.1) * (0.35 + 0.65 * up(t)); });
  wide(out, 6, 0, seconds, (r) => { const f = filter(3.2); return (t) => f(r() * 2 - 1, 260 + 5200 * up(t)).band * 1.5 * (0.15 + up(t)); });
  crackle(out, 7, 0.03, seconds - 0.03, 150, 0.9, 3);
  return finish(out, 0.24);
}

/** 掠過。過了音速：聲音追不上彈丸，所以之前完全無聲，先見到它飛過，音爆才突然打落來。未過音速：由遠至近「呼」一聲 */
export function pass(sonic: number, p: number): Stereo {
  const at = 0.2, out = blank(sonic ? 1.6 : 1), near = (t: number) => 1 / (1 + ((t - at) / (t < at ? 0.06 : 0.14)) ** 2);
  if (!sonic) {
    wide(out, 14, 0, 1, (r) => { const f = filter(1.6), g = filter(1.1); return (t) => { const n = r() * 2 - 1, v = Math.tanh((at - t) / 0.05); return (f(n, 1100 + 700 * v).band * 1.5 + g(n, 260 + 80 * v).low * 2) * near(t) * (0.85 + 0.15 * Math.sin(TAU * 31 * t)); }; });
    return finish(out, 0.2);
  }
  const w = 0.0014 + 0.005 * p, hit = at + 0.025;
  boomAt(out, hit, w, 6, -0.3); crack(out, hit + 0.006, w * 0.7, -3, 0.4);
  layer(out, hit, 0.7, ((f) => (t: number) => f(t) * (0.3 + 0.5 * p))(drop(160, 48, 0.04, 0.05 + 0.1 * p, 2.6)));
  // 尾流：空氣合攏的嘶聲，一路拖低離開
  wide(out, 14, hit, 1.2, (r) => { const f = filter(1.5); return (t) => Math.tanh(f(r() * 2 - 1, 420 + 3600 * Math.exp(-t / 0.08)).band * 4) * 0.8 * Math.exp(-t / 0.13); });
  tear(out, 15, hit + 0.01, 1, p, 1.8 + 1.4 * p);
  canyon(out, 0.4, [[0.21, 0.5, 1600], [0.44, 0.35, 900], [0.7, 0.2, 600]]);
  return finish(out, 0.4);
}
/** 追尾鏡頭：耳邊的風切和低吼，越來越急 */
export function chase(p: number, seconds = 0.6): Stereo {
  const out = blank(seconds);
  wide(out, 24, 0, seconds, (r) => { const f = filter(1.3), g = filter(0.8); return (t) => { const n = r() * 2 - 1, k = t / seconds; return (f(n, 500 + 2300 * k * k).band * 1.6 + g(n, 190).low * 5 * p) * (0.35 + 0.65 * k) * (0.8 + 0.2 * Math.sin(TAU * 41 * t)) * Math.min(1, t / 0.03); }; });
  return finish(out, 0.2);
}
/** 觸靶前一刻：四周靜下來，只剩倒吸一口氣 */
export function hush(seconds: number): Stereo {
  const out = blank(seconds);
  wide(out, 34, 0, seconds, (r) => { const f = filter(1.6); return (t) => f(r() * 2 - 1, 300 + 3800 * (t / seconds) ** 3).band * (t / seconds) ** 3; });
  layer(out, 0, seconds, ((f) => (t: number) => f(t) * 0.1)(drop(120, 60, seconds * 0.5, 9, 1.4)));
  return finish(out, 0.16);
}

/** 碎片落地：顆粒聲，逐粒有自己的音高 */
function shards(out: Stereo, seed: number, from: number, seconds: number, n: number, [lo, hi]: [number, number], level: number, decay: number) {
  const rnd = random(seed);
  for (let i = 0; i < n; i++) { const f = mix(lo, hi, rnd() ** 1.6), a = level * mix(0.25, 1, rnd()); ring(out, from + rnd() ** 1.4 * seconds, [[f, a, decay * mix(0.5, 1.3, rnd())], [f * 2.76, a * 0.5, decay * 0.5]], seed + i); }
}
/** 濕的東西：一串氣泡聲 */
function wet(out: Stereo, seed: number, from: number, seconds: number, n: number, level: number) {
  const rnd = random(seed);
  for (let i = 0; i < n; i++) { const f = mix(260, 1500, rnd() ** 2), d = mix(0.012, 0.045, rnd()); let p = 0; layer(out, from + rnd() ** 1.5 * seconds, d * 5, (t) => { p += TAU * f * (1 + 7 * t) / RATE; return Math.sin(p) * level * Math.exp(-t / d) * Math.min(1, t / 0.002); }, rnd() * 1.6 - 0.8); }
}
const thud = (out: Stereo, level: number, a: number, b: number, decay: number) => layer(out, 0, decay * 7, ((f) => (t: number) => f(t) * level)(drop(a, b, 0.03, decay, 2.8)));
const slap = (out: Stereo, seed: number, level: number, cut: number, decay: number, to = 200) => wide(out, seed, 0, decay * 8, (r) => { const f = filter(0.8); return (t) => Math.tanh(f(r() * 2 - 1, to + cut * Math.exp((-t / decay) * 0.7)).low * 3) * level * Math.exp(-t / decay) * Math.min(1, t / 0.0008); });

/** 擊中：每種材料自己的聲 */
export function strike(material: string, p: number): Stereo {
  const hard = !['paper', 'foam', 'flesh', 'wood', 'aluminium'].includes(material), out = blank(hard ? 1.6 + 1.6 * p : 1.1);
  layer(out, 0, 0.02, (t) => (hard ? 4.4 : 1.6) * shock(hard ? 0.0018 : 0.0012)(t));
  if (material === 'paper') { slap(out, 1, 1.1, 2600, 0.028, 260); thud(out, 0.5, 190, 95, 0.04); crackle(out, 2, 0.01, 0.35, 260, 0.35, 0.12); }
  else if (material === 'foam') { slap(out, 1, 0.9, 1100, 0.06, 150); thud(out, 0.7, 130, 60, 0.07); }
  else if (material === 'flesh') { slap(out, 1, 1, 1500, 0.07, 160); thud(out, 1.3, 170, 55, 0.12); wet(out, 3, 0.015, 0.6, 46, 0.4); crackle(out, 4, 0, 0.14, 500, 0.7, 0.05); }
  else if (material === 'wood') { for (const d of [0, 0.007, 0.019, 0.034]) layer(out, d, 0.02, (t) => 1.6 * shock(0.0011)(t), d * 30 - 0.5); ring(out, 0, [[214, 0.7, 0.05], [391, 0.55, 0.04], [655, 0.45, 0.03], [1130, 0.3, 0.02]]); slap(out, 1, 0.9, 3200, 0.035); crackle(out, 5, 0.01, 0.5, 260, 0.9, 0.13); shards(out, 6, 0.12, 0.8, 14, [420, 1500], 0.12, 0.02); }
  else if (material === 'aluminium') { ring(out, 0, plate(620, 0.3, 0.11, 3, 4)); slap(out, 1, 0.8, 5200, 0.022, 900); thud(out, 0.4, 260, 120, 0.035); wet(out, 3, 0.02, 0.45, 26, 0.16); wide(out, 9, 0.01, 0.8, (r) => { const f = filter(); return (t) => f(r() * 2 - 1, 4200).high * 0.3 * Math.exp(-t / 0.18); }); }
  else {
    const thick = material === 'rha', stone = material === 'concrete', glass = material === 'ceramic';
    slap(out, 1, stone ? 1.6 : 1.1, stone ? 2600 : 6200, 0.045 + 0.05 * p, 220); thud(out, 0.7 + 0.3 * p, thick ? 170 : 220, thick ? 46 : 66, 0.08 + 0.12 * p);
    crackle(out, 4, 0, 0.9, 700, 1.1, 0.13 + 0.15 * p);
    if (stone) { shards(out, 6, 0.03, 0.9, 60, [300, 1500], 0.5, 0.016); wide(out, 7, 0, 1.2, (r) => { const f = filter(1); return (t) => f(r() * 2 - 1, 700).band * (r() < 0.2 ? 6 : 1.2) * Math.exp(-t / 0.2); }); }
    else ring(out, 0, plate(glass ? 640 : thick ? 104 : 212, glass ? 0.3 : 0.62, glass ? 0.12 : thick ? 1.2 : 0.8, 7, 5));
    if (glass) shards(out, 6, 0.02, 1.2, 70, [2300, 8200], 0.5, 0.05);
    // 熔融金屬向外噴
    if (!stone) wide(out, 9, 0.004, 1.3, (r) => { const f = filter(1.2); return (t) => f(r() * 2 - 1, 5200 - 2600 * Math.min(1, t)).band * (0.35 + 0.4 * p) * Math.exp(-t / 0.3); });
    canyon(out, 0.26 + 0.16 * p, ECHO);
  }
  return finish(out, hard ? 0.34 : 0.27);
}
/** 貫穿：整件目標爆開 */
export function blow(material: string, p: number): Stereo {
  if (material === 'aluminium' || material === 'paper' || material === 'flesh' || material === 'wood') {
    const out = blank(1.5), at = strike(material, p);
    for (const c of [0, 1]) for (let i = 0; i < at[c].length; i++) out[c][i] += at[c][i] * 0.8;
    thud(out, 0.9, 150, 50, 0.1);
    if (material === 'flesh') { wet(out, 13, 0, 1.1, 80, 0.4); for (let i = 0; i < 7; i++) layer(out, 0.3 + 0.13 * i, 0.12, ((f) => (t: number) => f(t) * 0.35)(drop(160, 70, 0.02, 0.025, 2)), (i % 3) - 1); }
    if (material === 'wood') shards(out, 16, 0.2, 1, 24, [380, 1700], 0.16, 0.022);
    if (material === 'aluminium') shards(out, 16, 0.3, 0.8, 7, [1500, 4200], 0.2, 0.05);
    canyon(out, 0.35, [[0.22, 0.4, 1800], [0.5, 0.25, 1000]]);
    return finish(out, 0.32);
  }
  const out = blank(2.2 + 2 * p), g = blast(0.35 + 0.6 * p);
  for (const c of [0, 1]) for (let i = 0; i < Math.min(out[c].length, g[c].length); i++) out[c][i] += g[c][i] * 0.9;
  const stone = material === 'concrete' || material === 'ceramic';
  if (!stone) ring(out, 0.01, plate(material === 'rha' ? 82 : 150, 0.14, 1.3, 17, 5));
  // 碎片打落地面
  shards(out, 16, 0.35, 1.6, stone ? 44 : 26, stone ? [400, 2600] : [700, 3800], 0.12, stone ? 0.02 : 0.09);
  return finish(out, 0.44);
}
/** 障壁：像敲一口看不見的大鐘，拍頻慢慢蕩開 */
export function gong(p: number): Stereo {
  const out = blank(4), modes: [number, number, number][] = [];
  for (const [f, a, d] of [[73, 0.6, 1.6], [146.5, 0.5, 1.5], [233, 0.42, 1.3], [391, 0.34, 1.1], [587, 0.26, 0.9], [902, 0.2, 0.7], [1410, 0.14, 0.5], [2230, 0.1, 0.35]] as const) modes.push([f, a, d], [f * 1.006, a * 0.8, d]);
  ring(out, 0, modes); slap(out, 1, 1.2, 6000, 0.1, 200); thud(out, 1.2, 170, 40, 0.3); crackle(out, 4, 0, 1.4, 260, 0.7, 0.5 * (0.5 + p));
  canyon(out, 0.4, ECHO);
  return finish(out, 0.34);
}
/** 遠處山壁中彈：高音都給空氣食了 */
export function distant(p: number): Stereo {
  const out = blank(3.6);
  wide(out, 1, 0.1, 3.4, (r) => { const f = filter(0.9), m = filter(); return (t) => Math.tanh(f(r() * 2 - 1, 110 + 420 * Math.exp(-t / 0.3)).low * 5) * (0.7 + 4 * Math.abs(m(r() * 2 - 1, 6).low)) * (1 - Math.exp(-t / 0.02)) * Math.exp(-t / (0.5 + 0.4 * p)); });
  layer(out, 0.1, 2, drop(88, 36, 0.12, 0.45, 2.4));
  shards(out, 6, 0.7, 2, 34, [180, 700], 0.05, 0.02);
  canyon(out, 0.4, [[0.4, 0.5, 600], [0.9, 0.35, 420], [1.5, 0.2, 300]]);
  return finish(out, 0.26);
}
