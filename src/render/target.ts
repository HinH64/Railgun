// 目標模型。所有目標都切開一半（只有 z<0 一側），彈丸沿 z=0 切面前進，讓玩家看到穿甲過程。
// 裝甲板的坑道、熔化、裂紋和背面鼓起都在 shader 內按深度即時計算；貫穿後換成預先切好的碎塊。
import * as T from 'three';
import { KINDS, MATERIALS, isSoft, type Kind, type Target } from '../sim/targets';
import { GLOW_GLSL, noiseTex, rand, spread } from './fx';
import { AXIS } from './gun';
import { M, box, cyl, group, torus } from './kit';

interface Flying { o: T.Object3D; v: T.Vector3; w: T.Vector3; rest: number; delay: number }
export interface TargetModel {
  group: T.Group;
  /** 每層在畫面上的 x 起訖（相對目標原點） */
  spans: [number, number][];
  shield: Shield | null;
  /** 打到 mm 深；radius 是坑道半徑，heat 0..1 */
  carve(mm: number, radius: number, heat: number): void;
  /** 第 i 層被打穿：背面爆開、裂紋擴散 */
  pierce(i: number, power: number): void;
  /** 整個目標碎開 */
  shatter(power: number): void;
  update(dt: number, time: number): void;
  /** 放在後面、不可以打爛的東西；x 相對目標原點 */
  behind?: { x: number; smash(power: number): void };
}

/** 每件目標在畫面上的厚度、件與件的間隔、高度；paint 是外殼顏色 */
const VISUAL: Record<string, { widths: number[]; gap: number; h: number; paint?: string }> = {
  paper: { widths: [0.07], gap: 1, h: 1.9 },
  can: { widths: [], gap: 0.6, h: 0 },
  melon: { widths: [], gap: 0.45, h: 0 },
  wood: { widths: [0.3], gap: 0.45, h: 2.3 },
  fridge: { widths: [0.1, 0.95, 0.1], gap: 0.75, h: 2.9, paint: '#8fcabb' },
  steel: { widths: [0.5], gap: 0.4, h: 2.4 },
  safe: { widths: [0.22, 0.8, 0.22], gap: 0.6, h: 1.95, paint: '#3d564d' },
  ceramic: { widths: [0.8, 0.7], gap: 0.4, h: 2.4 },
  rha: { widths: [0.24], gap: 0.4, h: 2.5 },
  armour: { widths: [1.35], gap: 0.12, h: 2.8 },
  gate: { widths: [0.03], gap: 1, h: 1.9 },
  butt: { widths: [0.32], gap: 0.3, h: 2.2, paint: '#c8553d' },
  guard: { widths: [0.2], gap: 0.22, h: 2.3, paint: '#4d6a80' },
};
const DEPTH = 1.5;

/** 每層共用的一組 uniform，板身、坑道內壁和碎塊一齊讀 */
const layerUniforms = () => ({
  uDepth: { value: -1 }, uR: { value: 0.12 }, uHeat: { value: 0 }, uCrack: { value: 0 }, uBulge: { value: 0 }, uW: { value: 1 }, uNoise: { value: noiseTex },
});
type LU = ReturnType<typeof layerUniforms>;

