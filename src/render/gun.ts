// 每個部件 × 每一級的 3D 外觀。炮口朝 +X，炮尾在 x=0，炮管中心高度 AXIS。
import * as T from 'three';
import { PART, type Build, type Slot } from '../sim/parts';
import { M, box, cable, cyl, group, torus } from './kit';

export const AXIS = 1.15;
export const RAIL_LENGTH = [1.8, 1.9, 3.3, 5];
const range = (n: number) => Array.from({ length: n }, (_, i) => i);

const ANCHOR: Record<Slot, [number, number, number]> = {
  power: [-4.3, 0, 0], cap: [-2.6, 0, 0], shaper: [-1.05, 0, 0], rail: [0, 0, 0],
  armature: [0.35, 0, 1.75], projectile: [1.55, 0, 1.75], frame: [0, 0, 0], cooling: [0.9, 0, -1.55],
};

const models: Record<Slot, ((len: number) => T.Group)[]> = {
  power: [
    () => group(
      box([0.16, 1.9, 1.5], M.cream, [-0.4, 0.95, 0]), box([0.18, 0.12, 1.5], M.woodDark, [-0.39, 0.06, 0]),
      box([0.06, 0.42, 0.42], M.steel, [-0.29, 1.1, 0]), box([0.22, 0.26, 0.26], M.rubber, [-0.17, 1.1, 0]),
      box([0.5, 0.34, 0.62], M.teal, [0.25, 0.17, 0]), box([0.03, 0.12, 0.3], M.lamp, [0.51, 0.2, 0]),
      cable([[-0.08, 1.1, 0], [0.12, 0.95, 0.05], [0.16, 0.6, 0], [0.25, 0.34, 0]]),
    ),
    () => group(
      box([1.3, 0.16, 0.95], M.dark, [0, 0.2, 0]), box([0.75, 0.75, 0.8], M.yellow, [-0.22, 0.66, 0]),
      cyl(0.32, 0.5, M.steel, [0.42, 0.62, 0], 'x'), torus(0.32, 0.04, M.dark, [0.66, 0.62, 0], 'x'),
      cyl(0.07, 0.6, M.dark, [-0.4, 1.3, -0.2]), cyl(0.1, 0.08, M.dark, [-0.4, 1.6, -0.2]),
      ...range(4).map((i) => box([0.5, 0.05, 0.02], M.dark, [-0.22, 0.45 + i * 0.13, 0.41])),
      box([0.16, 0.1, 0.02], M.lamp, [-0.45, 0.94, 0.42]),
      ...[-0.45, 0.45].flatMap((x) => [-0.42, 0.42].map((z) => cyl(0.17, 0.12, M.rubber, [x, 0.17, z], 'z'))),
    ),
    () => group(
      box([1.4, 0.2, 1.7], M.concrete, [0, 0.1, 0]), box([1, 1.15, 1.15], M.teal, [0, 0.78, 0]),
      ...range(6).map((i) => box([0.06, 0.9, 0.18], M.dark, [-0.4 + i * 0.16, 0.75, 0.66])),
      ...range(3).flatMap((i) => [
        cyl(0.07, 0.6, M.cream, [-0.32 + i * 0.32, 1.65, 0]),
        ...range(3).map((j) => cyl(0.13, 0.05, M.brick, [-0.32 + i * 0.32, 1.48 + j * 0.16, 0])),
        cyl(0.05, 0.12, M.copper, [-0.32 + i * 0.32, 2, 0]),
      ]),
      cyl(0.2, 0.9, M.steel, [0, 1.52, -0.42], 'x'), box([0.03, 0.2, 0.3], M.lamp, [0.52, 1.05, 0]),
    ),
  ],
  cap: [
    () => group(
      box([1, 0.1, 0.9], M.wood, [0, 0.42, 0]),
      ...[-0.42, 0.42].flatMap((x) => [-0.36, 0.36].map((z) => box([0.08, 0.38, 0.08], M.woodDark, [x, 0.19, z]))),
      ...range(6).flatMap((i) => {
        const x = -0.3 + (i % 3) * 0.3, z = i < 3 ? -0.2 : 0.2;
        return [cyl(0.12, 0.44, i % 2 ? M.teal : M.black, [x, 0.69, z]), cyl(0.09, 0.03, M.lamp, [x, 0.92, z])];
      }),
      cable([[-0.3, 0.95, 0.2], [0, 1.08, 0.2], [0.3, 0.95, 0.2]], M.red, 0.02),
    ),
    () => group(
      ...[-0.55, 0.55].flatMap((x) => [-0.42, 0.42].map((z) => box([0.08, 1.8, 0.08], M.dark, [x, 0.9, z]))),
      ...[0.12, 0.95, 1.78].map((y) => box([1.2, 0.06, 0.95], M.steel, [0, y, 0])),
      ...range(8).flatMap((i) => {
        const x = i % 2 ? 0.26 : -0.26, z = i % 4 < 2 ? -0.22 : 0.22, y = i < 4 ? 0.45 : 1.28;
        return [cyl(0.19, 0.56, M.cream, [x, y, z]), cyl(0.05, 0.08, M.copper, [x, y + 0.31, z])];
      }),
      box([0.9, 0.06, 0.06], M.lamp, [0, 0.86, 0.46]), box([0.9, 0.06, 0.06], M.lamp, [0, 1.69, 0.46]),
    ),
    () => group(
      box([1.5, 0.14, 2], M.concrete, [0, 0.07, 0]),
      ...range(3).flatMap((i) => {
        const z = -0.62 + i * 0.62;
        return [
          box([1.3, 2, 0.54], M.teal, [0, 1.14, z]), box([1.32, 0.1, 0.56], M.dark, [0, 2.1, z]),
          ...range(4).map((j) => box([0.03, 0.26, 0.4], M.lamp, [0.66, 0.5 + j * 0.42, z])),
        ];
      }),
      ...range(4).map((j) => box([1.05, 0.28, 0.03], M.dark, [0, 0.5 + j * 0.42, 0.9])),
      ...range(4).map((j) => box([0.7, 0.05, 0.03], M.lamp, [0, 0.5 + j * 0.42, 0.92])),
      cyl(0.09, 1.7, M.copper, [0.3, 2.24, 0], 'z'),
    ),
  ],
  shaper: [
    () => group(
      box([0.6, 0.08, 0.6], M.wood, [0, 0.7, 0]), box([0.12, 0.66, 0.12], M.woodDark, [0, 0.33, 0]),
      cyl(0.13, 0.6, M.cream, [0, 0.95, 0], 'x'), ...range(6).map((i) => torus(0.17, 0.035, M.copper, [-0.22 + i * 0.09, 0.95, 0], 'x')),
    ),
    () => group(
      box([0.8, 0.12, 0.9], M.dark, [0, 0.06, 0]), cyl(0.07, 1.4, M.steel, [0, 0.75, 0]),
      ...range(3).map((i) => torus(0.3, 0.12, M.copper, [0, 0.42 + i * 0.4, 0], 'y')),
      cyl(0.12, 0.06, M.lamp, [0, 1.48, 0]),
    ),
    () => group(
      box([1, 0.14, 1.6], M.concrete, [0, 0.07, 0]), box([0.86, 1.1, 1.5], M.dark, [0, 0.68, 0]),
      ...range(3).flatMap((i) => [
        cyl(0.17, 0.5, M.cream, [0, 1.45, -0.5 + i * 0.5]),
        ...range(4).map((j) => torus(0.2, 0.04, M.copper, [0, 1.3 + j * 0.11, -0.5 + i * 0.5], 'y')),
        box([0.4, 0.1, 0.03], M.lamp, [0, 0.95, -0.5 + i * 0.5]).translateZ(i === 2 ? 0.26 : 0),
      ]),
      box([0.6, 0.5, 0.03], M.teal, [0, 0.6, 0.77]), box([0.4, 0.08, 0.03], M.lamp, [0, 0.98, 0.77]),
    ),
  ],
  rail: [
    (len) => group(
      ...[-1, 1].map((s) => box([len, 0.07, 0.2], M.rail, [len / 2, AXIS + s * 0.15, 0])),
      ...range(3).flatMap((i) => {
        const x = 0.25 + (i * (len - 0.5)) / 2;
        return [box([0.14, 0.62, 0.1], M.wood, [x, AXIS, -0.16]), ...[-1, 1].map((s) => box([0.16, 0.1, 0.36], M.wood, [x, AXIS + s * 0.25, 0]))];
      }),
    ),
    (len) => group(
      ...[-1, 1].map((s) => box([len, 0.1, 0.3], M.rail, [len / 2, AXIS + s * 0.17, 0])),
      ...[-1, 1].map((s) => box([len, 0.14, 0.5], M.steel, [len / 2, AXIS + s * 0.3, 0])),
      ...range(7).flatMap((i) => {
        const x = 0.2 + (i * (len - 0.4)) / 6;
        return [box([0.13, 0.9, 0.14], M.dark, [x, AXIS, -0.25]), ...[-1, 1].map((s) => cyl(0.05, 0.08, M.copper, [x, AXIS + s * 0.41, 0.12]))];
      }),
      box([0.12, 0.86, 0.62], M.red, [0, AXIS, 0]),
    ),
    (len) => group(
      ...[-1, 1].map((s) => box([len, 0.13, 0.36], M.rail, [len / 2, AXIS + s * 0.2, 0])),
      ...[-1, 1].map((s) => box([len, 0.24, 0.8], M.dark, [len / 2, AXIS + s * 0.4, 0])),
      box([len, 0.6, 0.14], M.dark, [len / 2, AXIS, -0.33]),
      ...range(9).map((i) => box([0.14, 1.24, 0.94], M.teal, [0.3 + (i * (len - 0.6)) / 8, AXIS, 0]).translateZ(-0.02)),
      ...[-1, 1].map((s) => cyl(0.05, len, M.ice, [len / 2, AXIS + s * 0.58, 0.28], 'x')),
      box([0.3, 1.36, 1.06], M.red, [0, AXIS, 0]), box([0.2, 1.3, 1], M.steel, [len, AXIS, 0]),
    ),
  ],
  armature: [
    () => group(box([0.34, 0.26, 0.26], M.steel, [0, 0.86, 0])),
    () => group(box([0.14, 0.42, 0.3], M.steel, [0.16, 0.92, 0]), ...[-1, 1].map((s) => box([0.44, 0.1, 0.3], M.steel, [-0.1, 0.92 + s * 0.16, 0]))),
    () => group(...range(7).map((i) => box([0.07, 0.46, 0.4], i % 2 ? M.copper : M.steel, [-0.22 + i * 0.07, 0.94, 0])),
      ...[-1, 1].map((s) => box([0.4, 0.1, 0.4], M.copper, [-0.4, 0.94 + s * 0.18, 0]))),
  ],
  projectile: [() => slugMesh(1, [0, 0.98, 0]), () => slugMesh(2, [0, 0.9, 0]), () => slugMesh(3, [0, 0.92, 0])],
  frame: [
    (len) => group(...[0.3, len - 0.3].flatMap((x) => [
      ...[-1, 1].map((s) => { const m = box([0.12, 0.95, 0.12], M.wood, [x, 0.42, s * 0.24]); m.rotation.x = -s * 0.28; return m; }),
      box([0.14, 0.12, 0.62], M.wood, [x, 0.82, 0]),
    ]), box([len, 0.1, 0.12], M.woodDark, [len / 2, 0.36, 0])),
    (len) => group(...[-1, 1].map((s) => box([len + 0.3, 0.14, 0.16], M.red, [len / 2, 0.08, s * 0.42])),
      ...range(4).flatMap((i) => {
        const x = 0.2 + (i * (len - 0.4)) / 3;
        return [box([0.12, 0.62, 0.12], M.red, [x, 0.4, 0.3]), box([0.12, 0.62, 0.12], M.red, [x, 0.4, -0.3]), box([0.16, 0.1, 0.9], M.red, [x, 0.72, 0])];
      }),
      ...range(3).map((i) => { const m = box([0.95, 0.07, 0.07], M.red, [0.2 + ((i + 0.5) * (len - 0.4)) / 3, 0.4, 0.3]); m.rotation.z = i % 2 ? 0.5 : -0.5; return m; })),
    (len) => group(box([len + 0.7, 0.3, 1.7], M.concreteDark, [len / 2, 0.15, 0]),
      ...range(3).map((i) => box([0.7, 0.5, 1], M.concrete, [0.4 + (i * (len - 0.8)) / 2, 0.4, 0])),
      box([0.5, 1.7, 1.5], M.concrete, [-0.38, 0.85, 0]),
      ...range(6).map((i) => cyl(0.07, 0.12, M.steel, [i * (len / 5), 0.34, 0.68]))),
  ],
  cooling: [
    () => { const f = fan(0.42); f.position.set(0, 1.1, 0.25);
      return group(cyl(0.26, 0.06, M.teal, [0, 0.03, 0.2]), cyl(0.04, 1, M.steel, [0, 0.55, 0.2]), f); },
    () => { const f = fan(0.38); f.position.set(0, 0.95, 0.3);
      return group(box([1.1, 1, 0.3], M.teal, [0, 0.95, 0]), box([1.2, 0.3, 0.6], M.dark, [0, 0.25, 0]), f,
        ...[-0.4, 0.4].map((x) => cable([[x, 1.45, 0], [x, 1.7, 0.4], [x * 0.7, 1.6, 1.1], [x * 0.7, AXIS + 0.35, 1.45]], M.ice, 0.05))); },
    () => group(...[-0.45, 0.45].flatMap((x) => [
      cyl(0.36, 1.5, M.cream, [x, 0.95, 0]), cyl(0.36, 0.2, M.cream, [x, 1.8, 0], 'y', 0.12), cyl(0.37, 0.12, M.teal, [x, 1.3, 0]), cyl(0.4, 0.16, M.dark, [x, 0.12, 0]),
      cable([[x, 1.9, 0], [x, 2.3, 0.4], [x * 1.4, 2.2, 1.2], [x * 1.4, AXIS + 0.55, 1.5]], M.ice, 0.06),
    ])),
  ],
};

