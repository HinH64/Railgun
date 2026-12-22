import * as T from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { SLOTS, idOf, type Build, type Slot } from '../sim/parts';
import type { Shot } from '../sim/game';
import type { Target } from '../sim/targets';
import { AXIS, buildCables, buildSlot, layout, railLength, slotKey, slugMesh, slugSize } from './gun';
import { M, box, cyl, dispose } from './kit';
import { buildTarget, type TargetModel } from './target';

const TARGET_X = 44;
const SKY = '#f1dcbd';
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ease = (x: number) => x * x * (3 - 2 * x);

interface Bit { mesh: T.Mesh; v: T.Vector3; spin: T.Vector3; life: number; max: number; gravity: number; grow: number }
export interface ShotHooks { launch(): void; impact(): void; depth(mm: number): void; layer(index: number): void; end(): void }

export class Stage {
  onPick: (slot: Slot) => void = () => {};
  private renderer: T.WebGLRenderer;
  private scene = new T.Scene();
  private camera = new T.PerspectiveCamera(38, 1, 0.1, 400);
  private orbit: OrbitControls;
  private gun = new T.Group();
  private slots = new Map<Slot, T.Group>();
  private cables: T.Group | null = null;
  private frame: T.Group;
  private endTimer = 0;
  private target: TargetModel | null = null;
  private targetDef: Target | null = null;
  private build: Build | null = null;
  private selected: Slot | null = 'cap';
  private bits: Bit[] = [];
  private flash = new T.PointLight('#ffd9a0', 0, 40, 1.4);
  private arc: T.Line;
  private update: ((dt: number) => void) | null = null;
  private homing = false;
  private recoil = 0;
  private shakeAmt = 0;
  private look = new T.Vector3();
  private lookNow = new T.Vector3(0, 1, 0);
  private want = new T.Vector3();
  private slug: T.Object3D | null = null;
  private trail: T.Mesh;
  private falling: { o: T.Object3D; v: T.Vector3; w: T.Vector3 }[] = [];
  private pop: { o: T.Object3D; t: number } | null = null;
  private calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  /** 0..1.2，充電時的亮度 */
  charge = 0;
  /** 快轉 */
  speed = 1;

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new T.WebGLRenderer({ canvas, antialias: true });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = T.PCFShadowMap;
    this.renderer.toneMapping = T.NeutralToneMapping;
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    this.scene.background = new T.Color(SKY);
    this.scene.fog = new T.Fog(SKY, 40, 190);