function plateMaterial(color: string, metal: number, u: LU, crackScale: number, chunk = false) {
  const m = new T.MeshStandardMaterial({ color, roughness: metal ? 0.42 : 0.8, metalness: metal, flatShading: true });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vL; varying vec3 vFace; uniform float uBulge, uW, uDepth;${chunk ? ' attribute vec3 home;' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vL = ${chunk ? 'home' : 'position'}; vFace = normal;
        ${chunk ? '' : `float rr = dot(vL.yz, vL.yz);
        transformed.x += uBulge * exp(-rr * 5.) * smoothstep(0., uW, vL.x);
        transformed.x -= step(0., uDepth) * .07 * exp(-rr * 26.) * (1. - smoothstep(0., uW * .4, vL.x));`}`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vL; varying vec3 vFace; uniform float uDepth, uR, uHeat, uCrack; uniform sampler2D uNoise; ${GLOW_GLSL}
        vec2 h2(vec2 p){ return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
        float cracks(vec2 p){ vec2 n = floor(p), f = fract(p); float a = 8., b = 8.;
          for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec2 g = vec2(float(i), float(j)); float d = length(g + h2(n + g) - f); if (d < a) { b = a; a = d; } else if (d < b) b = d; }
          return b - a; }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float rad = length(vL.yz), n1 = texture2D(uNoise, vL.xy * .7 + .3).r;
        float edge = uR * (.72 + .65 * texture2D(uNoise, vec2(vL.x * .55, vL.y > 0. ? .2 : .7)).r) * sqrt(clamp((uDepth - vL.x) / max(uR, .01) + .04, 0., 1.));
        ${chunk ? 'edge = uR * .7;' : 'if (vL.x < uDepth && rad < edge) discard;'}
        float open = step(0., uDepth), away = length(vec2(max(0., rad - edge), max(0., vL.x - uDepth)));
        diffuseColor.rgb *= .86 + .3 * n1;
        if (vFace.z > .5) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.), .2);
        vec2 cp = (abs(vFace.z) > .5 ? vL.xy : vL.zy) + (n1 - .5) * .25;
        float reach = 1. - smoothstep(uCrack * .55, uCrack, rad + abs(n1 - .5) * .5), line = (1. - smoothstep(.0, .055, cracks(cp * ${crackScale.toFixed(1)}))) * reach;
        diffuseColor.rgb *= 1. - .9 * line;
        diffuseColor.rgb *= 1. - open * .72 * exp(-away * 5.);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += open * glowOf(uHeat * exp(-away * 7.5) * (.75 + .5 * n1)) + open * line * glowOf(uHeat * .8 * exp(-away * 2.6));`);
  };
  m.customProgramCacheKey = () => `plate${crackScale}${chunk}`;
  return m;
}
const pipeMaterial = (u: LU, melt: number) => new T.ShaderMaterial({
  uniforms: { ...u, uMelt: { value: melt } }, side: T.DoubleSide,
  vertexShader: 'varying vec3 p; varying float s; uniform float uDepth; void main(){ p = position; vec3 q = position; q.yz *= mix(.9, 1.1, sin(p.x * 23. + p.y * 5.) * .5 + .5); s = -normalize(normalMatrix * normal).z; gl_Position = projectionMatrix * modelViewMatrix * vec4(q, 1.); }',
  fragmentShader: `uniform float uHeat, uMelt, uDepth; uniform sampler2D uNoise; varying vec3 p; varying float s; ${GLOW_GLSL}
    void main(){ float n = texture2D(uNoise, vec2(p.x * uDepth * .5, p.y * .22 + .5)).r, tip = smoothstep(.2, 1., p.x);
      gl_FragColor = vec4(vec3(.035, .026, .022) * (.6 + n) + glowOf(uHeat * uMelt * (.35 + .75 * n) * (.75 + .4 * tip)), 1.); }`,
});