function fan(r: number) {
  const blades = group(...range(4).map((i) => { const b = box([r * 0.85, r * 0.4, 0.03], M.cream, [0, 0, 0]); b.geometry.translate(r * 0.45, 0, 0); b.rotation.set(0.4, 0, (i * Math.PI) / 2); return b; }));
  blades.userData.spin = true;
  return group(blades, torus(r, 0.03, M.steel, [0, 0, 0]), cyl(0.07, 0.12, M.red, [0, 0, 0.02], 'z'));
}

/** 飛行與展示共用的彈丸模型，尖端朝 +X，已放大以便看清 */
export function slugMesh(tier: number, at: [number, number, number] = [0, 0, 0]) {
  let g: T.Group;
  if (tier === 1) g = group(cyl(0.17, 0.05, M.yellow, [0, 0, 0], 'z', 0.17, 22), torus(0.15, 0.018, M.copper, [0, 0, 0.02]), box([0.04, 0.16, 0.06], M.copper, [0, 0, 0]));
  else if (tier === 2) g = group(cyl(0.09, 0.4, M.steel, [-0.08, 0, 0], 'x'), cyl(0.09, 0.2, M.steel, [0.22, 0, 0], 'x', 0.005));
  else g = group(cyl(0.055, 1.15, M.tungsten, [-0.1, 0, 0], 'x'), cyl(0.055, 0.22, M.red, [0.58, 0, 0], 'x', 0.004),
    ...range(4).map((i) => { const f = box([0.24, 0.2, 0.02], M.red, [-0.58, 0, 0]); f.geometry.translate(0, 0.12, 0); f.rotation.x = (i * Math.PI) / 2; return f; }));
  g.position.set(...at);
  return g;
}

