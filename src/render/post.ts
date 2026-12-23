// 後期處理：光暈、衝擊波扭曲、徑向模糊、色散、曝光。慢機會自動逐級降低質素。
import * as T from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

interface Shock { at: T.Vector3; age: number; life: number; r: number; a: number }

export class Post {
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private lens: ShaderPass;
  private shocks: Shock[] = [];
  private level = 0;
  private slow = 0;
  private size: [number, number] = [1, 1];
  private readonly best: number;
  /** 徑向模糊強度與中心（畫面 0..1） */
  blur = 0;
  center = new T.Vector2(0.5, 0.5);
  /** 色散 */
  split = 0;
  exposure = 1;
  vignette = 0.25;
  /** 1 = 全白 */
  white = 0;

  constructor(private renderer: T.WebGLRenderer, scene: T.Scene, private camera: T.PerspectiveCamera) {
    this.best = Math.min(matchMedia('(pointer: coarse)').matches ? 1.75 : 2, devicePixelRatio);
    this.composer = new EffectComposer(renderer, new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, samples: 4 }));
    this.bloom = new UnrealBloomPass(new T.Vector2(1, 1), 0.34, 0.55, 1.6);
    this.lens = new ShaderPass({
      uniforms: {
        tDiffuse: { value: null }, uAspect: { value: 1 }, uS0: { value: new T.Vector4() }, uS1: { value: new T.Vector4() },
        uBlur: { value: new T.Vector3() }, uSplit: { value: 0 }, uExpo: { value: 1 }, uVig: { value: 0 }, uWhite: { value: 0 },
      },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `
        uniform sampler2D tDiffuse; uniform float uAspect, uSplit, uExpo, uVig, uWhite; uniform vec4 uS0, uS1; uniform vec3 uBlur; varying vec2 vUv;
        vec2 ring(vec4 s, vec2 uv){ vec2 d = (uv - s.xy) * vec2(uAspect, 1.); float l = length(d), w = .035 + s.z * .22, k = (l - s.z) / w;
          return l < 1e-4 ? vec2(0.) : -(d / l) * exp(-k * k) * s.w * vec2(1. / uAspect, 1.); }
        void main(){
          vec2 uv = vUv + ring(uS0, vUv) + ring(uS1, vUv);
          vec2 dir = uv - uBlur.xy, c = (uv - .5) * uSplit * dot(uv - .5, uv - .5) * 4.;
          vec3 col = vec3(0.);
          if (uBlur.z > .002) {
            float j = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
            for (int i = 0; i < 10; i++) { vec2 p = uv - dir * uBlur.z * (float(i) + j) * .1; col += vec3(texture2D(tDiffuse, p + c).r, texture2D(tDiffuse, p).g, texture2D(tDiffuse, p - c).b); }
            col *= .1;
          } else col = vec3(texture2D(tDiffuse, uv + c).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - c).b);
          vec2 e = (vUv - .5) * 1.35;
          col *= uExpo * (1. - uVig * smoothstep(.15, .95, dot(e, e) * 1.6));
          gl_FragColor = vec4(mix(col, vec3(1.9, 1.7, 1.4), uWhite), 1.);
        }`,
    });
    for (const p of [new RenderPass(scene, camera), this.bloom, this.lens, new OutputPass()]) this.composer.addPass(p);
  }

  resize(w: number, h: number) {
    this.size = [w, h];
    const ratio = this.level === 0 ? this.best : this.level === 1 ? Math.min(this.best, 1.25) : Math.min(this.best, 1);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(w, h);
    this.lens.uniforms.uAspect.value = w / h;
  }
  /** 連續多格太慢就降一級：先降解像度，最後關光暈 */
  watch(ms: number) {
    if (ms > 250) return; // 切換分頁或剛載入
    this.slow = this.slow * 0.96 + (ms > 38 ? 0.04 : 0);
    if (this.slow < 0.75 || this.level >= 3) return;
    this.level++;
    this.slow = 0;
    if (this.level === 3) this.bloom.enabled = false; else this.resize(...this.size);
  }

  shock(at: { x: number; y: number; z: number }, r: number, a = 0.05, life = 0.6) {
    this.shocks.unshift({ at: new T.Vector3(at.x, at.y, at.z), age: 0, life, r, a });
    this.shocks.length = Math.min(2, this.shocks.length);
  }

  render(dt: number) {
    const u = this.lens.uniforms, v = new T.Vector3();
    this.shocks = this.shocks.filter((s) => (s.age += dt) < s.life);
    [u.uS0, u.uS1].forEach((x, i) => {
      const s = this.shocks[i], out = x.value as T.Vector4;
      if (!s) { out.set(0, 0, 0, 0); return; }
      const k = s.age / s.life, dist = Math.max(1, s.at.distanceTo(this.camera.position)), half = Math.tan((this.camera.fov * Math.PI) / 360) * 2;
      v.copy(s.at).project(this.camera);
      out.set(v.x / 2 + 0.5, v.y / 2 + 0.5, (s.r * (1 - (1 - k) ** 2)) / (dist * half), v.z < 1 ? s.a * (1 - k) ** 1.3 : 0);
    });
    (u.uBlur.value as T.Vector3).set(this.center.x, this.center.y, this.blur);
    u.uSplit.value = this.split; u.uExpo.value = this.exposure; u.uVig.value = this.vignette; u.uWhite.value = this.white;
    this.composer.render();
  }
}