/** 沃羅諾伊切割：在 y–z 平面切成多邊形碎塊，近彈孔的較細 */
function shards(w: number, h: number, y0: number, big: boolean, few: boolean) {
  type P = [number, number];
  const seeds: P[] = [];
  for (let i = 0; i < 6; i++) { const a = Math.PI + (i + 0.5) * (Math.PI / 6); seeds.push([Math.sin(a) * rand(0.2, 0.42), Math.cos(a) * rand(0.2, 0.42)]); }
  const rows = big || few ? 4 : 5, cols = big || few ? 2 : 3;
  for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) seeds.push([-DEPTH * ((j + rand(0.2, 0.8)) / cols), y0 + h * ((i + rand(0.2, 0.8)) / rows)]);
  return seeds.map((a, i) => {
    let poly: P[] = [[-DEPTH, y0], [0, y0], [0, y0 + h], [-DEPTH, y0 + h]];
    seeds.forEach((b, j) => {
      if (i === j || !poly.length) return;
      const nx = b[0] - a[0], ny = b[1] - a[1], c = (b[0] ** 2 + b[1] ** 2 - a[0] ** 2 - a[1] ** 2) / 2, side = (p: P) => p[0] * nx + p[1] * ny - c;
      const out: P[] = [];
      poly.forEach((p, k) => {
        const q = poly[(k + 1) % poly.length], s = side(p), t = side(q);
        if (s <= 0) out.push(p);
        if (s * t < 0) { const f = s / (s - t); out.push([p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f]); }
      });
      poly = out;
    });
    if (poly.length < 3) return null;
    const cz = poly.reduce((x, p) => x + p[0], 0) / poly.length, cy = poly.reduce((x, p) => x + p[1], 0) / poly.length;
    const pos: number[] = [], nor: number[] = [];
    const tri = (a: number[], b: number[], c: number[], n: number[]) => { pos.push(...a, ...b, ...c); nor.push(...n, ...n, ...n); };
    const at = (x: number, p: P) => [x, p[1], p[0]];
    poly.forEach((p, k) => {
      const q = poly[(k + 1) % poly.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, n = [0, -(q[0] - p[0]) / l, (q[1] - p[1]) / l];
      tri(at(0, p), at(w, q), at(w, p), n); tri(at(0, p), at(0, q), at(w, q), n);
      tri(at(0, [cz, cy]), at(0, q), at(0, p), [-1, 0, 0]); tri(at(w, [cz, cy]), at(w, p), at(w, q), [1, 0, 0]);
    });
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setAttribute('home', new T.Float32BufferAttribute(pos, 3));
    g.translate(-w / 2, -cy, -cz);
    const size = Math.max(...poly.map((p) => Math.hypot(p[0] - cz, p[1] - cy)));
    return { g, cy, cz, size };
  }).filter((x) => !!x);
}

function fly(list: Flying[], dt: number, floor: (f: Flying) => number) {
  for (const f of list) {
    if ((f.delay -= dt) > 0) continue;
    f.v.y -= 9.8 * dt;
    f.o.position.addScaledVector(f.v, dt);
    f.o.rotation.x += f.w.x * dt; f.o.rotation.y += f.w.y * dt; f.o.rotation.z += f.w.z * dt;
    const y = floor(f);
    if (f.o.position.y < y && f.v.y < 0) {
      f.o.position.y = y;
      f.v.set(f.v.x * 0.5, Math.abs(f.v.y) > 1.2 ? -f.v.y * 0.22 : 0, f.v.z * 0.5);
      f.w.multiplyScalar(0.4);
    }
  }
}

/** 一列目標：每件獨立，被打穿就即時碎開，彈芯繼續打下一件 */
export function buildTarget(t: Target): TargetModel {
  if (t.id === 'visitor') return visitor();
  const kind = KINDS[t.id], per = kind.layers.length, mm = kind.layers.reduce((a, l) => a + l.mm, 0), g = new T.Group(), spans: [number, number][] = [];
  let x = 0;
  const units = Array.from({ length: t.n }, () => {
    const m = kind.id === 'can' ? can() : kind.id === 'melon' ? melon() : plates(kind, t.n > 3);
    m.group.position.x = x;
    g.add(m.group);
    spans.push(...m.spans.map(([a, b]): [number, number] => [a + x, b + x]));
    x += m.spans[per - 1][1] + VISUAL[kind.id].gap;
    return { m, broken: false };
  });
  const pot = kind.behind ? vase(x + 1.1) : null;
  if (pot) g.add(pot.group);
  const smash = (u: (typeof units)[number], p: number) => { if (!u.broken) { u.broken = true; u.m.shatter(p); } };
  return {
    group: g, spans, shield: null,
    carve(depth, radius, heat) { units.forEach((u, i) => { const d = Math.min(mm, depth - i * mm); if (d > 0) u.m.carve(d, radius, heat); }); },
    pierce(i, p) {
      if (i < 0) { units[0].m.pierce(-1, p); return; }
      const u = units[Math.floor(i / per)];
      u.m.pierce(i % per, p);
      if (i % per === per - 1) smash(u, p);
    },
    shatter(p) { smash(units[units.length - 1], p); },
    update(dt, time) { for (const u of units) u.m.update(dt, time); pot?.update(dt); },
    ...(pot && { behind: { x: pot.x, smash: pot.smash } }),
  };
}