const GHOST: Record<Slot, [number, number, number]> = {
  power: [1, 1, 1], cap: [1, 1.2, 0.9], shaper: [0.6, 0.9, 0.6], rail: [1.8, 0.5, 0.35],
  armature: [0.4, 0.35, 0.35], projectile: [0.4, 0.3, 0.3], frame: [1.8, 0.7, 0.7], cooling: [0.8, 1.2, 0.5],
};

function ghost(slot: Slot) {
  const [w, h, d] = GHOST[slot];
  const y = slot === 'rail' ? AXIS : slot === 'armature' ? 0.9 : h / 2;
  const x = slot === 'rail' || slot === 'frame' ? w / 2 : 0;
  const m = new T.Mesh(new T.BoxGeometry(w, h, d), M.ghost);
  m.position.set(x, y, 0);
  const e = new T.LineSegments(new T.EdgesGeometry(m.geometry), M.ghostEdge);
  e.position.copy(m.position);
  return group(m, e);
}

export const tierOf = (b: Build, s: Slot) => (b[s] ? PART[b[s]!].tier : 0);
export const railLength = (b: Build) => RAIL_LENGTH[tierOf(b, 'rail')];

export function buildSlot(slot: Slot, build: Build): T.Group {
  const tier = tierOf(build, slot), len = railLength(build);
  const g = group(tier ? models[slot][tier - 1](len) : ghost(slot));
  if (slot === 'frame' && !tier && build.rail) {
    // 沒有炮架：用磚頭墊住
    g.clear();
    for (const x of [0.3, len - 0.3]) for (let i = 0; i < 5; i++) g.add(box([0.42, 0.14, 0.26], M.brick, [x + (i % 2 ? 0.03 : -0.02), 0.07 + i * 0.15, 0]));
  }
  if (slot === 'armature' || slot === 'projectile') g.add(cyl(0.3, 0.12, M.dark, [0, 0.06, 0]), cyl(0.05, 0.6, M.steel, [0, 0.36, 0]), box([0.6, 0.06, 0.5], M.wood, [0, 0.69, 0]));
  g.position.set(...ANCHOR[slot]);
  if (slot === 'cooling') g.position.x = len / 2;
  g.userData.slot = slot;
  return g;
}

/** 連接各部件的電纜 */
export function buildCables(build: Build): T.Group {
  const g = new T.Group();
  const p = tierOf(build, 'power'), c = tierOf(build, 'cap'), s = tierOf(build, 'shaper'), r = tierOf(build, 'rail');
  if (p && c) g.add(cable([[-3.8, 0.25, 0.2], [-3.55, 0.05, 0.5], [-3.3, 0.05, 0.4], [-3.0, 0.45, 0.2]]));
  if (c && r) for (const k of [-1, 1]) {
    const mid: [number, number, number][] = s ? [[-1.5, 0.75, k * 0.25], [-1.05, 0.95, k * 0.2], [-0.6, 0.9, k * 0.15]] : [[-1.4, 0.3, k * 0.2], [-0.7, 0.4, k * 0.15]];
    g.add(cable([[-2.15, 0.7, k * 0.2], ...mid, [-0.15, AXIS + k * 0.1, k * 0.1], [0.12, AXIS + k * 0.17, 0]], k > 0 ? M.red : M.rubber, 0.035 + 0.012 * c));
  }
  return g;
}
