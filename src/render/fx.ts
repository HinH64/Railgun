// 特效底層：粒子（火、煙、沙塵、火花）、實體碎片、閃電、衝擊氣罩。全部用固定容量的緩衝，不會越打越慢。
import * as T from 'three';

type RGB = [number, number, number];
export type V = { x: number; y: number; z: number };
export const rand = (a = 1, b?: number) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
/** 以 0 為中心的隨機值 */
export const spread = (a: number) => (Math.random() + Math.random() - 1) * a;

/** 溫度 0..1 → 發光顏色（可大於 1，由光暈處理） */
export function glowOf(h: number): RGB {
  if (h <= 0) return [0, 0, 0];
  return [6 * h ** 1.4, 3.4 * h ** 2, 1.5 * h ** 5];
}
export const GLOW_GLSL = 'vec3 glowOf(float h){h=max(h,0.);return vec3(6.*pow(h,1.4),3.4*pow(h,2.),1.5*pow(h,5.));}';

/** 可重複拼接的雲霧雜訊 */
export const noiseTex = (() => {
  const N = 128, d = new Uint8Array(N * N * 4), grid: number[][] = [];
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const octs = [4, 8, 16, 32, 64];
  for (const n of octs) grid.push(Array.from({ length: n * n }, rnd));
  const s = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let v = 0, amp = 0.5, sum = 0;
    octs.forEach((n, o) => {
      const fx = (x / N) * n, fy = (y / N) * n, ix = Math.floor(fx), iy = Math.floor(fy), u = s(fx - ix), w = s(fy - iy);
      const at = (i: number, j: number) => grid[o][((j + n) % n) * n + ((i + n) % n)];
      v += amp * ((at(ix, iy) * (1 - u) + at(ix + 1, iy) * u) * (1 - w) + (at(ix, iy + 1) * (1 - u) + at(ix + 1, iy + 1) * u) * w);
      sum += amp; amp *= 0.55;
    });
    d.set([255 * (v / sum), 255 * rnd(), 0, 255], (y * N + x) * 4);
  }
  const t = new T.DataTexture(d, N, N);
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.magFilter = T.LinearFilter; t.minFilter = T.LinearMipmapLinearFilter; t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
})();