/** 人質靶後面的古董花樽 */
function vase(x: number) {
  const china = new T.MeshStandardMaterial({ color: '#f3efe2', roughness: 0.25, side: T.DoubleSide, flatShading: true }), blue = new T.MeshStandardMaterial({ color: '#2f5fa8', roughness: 0.3 });
  const outline = [[0.2, 0], [0.36, 0.18], [0.42, 0.42], [0.32, 0.72], [0.14, 0.9], [0.13, 1.02], [0.22, 1.12]].map(([r, y]) => new T.Vector2(r, y));
  const pot = group(new T.Mesh(new T.LatheGeometry(outline, 20), china), torus(0.415, 0.022, blue, [0, 0.4, 0], 'y'), torus(0.33, 0.018, blue, [0, 0.7, 0], 'y'), torus(0.22, 0.02, blue, [0, 1.12, 0], 'y'));
  const base = AXIS - 0.45, flying: Flying[] = [], g = group(pot, cyl(0.42, base - 0.08, M.wood, [0, base / 2, 0], 'y', 0.34), cyl(0.5, 0.08, M.woodDark, [0, base - 0.04, 0]));
  pot.position.y = base;
  pot.traverse((o) => { o.castShadow = true; });
  g.position.x = x;
  return {
    group: g, x,
    smash(p: number) {
      if (!pot.visible) return;
      pot.visible = false;
      for (let i = 0; i < 26; i++) {
        const o = new T.Mesh(new T.TetrahedronGeometry(rand(0.07, 0.17)).scale(1, rand(0.5, 1), 0.35), i % 5 ? china : blue), a = rand(Math.PI * 2);
        o.position.set(Math.cos(a) * 0.3, base + rand(0.1, 1.1), Math.sin(a) * 0.3);
        o.castShadow = true;
        g.add(o);
        flying.push({ o, delay: 0, rest: 0.05, v: new T.Vector3(1 + rand(0.5, 3.5) * (0.6 + p), rand(0.5, 3), Math.sin(a) * rand(0.5, 2.5)), w: new T.Vector3(spread(9), spread(9), spread(9)) });
      }
    },
    update(dt: number) { fly(flying, dt, (f) => f.rest); },
  };
}

