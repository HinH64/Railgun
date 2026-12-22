// 目標模型。所有目標都切開一半（只有 z<0 一側），彈丸沿 z=0 切面前進，讓玩家看到穿甲過程。
import * as T from 'three';
import { MATERIALS, type Target } from '../sim/targets';
import { AXIS } from './gun';
import { M, box, cyl, group, torus } from './kit';

export interface TargetModel {
  group: T.Group;
  /** 每層在畫面上的 x 起訖（相對目標原點） */
  spans: [number, number][];
  pieces: T.Object3D[];
  shield: Shield | null;
  /** 畫出打到 mm 深的坑道 */
  carve(mm: number): void;
}

const VISUAL: Record<string, { widths: number[]; gap: number; h: number }> = {
  wood: { widths: [0.3, 0.3, 0.3], gap: 0.45, h: 2.3 },
  steel: { widths: [0.42, 0.62], gap: 0.3, h: 2.4 },
  ceramic: { widths: [0.8, 0.7], gap: 0.05, h: 2.4 },
  spaced: { widths: Array(6).fill(0.24), gap: 0.4, h: 2.5 },
  armour: { widths: [0.95, 1.4, 1.75], gap: 0.1, h: 2.8 },
};

const hot = new T.MeshBasicMaterial({ color: '#ff7a2a' });
const hole = new T.MeshBasicMaterial({ color: '#1b1512' });

export function buildTarget(t: Target): TargetModel {
  if (t.id === 'visitor') return visitor(t);
  const g = new T.Group(), pieces: T.Object3D[] = [], spans: [number, number][] = [];
  if (t.id === 'can') {
    const half = (r: number, h: number, mat: T.Material, y: number) => {
      const m = new T.Mesh(new T.CylinderGeometry(r, r, h, 20, 1, true, Math.PI / 2, Math.PI), mat);
      m.position.y = y;
      m.castShadow = true;
      return m;
    };
    const red = M.red.clone(), cream = M.cream.clone(), steel = M.steel.clone();
    red.side = cream.side = steel.side = T.DoubleSide;
    const cap = (y: number) => { const m = new T.Mesh(new T.CircleGeometry(0.5, 20, 0, Math.PI), steel); m.rotation.x = -Math.PI / 2; m.position.y = y; return m; };
    const can = group(half(0.52, 1.35, red, 0), half(0.53, 0.34, cream, 0.05), half(0.5, 0.08, steel, 0.71), half(0.5, 0.08, steel, -0.71), cap(0.73), cap(-0.73));
    can.position.set(0.52, AXIS + 0.05, 0);
    pieces.push(can);
    spans.push([0, 0.04], [1, 1.04]);
    g.add(can, cyl(0.75, 0.42, M.wood, [0.52, 0.2, 0], 'y', 0.7), torus(0.72, 0.03, M.woodDark, [0.52, 0.41, 0], 'y'));
  } else {
    const v = VISUAL[t.id];
    let x = 0;
    t.layers.forEach((l, i) => {
      const w = v.widths[i], mat = new T.MeshStandardMaterial({ color: MATERIALS[l.material].color, roughness: 0.7, metalness: l.material === 'wood' ? 0 : 0.25, flatShading: true });
      const face = new T.MeshStandardMaterial({ color: new T.Color(MATERIALS[l.material].color).lerp(new T.Color('#ffffff'), 0.28), roughness: 0.6 });
      const slab = box([w, v.h, 1.5], mat, [x + w / 2, v.h / 2 + 0.12, -0.76]);
      const cut = box([w, v.h, 0.02], face, [x + w / 2, v.h / 2 + 0.12, -0.005]);
      const piece = group(slab, cut);
      if (l.material === 'wood') for (let k = 0; k < 5; k++) piece.add(box([w, 0.03, 0.01], M.woodDark, [x + w / 2, 0.45 + k * 0.45, 0.004]));
      // 陶瓷是一格格的磚
      if (l.material === 'ceramic') for (let k = 1; k < 5; k++) piece.add(box([w, 0.035, 0.012], M.dark, [x + w / 2, 0.12 + (k * v.h) / 5, 0.005]));
      pieces.push(piece);
      g.add(piece);
      spans.push([x, x + w]);
      x += w + v.gap;
    });
    g.add(box([x + 0.5, 0.12, 2], M.dark, [x / 2 - v.gap / 2, 0.06, -0.6]));
    for (const sx of [0.1, x - v.gap - 0.1]) g.add(box([0.12, v.h * 0.8, 0.12], M.red, [sx, v.h * 0.4, -1.62]));
  }
  // 坑道：熱邊 + 黑洞，兩塊貼在切面上的長條
  const strips = spans.map(([a]) => {
    const mk = (h: number, mat: T.Material, z: number) => { const m = new T.Mesh(new T.PlaneGeometry(1, h).translate(0.5, 0, 0), mat); m.position.set(a, AXIS, z); m.visible = false; g.add(m); return m; };
    return [mk(0.34, hot, 0.012), mk(0.24, hole, 0.016)];
  });
  return {
    group: g, spans, pieces, shield: null,
    carve(mm) {
      if (t.id === 'can') return;
      let left = mm;
      t.layers.forEach((l, i) => {
        const f = Math.max(0, Math.min(1, left / l.mm));
        left -= l.mm;
        for (const s of strips[i]) { s.visible = f > 0; s.scale.x = Math.max(0.001, f * (spans[i][1] - spans[i][0])); }
      });
    },
  };
}

