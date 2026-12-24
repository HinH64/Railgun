import * as T from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { SLOTS, idOf, type Build, type Slot, tierOf } from '../sim/parts';
import type { Shot } from '../sim/game';
import type { Target } from '../sim/targets';
import { Bolts, Chips, Domes, GLOW, PUFF, Particles, Plume, STREAK, machCone, noiseTex, rand, spread, type V } from './fx';
import { isSoft } from '../sim/targets';
import { AXIS, SCALE, breakerKey, buildBreaker, buildCables, buildLoader, buildLocks, buildMeter, buildSlot, feedPath, layout, loaderKey, locksKey, meterKey, railLength, slotKey, slugMesh, slugSize } from './gun';
import { M, box, cyl, group, dispose } from './kit';
import { CUES, type Loader } from './loader';
import { CONTACT, type Breaker } from './breaker';
import { GUARD, LOCK_CUES, type Locks } from './locks';
import { FULL, type Meter } from './meter';
import { SOUND } from '../sim/physics';
import { applyLivery, fillBoards } from './paint';
import { moveShell, type Shell } from './shell';
import { stock, type Livery } from '../sim/livery';
import { Post } from './post';
import type { Fume } from './power';
import { buildTarget, type TargetModel } from './target';

const TARGET_X = 44, CLIFF_X = 86;
/** 靶道旁邊的低機位 */
const PASS_X = 20;
const HAZE = '#f0cfa0';
const SAND: [number, number, number] = [0.72, 0.47, 0.26], SMOKE: [number, number, number] = [0.11, 0.09, 0.075], SOOT: [number, number, number] = [0.06, 0.048, 0.042], STEAM: [number, number, number] = [0.85, 0.76, 0.66];
const CYAN: [number, number, number] = [1.6, 5, 6], AMBER: [number, number, number] = [7, 2.6, 0.7];
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ease = (x: number) => x * x * (3 - 2 * x);

export type LoadCue = keyof typeof CUES | 'lock';
export type PowerCue = 'throw' | 'phase' | 'contact';
/** 每級電閘自動做完要幾多秒 */
const THROW_TIME = [1.3, 1.2, 1.7];
/** 自動裝彈要幾多秒 */
const LOAD_TIME = 2.5;
export interface ShotHooks { trigger(): void; rail(): void; launch(): void; pass(): void; chase(): void; slow(): void; impact(): void; depth(mm: number): void; layer(index: number): void; burst(): void; far(): void; end(): void }