/** 西瓜：打穿後爆成瓜皮瓜肉 */
function melon(): TargetModel {
  const R = 0.78, g = new T.Group(), flying: Flying[] = [], cy = AXIS;
  const rind = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, flatShading: true }), flesh = new T.MeshStandardMaterial({ color: '#d8402f', roughness: 0.6, side: T.DoubleSide, flatShading: true }), pith = new T.MeshStandardMaterial({ color: '#e9efcf', roughness: 0.7, side: T.DoubleSide });
  const skin = (geo: T.BufferGeometry) => {
    const p = geo.attributes.position, c = new Float32Array(p.count * 3), a = new T.Color('#2f6b34'), b = new T.Color('#8fbf4e'), m = new T.Color();
    for (let i = 0; i < p.count; i++) { const an = Math.atan2(p.getZ(i), p.getX(i)); m.lerpColors(a, b, T.MathUtils.smoothstep(Math.sin(an * 9 + Math.sin(p.getY(i) * 9) * 0.5), 0.1, 0.5)); m.toArray(c, i * 3); }
    geo.setAttribute('color', new T.BufferAttribute(c, 3));
    return geo;
  };
  const whole = group(new T.Mesh(skin(new T.SphereGeometry(R, 54, 20)), rind), cyl(0.03, 0.16, M.woodDark, [0, R + 0.04, 0]));
  whole.children[0].castShadow = true;
  whole.position.set(R, cy, 0);
  whole.rotation.z = 0.12;
  g.add(whole, box([1.1, 0.3, 1.1], M.wood, [R, 0.15, 0]), box([1.16, 0.05, 1.16], M.woodDark, [R, 0.32, 0]));
  let squash = 0, want = 0;
  return {
    group: g, spans: [[0.02, 2 * R - 0.02]], shield: null,
    carve(mm) { want = Math.min(0.2, mm / 900); },
    pierce(_, p) { want = Math.max(want, 0.06 + 0.08 * p); },
    shatter(p) {
      whole.visible = false;
      const N = 6, M2 = 3;
      for (let i = 0; i < N; i++) for (let j = 0; j < M2; j++) {
        const a: [number, number, number, number] = [(i / N) * Math.PI * 2, (Math.PI * 2) / N, (j / M2) * Math.PI, Math.PI / M2];
        const o = new T.Group(), mid = new T.Vector3().setFromSphericalCoords(R * 0.8, a[2] + a[3] / 2, -a[0] - a[1] / 2 - Math.PI / 2);
        o.add(new T.Mesh(skin(new T.SphereGeometry(R, 7, 5, ...a)), rind), new T.Mesh(new T.SphereGeometry(R * 0.95, 6, 4, ...a), pith), new T.Mesh(new T.DodecahedronGeometry(R * rand(0.24, 0.42)).rotateX(rand(0, 3)).scale(rand(0.8, 1.4), rand(0.5, 0.8), rand(0.8, 1.2)).rotateZ(rand(0, 3)).translate(mid.x * 0.78, mid.y * 0.78, mid.z * 0.78), flesh));
        for (const c of o.children) { (c as T.Mesh).geometry.translate(-mid.x, -mid.y, -mid.z); c.castShadow = true; }
        o.position.set(R + mid.x, cy + mid.y, mid.z);
        g.add(o);
        const k = 2.2 + 5 * p;
        flying.push({ o, delay: 0, rest: 0.18, v: new T.Vector3((mid.x + 0.45) * k * rand(0.8, 1.6), (mid.y + 0.35) * k * rand(0.8, 1.5), mid.z * k * rand(0.8, 1.5)), w: new T.Vector3(spread(8), spread(8), spread(8)) });
      }
    },
    update(dt) {
      squash += (want - squash) * (1 - Math.exp(-dt * 22));
      whole.scale.set(1 - squash, 1 + squash * 0.7, 1 + squash * 0.7);
      fly(flying, dt, (f) => f.rest - 0.1);
    },
  };
}

function can(): TargetModel {
  const g = new T.Group(), flying: Flying[] = [];
  const tube = (r: number, h: number, mat: T.Material, y: number) => {
    const m = new T.Mesh(new T.CylinderGeometry(r, r, h, 40, 6, true), mat);
    m.position.y = y;
    m.castShadow = true;
    return m;
  };
  const shiny = (c: string) => new T.MeshStandardMaterial({ color: c, roughness: 0.3, metalness: 0.55, side: T.DoubleSide });
  const red = shiny('#e2452b'), cream = shiny('#f4ead4'), steel = shiny('#c9d2d2');
  const cap = (y: number) => { const m = new T.Mesh(new T.CircleGeometry(0.5, 40), steel); m.rotation.x = -Math.PI / 2; m.position.y = y; return m; };
  const body = group(tube(0.52, 1.35, red, 0), tube(0.53, 0.34, cream, 0.05), tube(0.5, 0.08, steel, 0.71), tube(0.5, 0.08, steel, -0.71), cap(0.73), cap(-0.73));
  body.position.set(0.52, AXIS + 0.05, 0);
  // 穿孔：黑洞加一圈翻起的鐵皮，打穿才出現
  const holes = [-1, 1].map((side) => {
    const h = group(cyl(0.13, 0.01, M.black, [side * 0.535, -0.05, 0], 'x'), torus(0.135, 0.025, steel, [side * 0.545, -0.05, 0], 'x'));
    h.visible = false;
    body.add(h);
    return h;
  });
  g.add(body, cyl(0.75, 0.42, M.wood, [0.52, 0.2, 0], 'y', 0.7), torus(0.72, 0.03, M.woodDark, [0.52, 0.41, 0], 'y'));
  let dent = 0, want = 0;
  return {
    group: g, spans: [[0, 0.04], [1, 1.04]], shield: null,
    carve() {},
    pierce(i, p) { if (i >= 0) holes[Math.min(1, i)].visible = true; want = Math.max(want, i ? 0.55 : 0.25 + 0.2 * p); },
    shatter(p) { want = 0.6; holes[1].visible = true; flying.push({ o: body, v: new T.Vector3(3 + 3 * p, 4.6 + 2 * p, -1.2), w: new T.Vector3(-3, 2, -9 - 6 * p), rest: 0, delay: 0 }); },
    update(dt) {
      dent += (want - dent) * (1 - Math.exp(-dt * 30));
      // 汽水罐被打凹：中間收窄，上下微微鼓起
      body.scale.set(1 - dent * 0.75, 1 - dent * 0.25, 1 + dent * 0.35);
      fly(flying, dt, () => 0.38);
    },
  };
}