// ---------- 粒子 ----------
export const PUFF = 0, STREAK = 1, GLOW = 2;
export interface Spec {
  kind: 0 | 1 | 2;
  at: V; v?: [number, number, number];
  /** 起始與結束大小；STREAK 是粗幼 */
  size: [number, number];
  life: number;
  /** 起始溫度，隨時間冷卻 */
  heat?: number;
  /** 冷卻曲線，越大越快暗 */
  cool?: number;
  /** 固定發光色，取代溫度色 */
  hot?: RGB;
  /** 煙塵顏色與濃度 */
  tint?: RGB; alpha?: number;
  drag?: number; gravity?: number;
}
const CAP = 2200;
export class Particles {
  readonly mesh: T.Mesh;
  private p = Array.from({ length: CAP }, () => ({ s: null as Spec | null, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, seed: 0 }));
  private next = 0;
  private a: T.InstancedBufferAttribute; private b: T.InstancedBufferAttribute; private c: T.InstancedBufferAttribute; private d: T.InstancedBufferAttribute;
  private geo = new T.InstancedBufferGeometry();
  private mat: T.ShaderMaterial;
  constructor() {
    this.geo.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    this.geo.setIndex([0, 1, 2, 0, 2, 3]);
    const attr = (name: string) => { const x = new T.InstancedBufferAttribute(new Float32Array(CAP * 4), 4); x.setUsage(T.DynamicDrawUsage); this.geo.setAttribute(name, x); return x; };
    this.a = attr('iPos'); this.b = attr('iVel'); this.c = attr('iHot'); this.d = attr('iTint');
    this.mat = new T.ShaderMaterial({
      uniforms: { uNoise: { value: noiseTex }, uLight: { value: 1 } },
      transparent: true, depthWrite: false, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor,
      vertexShader: `
        attribute vec4 iPos, iVel, iHot, iTint; varying vec2 vUv; varying vec4 vHot, vTint; varying float vKind, vAge, vY, vSeed;
        void main(){
          vUv = position.xy; vHot = iHot; vTint = iTint; vKind = floor(iVel.w); vAge = fract(iVel.w) / .99; vSeed = fract(iPos.x * .37 + iHot.w);
          vec4 c = modelViewMatrix * vec4(iPos.xyz, 1.);
          if (vKind > .5 && vKind < 1.5) {
            vec3 dir = (modelViewMatrix * vec4(iVel.xyz, 0.)).xyz; vec2 d = dir.xy; float l = length(d);
            d = l > 1e-4 ? d / l : vec2(1., 0.);
            float len = max(iPos.w, min(1.6, l * .028));
            c.xy += d * position.x * len + vec2(-d.y, d.x) * position.y * iPos.w;
          } else {
            float r = iHot.w * 6.283 + (vKind < .5 ? vAge * (iHot.w - .5) * 2.5 : 0.), s = sin(r), k = cos(r);
            c.xy += mat2(k, s, -s, k) * position.xy * iPos.w;
          }
          vY = (modelMatrix * vec4(iPos.xyz, 1.)).y + position.y * iPos.w;
          gl_Position = projectionMatrix * c;
        }`,
      fragmentShader: `
        uniform sampler2D uNoise; uniform float uLight; varying vec2 vUv; varying vec4 vHot, vTint; varying float vKind, vAge, vY, vSeed;
        float dens(vec2 u){ float n = texture2D(uNoise, u * .23 + vec2(vSeed * 7., vSeed * 3.)).r;
          return smoothstep(.08 + vAge * .42, .55 + vAge * .3, (1. - length(u)) * .95 + (n - .5) * 1.25); }
        void main(){
          if (vKind < .5) {
            float d = dens(vUv); if (d < .01) discard;
            float shade = .74 + .85 * clamp(d - dens(vUv + vec2(-.16, .2)), -.55, .6);
            float ground = smoothstep(-.28, .15, vY), a = vTint.a * d * ground;
            gl_FragColor = vec4(vTint.rgb * shade * uLight * a + vHot.rgb * smoothstep(.2 + vAge * .55, 1.1, d) * .8 * ground, a);
          } else if (vKind < 1.5) {
            float f = exp(-vUv.y * vUv.y * 5.) * smoothstep(-1., .7, vUv.x) * smoothstep(1., .75, vUv.x);
            gl_FragColor = vec4(vHot.rgb * f, 0.);
          } else {
            float r = length(vUv), f = max(0., 1. - r); gl_FragColor = vec4(vHot.rgb * f * f * f, 0.);
          }
        }`,
    });
    this.mesh = new T.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }
  set light(x: number) { this.mat.uniforms.uLight.value = x; }
  emit(s: Spec) {
    const p = this.p[this.next];
    this.next = (this.next + 1) % CAP;
    [p.vx, p.vy, p.vz] = s.v ?? [0, 0, 0];
    p.s = s; p.x = s.at.x; p.y = s.at.y; p.z = s.at.z; p.age = 0; p.seed = Math.random();
  }
  burst(n: number, make: (i: number) => Spec) { for (let i = 0; i < Math.round(n); i++) this.emit(make(i)); }
  clear() { for (const p of this.p) p.s = null; }
  update(dt: number) {
    let n = 0;
    for (const p of this.p) {
      const s = p.s;
      if (!s) continue;
      p.age += dt;
      const k = p.age / s.life;
      if (k >= 1) { p.s = null; continue; }
      const f = Math.exp(-dt * (s.drag ?? 0));
      p.vx *= f; p.vz *= f; p.vy = p.vy * f - (s.gravity ?? 0) * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (s.kind === STREAK && p.y < -0.16 && p.vy < 0) { p.y = -0.16; p.vy *= -0.4; p.vx *= 0.6; p.vz *= 0.6; }
      const grow = 1 - (1 - k) ** 2.4, cool = (1 - k) ** (s.cool ?? 1.5);
      const hot = s.hot ? [s.hot[0] * cool, s.hot[1] * cool, s.hot[2] * cool] : glowOf((s.heat ?? 0) * cool);
      this.a.setXYZW(n, p.x, p.y, p.z, s.size[0] + (s.size[1] - s.size[0]) * grow);
      this.b.setXYZW(n, p.vx, p.vy, p.vz, s.kind + k * 0.99);
      this.c.setXYZW(n, hot[0], hot[1], hot[2], p.seed);
      const t = s.tint ?? [0, 0, 0];
      this.d.setXYZW(n, t[0], t[1], t[2], (s.alpha ?? 0) * Math.min(1, k * 8) * (1 - k) ** 0.8);
      n++;
    }
    for (const x of [this.a, this.b, this.c, this.d]) { x.clearUpdateRanges(); x.addUpdateRange(0, n * 4); x.needsUpdate = true; }
    this.geo.instanceCount = n;
  }
}