    this.scene.add(new T.HemisphereLight('#fff3df', '#b98a5e', 1.5));
    const sun = new T.DirectionalLight('#fff0d2', 2.6);
    sun.position.set(-7, 13, 9);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, near: 1, far: 45 });
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.03;
    this.sun = sun;
    this.scene.add(sun, sun.target, this.flash);

    this.scenery();
    this.scene.add(this.gun);

    this.frame = new T.Group();
    this.scene.add(this.frame);

    this.arc = new T.Line(new T.BufferGeometry().setAttribute('position', new T.BufferAttribute(new Float32Array(14 * 3), 3)), new T.LineBasicMaterial({ color: '#fff6d8' }));
    this.arc.frustumCulled = false;
    this.arc.visible = false;
    this.trail = new T.Mesh(new T.ConeGeometry(0.16, 1, 10, 1, true).rotateZ(Math.PI / 2).translate(-0.5, 0, 0), new T.MeshBasicMaterial({ color: '#fff0cf', transparent: true, opacity: 0.7, depthWrite: false }));
    this.trail.visible = false;
    this.scene.add(this.arc, this.trail);

    this.orbit = new OrbitControls(this.camera, canvas);
    this.orbit.enablePan = false;
    this.orbit.enableDamping = true;
    this.orbit.maxPolarAngle = 1.5;
    this.orbit.minPolarAngle = 0.5;
    this.orbit.minDistance = 4;
    this.orbit.target.set(0, 0.95, 0);
    this.camera.position.set(3.4, 4.6, 10.5);

    let down: [number, number] | null = null;
    canvas.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
    canvas.addEventListener('pointerup', (e) => {
      if (down && !this.update && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 6) this.pick(e);
      down = null;
    });
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement!);
    this.resize();
    let last = performance.now();
    this.renderer.setAnimationLoop((now) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      this.tick(dt * this.speed, now / 1000);
    });
  }
  private sun: T.DirectionalLight;
  private pad = new T.Group();

  private scenery() {
    const ground = new T.Mesh(new T.CircleGeometry(230, 48).rotateX(-Math.PI / 2), new T.MeshStandardMaterial({ color: '#dcb482', roughness: 1 }));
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
    // 遠山：越遠越淡
    const far = [['#dcae84', 120], ['#e4c09b', 155], ['#ebd0ae', 190]] as const;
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

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas.parentElement!;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.orbit.maxDistance = 30 * this.wide();
    if (!this.update && !this.homing) this.frameHome(true);
  }
  /** 直向畫面要退後一點才裝得下 */
  private wide() { return Math.max(1, 1.75 / this.camera.aspect); }
  private homePose() {
    const at = this.build ? layout(this.build) : { left: -4, right: 2 }, cx = (at.left + at.right) / 2, d = (4.6 + (at.right - at.left) * 0.88) * this.wide();
    return { look: new T.Vector3(cx, 1.25, 0), pos: new T.Vector3(cx - d * 0.3, 0.95 + d * 0.2, d * 0.9) };
  }
  private frameHome(snap: boolean) {
    const { look, pos } = this.homePose();
    if (snap) { this.orbit.target.copy(look); this.camera.position.copy(pos); this.lookNow.copy(look); }
    this.look.copy(look);
    this.want.copy(pos);
  }

  setBuild(build: Build) {
    const prev = this.build;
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
    this.select(this.selected);
  }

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
    if (this.targetDef === t && !this.falling.length) return;
    this.targetDef = t;
    this.resetTarget();
  }
  private resetTarget() {
    if (this.target) dispose(this.target.group);
    this.falling = [];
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

  private spark(at: T.Vector3, n: number, dir: number, color: T.Material, power: number, size = 0.06) {
    if (this.bits.length > 260) return;
    for (let i = 0; i < n; i++) {
      const m = new T.Mesh(sparkGeo, color);
      m.scale.setScalar(size * (0.5 + Math.random()));
      m.position.copy(at);
      this.scene.add(m);
      const life = 0.35 + Math.random() * 0.7;
      this.bits.push({ mesh: m, v: new T.Vector3((dir + (Math.random() - 0.5) * 1.1) * power, (Math.random() - 0.25) * power, (Math.random() * 0.9) * power), spin: new T.Vector3(Math.random() * 9, Math.random() * 9, 0), life, max: life, gravity: 9, grow: 0 });
    }
  }
  private puff(at: T.Vector3, n: number, mat: T.Material, spread: number, size: number) {
    for (let i = 0; i < n; i++) {
      const m = new T.Mesh(puffGeo, mat);
      m.scale.setScalar(size * (0.5 + Math.random() * 0.7));
      m.position.copy(at);
      this.scene.add(m);
      const life = 0.8 + Math.random() * 0.8;
      this.bits.push({ mesh: m, v: new T.Vector3((Math.random() - 0.3) * spread, Math.random() * spread * 0.6, (Math.random() - 0.5) * spread), spin: new T.Vector3(), life, max: life, gravity: -0.4, grow: size });
    }
  }

  /** 播放一炮；動畫跑完後呼叫 hooks.end，鏡頭會停在目標前，直到 home() */
  play(shot: Shot, hooks: ShotHooks) {
    this.resetTarget();
    this.speed = 1;
    this.orbit.enabled = false;
    this.frame.visible = false;
    const { gun, hit, target } = shot, model = this.target!;
    const slugId = idOf(shot.build, 'projectile')!, scale = 1.15;
    const size = (slugSize(slugId, shot.build.slug).len / 2) * scale; // 尖端到中心
    const slug = slugMesh(slugId, shot.build.slug);
    slug.scale.setScalar(scale);
    this.slug = slug;
    this.scene.add(slug);
    const muzzle = railLength(shot.build), power = clamp(Math.log10(gun.kinetic + 1) / 6.2);
    let phase: 'launch' | 'flight' | 'impact' | 'after' = 'launch', t = 0, layer = -1, spin = 0;
    const v = new T.Vector3();
    const tip = () => v.set(slug.position.x + size, AXIS, 0.05);
    this.lookNow.copy(this.orbit.target);
    this.charge = 0;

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
    const bounced = hit.shieldRatio !== null && hit.shieldRatio < 1;
    const travel = toX(hit.depth), end = model.spans.at(-1)![1];
    const impactTime = 0.7 + target.layers.length * 0.28;

    const cams = {
      impact: () => { const w = end * 0.5, d = (target.shield ? 25 : 5.2 + end * 0.75) * Math.max(1, 1.45 / this.camera.aspect);
        this.look.set(TARGET_X + (target.shield ? 2.5 : w), target.shield ? 6 : AXIS + 0.2, 0);
        this.want.set(TARGET_X + (target.shield ? -d * 0.55 : w - d * 0.2), AXIS + d * (target.shield ? 0.06 : 0.17), d * (target.shield ? 0.8 : 0.95)); },
    };

    this.update = (dt) => {
      t += dt;
      if (phase === 'launch') {
        const k = clamp(t / 0.6);
        slug.position.set(0.15 + (muzzle - 0.15) * k * k, AXIS, 0);
        M.rail.emissiveIntensity = k * 1.1;
        this.look.set(muzzle * 0.6, AXIS, 0);
        const d = (3.6 + muzzle * 0.7) * Math.max(1, 1.3 / this.camera.aspect);
        this.want.set(muzzle + d * 0.45, AXIS + d * 0.25, d * 0.8);
        if (Math.random() < 0.7) this.spark(v.set(slug.position.x, AXIS - 0.1, 0.12), 2, -0.6, sparkMat, 1 + 3 * power, 0.05);
        if (k === 1) {
          phase = 'flight'; t = 0;
          hooks.launch();
          this.flash.position.set(muzzle + 0.4, AXIS, 0.6);
          this.flash.intensity = 60 + 340 * power;
          this.puff(v.set(muzzle + 0.2, AXIS, 0), 6 + Math.round(16 * power), smokeMat, 1.2 + 3.2 * power, 0.12 + 0.3 * power);
          this.spark(v, 10 + Math.round(26 * power), 1, sparkMat, 3 + 7 * power, 0.07);
          this.recoil = 0.12 + 0.35 * power;
          this.shake(0.05 + 0.22 * power + (gun.forceLoad > 1 ? 0.12 : 0));
          if (gun.forceLoad > 1) this.spark(v.set(muzzle * 0.5, 0.5, 0.3), 14, 0, M.brick, 3.5, 0.12);
          if (gun.currentLoad > 1) this.spark(v.set(muzzle * 0.8, AXIS, 0.2), 18, 0.2, sparkMat, 4, 0.08);
          this.trail.visible = true;
        }
      } else if (phase === 'flight') {
        const k = clamp(t / 0.85), x0 = muzzle, x1 = TARGET_X - size - 0.02;
        slug.position.set(x0 + (x1 - x0) * k, AXIS, 0);
        this.trail.position.copy(slug.position);
        this.trail.scale.set(2 + 7 * power, 0.5 + 0.6 * power, 0.5 + 0.6 * power);
        if (k < 0.62) {
          this.look.set(slug.position.x + 1.5, AXIS, 0);
          this.want.set(slug.position.x - 1.5, AXIS + 1.1, 5.4);
        } else cams.impact();
        if (k === 1) {
          phase = 'impact'; t = 0;
          this.trail.visible = false;
          hooks.impact();
          this.flash.position.set(TARGET_X - 0.4, AXIS, 1.2);
          this.flash.intensity = 8 + 40 * power;
          this.shake(0.04 + 0.16 * power);
          this.spark(tip(), 8 + Math.round(24 * power), -0.9, sparkMat, 2 + 5 * power, 0.07);
          if (bounced) { model.shield!.ping(); this.puff(tip(), 5, smokeMat, 2, 0.12); }
        }
      } else if (phase === 'impact') {
        cams.impact();
        if (bounced) {
          slug.position.set(TARGET_X - size - 5 * t, Math.max(0.05, AXIS + 3.4 * t - 5.5 * t * t), 1.6 * t);
          slug.rotation.set(0, 0, (spin += dt * 14));
          if (t > 1.3) { phase = 'after'; t = 0; hooks.end(); }
          return;
        }
        const k = clamp(t / impactTime), p = hit.cleared ? k : 1 - (1 - k) ** 2.2;
        const mm = hit.depth * p, x = toX(mm);
        slug.position.x = TARGET_X + x - size * (hit.cleared ? 1 : 1 - 0.35 * k);
        slug.position.z = 0.04;
        // 彈芯越打越短
        slug.scale.x = scale * (1 - 0.5 * k * (hit.cleared ? 0.6 : 1));
        model.carve(mm);
        hooks.depth(mm);
        let left = mm, now = 0;
        while (now < target.layers.length - 1 && left >= target.layers[now].mm - 1e-9) left -= target.layers[now++].mm;
        if (now !== layer) { layer = now; hooks.layer(now); this.shake(0.03 + 0.05 * power); }
        if (Math.random() < 0.75) this.spark(v.set(TARGET_X + x, AXIS, 0.08), 2, -0.5, target.id === 'wood' ? M.wood : sparkMat, 1.4 + 2.6 * power, 0.055);
        if (k === 1) {
          phase = 'after'; t = 0;
          if (hit.cleared) {
            this.shake(0.1 + 0.2 * power);
            this.puff(v.set(TARGET_X + travel, AXIS, 0.2), 8, smokeMat, 2.4, 0.22);
            this.spark(v, 24, 0.9, target.id === 'wood' ? M.wood : sparkMat, 3 + 5 * power, 0.1);
            model.carve(0);
            const kick = target.id === 'can' ? 1.6 : 0.5 + power;
            model.pieces.forEach((o, i) => this.falling.push({ o, v: new T.Vector3(kick * (1.2 + i * 0.7), 2 + kick * 1.2, -0.5 - Math.random()), w: new T.Vector3(-0.6 * Math.random(), 0, -(0.6 + 0.5 * i) * (target.id === 'can' ? 4 : 1)) }));
          } else this.puff(v.set(TARGET_X + x, AXIS, 0.2), 3, smokeMat, 0.8, 0.12);
          // 讓玩家先看清目標，再彈出結果
          this.endTimer = window.setTimeout(hooks.end, 750);
        }
      } else if (hit.cleared && slug.visible) {
        slug.position.x += dt * 26;
        if (slug.position.x > TARGET_X + 40) slug.visible = false;
      }
    };
  }

  /** 回到工作台 */
  home() {
    clearTimeout(this.endTimer);
    this.update = null;
    this.speed = 1;
    this.homing = true;
    if (this.slug) { dispose(this.slug); this.slug = null; }
    this.trail.visible = false;
    this.resetTarget();
    this.frameHome(false);
    if (this.calm) this.arrive();
  }
  private arrive() {
    this.homing = false;
    this.frameHome(true);
    this.orbit.enabled = true;
    this.frame.visible = true;
  }

  private shake(a: number) { if (!this.calm) this.shakeAmt = Math.min(0.4, this.shakeAmt + a); }

  private tick(dt: number, time: number) {
    this.update?.(dt);
    // 鏡頭
    if (this.update || this.homing) {
      const k = this.calm && this.update ? 1 : 1 - Math.exp(-dt * (this.homing ? 5 : 9));
      const far = this.camera.position.distanceTo(this.want) > 22;
      this.camera.position.lerp(this.want, far ? Math.min(1, k * 1.7) : k);
      this.lookNow.lerp(this.look, far ? Math.min(1, k * 1.7) : k);
      this.camera.lookAt(this.lookNow);
      if (this.homing && this.camera.position.distanceTo(this.want) < 0.06) this.arrive();
    } else this.orbit.update();
    if (this.shakeAmt > 0.002) {
      this.camera.position.x += (Math.random() - 0.5) * this.shakeAmt;
      this.camera.position.y += (Math.random() - 0.5) * this.shakeAmt;
      this.shakeAmt *= Math.exp(-dt * 7);
    }
    // 陰影跟着鏡頭焦點
    const focus = this.update || this.homing ? this.lookNow.x : this.orbit.target.x;
    this.sun.target.position.set(focus, 0, 0);
    this.sun.position.set(focus - 7, 13, 9);

    this.recoil *= Math.exp(-dt * 8);
    this.gun.position.x = -this.recoil;
    if (!this.update) M.rail.emissiveIntensity = Math.max(0, M.rail.emissiveIntensity - dt * 0.6);
    this.flash.intensity *= Math.exp(-dt * 11);
    const q = clamp(this.charge, 0, 1.2);
    M.lamp.emissiveIntensity = 0.15 + q * 1.9 + (q > 1 ? Math.random() * 1.2 : 0);
    this.arc.visible = q > 0.25 && !this.update && Math.random() < q;
    if (this.arc.visible) {
      const a = this.arc.geometry.attributes.position as T.BufferAttribute, x = 0.1 + Math.random() * 0.8 * (this.build ? railLength(this.build) : 1) * q;
      for (let i = 0; i < 14; i++) { const f = i / 13; a.setXYZ(i, x + (Math.random() - 0.5) * 0.14, AXIS - 0.16 + f * 0.32, 0.12 + Math.random() * 0.1); }
      a.needsUpdate = true;
    }
    if (q > 0.02 && !this.update) this.shakeAmt = Math.max(this.shakeAmt, this.calm ? 0 : Math.max(0, q - 0.6) * 0.03);

    this.gun.traverse((o) => { if (o.userData.spin) o.rotation.z += dt * (6 + q * 20); });
    if (this.pop) {
      this.pop.t += dt * 3.2;
      const p = clamp(this.pop.t);
      this.pop.o.scale.setScalar(p < 1 ? 1 + Math.sin(p * Math.PI) * 0.14 * (1 - p) - (1 - ease(p)) * 0.35 : 1);
      if (p === 1) { this.pop = null; this.select(this.selected); }
    }
    if (this.target) {
      this.target.shield?.update(dt, time);
      for (const o of this.target.group.children) if (o.userData.hover) { o.position.y = 0.4 + Math.sin(time * 0.8) * 0.25; o.rotation.y = Math.sin(time * 0.25) * 0.3; }
    }
    for (const f of this.falling) {
      f.v.y -= 9.8 * dt;
      f.o.position.addScaledVector(f.v, dt);
      f.o.rotation.x += f.w.x * dt; f.o.rotation.z += f.w.z * dt;
      if (f.o.position.y < -0.9) { f.o.position.y = -0.9; f.v.multiplyScalar(0); f.w.multiplyScalar(0); }
    }
    this.bits = this.bits.filter((b) => {
      b.life -= dt;
      if (b.life <= 0) { b.mesh.removeFromParent(); return false; }
      b.v.y -= b.gravity * dt;
      b.v.multiplyScalar(Math.exp(-dt * (b.grow ? 2.4 : 0.8)));
      b.mesh.position.addScaledVector(b.v, dt);
      b.mesh.rotation.x += b.spin.x * dt; b.mesh.rotation.y += b.spin.y * dt;
      if (b.grow) b.mesh.scale.setScalar(b.grow * (0.6 + 1.6 * Math.sin((b.life / b.max) * Math.PI)));
      else if (b.life < 0.2) b.mesh.scale.multiplyScalar(0.86);
      if (b.mesh.position.y < -0.1 && !b.grow) { b.mesh.position.y = -0.1; b.v.y *= -0.35; }
      return true;
    });
    this.renderer.render(this.scene, this.camera);
  }
}

const sparkGeo = new T.BoxGeometry(1, 1, 1);
const puffGeo = new T.IcosahedronGeometry(1, 0);
const sparkMat = new T.MeshBasicMaterial({ color: '#ffb347' });
const smokeMat = new T.MeshStandardMaterial({ color: '#fff4e2', roughness: 1, flatShading: true });