function plates(t: Kind, few: boolean): TargetModel {
  const g = new T.Group(), spans: [number, number][] = [], flying: Flying[] = [], v = VISUAL[t.id];
  let x = 0;
  const layers = t.layers.map((l, i) => {
    const w = v.widths[i], u = layerUniforms(), y0 = 0.12 - AXIS, color = l.material === 'steel' && v.paint ? v.paint : MATERIALS[l.material].color;
    const wood = isSoft(l.material), scale = l.material === 'ceramic' ? 4.2 : l.material === 'wood' ? 1.6 : l.material === 'concrete' ? 3.4 : 2.6;
    u.uW.value = w;
    const body = new T.Group(), slab = new T.Mesh(new T.BoxGeometry(w, v.h, DEPTH, 4, 30, 16).translate(w / 2, y0 + v.h / 2, -DEPTH / 2), plateMaterial(color, wood ? 0 : 0.35, u, scale));
    slab.castShadow = slab.receiveShadow = true;
    const pipe = new T.Mesh(new T.CylinderGeometry(1, 1, 1, 18, 14, true, Math.PI / 2, Math.PI).rotateZ(-Math.PI / 2).translate(0.5, 0, 0), pipeMaterial(u, wood ? 0.25 : 1));
    pipe.visible = false;
    body.add(slab, pipe);
    if (l.material === 'wood') for (let k = 0; k < 5; k++) body.add(box([w, 0.03, 0.01], M.woodDark, [w / 2, 0.45 + k * 0.45 - AXIS, 0.004]));
    if (l.material === 'ceramic') for (let k = 1; k < 5; k++) body.add(box([w, 0.035, 0.012], M.dark, [w / 2, y0 + (k * v.h) / 5, 0.005]));
    body.position.set(x, AXIS, 0);
    g.add(body);
    spans.push([x, x + w]);
    const at = x;
    x += w + (i === t.layers.length - 1 ? v.gap : t.id === 'ceramic' ? 0.05 : 0.02);
    return { l, u, w, body, pipe, x0: at, y0, color, wood, scale, bulge: 0, crack: 0, lip: 0 };
  });
  const front = layers[0].body;
  if (t.id === 'fridge') front.add(box([0.06, 0.75, 0.07], M.steel, [-0.05, 0.5, -0.22]), box([0.06, 0.4, 0.07], M.steel, [-0.05, -0.55, -0.22]), box([0.012, 0.03, DEPTH], M.black, [-0.004, -0.2, -DEPTH / 2]));
  if (t.id === 'safe') front.add(cyl(0.2, 0.1, M.steel, [-0.06, 0.12, -0.62], 'x', 0.2, 20), torus(0.2, 0.03, M.copper, [-0.1, 0.12, -0.62], 'x'), box([0.06, 0.34, 0.07], M.steel, [-0.07, -0.1, -1.1]), box([0.05, 0.05, DEPTH - 0.16], M.black, [-0.01, 0.7, -DEPTH / 2]));
  if (t.id === 'paper') front.add(box([0.075, 1.9, 0.16], M.cream, [0.035, 0.12 - AXIS + 0.95, -0.75]));
  if (t.id === 'gate') {
    // 測速靶：紙幕前後各一個光電門
    for (const at of [-0.55, 0.55]) g.add(box([0.12, 2.5, 0.12], M.teal, [at, 1.25, -1.3]), box([0.12, 0.12, 1.5], M.teal, [at, 2.5, -0.6]), box([0.13, 0.05, 1.1], M.red, [at, 2.42, -0.65]));
    front.add(box([0.05, 1.9, 0.08], M.cream, [0.015, 0.12 - AXIS + 0.95, -1.44]));
  }
  if (t.id === 'butt') for (const y of [-0.5, 0.5]) front.add(box([0.012, 0.16, DEPTH], M.cream, [-0.006, y, -DEPTH / 2]));
  const wide = x - v.gap;
  g.add(box([wide + 0.5, 0.12, 2], t.id === 'paper' || t.id === 'gate' || t.id === 'wood' ? M.woodDark : M.dark, [wide / 2, 0.06, -0.6]));

  return {
    group: g, spans, shield: null,
    carve(mm, radius, heat) {
      let left = mm;
      for (const k of layers) {
        const f = Math.max(0, Math.min(1, left / k.l.mm));
        left -= k.l.mm;
        if (f <= 0) continue;
        const d = f >= 1 ? k.w + 0.3 : f * k.w;
        k.u.uDepth.value = d; k.u.uR.value = radius;
        k.u.uHeat.value = Math.max(k.u.uHeat.value, k.wood ? heat * 0.25 : heat);
        k.pipe.visible = true;
        k.pipe.scale.set(Math.min(k.w, d), radius * 1.12, radius * 1.12);
        k.crack = Math.max(k.crack, 0.35 + f * (k.l.material === 'ceramic' ? 1.5 : 0.55));
        k.bulge = Math.max(k.bulge, f > 0.45 ? (f - 0.45) * (k.wood ? 0.1 : 0.34) : 0);
      }
    },
    pierce(i, p) { const k = layers[i]; if (!k) return; k.crack = 0.9 + 1.2 * p; k.bulge = 0.12 + 0.2 * p; k.lip = 1; },
    shatter(p) {
      layers.forEach((k, i) => {
        k.body.visible = false;
        const mat = plateMaterial(k.color, k.wood ? 0 : 0.35, k.u, k.scale, true);
        k.crack = 2.4;
        for (const s of shards(k.w, v.h, k.y0, k.w > 0.6, few || t.layers.length > 1)) {
          const m = new T.Mesh(s.g, mat), r = Math.hypot(s.cy, s.cz), near = Math.exp(-r * 1.5), kick = (1.6 + 5.5 * p) * (0.35 + near);
          m.position.set(k.x0 + k.w / 2, AXIS + s.cy, s.cz);
          m.castShadow = true;
          g.add(m);
          flying.push({
            o: m, delay: i * 0.035 + r * 0.03, rest: Math.min(s.size * 0.55, 0.12 + k.w * 0.5),
            v: new T.Vector3(kick * rand(0.6, 1.3) + i * 0.25, (s.cy / (r + 0.1)) * kick * 0.6 + rand(0.4, 2) * (0.5 + p), (s.cz / (r + 0.1)) * kick * 0.5 + spread(0.6)),
            w: new T.Vector3(spread(3), spread(3), -rand(0.5, 3) * (0.5 + near)),
          });
        }
      });
    },
    update(dt) {
      const f = 1 - Math.exp(-dt * 16);
      for (const k of layers) {
        k.u.uCrack.value += (k.crack - k.u.uCrack.value) * f * 0.6;
        k.u.uBulge.value += (k.bulge - k.u.uBulge.value) * f;
        k.u.uHeat.value *= Math.exp(-dt * 0.42);
      }
      fly(flying, dt, (q) => q.rest - 0.02);
    },
  };
}

