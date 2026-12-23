// 塗裝：兩隻主材質、可重複的花紋貼圖、編號和擊破標記。轉色只改貼圖，不用重砌模型。
import * as T from 'three';
import { hexOf, type Livery, type Pattern } from '../sim/livery';

const mat = (o: T.MeshStandardMaterialParameters) => new T.MeshStandardMaterial({ flatShading: true, ...o });
const canvas = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

const skinCanvas = canvas(512, 512), decalCanvas = canvas(1024, 512);
const texture = (c: HTMLCanvasElement) => { const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; return t; };
const skinTex = texture(skinCanvas), decalTex = texture(decalCanvas);
skinTex.wrapS = skinTex.wrapT = T.RepeatWrapping;
/** 一格花紋等於多少單位長 */
export const TILE = 1.6;

/** 外殼專用材質：要一齊變半透明，所以不跟其他部件共用 */
export const S = {
  main: mat({ map: skinTex, roughness: 0.55, metalness: 0.15 }),
  second: mat({ color: '#e2452b', roughness: 0.55, metalness: 0.1 }),
  trim: mat({ color: '#2d3a38', roughness: 0.6, metalness: 0.35 }),
  iron: mat({ color: '#8d9c9d', roughness: 0.4, metalness: 0.5 }),
  decal: mat({ map: decalTex, roughness: 0.8, alphaTest: 0.35, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
};
/** 揀軌道時外殼變半透明，看得到裡面 */
export function xray(on: boolean) {
  for (const m of Object.values(S)) {
    if (m.transparent === on) continue;
    m.transparent = on; m.opacity = on ? 0.16 : 1; m.depthWrite = !on; m.alphaTest = m === S.decal ? (on ? 0.05 : 0.35) : 0; m.needsUpdate = true;
  }
}

interface Stock { main: string; second: string; pattern: Pattern; rough: number; metal: number }
/** 原廠色 */
export const STOCK: Record<string, Stock> = {
  trestle: { main: '#c48d50', second: '#d8412a', pattern: 'plain', rough: 0.9, metal: 0 },
  bench2: { main: '#5d8d8b', second: '#e8b03a', pattern: 'two', rough: 0.5, metal: 0.25 },
  sandbag: { main: '#737b4a', second: '#e6d3a6', pattern: 'plain', rough: 0.8, metal: 0.05 },
  welded: { main: '#d8412a', second: '#f1e6cf', pattern: 'plain', rough: 0.55, metal: 0.1 },
  truck: { main: '#e8b03a', second: '#2b3535', pattern: 'two', rough: 0.5, metal: 0.15 },
  pile: { main: '#6c8792', second: '#e8b03a', pattern: 'race', rough: 0.45, metal: 0.35 },
  plinth: { main: '#8a8a58', second: '#4c5535', pattern: 'camo', rough: 0.85, metal: 0.05 },
  dock: { main: '#93a6af', second: '#a83a28', pattern: 'two', rough: 0.55, metal: 0.25 },
  hydraulic: { main: '#262d33', second: '#ff7d1f', pattern: 'race', rough: 0.3, metal: 0.4 },
};

/** 在格仔邊緣重複畫，貼圖才接得上 */
const wrapped = (g: CanvasRenderingContext2D, draw: () => void) => {
  for (const x of [-512, 0, 512]) for (const y of [-512, 0, 512]) { g.save(); g.translate(x, y); draw(); g.restore(); }
};
let last = '';
export function applyLivery(l: Livery, frame: string | null) {
  const f = STOCK[frame ?? ''] ?? STOCK.trestle, a = hexOf(l.main) ?? f.main, b = hexOf(l.second) ?? f.second, pattern = l.pattern ?? f.pattern;
  const key = [a, b, pattern, f.rough].join();
  if (key === last) return;
  last = key;
  S.second.color.set(b);
  Object.assign(S.main, { roughness: f.rough, metalness: f.metal });
  const g = skinCanvas.getContext('2d')!;
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  g.fillStyle = a;
  g.fillRect(0, 0, 512, 512);
  g.fillStyle = b;
  // v 向上，畫布向下；v = 0.5 是炮管中線
  if (pattern === 'two') { g.fillRect(0, 326, 512, 186); g.fillStyle = '#f1e6cf'; g.fillRect(0, 316, 512, 9); }
  if (pattern === 'race') { g.fillRect(0, 214, 512, 58); g.fillRect(0, 284, 512, 12); }
  if (pattern === 'hazard') for (let i = -4; i < 5; i++) { g.beginPath(); g.moveTo(i * 128, 512); g.lineTo(i * 128 + 64, 512); g.lineTo(i * 128 + 576, 0); g.lineTo(i * 128 + 512, 0); g.fill(); }
  if (pattern === 'camo') for (let i = 0; i < 16; i++) {
    const x = rnd() * 512, y = rnd() * 512, pts = Array.from({ length: 7 }, (_, k) => { const t = (k / 7) * 6.283, r = 34 + rnd() * 62; return [x + Math.cos(t) * r * 1.5, y + Math.sin(t) * r * 0.75]; });
    g.fillStyle = i % 3 ? b : new T.Color(a).lerp(new T.Color('#14181a'), 0.62).getStyle();
    wrapped(g, () => { g.beginPath(); pts.forEach(([px, py], k) => (k ? g.lineTo(px, py) : g.moveTo(px, py))); g.fill(); });
  }
  // 舊化：刮痕和掉漆，免得像膠玩具
  for (let i = 0; i < 260; i++) {
    const x = rnd() * 512, y = rnd() * 512, w = 1 + rnd() * 22, h = 1 + rnd() * 2.5;
    g.fillStyle = rnd() < 0.5 ? 'rgba(255,240,215,.13)' : 'rgba(20,18,15,.16)';
    wrapped(g, () => g.fillRect(x, y, w, h));
  }
  skinTex.needsUpdate = true;
}

// ---------- 編號與擊破標記 ----------
const CELL = 128, COLS = 8;
const ICONS = ['paper', 'can', 'wood', 'melon', 'fridge', 'steel', 'safe', 'ceramic', 'rha', 'armour', 'visitor'];
const cellOf = (key: string | number) => (typeof key === 'number' ? key : 10 + ICONS.indexOf(key));
type G = CanvasRenderingContext2D;
/** 每個圖案畫在 100×100 內；白色為底，深色為線 */
const shape = (g: G, pts: number[][]) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); g.stroke(); };
const rect = (g: G, x: number, y: number, w: number, h: number) => shape(g, [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]);
const line = (g: G, ...pts: number[][]) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); };
const oval = (g: G, x: number, y: number, rx: number, ry = rx) => { g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, 7); g.fill(); g.stroke(); };
const DRAW: Record<string, (g: G) => void> = {
  paper: (g) => { rect(g, 14, 30, 72, 56); line(g, [14, 30], [32, 12], [50, 30], [68, 12], [86, 30]); line(g, [50, 30], [50, 86]); },
  can: (g) => { shape(g, [[30, 16], [70, 16], [77, 27], [77, 78], [69, 90], [31, 90], [23, 78], [23, 27]]); line(g, [23, 42], [77, 34]); line(g, [23, 66], [77, 58]); },
  wood: (g) => { rect(g, 8, 32, 84, 38); line(g, [8, 45], [92, 45]); line(g, [8, 58], [92, 58]); },
  melon: (g) => { oval(g, 50, 50, 41, 34); for (const k of [-22, 0, 22]) line(g, [50 + k, 18 + Math.abs(k) * 0.2], [50 + k * 1.5, 50], [50 + k, 82 - Math.abs(k) * 0.2]); },
  fridge: (g) => { rect(g, 26, 8, 48, 84); line(g, [26, 36], [74, 36]); line(g, [35, 20], [35, 29]); line(g, [35, 45], [35, 62]); },
  steel: (g) => { rect(g, 14, 14, 72, 72); for (const x of [28, 72]) for (const y of [28, 72]) { g.beginPath(); g.arc(x, y, 2, 0, 7); g.stroke(); } },
  safe: (g) => { rect(g, 12, 14, 76, 72); oval(g, 50, 50, 20); line(g, [50, 50], [50, 32]); line(g, [50, 50], [64, 60]); },
  ceramic: (g) => { shape(g, [[50, 6], [88, 28], [88, 72], [50, 94], [12, 72], [12, 28]]); line(g, [12, 28], [50, 50], [88, 28]); line(g, [50, 50], [50, 94]); },
  rha: (g) => { for (const x of [16, 42, 68]) shape(g, [[x, 12], [x + 17, 20], [x + 17, 88], [x, 80]]); },
  armour: (g) => { shape(g, [[6, 58], [94, 58], [78, 86], [18, 86]]); rect(g, 34, 36, 30, 22); line(g, [64, 44], [92, 34]); line(g, [46, 36], [46, 12]); },
  visitor: (g) => { shape(g, [[50, 6], [92, 50], [50, 94], [8, 50]]); oval(g, 50, 50, 17); g.beginPath(); g.arc(50, 50, 4, 0, 7); g.stroke(); },
};
{
  const g = decalCanvas.getContext('2d')!;
  g.fillStyle = '#fbf1dc'; g.strokeStyle = '#1b2726'; g.lineJoin = g.lineCap = 'round';
  g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.font = "700 136px 'Barlow Semi Condensed', 'Arial Narrow', Impact, sans-serif";
  const digits = () => { for (let i = 0; i < 10; i++) { const x = (i % COLS) * CELL + 64, y = Math.floor(i / COLS) * CELL + 112; g.clearRect(x - 64, y - 112, CELL, CELL); g.lineWidth = 12; g.strokeText(String(i), x, y); g.fillText(String(i), x, y); } decalTex.needsUpdate = true; };
  digits();
  ICONS.forEach((id, i) => { const c = i + 10; g.save(); g.translate((c % COLS) * CELL + 14, Math.floor(c / COLS) * CELL + 14); g.lineWidth = 8; DRAW[id](g); g.restore(); });
  // 字型遲到就重畫數字
  void document.fonts?.load("700 136px 'Barlow Semi Condensed'").then((f) => { if (f.length) { g.font = "700 136px 'Barlow Semi Condensed'"; digits(); } }, () => {});
}