type Peek = 'breech' | 'switch' | 'muzzle';
const ARM_TIME = [1.2, 1.4, 1.7];
export class Stage {
  onPick: (slot: Slot) => void = () => {};
  /** 外殼開始打開、完全合上 */
  onShell: (open: boolean, loose: boolean) => void = () => {};
  /** 裝彈做到哪一步 */
  onLoad: (cue: LoadCue) => void = () => {};
  /** 揭蓋：紅蓋、支撐腳落地、炮口打開、可以發射 */
  onLock: (cue: keyof typeof LOCK_CUES) => void = () => {};
  /** 充電：又滿一格；i 是第幾格，8 就是充滿 */
  onCell: (i: number) => void = () => {};
  /** 插電／合閘：開始推、其中一相接通、全部接通 */
  onPower: (cue: PowerCue) => void = () => {};
  private open = 0;
  private blast = false;
  private coat: { livery: Livery; marks: string[] } = { livery: stock(), marks: [] };
  private worn = '';
  private renderer: T.WebGLRenderer;
  private scene = new T.Scene();
  private camera = new T.PerspectiveCamera(38, 1, 0.1, 400);
  private orbit: OrbitControls;
  private gun = new T.Group();
  private slots = new Map<Slot, T.Group>();
  private cables: T.Group | null = null;
  private frame: T.Group;
  private target: TargetModel | null = null;
  private targetDef: Target | null = null;
  private build: Build | null = null;
  private selected: Slot | null = 'cap';
  private fx = new Particles();
  private chips = new Chips();
  private bolts = new Bolts();
  private domes = new Domes();
  private cone = machCone();
  /** 彈芯後面的電漿尾流、炮口火舌 */
  private wake = new Plume(-1, (u) => (0.35 + 0.65 * Math.min(1, u * 5)) * (1 - 0.55 * u));
  private jet = new Plume(1, (u) => 0.28 + 1.1 * u ** 0.7 * (1 - 0.35 * u));
  private jetting = { t: 9, len: 1, r: 1, x: 0 };
  /** 拖着煙火飛開的碎片 */
  private brands: { p: T.Vector3; v: T.Vector3; life: number; size: number }[] = [];
  /** 爆光後光圈收細：四周變暗，火才顯得光 */
  private iris = 0;
  private scorch = new T.Mesh(new T.CircleGeometry(1, 28).rotateX(-Math.PI / 2), new T.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, uniforms: { uA: { value: 0 }, uNoise: { value: noiseTex } }, vertexShader: 'varying vec2 p; void main(){ p = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: 'uniform float uA; uniform sampler2D uNoise; varying vec2 p; void main(){ float r = length(p), a = atan(p.y, p.x), n = texture2D(uNoise, vec2(a * .8, r * .25)).r, m = texture2D(uNoise, p * .7).r; gl_FragColor = vec4(.05, .035, .025, uA * smoothstep(1., .15, r + (n - .5) * .9) * (.55 + .7 * m)); }' }));
  private post: Post;
  private flash = new T.PointLight('#ffc890', 0, 60, 1.3);
  private ember = new T.PointLight('#ff8a3c', 0, 14, 1.6);
  private update: ((real: number) => void) | null = null;
  private homing = false;
  private recoil = 0;
  private recoilV = 0;
  private trauma = 0;
  /** 時間流速、定格剩餘秒數 */
  private pace = 1;
  private freeze = 0;
  private fov = 38;
  private punch = 0;
  private flare = 0;
  private white = 0;
  private focus = new T.Vector3();
  private owed = new Map<string, number>();
  private pebbles: { mesh: T.InstancedMesh; at: { x: number; z: number; s: number; r: number; y: number }[] } | null = null;
  private look = new T.Vector3();
  private lookNow = new T.Vector3(0, 1, 0);
  private want = new T.Vector3();
  private slug: T.Object3D | null = null;
  private pop: { o: T.Object3D; t: number } | null = null;
  private calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  /** 0..1.2，充電時的亮度 */
  charge = 0;
  private vents: T.Object3D[] = [];
  /** 1 = 插蘇，2 = 電閘，3 = 主電閘；級數越高，開炮儀式越隆重 */
  rank = 1;
  private lit = 0;
  private closed = false;
  private armed = false;
  private sinceBreaker = 9;
  private loader: Loader | null = null;
  /** 裝彈進度；goal 跟着推桿走，done 之後一路做到鎖好 */
  private round: { t: number; goal: number; done: boolean; fast: boolean } | null = null;
  /** 裝彈時鏡頭借去炮尾；k 是借了幾多，from 是原來的位置 */
  private peek: { at: Peek; k: number; pos: T.Vector3; look: T.Vector3; eye: T.Vector3; spot: T.Vector3; off?: boolean } | null = null;
  private breakerBox: Breaker | null = null;
  private meter: Meter | null = null;
  private filled = 0;
  private locks: Locks | null = null;
  /** 揭蓋的進度，同裝彈一樣跟着推桿 */
  private arming: { t: number; goal: number; done: boolean } | null = null;
  /** 放電一刻全炮熄燈 */
  private dark = 0;
  private purge = 0;
  private rigs = new Map<string, { key: string; it: { group: T.Group } | null }>();
  /** 電力由接觸點走到炮的路線 */
  private route: T.Vector3[] = [];
  /** 插電／合閘的進度，同裝彈一樣跟着推桿；過了 CONTACT 才真正有電 */
  private toggle: { t: number; goal: number; done: boolean; tripped: boolean } | null = null;
  private alarm = new T.PointLight('#ff2a14', 0, 16, 1.2);
  private beacon!: T.Group;
  private dome = new T.MeshStandardMaterial({ color: '#c02616', roughness: 0.3, emissive: '#ff2a14', emissiveIntensity: 0.1 });
  /** 快轉 */
  speed = 1;

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new T.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = T.PCFShadowMap;
    this.renderer.toneMapping = T.ACESFilmicToneMapping;
    this.scene.fog = new T.Fog(HAZE, 45, 210);

    this.scene.add(new T.HemisphereLight('#cfe4e2', '#b9814f', 1.35));
    const sun = new T.DirectionalLight('#ffd7a0', 3.3);
    sun.position.set(-9, 10, 9);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, near: 1, far: 45 });
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.03;
    this.sun = sun;
    this.beacon = group(cyl(0.035, 1.9, M.steel, [0, 0.95, 0]), cyl(0.13, 0.06, M.dark, [0, 1.93, 0]), cyl(0.11, 0.2, this.dome, [0, 2.06, 0], 'y', 0.08));
    this.beacon.position.set(-0.6, 0, -1.6);
    this.beacon.scale.y = 1.3;
    this.gun.add(this.beacon);
    this.scene.add(this.alarm, sun, sun.target, this.flash, this.ember, this.fx.mesh, this.chips.mesh, this.bolts.mesh, this.domes.group, this.cone, this.wake.mesh, this.jet.mesh, this.scorch);
    this.scorch.visible = false;
    this.post = new Post(this.renderer, this.scene, this.camera);

    this.scenery();
    this.gun.scale.setScalar(SCALE);
    this.scene.add(this.gun);

    this.frame = new T.Group();
    this.scene.add(this.frame);

    this.orbit = new OrbitControls(this.camera, canvas);
    this.orbit.enablePan = false;
    this.orbit.enableDamping = true;
    this.orbit.maxPolarAngle = 1.5;
    this.orbit.minPolarAngle = 0.5;
    this.orbit.minDistance = 4;
    this.orbit.target.set(0, 0.95, 0);
    this.camera.position.set(3.4, 4.6, 10.5);

    let down: [number, number] | null = null;
    canvas.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; if (this.peek?.at === 'muzzle') this.peek.off = true; });
    canvas.addEventListener('pointerup', (e) => {
      if (down && !this.update && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 6) this.pick(e);
      down = null;
    });
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement!);
    this.resize();
    let last = performance.now();
    this.renderer.setAnimationLoop((now) => {
      const ms = now - last;
      last = now;
      if (this.manual) return;
      this.post.watch(ms);
      this.step(Math.min(0.05, ms / 1000));
    });
  }
  /** 開發時逐格播放用 */
  manual = false;
  private clock = 0;
  private sun: T.DirectionalLight;
  private pad = new T.Group();

  private scenery() {
    const ground = new T.Mesh(new T.CircleGeometry(230, 48).rotateX(-Math.PI / 2), new T.MeshStandardMaterial({ color: '#e0b27c', roughness: 1 }));
    this.sandy(ground.material);
    ground.receiveShadow = true;
    ground.position.y = -0.21;
    this.pad.add(box([1, 0.2, 1], M.concrete, [0, -0.1, 0]), box([1, 0.12, 1], M.concreteDark, [0, -0.15, 0]));
    this.scene.add(ground, this.pad);
    // 靶道標記
    for (let i = 0; i < 6; i++) this.scene.add(box([1.6, 0.02, 0.16], M.cream, [19 + i * 3.6, -0.19, 0]));
    for (let i = 1; i < 8; i++) this.scene.add(box([0.12, 1.1, 0.12], i % 2 ? M.red : M.cream, [6 + i * 5, 0.3, -5.6]));
    const pad2 = cyl(6, 0.2, M.concrete, [TARGET_X + 2, -0.12, 0], 'y', 6, 28);
    pad2.scale.z = 0.7;
    this.scene.add(pad2);
    this.sky();
    // 靶場後面的崖壁：貫穿後的彈芯會打在這裡
    const cliffMat = new T.MeshStandardMaterial({ color: '#c98a5a', roughness: 1, flatShading: true });
    for (const [x, z, r, h] of [[CLIFF_X + 12, -3, 13, 15], [CLIFF_X + 20, -24, 16, 21], [CLIFF_X + 22, 20, 15, 11]]) {
      const m = new T.Mesh(new T.CylinderGeometry(r * 0.74, r, h, 9, 3), cliffMat);
      m.position.set(x, h / 2 - 0.6, z); m.rotation.y = x;
      this.scene.add(m);
    }
    // 沿靶道撒碎石，飛行時才感覺到速度
    const small = new T.InstancedMesh(new T.DodecahedronGeometry(1), new T.MeshStandardMaterial({ color: '#b98258', roughness: 1, flatShading: true }), 420), m4 = new T.Matrix4();
    for (let i = 0; i < 420; i++) {
      const z = (Math.random() < 0.5 ? -1 : 1) * (1.6 + Math.random() ** 2 * 26), k = rand(0.03, 0.16);
      small.setMatrixAt(i, m4.makeScale(k * rand(0.8, 1.6), k * 0.7, k).setPosition(rand(-30, 95), -0.2, z));
    }
    small.receiveShadow = true;
    this.scene.add(small);
    const lifted = new T.InstancedMesh(new T.TetrahedronGeometry(1), M.concreteDark, 60);
    lifted.frustumCulled = false;
    lifted.castShadow = true;
    this.pebbles = { mesh: lifted, at: Array.from({ length: 60 }, () => ({ x: Math.random(), z: spread(2), s: rand(0.02, 0.06), r: rand(6), y: 0 })) };
    this.scene.add(lifted);
    // 遠山：越遠越淡
    const far = [['#c98f68', 120], ['#cfa582', 155], ['#d5b795', 190]] as const;
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (const [color, dist] of far) {
      const mat = new T.MeshStandardMaterial({ color, roughness: 1, flatShading: true, fog: false });
      for (let i = 0; i < 13; i++) {
        const a = -Math.PI * 1.02 + (i / 12) * Math.PI * 1.5 + rnd() * 0.12, r = 10 + rnd() * 18, h = 8 + rnd() * 16;
        const m = new T.Mesh(new T.CylinderGeometry(r * (0.55 + rnd() * 0.25), r, h, 7), mat);
        m.position.set(20 + Math.cos(a) * dist, h / 2 - 1, Math.sin(a) * dist);
        m.rotation.y = rnd() * 3;
        this.scene.add(m);
      }
    }
    const rock = new T.MeshStandardMaterial({ color: '#b87e52', roughness: 1, flatShading: true });
    for (let i = 0; i < 34; i++) {
      const s = 0.2 + rnd() * 0.9, side = rnd() < 0.6 ? -1 : 1;
      const m = new T.Mesh(new T.DodecahedronGeometry(s), rock);
      m.position.set(-22 + rnd() * 75, -0.1, side * (6.5 + rnd() * 22));
      m.scale.y = 0.6;
      m.castShadow = true;
      if (side > 0 && Math.abs(m.position.x) < 14) continue;
      this.scene.add(m);
    }
  }

  private sky() {
    this.scene.add(new T.Mesh(new T.SphereGeometry(320, 32, 16), new T.ShaderMaterial({
      side: T.BackSide, depthWrite: false, fog: false,
      vertexShader: 'varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      uniforms: { a: { value: new T.Color(HAZE) }, b: { value: new T.Color('#8fb3ae') }, c: { value: new T.Color('#3f7480') }, uNoise: { value: noiseTex } },
      fragmentShader: `uniform vec3 a, b, c; uniform sampler2D uNoise; varying vec3 d; void main(){ float h = max(0., d.y);
        vec3 col = mix(mix(a, b, smoothstep(.02, .3, h)), c, smoothstep(.25, .85, h));
        float cl = texture2D(uNoise, d.xz / (h + .18) * .16).r * .65 + texture2D(uNoise, d.xz / (h + .18) * .5).r * .35;
        col = mix(col, vec3(1., .86, .68), smoothstep(.5, .72, cl) * .5 * smoothstep(.02, .16, h));
        float s = max(0., dot(normalize(d), normalize(vec3(-.62, .3, -.72)))); col += vec3(1., .62, .3) * (pow(s, 5.) * .22 + pow(s, 60.) * .5);
        gl_FragColor = vec4(col, 1.); }`,
    })));
  }
  /** 沙地：用雜訊做出深淺和風紋 */
  private sandy(m: T.MeshStandardMaterial) {
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uNoise = { value: noiseTex };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vS;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvS = position.xz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vS; uniform sampler2D uNoise;').replace('#include <color_fragment>', `#include <color_fragment>
        float g1 = texture2D(uNoise, vS * .011).r, g2 = texture2D(uNoise, vS * .09).r, far = exp(-length(vViewPosition) * .018);
        float rip = sin((vS.x * 1.1 + vS.y * .5 + g2 * 5.) * 5.) * .5 + .5;
        diffuseColor.rgb *= .8 + .42 * g1 + (.16 * (g2 - .5) + .07 * (rip - .5)) * far;`);
    };
  }

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas.parentElement!;
    if (!w || !h) return;
    this.camera.aspect = w / h;
    this.fov = w / h < 0.8 ? 54 : 38;
    this.camera.fov = this.fov;
    this.camera.updateProjectionMatrix();
    this.post.resize(w, h);
    this.orbit.maxDistance = 30 * this.wide();
    this.unpeek();
    if (!this.update) this.frameHome(!this.homing);
    this.post.render(0); // 改尺寸會清空畫布，即時補畫一格
  }
  /** 直向畫面要退後一點才裝得下 */
  private wide(need = 1.75) { return Math.max(1, (need / this.camera.aspect) * (Math.tan((19 * Math.PI) / 180) / Math.tan((this.fov * Math.PI) / 360))); }
  private homePose() {
    const at = this.build ? layout(this.build) : { left: -4, right: 2 }, cx = (at.left + at.right) / 2;
    if (this.camera.aspect < 1.1) return this.fitHome(at.left, at.right);
    const d = (3 + (at.right - at.left) * 0.8) * this.wide();
    // 由炮口那邊斜望過來，炮管先夠氣勢
    return { look: new T.Vector3(cx, 0.95 + d * 0.03, 0), pos: new T.Vector3(cx + d * 0.42, 0.75 + d * 0.17, d * 0.84) };
  }
  /** 直向畫面：由炮尾斜看出去，長炮沿對角線伸展，比橫看大得多。逐步退後到整支炮剛好入鏡 */
  private fitHome(left: number, right: number) {
    const cam = new T.PerspectiveCamera(this.fov, this.camera.aspect, 0.1, 500), look = new T.Vector3((left + right) / 2, 0.9, 0), dir = new T.Vector3(0.72, 0.42, 0.66).normalize(), p = new T.Vector3();
    const corners = [left - 0.1, right + 0.3].flatMap((x) => [0, 1.7].flatMap((y) => [-0.75, 1.45].map((z) => [x, y, z] as const)));
    for (let d = 5; d < 60; d *= 1.04) {
      cam.position.copy(look).addScaledVector(dir, d);
      cam.lookAt(look);
      cam.updateMatrixWorld();
      const at = corners.map((c) => p.set(...c).project(cam).toArray()), xs = at.map((a) => a[0]), ys = at.map((a) => a[1]);
      if (Math.max(...xs) - Math.min(...xs) > 1.86 || Math.max(...ys) - Math.min(...ys) > 1.5) continue;
      // 近大遠小，平移鏡頭把炮放回正中
      const h = Math.tan((this.fov * Math.PI) / 360) * d, sx = ((Math.max(...xs) + Math.min(...xs)) / 2) * h * this.camera.aspect, sy = ((Math.max(...ys) + Math.min(...ys)) / 2 + 0.04) * h;
      const shift = new T.Vector3(1, 0, 0).applyQuaternion(cam.quaternion).multiplyScalar(sx).addScaledVector(new T.Vector3(0, 1, 0).applyQuaternion(cam.quaternion), sy);
      return { look: look.clone().add(shift), pos: cam.position.clone().add(shift) };
    }
    return { look, pos: cam.position.clone() };
  }
  private frameHome(snap: boolean) {
    const { look, pos } = this.homePose();
    if (snap) { this.orbit.target.copy(look); this.camera.position.copy(pos); this.lookNow.copy(look); }
    this.look.copy(look);
    this.want.copy(pos);
  }

  setBuild(build: Build) {
    const prev = this.build;
    this.rank = Math.max(1, tierOf(build, 'power'));
    this.beacon.visible = this.rank > 1;
    this.build = structuredClone(build);
    for (const { id } of SLOTS) {
      if (prev && slotKey(prev, id) === slotKey(build, id)) continue;
      const old = this.slots.get(id);
      if (old) dispose(old);
      const g = buildSlot(id, build);
      this.slots.set(id, g);
      this.gun.add(g);
      if (prev && Object.keys(prev.items[id]).join() !== Object.keys(build.items[id]).join()) this.pop = { o: g, t: 0 };
    }
    // 藏在艙內的電容不用投影
    const covered = !!this.shell;
    this.slots.get('cap')?.traverse((o) => { o.userData.cast ??= o.castShadow; o.castShadow = o.userData.cast && !covered; });
    this.vents = [];
    this.slots.get('power')?.traverse((o) => { if (o.userData.fume) this.vents.push(o); });
    this.loader = this.swap('loader', loaderKey(build), () => buildLoader(build));
    this.breakerBox = this.swap('breaker', breakerKey(build), () => buildBreaker(build));
    this.meter = this.swap('meter', meterKey(build), () => buildMeter(build));
    this.locks = this.swap('locks', locksKey(build), () => buildLocks(build));
    this.route = feedPath(build);
    if (this.cables) dispose(this.cables);
    this.cables = buildCables(build);
    this.gun.add(this.cables);
    const at = layout(build), was = prev && layout(prev), w = at.right - at.left + 2.4, d = at.back + at.front;
    this.pad.position.set((at.left + at.right) / 2, 0, (at.front - at.back) / 2);
    this.pad.children[0].scale.set(w, 1, d);
    this.pad.children[1].scale.set(w + 0.3, 1, d + 0.3);
    const s = this.sun.shadow.camera, half = Math.max(11, w / 2 + 3);
    if (s.right !== half) { s.left = -half; s.right = half; s.updateProjectionMatrix(); }
    // 支炮變大變細時重新取景；只調彈芯就不動鏡頭
    if (!this.update && !this.homing && (!was || was.left !== at.left || was.right !== at.right)) {
      if (was) { this.frameHome(false); this.homing = true; this.lookNow.copy(this.orbit.target); } else this.frameHome(true);
    }
    this.dress(this.coat.livery, this.coat.marks);
    this.select(this.selected);
  }
  /** 會動的附加機構：key 變了才重砌 */
  private swap<K extends { group: T.Group }>(name: string, key: string, make: () => K | null): K | null {
    const had = this.rigs.get(name);
    if (had?.key === key) return had.it as K | null;
    if (had?.it) dispose(had.it.group);
    const it = make();
    if (it) this.gun.add(it.group);
    this.rigs.set(name, { key, it });
    return it;
  }
  private get shell() { return this.slots.get('frame')?.userData.shell as Shell | undefined; }
  /** 上色、編號和擊破標記 */
  dress(livery: Livery, marks: string[]) {
    this.coat = { livery, marks };
    applyLivery(livery, this.build && idOf(this.build, 'frame'));
    const s = this.shell, key = [s?.group.uuid, livery.number, ...marks].join();
    if (s && key !== this.worn) fillBoards(s.boards, livery.number, marks);
    this.worn = key;
  }
  private skins(dt: number, real: number, q: number) {
    const s = this.shell, firing = !!this.update;
    if (!s) { this.open = 0; return; }
    const goal = s.loose ? (firing ? (this.blast ? 1 : 0.3) : q * 0.28) : firing || this.armed ? 1 : this.closed ? clamp(q * 1.2) : 0;
    const step = firing ? dt : real, was = this.open;
    this.open += clamp(goal - was, -1.5 * step, (s.loose && this.blast ? 9 : 2.6) * step);
    if (was < 0.02 && this.open >= 0.02) this.onShell(true, s.loose);
    if (was > 0 && this.open <= 0) {
      this.onShell(false, s.loose);
      // 合上時噴走餘下的熱氣
      const len = railLength(this.build!);
      if (!this.calm) { this.trauma = Math.max(this.trauma, 0.16); this.fx.burst(s.loose ? 10 : 26, () => ({ kind: PUFF, at: { x: rand(0.4, len), y: AXIS + rand(-0.4, 0.5), z: 0.45 }, v: [spread(0.3), rand(-0.1, 0.5), rand(0.8, 2.2)], size: [0.06, rand(0.2, 0.55)], life: rand(0.5, 1.1), tint: STEAM, alpha: 0.4, drag: 2.6 })); }
    }
    const rattle = this.calm ? 0 : clamp(q) ** 2 * (s.loose ? 1.5 : 0.5) + (firing && !this.blast ? 1 : 0);
    moveShell(s, this.open, firing ? null : this.closed ? 'cap' : this.round ? null : this.selected, this.round && this.round.t > 0 && this.round.t < 0.9 ? 1 : 0, rattle, Math.min(0.06, step), this.clock);
  }

  // ---------- 開炮儀式 ----------
  /** 推桿拉到哪，裝彈就做到哪；只有推到底先會鎖上 */
  pull(p: number) {
    if (!this.loader || this.round?.done) return;
    if (!this.round) {
      if (p <= 0) return;
      this.round = { t: 0, goal: 0, done: false, fast: false };
      this.stand(false);
      this.borrow('breech');
    }
    this.round.goal = 0.8 * clamp(p);
  }
  load() {
    this.pull(1);
    if (this.round) { this.round.goal = 1; this.round.done = true; }
  }
  /** 鏡頭借去看一個動作；已經借緊就直接轉過去 */
  private borrow(at: Peek) {
    if (this.calm || this.update) return;
    const { eye, spot } = this.closeUp(at);
    if (this.peek) { this.peek.at = at; this.peek.off = false; return; }
    if (this.homing) this.arrive();
    this.orbit.enabled = false;
    this.peek = { at, k: 0, pos: this.camera.position.clone(), look: this.orbit.target.clone(), eye, spot };
  }
  private closeUp(at: Peek) {
    const v = (x: number, y: number, z: number) => new T.Vector3(x, y, z), s = this.breakerBox;
    if (at === 'muzzle') {
      // 低角度望返炮口，發射箱和支撐腳都入鏡
      const m = layout(this.build!).muzzle, [px, , pz] = this.locks!.hub, a = v(px * SCALE, 0.55, pz * SCALE), b = v(m, AXIS, 0), eye = a.clone().lerp(b, 0.55);
      return { eye, spot: v(0.6, 0.2, 0.78).normalize().multiplyScalar((2.5 + a.distanceTo(b) * 0.95) * this.wide(1.3)).add(eye) };
    }
    if (at === 'breech' || !s) { const eye = v(-0.62, AXIS - 0.12, 0.3); return { eye, spot: v(-0.42, 0.42, 0.8).multiplyScalar(3.5 * this.wide(1.35)).add(eye) }; }
    // 接通之後跟着電流向炮那邊望過去
    const [x, y, z] = s.world(s.contacts[0]), run = this.closed ? ease(clamp(this.sinceBreaker / 0.6)) : 0, eye = v(x * SCALE + 0.15 + run * 0.7, y * SCALE - 0.12, z * SCALE + 0.1);
    return { eye, spot: v(0.66, 0.42, 0.72).multiplyScalar((this.rank > 1 ? 2.8 : 2.3) * this.wide(1.35) + run * 0.5).add(eye) };
  }
  /** 鏡頭即刻還原 */
  private unpeek() {
    if (!this.peek) return;
    this.camera.position.copy(this.peek.pos); this.orbit.target.copy(this.peek.look); this.lookNow.copy(this.peek.look);
    this.orbit.enabled = !this.update; this.peek = null;
  }
  /** 電閘推桿拉到哪，插頭或閘刀就去到哪；未接觸之前放手會退回 */
  throwTo(p: number) {
    if (!this.breakerBox || this.toggle?.done) return;
    if (!this.toggle || this.toggle.tripped) {
      if (p <= 0) return;
      this.toggle = { t: this.toggle?.t ?? 0, goal: 0, done: false, tripped: false };
      this.borrow('switch');
    }
    this.toggle.goal = this.breakerBox.hold * clamp(p);
  }
  /** 合閘：接通之後，電由電源一路走到炮口 */
  breaker() {
    if (this.round) this.round.fast = true;
    this.throwTo(1);
    if (this.toggle) { this.toggle.goal = 1; this.toggle.done = true; }
  }
  private throwing(real: number) {
    const w = this.toggle, s = this.breakerBox;
    if (!w || !s || (w.t >= 1 && w.goal >= 1)) return;
    // 急着充電就快手做完
    const was = w.t, rate = (w.tripped ? 9 : !w.done ? 1.8 : this.charge > 0 ? 6 : 1) / THROW_TIME[this.rank - 1];
    w.t += clamp(w.goal - w.t, -2 * rate * real, rate * real);
    s.pose(w.t);
    if (was < 0.02 && w.t >= 0.02) this.onPower('throw');
    const at = ([x, y, z]: [number, number, number]): V => ({ x: x * SCALE, y: y * SCALE, z: z * SCALE });
    if (!this.calm && w.t > was) for (const [a, b] of s.gaps(w.t)) this.every('gap', 40, real, () => this.bolts.zap(at(a), at(b), 0.012 + 0.006 * this.rank, CYAN, 0.08, 0.5));
    s.phases.forEach((p, i) => {
      if (was >= p || w.t < p) return;
      this.onPower(p === CONTACT ? 'contact' : 'phase');
      const c = at(s.world(s.contacts[i]));
      this.sparks(c, this.calm ? 4 : 12 + 8 * this.rank, 1, 2.6, 1, 0.8, 0.009);
      if (!this.calm) { this.trauma = Math.max(this.trauma, 0.12 + 0.07 * this.rank); this.fx.emit({ kind: GLOW, at: c, size: [0.5 + 0.2 * this.rank, 0.1], life: 0.16, hot: [2, 4.5, 5] }); }
    });
    if (was < CONTACT && w.t >= CONTACT) { this.closed = true; this.sinceBreaker = 0; }
    if (w.t <= 0 && w.goal <= 0) this.toggle = null;
  }
  /** 跳掣：電閘彈開，彈芯仍在膛內 */
  trip() {
    // 電容洩壓：一下過噴出白煙
    if (!this.calm && this.build) this.capsAt(layout(this.build), (p) => this.fx.burst(9, () => ({ kind: PUFF, at: p, v: [spread(0.5), rand(0.3, 1.4), rand(0.6, 2.2)], size: [0.06, rand(0.3, 0.65)], life: rand(0.7, 1.5), tint: STEAM, alpha: 0.45, drag: 2.2 })));
    this.closed = this.armed = false; this.charge = 0; this.trauma = Math.max(this.trauma, this.calm ? 0 : 0.4);
    if (this.arming) Object.assign(this.arming, { goal: 0, done: false });
    if (this.toggle) Object.assign(this.toggle, { goal: 0, done: false, tripped: true });
    const s = this.breakerBox;
    if (s) for (const c of s.contacts) { const [x, y, z] = s.world(c); this.sparks({ x: x * SCALE, y: y * SCALE, z: z * SCALE }, 14, 1, 3.4, 1, 0.9, 0.01); }
  }
  /** 保險蓋推桿拉到哪，紅蓋就揭到哪；放手會合上 */
  guard(p: number) {
    if (!this.locks || this.arming?.done || (!this.arming && p <= 0)) return;
    this.arming ??= { t: 0, goal: 0, done: false };
    this.arming.goal = GUARD * clamp(p);
  }
  arm() {
    if (this.armed) return;
    this.armed = true; this.trauma = Math.max(this.trauma, this.calm ? 0 : 0.2);
    if (!this.locks) return;
    this.arming = { t: this.arming?.t ?? 0, goal: 1, done: true };
    this.borrow('muzzle');
  }
  private locking(real: number) {
    const w = this.arming, l = this.locks;
    if (!w || !l || w.t === w.goal) return;
    // 未做完就開炮：餘下的快手做完
    const was = w.t, rate = (this.update ? 7 : w.done ? 1 : 2) / ARM_TIME[this.rank - 1];
    w.t += clamp(w.goal - w.t, -2.5 * rate * real, rate * real);
    l.pose(w.t);
    if (w.t <= 0 && !w.goal) { this.arming = null; return; }
    for (const cue of Object.keys(LOCK_CUES) as (keyof typeof LOCK_CUES)[]) {
      if (was >= LOCK_CUES[cue] || w.t < LOCK_CUES[cue] || (cue === 'jack' && !l.feet.length) || (cue === 'guard' && this.rank < 2)) continue;
      this.onLock(cue);
      if (this.calm) continue;
      if (cue === 'jack') { this.trauma = Math.max(this.trauma, 0.3); this.stomp(7, 1.3); }
      if (cue === 'cap' && this.rank > 1) { const x = layout(this.build!).muzzle; this.fx.burst(10, () => ({ kind: PUFF, at: { x: x + 0.1, y: AXIS, z: 0 }, v: [rand(0.4, 1.6), spread(0.9), spread(0.9)], size: [0.05, rand(0.15, 0.35)], life: rand(0.4, 0.9), tint: STEAM, alpha: 0.35, drag: 2.4 })); }
    }
  }
  /** 支撐腳揚起的沙塵 */
  private stomp(n: number, speed: number) {
    for (const [x, y, z] of this.locks?.feet ?? []) this.fx.burst(n, () => { const a = rand(6.3), v = speed * rand(0.4, 1.1); return { kind: PUFF, at: { x: x * SCALE, y: y * SCALE + 0.03, z: z * SCALE }, v: [Math.cos(a) * v, rand(0.1, 0.4) * speed, Math.sin(a) * v], size: [0.06, rand(0.2, 0.42)], life: rand(0.5, 1.1), tint: SAND, alpha: 0.5, drag: 2.8 }; });
  }
  private stand(on = true) { for (const id of ['projectile', 'armature'] as const) { const s = this.build && idOf(this.build, id) && this.slots.get(id)?.children[0]; if (s) s.visible = on; } }
  private unload() { this.round = null; this.loader?.pose(0); this.stand(); }
  /** 全部還原：未裝彈、斷電 */
  reset() { this.unload(); this.toggle = this.arming = null; this.locks?.pose(0); this.locks?.press(0); this.breakerBox?.pose(0); this.closed = this.armed = false; this.charge = 0; this.alarm.intensity = 0; }

  private ceremony(real: number) {
    const r = this.round, l = this.loader;
    if (r && l && r.t < 1) {
      const was = r.t, rate = (r.done ? (r.fast ? 4 : 1) : 2) / LOAD_TIME;
      r.t += clamp(r.goal - r.t, -2 * rate * real, rate * real);
      const tail = l.pose(r.t);
      for (const [cue, at] of Object.entries(CUES)) if (was < at && r.t >= at) this.onLoad(cue as LoadCue);
      // 電樞擦着導軌入膛
      if (!this.calm && r.t > 0.58 && r.t < 0.77 && r.t > was) this.every('scrape', 46, real, () => this.sparks({ x: -0.36 * SCALE, y: AXIS + (rand() < 0.5 ? 0.13 : -0.13), z: 0.06 }, 1, -1, 2.4, 0.7, 0.35, 0.007));
      if (r.t >= 1 && tail) {
        this.onLoad('lock');
        this.recoilV -= 0.9; this.trauma = Math.max(this.trauma, this.calm ? 0 : 0.3);
        if (!this.calm) this.fx.burst(12, () => ({ kind: PUFF, at: { x: rand(-0.4, -0.2), y: AXIS + spread(0.2), z: 0.2 }, v: [spread(0.6), rand(-0.2, 0.6), rand(0.4, 1.4)], size: [0.04, rand(0.12, 0.3)], life: rand(0.4, 0.9), tint: STEAM, alpha: 0.35, drag: 2.5 }));
      } else if (r.t <= 0 && !r.goal) this.unload(); // 推桿放回原位
    }
    this.throwing(real);
    this.locking(real);
    const was = this.sinceBreaker, at = this.build && layout(this.build);
    this.sinceBreaker += real;
    if (this.closed && at && !this.calm && was < 1.2) {
      const now = this.sinceBreaker, hop = (t: number, run: () => void) => { if (was <= t && now > t) run(); };
      // 光點沿電纜走，去到電容逐組亮起，最後由炮尾通到炮口
      const n = this.route.length;
      for (let i = Math.floor(clamp(was / 0.42) * n); i < Math.floor(clamp(now / 0.42) * n); i++) this.fx.emit({ kind: GLOW, at: this.route[i], size: [0.11 + 0.05 * this.rank, 0.03], life: 0.26, hot: this.rank > 1 ? [0.8, 2.3, 2.7] : [0.4, 1.1, 1.3] });
      const deck = !!idOf(this.build!, 'frame'), caps = at.cap.filter((c) => c[2]);
      caps.forEach((c, i) => hop(0.42 + (0.3 * i) / caps.length, () => {
        const p = { x: c[0], y: deck ? 0.42 : 0.55, z: deck ? 0.66 : c[1] + 0.2 };
        this.fx.emit({ kind: GLOW, at: p, size: [0.5, 0.1], life: 0.25, hot: [0.7, 2.2, 2.6] });
        this.bolts.zap({ ...p, x: p.x - 0.18, y: p.y + spread(0.15) }, { ...p, x: p.x + 0.18, y: p.y + spread(0.15) }, 0.016, CYAN, 0.16, 0.3);
      }));
      hop(0.74, () => { for (let i = 0; i < 2 + this.rank; i++) this.bolts.zap({ x: caps[0]?.[0] ?? -0.6, y: 0.6, z: 0.3 }, { x: 0, y: AXIS, z: 0.2 }, 0.02 + 0.008 * this.rank, CYAN, 0.2, 0.14); });
      hop(0.84, () => { for (let i = 0; i < 2 + this.rank; i++) this.bolts.zap({ x: 0, y: AXIS, z: 0.15 }, { x: at.muzzle, y: AXIS, z: 0.15 }, 0.02 + 0.008 * this.rank, CYAN, 0.2, 0.14); });
    }
    // 引擎著車一刻，成部機震一震
    const rig = this.slots.get('power');
    if (rig) rig.position.y = this.closed && !this.calm && this.rank > 1 && this.sinceBreaker < 0.9 ? Math.abs(Math.sin(this.clock * 70)) * 0.035 * (1 - this.sinceBreaker / 0.9) : 0;
    const flick = this.sinceBreaker < 1.05 && !this.calm ? (Math.random() < 0.55 ? 0.15 : 1) : 1;
    this.lit += ((this.closed && this.sinceBreaker > 0.4 ? 1 : 0) - this.lit) * (1 - Math.exp(-real * 9));
    this.lamp = this.lit * flick * (1 - this.dark);
    // 警號燈
    const spin = this.calm ? 0.6 : Math.max(0, Math.sin(this.clock * 9)) ** 2, on = this.armed && this.rank > 1 && !this.update;
    this.dome.emissiveIntensity = on ? 0.6 + spin * 9 : 0.1;
    this.alarm.intensity = on ? 6 + spin * 34 : 0;
    this.alarm.position.set(0.4, 2.3, 1.7);
  }
  private lamp = 0;

  select(slot: Slot | null) {
    this.selected = slot;
    const g = slot && this.slots.get(slot);
    dispose(this.frame);
    this.frame = new T.Group();
    this.frame.visible = !this.update;
    this.scene.add(this.frame);
    if (!g) return;
    g.updateWorldMatrix(true, true);
    const b = new T.Box3().setFromObject(g).expandByScalar(0.12), y = 0.02;
    const len = 0.32, t = 0.06;
    for (const x of [b.min.x, b.max.x]) for (const z of [b.min.z, b.max.z]) {
      const sx = x === b.min.x ? 1 : -1, sz = z === b.min.z ? 1 : -1;
      this.frame.add(box([len, 0.03, t], M.red, [x + (sx * len) / 2, y, z]), box([t, 0.03, len], M.red, [x, y, z + (sz * len) / 2]));
    }
  }

  setTarget(t: Target) {
    if (this.targetDef === t) return;
    this.targetDef = t;
    this.resetTarget();
  }
  private resetTarget() {
    this.scorch.visible = false;
    if (this.target) dispose(this.target.group);
    this.chips.clear();
    this.target = buildTarget(this.targetDef!);
    this.target.group.position.set(TARGET_X, 0, 0);
    this.scene.add(this.target.group);
  }

  private pick(e: PointerEvent) {
    const r = this.canvas.getBoundingClientRect();
    const ray = new T.Raycaster();
    ray.setFromCamera(new T.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.camera);
    let o: T.Object3D | null = ray.intersectObject(this.gun, true)[0]?.object ?? null;
    while (o && !o.userData.slot) o = o.parent;
    if (o) this.onPick(o.userData.slot as Slot);
  }

  /** 按時間累積，與格數無關：每秒 rate 次 */
  /** 合閘後發電機開動：柴油機黑煙、燃氣機白汽、燃氣輪機熱浪；充電時更猛 */
  private fumes(dt: number) {
    if (this.calm || this.lit < 0.3 || this.update) return;
    const push = this.lit * (1 + 1.6 * Math.max(0, this.charge) + (this.sinceBreaker < 1.1 ? 3 : 0));
    this.vents.forEach((o, i) => {
      const p = o.getWorldPosition(new T.Vector3()), kind = o.userData.fume as Fume, at = { x: p.x, y: p.y, z: p.z };
      const [rate, tint, alpha, up, size] = ({ smoke: [11, SMOKE, 0.5, 1.5, 0.42], steam: [6, STEAM, 0.3, 0.9, 0.26], heat: [16, STEAM, 0.16, 3.6, 0.6] } as const)[kind];
      this.every('fume' + i, rate * push, dt, () => this.fx.emit({ kind: PUFF, at, v: [-rand(0.1, 0.5), up * rand(0.7, 1.2), spread(0.25)], size: [0.06, size * rand(0.7, 1.2)], life: rand(0.5, 1.1), tint, alpha, drag: 1.2 }));
      if (kind === 'heat') this.every('burn' + i, 20 * push, dt, () => this.fx.emit({ kind: GLOW, at, v: [0, 1.2, 0], size: [0.1, 0.2], life: 0.1, hot: [1.6, 0.7, 0.25] }));
    });
  }
  private every(key: string, rate: number, dt: number, make: () => void) {
    let n = Math.min(40, (this.owed.get(key) ?? 0) + rate * dt);
    for (; n >= 1; n--) make();
    this.owed.set(key, n);
  }
  private cut() { this.camera.position.copy(this.want); this.lookNow.copy(this.look); }
  private stop(seconds: number) { if (!this.calm) this.freeze = seconds; }
  private flashAt(at: V, light: number, color = '#ffc890') { this.flash.color.set(color); this.flash.position.set(at.x, at.y, at.z); this.flash.intensity = light; }
  private hit(shake: number, white: number, punch = 0) {
    if (this.calm) { this.white = Math.min(0.25, white); return; }
    this.trauma = Math.min(1, this.trauma + shake); this.white = Math.max(this.white, white); this.punch += punch;
  }
  /** 燒着的碎片：拖着火和煙拋物線飛開 */
  private hurl(at: V, n: number, dir: number, speed: number, size: number) {
    if (this.calm) return;
    for (let i = 0; i < n; i++) { const a = rand(Math.PI * 2), o = rand(0.25, 0.9), v = speed * rand(0.55, 1.1); this.brands.push({ p: new T.Vector3(at.x, at.y, at.z), v: new T.Vector3(dir * v * (1 - o * 0.5), Math.abs(Math.sin(a)) * v * o * 0.9 + speed * 0.22, Math.cos(a) * v * o), life: rand(0.8, 1.7), size: size * rand(0.6, 1.3) }); }
    if (this.brands.length > 26) this.brands.splice(0, this.brands.length - 26);
  }
  private smoulder(dt: number) {
    this.brands = this.brands.filter((b) => (b.life -= dt) > 0);
    this.brands.forEach((b, i) => {
      const was = b.p.clone();
      b.v.y -= 9.8 * dt; b.v.multiplyScalar(Math.exp(-dt * 0.5)); b.p.addScaledVector(b.v, dt);
      if (b.p.y < -0.12 && b.v.y < 0) { b.p.y = -0.12; b.v.y *= -0.35; b.v.x *= 0.6; b.v.z *= 0.6; }
      const heat = clamp(b.life * 0.9);
      this.every('brand' + (i % 26), 5, was.distanceTo(b.p), () => { const q = was.clone().lerp(b.p, rand()); this.fx.emit({ kind: PUFF, at: { x: q.x, y: q.y, z: q.z }, v: [spread(0.3), rand(0.1, 0.5), spread(0.3)], size: [b.size * 0.9, b.size * rand(2.4, 4)], life: rand(0.6, 1.3), heat: heat * 0.55, cool: 6, tint: SOOT, alpha: 0.5, drag: 1.5, gravity: -0.4 }); });
      this.every('coal' + (i % 26), 60, dt, () => this.fx.emit({ kind: GLOW, at: { x: b.p.x, y: b.p.y, z: b.p.z }, size: [b.size * 1.1, b.size * 0.8], life: 0.04, hot: [3 * heat, 1.2 * heat, 0.3 * heat] }));
    });
  }
  /** 沿地面向外推開的沙塵環 */
  private dustRing(at: V, n: number, speed: number, size: number) {
    this.fx.burst(n, (i) => { const a = (i / n) * Math.PI * 2 + rand(0.2), v = speed * rand(0.6, 1.2);
      return { kind: PUFF, at: { x: at.x + Math.cos(a) * 0.5, y: rand(-0.1, 0.15), z: at.z + Math.sin(a) * 0.5 }, v: [Math.cos(a) * v, rand(0.1, 0.9), Math.sin(a) * v], size: [size * 0.35, size * rand(0.9, 1.7)], life: rand(0.9, 2), tint: SAND, alpha: 0.5, drag: 2.6 }; });
  }
  /** 錐形噴出的火花：dir 為 ±1（沿 X） */
  private sparks(at: V, n: number, dir: number, speed: number, open: number, heat = 1, size = 0.018) {
    this.fx.burst(n, () => { const v = speed * rand(0.25, 1.15), a = rand(Math.PI * 2), r = Math.sqrt(Math.random()) * open;
      return { kind: STREAK, at, v: [dir * v * (1 - r * 0.4), Math.sin(a) * v * r + 0.8, Math.cos(a) * v * r], size: [size * rand(0.6, 1.5), 0.004], life: rand(0.25, 1.1), heat: heat * rand(0.6, 1), cool: 0.8, drag: 1.1, gravity: 8 }; });
  }
  private fire(at: V, n: number, v: () => [number, number, number], size: number, life: number, heat = 0.95) {
    this.fx.burst(n, () => ({ kind: PUFF, at: { x: at.x + spread(size * 0.4), y: at.y + spread(size * 0.4), z: at.z + spread(size * 0.4) }, v: v(), size: [size * 0.3, size * rand(0.7, 1.5)], life: life * rand(0.8, 1.9), heat: heat * (0.32 + 0.62 * Math.random() ** 0.8), cool: 5, tint: SOOT, alpha: 0.86, drag: 3.2, gravity: -0.9 }));
  }
  private debris(at: V, n: number, dir: number, speed: number, size: number, color: string, stretch = 1) {
    for (let i = 0; i < n; i++) { const v = speed * rand(0.3, 1.1); this.chips.emit({ x: at.x, y: at.y + spread(0.2), z: at.z + spread(0.2) }, [dir * v * rand(0.4, 1), spread(v * 0.6) + v * 0.35, spread(v * 0.7) + v * 0.1], size * rand(0.5, 1.3), color, stretch); }
  }

  /** 各種目標自己的碎屑：汽水、瓜汁、木屑、紙碎、隔熱棉、混凝土粉…… dir 為 ±1，n 是份量 */
  private splash(id: string, at: V, dir: number, P: number, n: number) {
    // 液體：一束高速水線帶住細水珠，外面只有薄薄一層霧
    const wet = (count: number, tint: [number, number, number], size: number, speed: number) => {
      const shade = (k: number): [number, number, number] => [tint[0] * k, tint[1] * k, tint[2] * k];
      this.fx.burst(count * 2 * n, () => { const o = Math.random() ** 1.5, a = rand(6.3), v = speed * rand(0.5, 1.9); return { kind: PUFF, at, v: [dir * v * (1 - o * 0.6), Math.sin(a) * v * o * 0.8 + 1.2, Math.cos(a) * v * o * 0.8], size: [size * rand(0.1, 0.3), size * rand(0.05, 0.16)], life: rand(0.5, 1.2), tint: shade(rand(0.6, 1.15)), alpha: 1, drag: 0.7, gravity: 9 }; });
      this.fx.burst(count * 0.7 * n, () => { const a = rand(6.3), v = speed * rand(0.8, 2.2), o = rand(0.1, 0.55); return { kind: STREAK, at, v: [dir * v, Math.sin(a) * v * o + 1, Math.cos(a) * v * o], size: [0.02, 0.006], life: rand(0.2, 0.5), hot: shade(0.8), cool: 1, drag: 1, gravity: 9 }; });
      this.fx.burst(count * 0.3 * n, () => ({ kind: PUFF, at, v: [dir * rand(1, speed), spread(speed * 0.4), spread(speed * 0.4)], size: [0.1, size * rand(1.2, 2.6)], life: rand(0.4, 1), tint, alpha: 0.22, drag: 2.6, gravity: 2 }));
    };
    const dust = (count: number, tint: [number, number, number], size: number) => this.fx.burst(count * n, () => ({ kind: PUFF, at, v: [dir * rand(0.5, 6), spread(4), spread(4)], size: [0.14, size * rand(0.5, 1.4)], life: rand(0.7, 1.7), tint, alpha: 0.5, drag: 2.4 }));
    if (id === 'can') wet(56, [0.42, 0.2, 0.09], 0.42, 5 + 4 * P);
    else if (id === 'melon') { wet(60, [0.72, 0.09, 0.06], 0.6, 5 + 5 * P); this.debris(at, 34 * n, dir, 6 + 5 * P, 0.09, '#d8402f'); this.debris(at, 10 * n, dir, 6, 0.03, '#2a1b16'); this.debris(at, 8 * n, dir, 6 + 4 * P, 0.07, '#4f8a3c'); }
    else if (id === 'paper') { this.debris(at, 34 * n, dir, 5 + 5 * P, 0.07, '#c8985c', 1.6); dust(8, [0.72, 0.55, 0.36], 0.5); }
    else if (id === 'wood') { this.debris(at, 32 * n, dir, 7 + 4 * P, 0.075, '#d79a5c', 3.2); dust(18, [0.75, 0.55, 0.34], 0.9); }
    else if (id === 'fridge') { this.debris(at, 26 * n, dir, 6 + 6 * P, 0.09, '#efe3c0'); this.debris(at, 16 * n, dir, 8 + 5 * P, 0.07, '#8fcabb'); dust(14, [0.9, 0.86, 0.74], 0.8); }
    else if (id === 'safe') { this.debris(at, 26 * n, dir, 6 + 7 * P, 0.1, '#a9a298'); dust(26, [0.66, 0.62, 0.56], 1.3); }
    else this.debris(at, (24 + 30 * P) * n, dir, 7 + 9 * P, 0.06 + 0.05 * P, id === 'ceramic' ? '#e9e2d3' : id === 'steel' ? '#7f8f96' : '#5b6358');
  }

  /** 彈芯低飛：衝擊波把兩邊沙地犁起成兩道牆 */
  private furrow(a: number, b: number, P: number) {
    this.every('furrow', 5 * (0.35 + P), b - a, () => { const x = rand(a, b); for (const q of [-1, 1]) this.fx.emit({ kind: PUFF, at: { x, y: -0.08, z: q * rand(0.08, 0.4) }, v: [rand(3, 12) * P, rand(1, 4.6) * P, q * rand(0.8, 3.6) * P], size: [0.12, rand(0.5, 1.3) * P + 0.08], life: rand(0.5, 1.3), tint: SAND, alpha: 0.66, drag: 2.1, gravity: 1.2 }); });
    this.every('grit', 3 * P, b - a, () => this.chips.emit({ x: rand(a, b), y: -0.05, z: spread(0.5) }, [rand(2, 9) * P, rand(2, 6) * P, spread(5) * P], 0.035, '#b98258'));
  }
  private char(x: number, r: number, a: number) {
    if (this.scorch.visible && (this.scorch.material.uniforms.uA.value as number) > a) { this.scorch.scale.x = Math.max(this.scorch.scale.x, x - this.scorch.position.x + r * 0.7); return; }
    this.scorch.visible = true; this.scorch.position.set(x, -0.012, 0.2); this.scorch.scale.set(r, 1, r * 0.7); this.scorch.material.uniforms.uA.value = a;
  }

  /** 播放一炮；動畫跑完後呼叫 hooks.end，鏡頭會停在目標前，直到 home() */
  play(shot: Shot, hooks: ShotHooks) {
    // 由揭蓋的角度直接接落去，不用先跳回原位
    const eye = this.camera.position.clone(), spot = (this.peek ? this.lookNow : this.orbit.target).clone();
    this.unpeek();
    this.camera.position.copy(eye);
    this.breakerBox?.pose(1);
    this.resetTarget();
    this.unload();
    this.stand(false);
    this.armed = false;
    this.arming = { t: this.arming?.t ?? 0, goal: 1, done: true };
    const spent = clamp(this.charge);
    this.charge = 0;
    this.speed = 1;
    this.orbit.enabled = false;
    this.frame.visible = false;
    const { gun, hit, target } = shot, model = this.target!, fx = this.fx;
    const slugId = idOf(shot.build, 'projectile')!, scale = 1.15, shape = slugSize(slugId, shot.build.slug);
    const size = (shape.len / 2) * scale; // 尖端到中心
    const slug = slugMesh(slugId, shot.build.slug);
    // 彈芯要單獨發熱，所以換成自己的材質
    const skins: T.MeshStandardMaterial[] = [];
    slug.traverse((o) => { const m = o as T.Mesh; if (m.isMesh) { const c = (m.material as T.MeshStandardMaterial).clone(); c.emissive.set('#ff5a18'); c.emissiveIntensity = 0; m.material = c; skins.push(c); } });
    const glow = (k: number) => { for (const m of skins) m.emissiveIntensity = k; };
    slug.scale.setScalar(scale);
    this.slug = slug;
    this.scene.add(slug);
    const muzzle = railLength(shot.build), P = 0.22 + 0.78 * clamp(Math.log10(gun.kinetic + 1) / 6.2);
    const mach = gun.velocity / SOUND, id = target.id, soft = isSoft(target.layers[0].material);
    const heat = soft && id !== 'wood' ? 0 : clamp(0.28 + hit.impactVelocity / 1500), bore = Math.max(0.1, shape.r * scale * 1.45);
    let phase: 'trigger' | 'rail' | 'exit' | 'pass' | 'flight' | 'near' | 'impact' | 'bounce' | 'after' = 'trigger', t = 0, layer = -1, ended = false, struck = false;
    const from = new T.Vector3(), v = new T.Vector3();
    const go = (p: typeof phase) => { phase = p; t = 0; from.copy(slug.position); };
    const finish = () => { if (!ended) { ended = true; hooks.end(); } };
    this.lookNow.copy(spot); this.look.copy(spot); this.want.copy(eye);
    const place = layout(shot.build), banks = place.cap.filter((c) => c[2]);
    slug.visible = false;

    // 深度 (mm) → 畫面 x
    const toX = (mm: number) => {
      let left = mm;
      for (let i = 0; i < target.layers.length; i++) {
        const [a, b] = model.spans[i], thick = target.layers[i].mm;
        if (left <= thick) return a + (b - a) * (left / thick);
        left -= thick;
      }
      return model.spans.at(-1)![1];
    };
    const toMm = (x: number) => {
      let mm = 0;
      for (let i = 0; i < target.layers.length; i++) {
        const [a, b] = model.spans[i];
        if (x < b) return mm + target.layers[i].mm * clamp((x - a) / (b - a));
        mm += target.layers[i].mm;
      }
      return mm;
    };
    const bounced = hit.shieldRatio !== null && hit.shieldRatio < 1, end = model.spans.at(-1)![1], back = TARGET_X + toX(hit.depth);

    const follow = () => { this.punch = 0; hooks.chase(); go('flight'); this.look.set(slug.position.x + 6, AXIS - 0.2, -0.5); this.want.set(slug.position.x - 1.6 - size, AXIS + 0.4, 1); this.cut(); };
    const camTarget = (orbit = 0) => {
      if (target.shield) { const d = 21 * this.wide(1.45); this.look.set(TARGET_X + 2.2, 5.2, 0); this.want.set(TARGET_X - d * 0.62, AXIS + 0.9, d * 0.74); return; }
      // 太長的一列裝不下，鏡頭跟着彈芯走
      const view = Math.min(end, 4.6), w = end > view ? T.MathUtils.clamp(slug.position.x - TARGET_X + 0.6, view / 2, end - view / 2) : end / 2, d = (3.9 + view * 0.66) * this.wide(1.5), a = 0.32 - orbit;
      this.look.set(TARGET_X + w, AXIS + 0.12, 0);
      this.want.set(TARGET_X + w - Math.sin(a) * d, AXIS + d * 0.16, Math.cos(a) * d);
    };

    this.update = (rt) => {
      t += rt;
      const x = slug.position.x;
      if (phase === 'trigger') {
        // ---- 按掣：全炮一黑，電容一下過放電入炮尾 ----
        const k = clamp(t / (this.calm ? 0.12 : 0.4));
        this.pace = 1;
        this.dark = ease(clamp(k / 0.2));
        this.locks?.press(k);
        if (!this.calm && k > 0.2) this.every('dump', (70 + 60 * this.rank) * (0.4 + 0.6 * spent), rt, () => { const c = banks[Math.floor(rand(banks.length))]; if (c) this.bolts.zap({ x: c[0] + spread(0.25), y: rand(0.35, 0.7), z: c[1] + 0.2 }, { x: rand(-0.25, 0.1), y: AXIS + spread(0.2), z: 0.15 }, 0.016 + 0.007 * this.rank, CYAN, 0.09, 0.14); });
        if (k > 0.35) this.flashAt({ x: -0.2, y: AXIS, z: 1 }, 20 * P * k * rand(0.6, 1.2), '#bdf3ff');
        if (k === 1) { slug.visible = true; hooks.rail(); go('rail'); }
      } else if (phase === 'rail') {
        // ---- 膛內：電漿推着彈芯走 ----
        const k = clamp(t / 0.5), d = (2.5 + muzzle * 0.42) * this.wide(1.35);
        slug.position.set(0.15 + (muzzle - 0.15) * k ** 2.6, AXIS, 0);
        this.pace = 1;
        this.look.set(muzzle * 0.72, AXIS + 0.05, 0);
        this.want.set(muzzle + d * 0.72, AXIS + 0.12 + d * 0.06, d * 0.62);
        this.punch = -5 * k;
        this.dark = 1 - ease(clamp(k / 0.5));
        M.rail.emissiveIntensity = 0.4 + k * 4 * P;
        glow(k * 2.4 * P);
        this.flashAt({ x: slug.position.x - 0.2, y: AXIS, z: 0.7 }, 5 + 22 * k * P, '#bdf3ff');
        this.trauma = Math.max(this.trauma, this.calm ? 0 : 0.15 + 0.3 * k * P);
        this.every('arc', 60, rt, () => { const bx = Math.max(0.1, slug.position.x - rand(0.05, 0.9)); this.bolts.zap({ x: bx, y: AXIS - 0.2, z: 0.12 }, { x: bx + spread(0.2), y: AXIS + 0.22, z: 0.12 }, 0.012 + 0.014 * P, CYAN, 0.08, 0.3); });
        this.every('plasma', 150 * P, rt, () => fx.emit({ kind: STREAK, at: { x: slug.position.x - 0.1, y: AXIS + spread(0.15), z: rand(0.15) }, v: [-rand(2, 9), spread(3), rand(0.5, 3)], size: [0.02, 0.005], life: rand(0.15, 0.5), heat: 1, drag: 2, gravity: 5 }));
        if (k === 1) {
          // ---- 出膛 ----
          hooks.launch();
          this.blast = true;
          const m = { x: muzzle + 0.15, y: AXIS, z: 0 };
          this.flashAt({ x: muzzle + 0.9, y: AXIS + 0.5, z: 1.4 }, 26 + 60 * P * P, '#ffb060');
          this.hit(0.45 + 0.5 * P, 0.45 + 0.4 * P, 6 * P);
          this.flare = 0.35 * P; this.iris = 0.5 + 0.5 * P;
          this.jetting = { t: 0, len: 1.4 + 6 * P, r: 0.3 + 0.75 * P, x: muzzle + 0.12 };
          this.post.shock(m, 7 * P + 2, 0.035 + 0.05 * P, 0.7);
          this.domes.pop(m, 1.6 + 4.5 * P, 0.55, 1.5);
          this.recoilV = -(2.4 + 9 * P) * (gun.forceLoad > 1 ? 1.5 : 1);
          fx.emit({ kind: GLOW, at: m, size: [1 * P, 2.2 * P], life: 0.05, hot: [6, 3.6, 1.5], cool: 2 });
          // 主火舌、四邊側焰、後拖的煙
          fx.burst(26 + 60 * P, () => { const f = rand(4, 26) * P, r = rand(0.05, 0.22); const a = rand(6.3);
            return { kind: PUFF, at: m, v: [f, Math.sin(a) * f * r, Math.cos(a) * f * r], size: [0.1 + 0.1 * P, (0.35 + 0.9 * Math.random()) * P], life: rand(0.5, 1.5), heat: 0.35 + 0.6 * Math.random() ** 0.8, cool: 5, tint: SOOT, alpha: 0.82, drag: 3.6, gravity: -0.5 }; });
          // 煙圈：一個圓環向前滾
          fx.burst(P > 0.3 ? 26 : 0, (i) => { const a = (i / 26) * Math.PI * 2, c = Math.cos(a), q = Math.sin(a); return { kind: PUFF, at: { x: m.x + 0.1, y: m.y + q * 0.28 * P, z: c * 0.28 * P }, v: [9 * P + 2, q * 3.4 * P, c * 3.4 * P], size: [0.12, rand(0.4, 0.6) * P + 0.12], life: rand(1, 1.5), heat: 0.55, cool: 4, tint: SMOKE, alpha: 0.6, drag: 2.2 }; });
          if (P > 0.45) this.hurl(m, Math.round(9 * P), 1, 15 * P, 0.1);
          fx.burst(14 + 30 * P, () => { const a = (Math.floor(rand(4)) / 4) * Math.PI * 2 + Math.PI / 4 + spread(0.3), f = rand(2, 9) * P;
            return { kind: PUFF, at: m, v: [rand(0.5, 2), Math.sin(a) * f, Math.cos(a) * f], size: [0.1, rand(0.3, 0.8) * P], life: rand(0.4, 1.1), heat: rand(0.3, 0.85), cool: 4.5, tint: SOOT, alpha: 0.7, drag: 4 }; });
          this.sparks(m, 40 + 110 * P, 1, 8 + 24 * P, 0.4, 1, 0.013);
          this.dustRing({ x: muzzle, y: 0, z: 0 }, 20 + 34 * P, 3 + 8 * P, 0.7 + P);
          this.stomp(6 + 14 * P, 1.6 + 3 * P);
          if (gun.forceLoad > 1) this.debris({ x: muzzle * 0.5, y: 0.4, z: 0.4 }, 16, 0.2, 5, 0.09, '#b4553a');
          for (let i = 0; i < 5; i++) this.bolts.zap({ x: muzzle, y: AXIS + (i % 2 ? 0.25 : -0.25), z: 0.1 }, { x: muzzle + rand(0.4, 1.8), y: AXIS + spread(1.2), z: spread(1.2) }, 0.03, CYAN, 0.16, 0.25);
          this.stop(0.06 + 0.04 * P);
          this.pace = 0.16;
          go('exit');
        }
      } else if (phase === 'exit') {
        // ---- 慢鏡：彈芯破開火球，電樞分離 ----
        const k = clamp(t / 0.62), d = 3.1 * this.wide(1.35);
        slug.position.x = from.x + size + 3.1 * (1 - (1 - k) ** 1.7);
        slug.rotation.x += rt * 5;
        this.pace = 0.16 + 0.3 * k * k;
        this.punch = 5 * P * (1 - k);
        this.look.set(slug.position.x - 0.5, AXIS, 0);
        this.want.set(slug.position.x + d * 0.55, AXIS + 0.18, d * 0.85);
        glow(0.8 - k * 0.7);
        this.every('peel', 46, rt, () => fx.emit({ kind: PUFF, at: { x: slug.position.x - size, y: AXIS + spread(0.12), z: spread(0.12) }, v: [-1, spread(1), spread(1)], size: [0.08, 0.35 * P + 0.1], life: rand(0.1, 0.3), heat: 0.8, cool: 2.5, tint: SMOKE, alpha: 0.35, drag: 2 }));
        if (!struck && k > 0.12 && slugId !== 'coin') { struck = true;
          for (const a of [0.8, 2.4, 3.9, 5.5]) this.chips.emit({ x: slug.position.x - size * 0.6, y: AXIS + Math.sin(a) * 0.12, z: Math.cos(a) * 0.12 }, [6, Math.sin(a) * 7, Math.cos(a) * 7], 0.12, '#cfd6d4', 1.9);
        }
        // 減少動態：略過急速甩鏡，直接跟在後面
        if (k === 1 && this.calm) follow();
        else if (k === 1) {
          this.punch = 0; slug.position.x = PASS_X - 15; hooks.pass(); go('pass');
          this.want.set(PASS_X, 0.3, 2.1 + 0.5 * this.wide(1)); this.look.set(PASS_X - 9, AXIS, 0); this.cut(); fx.clear(); this.brands = [];
        }
      } else if (phase === 'pass') {
        // ---- 靶道旁邊的低機位：彈芯迎面衝來，一閃而過，沙浪隨後撲到 ----
        const k = clamp(t / 0.42), was = slug.position.x;
        slug.position.x = PASS_X - 15 + 27 * k;
        slug.rotation.x += rt * 16;
        this.pace = 1;
        // 鏡頭甩過去追，永遠慢一線
        const aim = slug.position.x - 0.9 * clamp((slug.position.x - PASS_X + 4) / 4);
        this.look.set(aim, AXIS - 0.15, 0); this.lookNow.copy(this.look);
        const by = Math.exp(-(((slug.position.x - PASS_X - 1) / 3.2) ** 2));
        this.trauma = Math.max(this.trauma, this.calm ? 0 : (0.25 + 0.75 * P) * by);
        this.punch = 9 * by;
        if (was < PASS_X && slug.position.x >= PASS_X && !this.calm && mach > 1) { this.post.shock({ x: PASS_X, y: AXIS, z: 0 }, 2.5 + 3 * P, 0.03 + 0.05 * P, 0.5); this.domes.pop({ x: PASS_X, y: AXIS, z: 0 }, 1 + 2.4 * P, 0.4, 0.9); }
        this.furrow(was, slug.position.x, P);
        if (k === 1) follow();
      } else if (phase === 'flight') {
        // ---- 追尾鏡頭 ----
        const k = clamp(t / 0.55), x1 = TARGET_X - size - 3.6, w = this.wide(1);
        slug.position.x = from.x + (x1 - from.x) * (0.45 * k + 0.55 * k ** 1.8);
        slug.rotation.x += rt * 16;
        this.pace = 1;
        this.punch = 8 + 14 * P * k;
        this.look.set(slug.position.x + 6, AXIS - 0.2 + 0.2 * k, -0.7 + 0.5 * k);
        this.want.set(slug.position.x - (1.7 + size) * w ** 0.5, AXIS + 0.42 - 0.18 * k, 0.95 * w ** 0.4);
        this.camera.position.x = this.want.x + (this.camera.position.x - this.want.x) * 0.2; this.lookNow.x = this.look.x;
        this.trauma = Math.max(this.trauma, this.calm ? 0 : 0.2 + 0.28 * P * k);
        const moved = slug.position.x - x;
        this.furrow(x, slug.position.x, P);
        this.every('trail', 5, moved, () => fx.emit({ kind: PUFF, at: { x: x + rand(moved) - size, y: AXIS + spread(0.05), z: spread(0.05) }, size: [0.07, 0.3 * P], life: rand(0.25, 0.6), heat: 0.55 * P, cool: 2.4, tint: STEAM, alpha: 0.3 }));
        this.every('lines', 220, rt, () => { const a = rand(6.3), r = rand(0.7, 3.4); fx.emit({ kind: STREAK, at: { x: slug.position.x + rand(3, 16), y: Math.max(0.05, AXIS + Math.sin(a) * r), z: Math.cos(a) * r }, v: [-52, 0, 0], size: [0.008, 0.004], life: 0.24, hot: [1.1, 0.95, 0.7], cool: 0.4 }); });
        if (k === 1) { hooks.slow(); go('near'); camTarget(); this.cut(); fx.clear(); }
      } else if (phase === 'near') {
        // ---- 觸靶前一刻 ----
        const k = clamp(t / 0.32);
        slug.position.x = from.x + (TARGET_X - size - 0.02 - from.x) * k ** 1.5;
        slug.rotation.x += rt * 6;
        this.pace = 0.16;
        this.punch = -4 * k;
        camTarget();
        this.every('trail2', 40, rt, () => fx.emit({ kind: PUFF, at: { x: slug.position.x - size, y: AXIS + spread(0.05), z: spread(0.05) }, v: [-0.5, 0, 0], size: [0.07, 0.25 * P + 0.05], life: 0.12, heat: 0.6 * P, cool: 2, tint: STEAM, alpha: 0.3 }));
        if (k === 1) {
          hooks.impact();
          const m = { x: TARGET_X - 0.05, y: AXIS, z: 0.05 };
          this.flashAt({ x: TARGET_X - 1, y: AXIS + 0.3, z: 1.4 }, (soft ? 10 : 22) + (soft ? 18 : 60) * P * P, bounced ? '#ff9a70' : '#ffb870');
          this.hit(0.4 + 0.55 * P, soft ? 0.12 : 0.4 + 0.4 * P, 7 * P);
          this.flare = soft ? 0.1 : 0.28 * P; this.iris = soft ? 0.25 : 0.55 + 0.45 * P;
          if (!soft) { this.char(TARGET_X - 0.4, 1 + 2.6 * P, 0.45 + 0.4 * P); if (P > 0.4) this.hurl(m, Math.round(11 * P), -1, 13 * P, 0.11); }
          this.post.shock(m, 5 * P + 1.5, 0.03 + 0.05 * P, 0.65);
          this.dustRing({ x: TARGET_X - 0.2, y: 0, z: 0.5 }, 14 + 20 * P, 2 + 5 * P, 0.5 + 0.7 * P);
          this.stop(0.09 + 0.07 * P);
          model.pierce(-1, P);
          if (bounced) {
            model.pierce(0, P); model.shield!.ping(P);
            this.domes.pop(m, 5, 0.8, 1.6);
            this.sparks(m, 160, -1, 18, 0.95, 1, 0.024);
            fx.emit({ kind: GLOW, at: m, size: [3, 9], life: 0.4, hot: [9, 5, 2.4], cool: 2 });
            this.fire(m, 26, () => [-rand(1, 6), spread(6), spread(6)], 0.8, 0.8);
            for (let i = 0; i < 9; i++) { const a = rand(6.3), r = rand(1.5, 5); this.bolts.zap(m, { x: TARGET_X + r * r * 0.02, y: Math.max(0, AXIS + Math.sin(a) * r), z: Math.cos(a) * r }, 0.05, AMBER, 0.45, 0.16); }
            this.pace = 0.14;
            go('bounce');
            return;
          }
          if (soft) {
            this.splash(id, m, -1, P, 1);
          } else {
            // 濺射冠：熔融金屬向後反噴
            fx.emit({ kind: GLOW, at: m, size: [0.6 * P, 1.6 * P], life: 0.07, hot: [6, 3.6, 1.5], cool: 2 });
            // 濺射冠：薄薄一層白熱金屬沿面散開
            fx.burst(50 * P, () => { const a = rand(6.3), v = rand(5, 13) * P; return { kind: STREAK, at: m, v: [-rand(0.2, 2.4), Math.sin(a) * v, Math.cos(a) * v], size: [0.022, 0.004], life: rand(0.15, 0.4), heat: 1.05, cool: 1, drag: 2 }; });
            this.domes.pop(m, 1 + 2.6 * P, 0.45, 1.3);
            this.sparks(m, 50 + 110 * P, -1, 7 + 19 * P, 0.6, 1, 0.014);
            this.fire(m, 14 + 26 * P, () => [-rand(1, 9) * P, spread(6) * P, spread(6) * P], 0.35 + 0.6 * P, 0.7);
            this.splash(id, m, -1, P, 0.4);
          }
          this.pace = 0.3;
          go('impact');
        }
      } else if (phase === 'impact') {
        // ---- 穿甲：慢鏡鑽入 ----
        const far = back - TARGET_X, dur = Math.min(3.4, id === 'paper' || id === 'can' ? 0.3 + far * 0.17 : 0.8 + far * 0.42 + target.layers.length * 0.08), k = clamp(t / dur), p = hit.cleared ? k ** 1.15 : 1 - (1 - k) ** 2.4;
        const dx = far * p, mm = k === 1 ? hit.depth : Math.min(hit.depth, toMm(dx));
        this.pace = 0.3 + 0.25 * k;
        this.punch = -3 * (1 - k);
        camTarget(0.4 * k);
        slug.position.set(TARGET_X + dx - size * (hit.cleared ? 1 : 1 - 0.35 * k), AXIS, 0.03);
        slug.rotation.x += rt * 9 * (1 - k * 0.8);
        slug.scale.x = scale * (1 - 0.5 * k * (hit.cleared ? 0.6 : 1)); // 彈芯越打越短
        glow(soft ? 0.4 : 4 * heat);
        model.carve(mm, bore, heat);
        hooks.depth(mm);
        const m = { x: TARGET_X + dx, y: AXIS, z: 0.06 };
        this.ember.position.set(m.x, AXIS, 0.7);
        this.ember.intensity = soft ? 0 : 6 * heat * (0.7 + rand(0.6));
        let left = mm, now = 0;
        while (now < target.layers.length - 1 && left >= target.layers[now].mm - 1e-9) left -= target.layers[now++].mm;
        if (now !== layer) {
          if (now) {
            // 上一層被打穿：背面崩落
            const e = { x: TARGET_X + model.spans[now - 1][1], y: AXIS, z: 0.05 };
            model.pierce(now - 1, P);
            this.hit(0.25 + 0.2 * P, soft ? 0.04 : 0.16 * P, 2);
            const whole = now % target.per === 0; // 整件打穿
            if (soft) this.splash(id, e, 1, P, whole ? 0.8 : 0.3);
            else { const n = whole && target.n > 1 ? 1.3 : 0.7; this.sparks(e, (40 + 60 * P) * n, 1, 6 + 10 * P, 0.6, 1); this.splash(id, e, 1, P, 0.35 * n); fx.emit({ kind: GLOW, at: e, size: [0.6, 2 * P], life: 0.2, hot: [8, 4, 1.6] }); if (whole) this.fire(e, 8 + 14 * P, () => [rand(1, 7) * P, spread(5) * P, spread(5) * P], 0.35 + 0.5 * P, 0.7); }
            this.stop(target.layers.length > 8 ? 0.015 : 0.035);
          }
          layer = now;
          hooks.layer(now);
        }
        const fade = hit.cleared ? 1 : 1 - k * 0.85;
        if (soft) { if (id === 'wood' || id === 'melon') this.every('drill', 40 * fade, rt, () => this.debris(m, 1, -1, 4, 0.05, id === 'wood' ? '#e0b078' : '#d8402f', id === 'wood' ? 2.4 : 1)); }
        else {
          this.every('drill', (100 + 120 * P) * fade, rt, () => this.sparks(m, 1, -1, 5 + 9 * P, 0.7, 0.7 + 0.3 * heat));
          this.every('melt', 34 * heat * fade, rt, () => fx.emit({ kind: PUFF, at: { x: m.x - rand(0.3), y: AXIS + spread(0.1), z: 0.1 }, v: [-rand(0.4, 2), rand(0.3, 2), rand(0.6, 2)], size: [0.06, rand(0.25, 0.6)], life: rand(0.25, 0.7), heat: 0.75 * heat, cool: 3, tint: SMOKE, alpha: 0.4, drag: 2.4, gravity: -1.4 }));
        }
        if (k === 1) {
          if (hit.cleared) {
            hooks.burst();
            const e = { x: back, y: AXIS, z: 0.1 };
            model.pierce(target.layers.length - 1, P);
            model.shatter(P);
            this.flashAt({ x: back + 0.8, y: AXIS + 0.4, z: 1.3 }, soft ? 14 : 22 + 60 * P * P, '#ffb870');
            this.hit(0.5 + 0.5 * P, soft ? 0.08 : 0.4 + 0.4 * P, 8 * P);
            this.flare = soft ? 0.08 : 0.25 * P; this.iris = Math.max(this.iris, soft ? 0.2 : 0.5 + 0.5 * P);
            this.post.shock(e, 6 * P + 2, 0.035 + 0.045 * P, 0.7);
            this.domes.pop(e, 1.5 + 4 * P, 0.6, soft ? 0.4 : 1.4);
            if (soft) this.splash(id, e, 1, P, 1.6);
            else {
              this.sparks(e, 110 + 190 * P, 1, 9 + 22 * P, 0.7, 1.05, 0.024);
              this.fire(e, 24 + 40 * P, () => [rand(1, 14) * P, spread(8) * P, spread(8) * P], 0.5 + 0.9 * P, 1.1);
              this.char(back + 0.6, 1.2 + 2.8 * P, 0.5 + 0.4 * P); this.hurl(e, Math.round(6 + 12 * P), 1, 6 + 12 * P, 0.12);
              this.splash(id, e, 1, P, 1);
              fx.emit({ kind: GLOW, at: e, size: [0.8, 3 * P], life: 0.12, hot: [7, 4.2, 1.8], cool: 2 });
            }
            this.dustRing({ x: back, y: 0, z: 0.3 }, 18 + 26 * P, 3 + 6 * P, 0.7 + 0.8 * P);
            this.stop(0.08 + 0.06 * P);
            this.pace = 0.16;
          }
          struck = false;
          go('after');
        }
      } else if (phase === 'bounce') {
        const k = t;
        this.punch *= Math.exp(-rt * 6);
        this.pace = k < 0.45 ? 0.14 : 0.8;
        camTarget();
        slug.position.set(TARGET_X - size - 9 * k, Math.max(0.05, AXIS + 5.4 * k - 3.4 * k * k), 2.6 * k);
        slug.rotation.set(0, 0, k * 15);
        glow(Math.max(0, 4 - k * 3));
        this.every('trail2', 50, rt, () => fx.emit({ kind: PUFF, at: slug.position, size: [0.08, 0.4], life: rand(0.3, 0.8), heat: 0.5 * Math.max(0, 1 - k), tint: SMOKE, alpha: 0.4 }));
        this.every('leak', k < 1 ? 22 : 5, rt, () => { const a = rand(6.3), r = rand(0.5, 4.5); this.bolts.zap({ x: TARGET_X, y: AXIS, z: 0 }, { x: TARGET_X, y: Math.max(0, AXIS + Math.sin(a) * r), z: Math.cos(a) * r }, 0.03, AMBER, 0.12, 0.2); });
        if (k > 1.7) finish();
      } else {
        // ---- 餘波 ----
        const k = t;
        this.punch *= Math.exp(-rt * 3.5);
        this.ember.intensity *= Math.exp(-rt * 1.6);
        glow(Math.max(0, (soft ? 0.4 : 4 * heat) - k * 1.6));
        if (hit.cleared) {
          this.pace = k < 0.5 ? 0.16 + k * 0.3 : 1;
          slug.visible = slug.position.x < CLIFF_X;
          slug.position.x += rt * (k < 0.5 ? 9 : 60);
          const view = Math.min(end, 5), d = (4.6 + view * 0.7) * this.wide(1.5);
          this.look.set(TARGET_X + end + 2 + 3 * P, AXIS + 0.5, -0.8);
          this.want.set(TARGET_X + end - view * 0.5 - d * 0.62, AXIS + d * 0.24, d * 0.8);
          if (!struck && k > 1.05 && P > 0.6 && !soft) {
            struck = true;
            hooks.far();
            const c = { x: CLIFF_X - 0.6, y: AXIS + 1, z: 0 };
            this.hit(0.3, 0.2, 2);
            this.flashAt({ x: c.x - 4, y: 5, z: 3 }, 900);
            fx.emit({ kind: GLOW, at: c, size: [6, 20], life: 0.5, hot: [9, 5, 2.2], cool: 2 });
            this.post.shock(c, 22, 0.03, 0.9);
            this.fire(c, 40, () => [-rand(1, 14), rand(0, 16), spread(14)], 4, 2);
            fx.burst(50, () => ({ kind: PUFF, at: c, v: [-rand(1, 9), rand(1, 15), spread(13)], size: [1, rand(3, 7)], life: rand(1.6, 3.6), tint: SAND, alpha: 0.7, drag: 1.5 }));
            this.sparks(c, 90, -1, 34, 1, 1, 0.09);
          }
        } else {
          this.pace = 0.8;
          camTarget(0.4 + k * 0.06);
          this.every('smoulder', soft ? 0 : 16 * Math.max(0, 1 - k * 0.35), rt, () => fx.emit({ kind: PUFF, at: { x: TARGET_X + rand(0.1), y: AXIS + 0.05, z: 0.06 }, v: [-rand(0.1, 0.5), rand(0.5, 1.2), 0.1], size: [0.06, rand(0.25, 0.5)], life: rand(0.8, 1.6), heat: 0.3, cool: 5, tint: SMOKE, alpha: 0.35, drag: 0.8 }));
          if (!soft) this.every('drip', 14 * Math.max(0, 1 - k), rt, () => fx.emit({ kind: STREAK, at: { x: TARGET_X - 0.04, y: AXIS - 0.06, z: 0.06 }, v: [-rand(0.2, 1), 0, spread(0.4)], size: [0.03, 0.02], life: 0.9, heat: 0.9 * heat, gravity: 8 }));
        }
        if (k > (hit.cleared ? 1.75 : 1)) finish();
      }
      if (!v.equals(slug.position)) v.copy(slug.position);
      // 超音速才有激波錐，馬赫數越高越窄
      this.cone.visible = mach > 1 && slug.visible && (phase === 'exit' || phase === 'pass' || phase === 'flight' || phase === 'near');
      if (this.cone.visible) {
        const open = Math.min(0.9, 1 / Math.sqrt(mach * mach - 1)), chase = phase === 'flight', l = chase ? 1.1 + P : 1.8 + 2.6 * P;
        this.cone.position.set(v.x + size + 0.12, AXIS, 0);
        this.cone.scale.set(l, Math.max(0.2, l * open), Math.max(0.2, l * open));
        const u = (this.cone.material as T.ShaderMaterial).uniforms;
        u.uA.value = (0.12 + 0.3 * P) * (chase ? 0.6 : 1); u.uT.value = this.clock;
      }
      // 尾流：出膛最長，之後隨速度；觸靶就熄
      const fly = phase === 'exit' || phase === 'pass' || phase === 'flight' || phase === 'near', tr = shape.r * scale;
      this.wake.set({ x: v.x - size * 0.92, y: AXIS, z: v.z }, (phase === 'exit' ? 0.8 : 1.6) + 4 * P, tr * (0.75 + 0.4 * P) + 0.02, fly && slug.visible ? 0.25 + 0.6 * P : 0, 0.5 + 0.45 * P, this.clock, 0.16);
      // 空氣摩擦：彈尖前面一點光
      if (fly && P > 0.45) this.every('nose', 60, rt, () => fx.emit({ kind: GLOW, at: { x: v.x + size * 0.96, y: AXIS, z: 0 }, size: [tr * 2.6 + 0.12, tr * 1.6], life: 0.03, hot: [3.4 * P, 1.7 * P, 0.8 * P] }));
      if (phase !== 'after' || !hit.cleared) this.focus.set(v.x + (phase === 'flight' ? 9 : 0), AXIS, 0);
    };
    hooks.trigger();
  }

  /** 回到工作台 */
  home() {
    this.unpeek();
    this.update = null;
    this.speed = this.pace = 1;
    this.freeze = this.punch = 0;
    this.homing = true;
    this.blast = false;
    this.dark = 0;
    this.purge = this.calm ? 0 : 1.6;
    this.reset();
    if (this.slug) { dispose(this.slug); this.slug = null; }
    this.cone.visible = this.wake.mesh.visible = this.jet.mesh.visible = false;
    this.jetting.t = 9; this.iris = 0; this.brands = [];
    this.ember.intensity = 0;
    this.fx.clear();
    this.resetTarget();
    this.frameHome(false);
    // 太遠就直接切回去，不用拖着鏡頭飛
    this.look.y += 0.2;
    this.want.multiplyScalar(1.12);
    this.cut();
    this.frameHome(false);
    if (this.calm) this.arrive();
  }
  private arrive() {
    this.homing = false;
    this.frameHome(true);
    this.orbit.enabled = true;
    this.frame.visible = true;
  }

  /** 前進一格；real 是現實秒數 */
  step(real: number) {
    this.clock += real;
    const time = this.clock, rt0 = real * this.speed;
    let rt = rt0;
    if (this.freeze > 0) { this.freeze -= rt0; rt = 0; }
    const dt = rt ? rt * this.pace : rt0 * 0.02;
    this.update?.(rt);

    // ---- 鏡頭 ----
    if (this.update || this.homing) {
      const k = this.calm && this.update ? 1 : 1 - Math.exp(-rt0 * (this.homing ? 4.5 : 9));
      this.camera.position.lerp(this.want, k);
      this.lookNow.lerp(this.look, k);
      this.camera.lookAt(this.lookNow);
      if (this.homing && this.camera.position.distanceTo(this.want) < 0.06) this.arrive();
    } else if (this.peek) {
      // 走得比動作稍早，完成之前已經開始轉回來；一開始充電就即刻返回
      const c = this.peek, w = this.toggle, busy = !!w && !w.tripped && w.goal > 0 && (w.t < 1 || this.sinceBreaker < 0.75) && this.charge < 0.02;
      const on = c.at === 'muzzle' ? this.armed && !c.off : c.at === 'switch' ? busy : !!this.round && this.round.t < 0.9, k = ease(c.k = clamp(c.k + (on ? 2.4 : -2.2) * real));
      if (on) { const to = this.closeUp(c.at), f = 1 - Math.exp(-real * 7); c.eye.lerp(to.eye, f); c.spot.lerp(to.spot, f); }
      this.camera.position.lerpVectors(c.pos, c.spot, k);
      this.lookNow.lerpVectors(c.look, c.eye, k);
      this.camera.lookAt(this.lookNow);
      if (!on && c.k === 0) this.unpeek();
    } else this.orbit.update();
    const q = clamp(this.charge, 0, 1.4), pull = this.update || this.calm ? 0 : clamp(q) ** 2;
    if (!this.update) this.punch = -6 * pull - (this.armed && !this.calm ? 3 : 0);
    const fov = this.fov + this.punch;
    if (Math.abs(this.camera.fov - fov) > 0.02) { this.camera.fov += (fov - this.camera.fov) * (1 - Math.exp(-real * 14)); this.camera.updateProjectionMatrix(); }
    if (pull) this.trauma = Math.max(this.trauma, 0.32 * pull + (q > 1 ? 0.14 : 0));
    // 震動用平滑雜訊，比逐格隨機更像真鏡頭
    const keep = this.camera.position.clone(), a = this.trauma ** 2;
    if (a > 0.0005) {
      const d = this.camera.position.distanceTo(this.lookNow), n = (f: number, o: number) => Math.sin(time * f + o) * 0.6 + Math.sin(time * f * 1.73 + o * 2.1) * 0.4;
      this.camera.position.x += n(47, 1) * a * 0.028 * d; this.camera.position.y += n(53, 4) * a * 0.028 * d;
      this.camera.rotateZ(n(39, 7) * a * 0.045); this.camera.rotateX(n(61, 2) * a * 0.014);
    }
    this.trauma *= Math.exp(-rt0 * 3.4);

    // 陰影跟着鏡頭焦點
    const focus = this.update || this.homing || this.peek ? this.lookNow.x : this.orbit.target.x;
    this.sun.target.position.set(focus, 0, 0);
    this.sun.position.set(focus - 9, 10, 9);

    // ---- 炮身 ----
    this.recoilV += (-150 * this.recoil - 13 * this.recoilV) * Math.min(0.03, dt);
    this.recoil += this.recoilV * Math.min(0.03, dt);
    // 炮管沿托架後座，底盤只食一部分，再輕輕抬頭
    const slide = Math.max(-0.34, Math.min(0.06, (this.recoil * 0.62) / SCALE)), tube = this.slots.get('rail');
    this.gun.position.x = this.recoil - slide * SCALE;
    this.gun.rotation.z = -this.recoil * 0.035;
    if (tube) tube.position.x = slide;
    this.loader?.slide(slide); this.locks?.slide(slide);
    // 返到工作台：炮尾排走餘煙
    if (this.purge > 0 && !this.update) {
      this.purge -= real;
      this.every('purge', 26, real, () => { const s = rand() < 0.5 ? 1 : -1; this.fx.emit({ kind: PUFF, at: { x: -0.32, y: AXIS + spread(0.15), z: s * 0.2 }, v: [-rand(0.2, 0.9), rand(0.1, 0.7), s * rand(0.5, 1.6)], size: [0.05, rand(0.2, 0.45)], life: rand(0.6, 1.3), tint: SMOKE, alpha: 0.35, drag: 2 }); });
    }
    if (!this.update) M.rail.emissiveIntensity = Math.max(clamp(q) ** 2 * 0.7, M.rail.emissiveIntensity - real * 0.9);
    this.flash.intensity *= Math.exp(-dt * 9 - rt0 * 5);
    M.lamp.emissiveIntensity = 0.05 + this.lamp * 1.1 + q * 4 + (q > 1 ? rand(3) : 0);
    this.gun.traverse((o) => { if (o.userData.spin) o.rotation.z += dt * (1 + this.lit * 9 + q * 30); });
    this.ceremony(real);
    this.fumes(real);
    this.skins(dt, real, q);
    this.gauge(real);
    if (!this.update) this.charging(q, real);
    if (this.pop) {
      this.pop.t += real * 3.2;
      const p = clamp(this.pop.t);
      this.pop.o.scale.setScalar(p < 1 ? 1 + Math.sin(p * Math.PI) * 0.14 * (1 - p) - (1 - ease(p)) * 0.35 : 1);
      if (p === 1) { this.pop = null; if (!this.update) this.select(this.selected); }
    }

    // ---- 特效與畫面 ----
    this.target?.update(dt, time);
    this.smoulder(dt);
    const j = this.jetting, jk = (j.t += dt) / 0.16;
    this.jet.set({ x: j.x, y: AXIS, z: 0 }, j.len * (0.25 + 0.75 * ease(clamp(jk * 4))), j.r * (0.7 + 0.6 * clamp(jk)), jk < 1 ? 1 : 0, 1 - 0.45 * clamp(jk), this.clock, 0.05 + 0.75 * clamp(jk) ** 1.6);
    this.fx.update(dt);
    this.chips.update(dt);
    this.bolts.update(real, this.camera);
    this.domes.update(rt0 * Math.max(0.35, this.pace));
    this.flare *= Math.exp(-rt0 * 5);
    this.white *= Math.exp(-real * 34);
    this.iris *= Math.exp(-rt0 * 1.9);
    const dim = (1 - 0.5 * clamp(q) ** 1.3) * (this.armed && !this.update ? 0.72 : 1) * (1 - 0.66 * this.dark), p = this.post;
    p.exposure = dim * (this.calm ? 1 : 1 - 0.52 * clamp(this.iris)) + this.flare * 0.2;
    this.fx.light = 0.8;
    p.vignette = 0.28 + 0.5 * clamp(q) + (this.update ? 0.18 : 0);
    p.white = this.white;
    const speeding = this.update ? clamp(this.punch / 12) : 0;
    p.blur = this.calm ? 0 : Math.min(0.32, speeding * 0.1 + this.flare * 0.16 + pull * 0.02);
    p.split = this.calm ? 0 : 0.012 * pull + 0.05 * this.flare + 0.02 * a + 0.012 * speeding;
    const c = (this.update ? this.focus : new T.Vector3(0.3, AXIS, 0)).clone().project(this.camera);
    p.center.set(clamp(c.x / 2 + 0.5), clamp(c.y / 2 + 0.5));
    p.render(real);
    this.camera.position.copy(keep); // 震動只影響畫面，不影響鏡頭真正位置
  }

  /** 電量燈、電壓錶和電容本身的反應 */
  private gauge(real: number) {
    const q = this.charge, caps = this.slots.get('cap'), at = this.build && layout(this.build), rising = q > this.lastCharge + 1e-5;
    this.lastCharge = q;
    const n = this.meter?.show(q, real, this.clock) ?? 0;
    if (n > this.filled && q > 0) {
      this.onCell(n);
      if (n === FULL && !this.calm) { this.trauma = Math.max(this.trauma, 0.22); this.capsAt(at, (p) => this.fx.emit({ kind: GLOW, at: p, size: [0.7, 0.15], life: 0.3, hot: [0.9, 2.6, 2.8] })); }
    }
    this.filled = n;
    const hot = this.meter ? clamp((q - 1) / (this.meter.limit - 1)) : 0;
    // 越滿震得越密；過充就明顯搖
    if (caps) caps.position.set(this.calm ? 0 : Math.sin(this.clock * 83) * (0.003 * clamp(q) ** 3 + 0.014 * hot), this.calm ? 0 : Math.abs(Math.sin(this.clock * 67)) * 0.02 * hot, 0);
    if (this.calm || !at) return;
    // 充緊電時，光點不停由電源沿電纜送過來
    if (rising && this.route.length) this.every('flow', 26, real, () => {
      const i = Math.floor(((this.clock * 1.7 + rand(0.12)) % 1) * this.route.length);
      this.fx.emit({ kind: GLOW, at: this.route[i], size: [0.09 + 0.04 * this.rank, 0.03], life: 0.2, hot: [0.6, 1.7, 2] });
    });
    if (q > 1) this.capsAt(at, (p, i) => this.every('fumecap' + i, 3 + 13 * hot, real, () => this.fx.emit({ kind: PUFF, at: { x: p.x + spread(0.15), y: p.y + 0.15, z: p.z }, v: [spread(0.15), rand(0.4, 0.9), rand(0.05, 0.3)], size: [0.05, rand(0.2, 0.4)], life: rand(0.6, 1.2), tint: hot > 0.6 ? SMOKE : STEAM, alpha: 0.22 + 0.2 * hot, drag: 1.4 })));
  }
  private lastCharge = 0;
  /** 逐列電容正面的位置，最多八列 */
  private capsAt(at: ReturnType<typeof layout> | null, run: (p: V, i: number) => void) {
    if (!at || !this.build) return;
    const deck = !!idOf(this.build, 'frame');
    [...new Set(at.cap.filter((c) => c[2]).map((c) => c[0]))].slice(0, 8).forEach((x, i) => run({ x, y: deck ? 0.45 : 0.55, z: deck ? 0.62 : 0.35 }, i));
  }

  /** 充電：電弧、吸入的能量、浮起的碎石 */
  private charging(q: number, real: number) {
    const peb = this.pebbles!, at = this.build && layout(this.build), len = this.build ? railLength(this.build) : 1.8, m = new T.Matrix4(), rot = new T.Quaternion(), e = new T.Euler();
    peb.at.forEach((p, i) => {
      const goal = q > 0.3 ? (q - 0.3) * (0.4 + p.s * 14) + Math.sin(this.clock * 3 + p.r) * 0.04 : 0;
      p.y += (goal - p.y) * (1 - Math.exp(-real * (goal ? 3 : 14)));
      m.compose(new T.Vector3(p.x * (len + 2) - 1, 0.02 + p.y, p.z + (p.z > 0 ? 0.7 : -0.7)), rot.setFromEuler(e.set(p.r + p.y * 5, p.r * 2 + p.y * 3, 0)), new T.Vector3(p.s, p.s, p.s));
      peb.mesh.setMatrixAt(i, m);
    });
    peb.mesh.instanceMatrix.needsUpdate = true;
    const hot = M.rail.emissiveIntensity;
    if (q < 0.03) { if (hot > 0.15) this.every('smoke', 9, real, () => this.fx.emit({ kind: PUFF, at: { x: len - rand(0.3), y: AXIS + 0.2, z: 0 }, v: [0.1, rand(0.4, 0.9), spread(0.1)], size: [0.08, 0.5], life: 1.6, tint: STEAM, alpha: 0.3 })); return; }
    const color: [number, number, number] = q > 1 ? AMBER : CYAN, power = clamp(q);
    this.every('suck', 90 * power, real, () => { const a = rand(6.3), b = rand(-0.3, 1.2), r = rand(1.4, 3), tx = rand(len * 0.5), dir: V = { x: Math.cos(a) * Math.cos(b), y: Math.sin(b), z: Math.sin(a) * Math.cos(b) }, s = r / 0.45;
      this.fx.emit({ kind: STREAK, at: { x: tx + dir.x * r, y: Math.max(0.1, AXIS + dir.y * r), z: dir.z * r }, v: [-dir.x * s, -dir.y * s, -dir.z * s], size: [0.014, 0.006], life: 0.42, hot: color, cool: 0.5 }); });
    this.every('arc', 34 * power ** 2 + (q > 1 ? 40 : 0), real, () => { const x = rand(0.05, 0.95) * len * power; this.bolts.zap({ x, y: AXIS - 0.2, z: 0.13 }, { x: x + spread(0.4), y: AXIS + 0.22, z: 0.13 }, 0.012 + 0.012 * power, color, 0.09, 0.3); });
    if (at && q > 0.45) this.every('feed', 9 * power + (q > 1 ? 14 : 0), real, () => { const c = at.cap[Math.floor(rand(at.cap.length))]; this.bolts.zap({ x: c[0] + spread(0.3), y: rand(0.4, 0.75), z: c[1] }, { x: rand(0.2), y: AXIS + spread(0.2), z: 0.1 }, 0.024, color, 0.12, 0.12); });
    if (q > 1) this.every('leak', 60, real, () => this.sparks({ x: rand(len), y: AXIS, z: 0.15 }, 1, rand() < 0.5 ? -1 : 1, 5, 1, 0.8));
    this.flashAt({ x: 0.3, y: AXIS + 0.2, z: 1.2 }, 11 * power ** 2 * rand(0.75, 1.1), q > 1 ? '#ff9a50' : '#8fecff');
    if (power > 0.6) this.every('glow', 14, real, () => this.fx.emit({ kind: GLOW, at: { x: 0.15, y: AXIS, z: 0.15 }, size: [0.3, 0.7 * power], life: 0.16, hot: [color[0] * 0.3, color[1] * 0.3, color[2] * 0.3] }));
  }
}