/** 相位障壁：六角格力場，被擊中時由撞擊點向外盪開 */
export class Shield {
  readonly mesh: T.Mesh;
  private u = { uT: { value: 0 }, uAge: { value: 99 }, uP: { value: 0 } };
  constructor() {
    const g = new T.PlaneGeometry(15, 15, 40, 40).rotateY(-Math.PI / 2).translate(0, 3.4, 0);
    // 微微向後彎，似一面盾
    const p = g.attributes.position as T.BufferAttribute;
    for (let i = 0; i < p.count; i++) p.setX(i, ((p.getY(i) - AXIS) ** 2 + p.getZ(i) ** 2) * 0.022);
    this.mesh = new T.Mesh(g, new T.ShaderMaterial({
      uniforms: this.u, transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor,
      vertexShader: `uniform float uAge, uP; varying vec3 p; void main(){ p = position; float d = length(p.yz - vec2(${AXIS}, 0.)); vec3 q = position;
        q.x += uP * .5 * sin(d * 4. - uAge * 22.) * exp(-abs(d - uAge * 7.) * 1.1) * exp(-uAge * 1.6); gl_Position = projectionMatrix * modelViewMatrix * vec4(q, 1.); }`,
      fragmentShader: `uniform float uT, uAge, uP; varying vec3 p;
        float hexEdge(vec2 q){ const vec2 r = vec2(1., 1.732); vec2 h = r * .5, a = mod(q, r) - h, b = mod(q - h, r) - h, g = dot(a, a) < dot(b, b) ? a : b; g = abs(g); return .5 - max(g.x, dot(g, vec2(.5, .866))); }
        void main(){
          vec2 q = p.zy; float d = length(p.yz - vec2(${AXIS}, 0.)), rim = 1. - smoothstep(5.2, 7.2, length(p.yz - vec2(3.4, 0.)));
          float e = 1. - smoothstep(.0, .07, hexEdge(q * 1.05)), hit = exp(-uAge * 1.5) * uP;
          float wave = exp(-pow(d - uAge * 7., 2.) * 1.3) * hit, core = exp(-d * d * .9) * exp(-uAge * 3.) * uP;
          vec3 cold = vec3(.95, .22, .12), hot = vec3(1.6, 1.05, .5);
          float a = (.1 + .07 * sin(uT * 1.3 + d * 1.4)) * rim;
          vec3 c = cold * (a * .7 + e * rim * .5) + mix(cold * 3., hot * 3.4, wave) * wave * (.35 + 1.6 * e) * rim + hot * 5. * core;
          gl_FragColor = vec4(c, a + .25 * wave);
        }`,
    }));
    this.mesh.renderOrder = 4;
  }
  ping(power: number) { this.u.uAge.value = 0; this.u.uP.value = 0.6 + power; }
  update(dt: number, time: number) { this.u.uAge.value += dt; this.u.uT.value = time; }
}

/** 來訪者：懸浮的黑曜石脊柱，籠住一顆紅色核心 */
function visitor(): TargetModel {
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
  const shield = new Shield();
  g.add(body, shield.mesh);
  let alarm = 0;
  return {
    group: g, spans: [[0, 3]], shield, carve() {}, shatter() {},
    pierce(_, p) { alarm = 1 + p; },
    update(dt, time) {
      shield.update(dt, time);
      alarm *= Math.exp(-dt * 0.9);
      core.emissiveIntensity = 2.6 + Math.sin(time * 2.2) * 0.8 + alarm * 9;
      body.position.y = 0.4 + Math.sin(time * 0.8) * 0.25 + alarm * 0.12 * Math.sin(time * 40);
      body.rotation.y = Math.sin(time * 0.25) * 0.3;
    },
  };
}