/** 一塊可以貼字的平面：host 座標內的左上角、闊高，面向 +Z */
export interface Board { host: T.Object3D; x: number; y: number; z: number; w: number; h: number }
/** 第一塊板先寫編號，其餘位置由左至右貼標記；放不下就只留最新的 */
export function fillBoards(boards: Board[], number: number, marks: string[]) {
  const quads = boards.map((b) => ({ b, list: [] as { key: string | number; x: number; y: number; w: number; h: number }[] }));
  const cells: { q: (typeof quads)[number]; x: number; y: number; s: number }[] = [];
  boards.forEach((b, i) => {
    let left = b.x;
    if (!i) {
      const h = Math.min(b.h * 0.9, b.w * 0.42), w = h * 0.62, y = b.y - b.h / 2;
      String(number).padStart(2, '0').split('').forEach((d, k) => quads[0].list.push({ key: Number(d), x: b.x + h * 0.42 + k * w, y, w: h, h }));
      left += w * 2 + h * 0.34;
    }
    const s = b.h < 0.36 ? b.h : Math.min(0.32, b.h * 0.46), rows = Math.max(1, Math.floor(b.h / s + 0.01)), cols = Math.floor((b.x + b.w - left) / s + 0.01), y0 = b.y - (b.h - rows * s) / 2;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) cells.push({ q: quads[i], x: left + s * (c + 0.5), y: y0 - s * (r + 0.5), s });
  });
  marks.slice(-Math.max(1, cells.length)).forEach((key, i) => { const c = cells[i]; if (c) c.q.list.push({ key, x: c.x, y: c.y, w: c.s * 0.9, h: c.s * 0.9 }); });
  // 幾塊板可能共用同一個 host，要先全部清走
  for (const { host } of boards) for (const o of [...host.children]) if (o.userData.decal) { (o as T.Mesh).geometry.dispose(); o.removeFromParent(); }
  for (const { b, list } of quads) {
    if (!list.length) continue;
    const pos: number[] = [], uv: number[] = [], normal: number[] = [];
    for (const q of list) {
      const c = cellOf(q.key), u = (c % COLS) / COLS, v = 1 - Math.floor(c / COLS) / 4, e = 0.002;
      const [x0, x1, y0, y1] = [q.x - q.w / 2, q.x + q.w / 2, q.y - q.h / 2, q.y + q.h / 2], [u0, u1, v0, v1] = [u + e, u + 1 / COLS - e, v - 0.25 + e, v - e];
      pos.push(x0, y0, b.z, x1, y0, b.z, x1, y1, b.z, x0, y0, b.z, x1, y1, b.z, x0, y1, b.z);
      uv.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1);
      for (let k = 0; k < 6; k++) normal.push(0, 0, 1);
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new T.Float32BufferAttribute(normal, 3));
    geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    const m = new T.Mesh(geo, S.decal);
    m.userData.decal = true;
    m.receiveShadow = true;
    b.host.add(m);
  }
}