// ---------- 實體碎屑：會彈跳、會停在地上 ----------
const CHIPS = 260;
export class Chips {
  readonly mesh: T.InstancedMesh;
  private p: { x: number; y: number; z: number; v: T.Vector3; q: T.Quaternion; w: T.Vector3; s: T.Vector3; life: number }[] = [];
  private m = new T.Matrix4(); private dq = new T.Quaternion(); private c = new T.Color();
  private next = 0;
  constructor() {
    this.mesh = new T.InstancedMesh(new T.TetrahedronGeometry(1), new T.MeshStandardMaterial({ roughness: 0.7, metalness: 0.2, flatShading: true }), CHIPS);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    for (let i = 0; i < CHIPS; i++) { this.p.push({ x: 0, y: -9, z: 0, v: new T.Vector3(), q: new T.Quaternion(), w: new T.Vector3(), s: new T.Vector3(), life: 0 }); this.mesh.setColorAt(i, this.c.set('#fff')); }
    this.clear();
  }
  emit(at: V, v: [number, number, number], size: number, color: string, stretch = 1) {
    const i = this.next, p = this.p[i];
    this.next = (i + 1) % CHIPS;
    p.x = at.x; p.y = at.y; p.z = at.z;
    p.v.set(...v); p.w.set(spread(14), spread(14), spread(14)); p.q.random();
    p.s.set(size * rand(0.6, 1.3) * stretch, size * rand(0.4, 1), size * rand(0.4, 1)); p.life = rand(4, 6);
    this.mesh.setColorAt(i, this.c.set(color).multiplyScalar(rand(0.75, 1.1)));
    this.mesh.instanceColor!.needsUpdate = true;
  }
  clear() { this.p.forEach((p, i) => { p.life = 0; this.mesh.setMatrixAt(i, this.m.makeScale(0, 0, 0)); }); this.mesh.instanceMatrix.needsUpdate = true; }
  update(dt: number) {
    if (!dt) return;
    const e = new T.Euler(), pos = new T.Vector3(), sc = new T.Vector3();
    this.p.forEach((p, i) => {
      if (p.life <= 0) return;
      p.life -= dt;
      p.v.y -= 11 * dt;
      p.x += p.v.x * dt; p.y += p.v.y * dt; p.z += p.v.z * dt;
      if (p.y < -0.14 && p.v.y < 0) { p.y = -0.14; p.v.y *= -0.35; p.v.x *= 0.6; p.v.z *= 0.6; p.w.multiplyScalar(0.5); }
      p.q.multiply(this.dq.setFromEuler(e.set(p.w.x * dt, p.w.y * dt, p.w.z * dt)));
      const k = Math.max(0, Math.min(1, p.life * 2));
      this.mesh.setMatrixAt(i, this.m.compose(pos.set(p.x, p.y, p.z), p.q, sc.copy(p.s).multiplyScalar(k)));
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

// ---------- 閃電 ----------
const BOLTS = 14, SEG = 12;
export class Bolts {
  readonly mesh: T.Mesh;
  private pos = new T.BufferAttribute(new Float32Array(BOLTS * SEG * 4 * 3), 3);
  private col = new T.BufferAttribute(new Float32Array(BOLTS * SEG * 4 * 3), 3);
  private uv = new T.BufferAttribute(new Float32Array(BOLTS * SEG * 4), 1);
  private b: { path: T.Vector3[]; life: number; max: number; w: number; c: RGB }[] = [];
  constructor() {
    const g = new T.BufferGeometry(), idx: number[] = [];
    for (let i = 0; i < BOLTS * SEG; i++) { const o = i * 4; idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); this.uv.setX(o, -1); this.uv.setX(o + 1, 1); this.uv.setX(o + 2, -1); this.uv.setX(o + 3, 1); }
    g.setAttribute('position', this.pos.setUsage(T.DynamicDrawUsage)); g.setAttribute('col', this.col.setUsage(T.DynamicDrawUsage)); g.setAttribute('side', this.uv); g.setIndex(idx);
    this.mesh = new T.Mesh(g, new T.ShaderMaterial({
      transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending,
      vertexShader: 'attribute vec3 col; attribute float side; varying vec3 c; varying float s; void main(){ c = col; s = side; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: 'varying vec3 c; varying float s; void main(){ float f = 1. - abs(s); gl_FragColor = vec4(c * (f * f * .7 + smoothstep(.55, .9, f) * 2.), 1.); }',
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
  }
  zap(a: V, b: V, w = 0.03, c: RGB = [1.6, 5, 6], life = 0.09, rough = 0.16) {
    if (this.b.length >= BOLTS) this.b.shift();
    const A = new T.Vector3(a.x, a.y, a.z), B = new T.Vector3(b.x, b.y, b.z), d = A.distanceTo(B) * rough;
    const path = Array.from({ length: SEG + 1 }, (_, i) => { const f = i / SEG, k = Math.sin(f * Math.PI) ** 0.5; return A.clone().lerp(B, f).add(new T.Vector3(spread(d), spread(d), spread(d)).multiplyScalar(k)); });
    this.b.push({ path, life, max: life, w, c });
  }
  update(dt: number, cam: T.Camera) {
    this.b = this.b.filter((b) => (b.life -= dt) > 0);
    this.mesh.visible = this.b.length > 0;
    if (!this.b.length) return;
    const t = new T.Vector3(), n = new T.Vector3(), eye = new T.Vector3();
    let o = 0;
    for (const b of this.b) {
      const f = b.life / b.max * rand(0.6, 1.2);
      for (let i = 0; i < SEG; i++) for (const j of [i, i + 1]) {
        const p = b.path[j];
        t.copy(b.path[Math.min(SEG, j + 1)]).sub(b.path[Math.max(0, j - 1)]);
        n.crossVectors(t, eye.copy(cam.position).sub(p)).normalize().multiplyScalar(b.w * 2.6);
        for (const s of [-1, 1]) { this.pos.setXYZ(o, p.x + n.x * s, p.y + n.y * s, p.z + n.z * s); this.col.setXYZ(o, b.c[0] * f, b.c[1] * f, b.c[2] * f); o++; }
      }
    }
    this.mesh.geometry.setDrawRange(0, (o / 4) * 6);
    this.pos.needsUpdate = this.col.needsUpdate = true;
  }
}

// ---------- 火舌和尾流：沿 X 伸展的發光氣流，1 單位長，由原點開始 ----------
export class Plume {
  readonly mesh: T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
  /** back：向 −X 拖尾；front：由炮口向 +X 噴出 */
  constructor(dir: 1 | -1, shape: (u: number) => number) {
    const pts = Array.from({ length: 25 }, (_, i) => new T.Vector2(Math.max(0.001, shape(i / 24)), i / 24));
    const g = new T.LatheGeometry(pts, 20).rotateZ(dir > 0 ? -Math.PI / 2 : Math.PI / 2);
    this.mesh = new T.Mesh(g, new T.ShaderMaterial({
      uniforms: { uA: { value: 0 }, uT: { value: 0 }, uHot: { value: 1 }, uCut: { value: 0 }, uNoise: { value: noiseTex } },
      transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending,
      vertexShader: 'varying vec3 n, v; varying vec2 u; void main(){ vec4 p = modelViewMatrix * vec4(position, 1.); n = normalize(normalMatrix * normal); v = normalize(-p.xyz); u = vec2(uv.x, abs(position.x)); gl_Position = projectionMatrix * p; }',
      // 正對鏡頭的位置最厚最光，邊緣散開；雜訊向後流
      fragmentShader: `uniform float uA, uT, uHot, uCut; uniform sampler2D uNoise; varying vec3 n, v; varying vec2 u; ${GLOW_GLSL}
        void main(){ float core = pow(abs(dot(normalize(n), v)), 2.2), s = texture2D(uNoise, vec2(u.x * 2., u.y * .9 - uT * 3.2)).r * .62 + texture2D(uNoise, vec2(u.x * 5., u.y * 2.4 - uT * 5.)).r * .38;
          float k = core * .62 + s * .8 - .3, body = smoothstep(uCut + u.y * .5, uCut + .34 + u.y * .5, k) * smoothstep(1., .5, u.y);
          float h = uHot * (.32 + .85 * smoothstep(.1, .95, k - u.y * .55));
          gl_FragColor = vec4(glowOf(h) * body * uA * .3, 1.); }`,
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 6; this.mesh.visible = false;
  }
  set(at: V, len: number, r: number, a: number, hot: number, time: number, cut = 0) {
    const u = this.mesh.material.uniforms;
    this.mesh.visible = a > 0.01; this.mesh.position.set(at.x, at.y, at.z); this.mesh.scale.set(len, r, r);
    u.uA.value = a; u.uHot.value = hot; u.uT.value = time; u.uCut.value = cut;
  }
}

// ---------- 透明氣罩與激波錐 ----------
const airShader = (extra: string) => new T.ShaderMaterial({
  uniforms: { uA: { value: 0 }, uC: { value: new T.Color(1, 0.9, 0.75) }, uT: { value: 0 }, uNoise: { value: noiseTex } },
  transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending,
  vertexShader: 'varying vec3 n, v; varying vec2 u; void main(){ vec4 p = modelViewMatrix * vec4(position, 1.); n = normalize(normalMatrix * normal); v = normalize(-p.xyz); u = uv; gl_Position = projectionMatrix * p; }',
  fragmentShader: `uniform float uA, uT; uniform vec3 uC; uniform sampler2D uNoise; varying vec3 n, v; varying vec2 u; void main(){ float f = pow(1. - abs(dot(normalize(n), v)), 3.); ${extra} gl_FragColor = vec4(uC * f * uA, 1.); }`,
});
export class Domes {
  readonly group = new T.Group();
  private d: { m: T.Mesh<T.SphereGeometry, T.ShaderMaterial>; age: number; life: number; r: number; a: number }[] = [];
  constructor() {
    for (let i = 0; i < 4; i++) { const m = new T.Mesh(new T.SphereGeometry(1, 40, 24), airShader('')); m.visible = false; m.renderOrder = 6; this.group.add(m); this.d.push({ m, age: 9, life: 1, r: 1, a: 1 }); }
  }
  pop(at: V, r: number, life = 0.5, a = 1.2) {
    const d = this.d.reduce((x, y) => (y.age / y.life > x.age / x.life ? y : x));
    Object.assign(d, { age: 0, life, r, a }); d.m.position.set(at.x, at.y, at.z);
  }
  update(dt: number) {
    for (const d of this.d) { d.age += dt; const k = d.age / d.life; d.m.visible = k < 1; if (k < 1) { d.m.scale.setScalar(0.05 + d.r * (1 - (1 - k) ** 2.2)); d.m.material.uniforms.uA.value = d.a * (1 - k) ** 1.6; } }
  }
}
/** 彈芯四周的錐形激波，尖端在原點，向 −X 張開 */
export function machCone() {
  const g = new T.ConeGeometry(1, 1, 36, 8, true).rotateZ(-Math.PI / 2).translate(-0.5, 0, 0);
  const m = new T.Mesh(g, airShader('float s = texture2D(uNoise, vec2(u.x * 3., u.y * .6 + uT * 2.)).r; f = (.12 + f) * smoothstep(0., .5, u.y) * (.35 + 1.3 * s) * smoothstep(1.02, .93, u.y);'));
  m.renderOrder = 6;
  m.visible = false;
  return m;
}