export class Shield {
  readonly mesh: T.InstancedMesh;
  private cells: { y: number; z: number }[] = [];
  private age = 99;
  constructor() {
    const r = 0.62, rows = 13, cols = 13;
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
      const y = i * r * 1.5 - 2.2, z = (j - (cols - 1) / 2 + (i % 2) * 0.5) * r * Math.sqrt(3);
      if (Math.hypot(y - 3.2, z) < 6.4) this.cells.push({ y, z });
    }
    const geo = new T.CircleGeometry(r * 0.94, 6).rotateZ(Math.PI / 6).rotateY(-Math.PI / 2);
    this.mesh = new T.InstancedMesh(geo, new T.MeshBasicMaterial({ transparent: true, opacity: 0.42, side: T.DoubleSide, depthWrite: false }), this.cells.length);
    const m = new T.Matrix4();
    this.cells.forEach((c, i) => { this.mesh.setMatrixAt(i, m.makeTranslation(0, c.y, c.z)); this.mesh.setColorAt(i, new T.Color('#fff')); });
    this.update(0, 0);
  }
  ping() { this.age = 0; }
  update(dt: number, time: number) {
    this.age += dt;
    const c = new T.Color(), cold = new T.Color('#d98a7a'), bright = new T.Color('#fff3d8');
    this.cells.forEach((cell, i) => {
      const d = Math.hypot(cell.y - AXIS, cell.z);
      const wave = Math.exp(-((d - this.age * 5) ** 2) * 1.6) * Math.max(0, 1 - this.age / 1.8);
      c.copy(cold).lerp(bright, Math.min(1, wave * 1.4 + 0.12 + 0.08 * Math.sin(time * 1.4 + d * 1.2)));
      this.mesh.setColorAt(i, c);
    });
    this.mesh.instanceColor!.needsUpdate = true;
    (this.mesh.material as T.MeshBasicMaterial).opacity = 0.3 + 0.55 * Math.max(0, 1 - this.age / 1.4);
  }
}

/** 來訪者：懸浮的黑曜石脊柱，籠住一顆紅色核心 */
function visitor(_t: Target): TargetModel {
  const g = new T.Group(), body = new T.Group();
  const stone = new T.MeshStandardMaterial({ color: '#2b2433', roughness: 0.35, metalness: 0.3, flatShading: true });
  const bone = M.cream, core = new T.MeshStandardMaterial({ color: '#ff3a1f', emissive: '#ff2a10', emissiveIntensity: 1.4, roughness: 0.3, flatShading: true });
  const prism = (r1: number, r2: number, h: number, y: number, rot: number, mat: T.Material = stone) => {
    const m = cyl(r1, h, mat, [0, y, 0], 'y', r2, 5); m.rotation.y = rot; return m;
  };
  body.add(prism(0.15, 1.3, 3.4, 2.4, 0.2), prism(1.5, 0.9, 1.1, 5, 0.9), prism(0.7, 1.7, 1.6, 8.2, 0.4), prism(1.7, 0.1, 3.6, 10.9, 0.4));
  const heart = new T.Mesh(new T.IcosahedronGeometry(0.72, 0), core);
  heart.position.y = 6.45;
  body.add(heart);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2, rib = box([0.14, 2.3, 0.2], bone, [Math.cos(a) * 1.05, 6.45, Math.sin(a) * 1.05]);
    rib.rotation.y = -a;
    body.add(rib);
    const shard = cyl(0.05, 2.4, stone, [Math.cos(a) * 3.2, 7 + (i % 2) * 1.6, Math.sin(a) * 3.2], 'y', 0.42, 4);
    shard.rotation.z = Math.cos(a) * 0.3;
    body.add(shard);
  }
  body.position.set(6, 0.4, -1);
  body.userData.hover = true;
  const shield = new Shield();
  g.add(body, shield.mesh);
  return { group: g, spans: [[0, 3]], pieces: [], shield, carve() {} };
}
