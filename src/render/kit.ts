// 低多邊形積木工具：共用材質與基本形狀
import * as T from 'three';

const std = (color: string, rough = 0.75, metal = 0, extra: T.MeshStandardMaterialParameters = {}) =>
  new T.MeshStandardMaterial({ color, roughness: rough, metalness: metal, flatShading: true, ...extra });

export const M = {
  copper: std('#cf7a3f', 0.38, 0.55),
  steel: std('#93a5a6', 0.45, 0.45),
  dark: std('#33433f', 0.7, 0.2),
  rubber: std('#232c2b', 0.9),
  wood: std('#bd8449', 0.9),
  woodDark: std('#8a5a2e', 0.9),
  concrete: std('#cbc3b1', 0.95),
  concreteDark: std('#a79f8e', 0.95),
  teal: std('#2f7377', 0.6, 0.1),
  red: std('#e2452b', 0.55, 0.05),
  cream: std('#f4ead4', 0.8),
  yellow: std('#e8b03a', 0.6),
  brick: std('#b4553a', 0.95),
  ice: std('#d9f0f2', 0.3, 0.1),
  tungsten: std('#5c6470', 0.3, 0.7),
  black: std('#1a1f24', 0.4, 0.3),
  /** 充電時發光 */
  lamp: std('#7fe3df', 0.4, 0, { emissive: new T.Color('#5ff0ea'), emissiveIntensity: 0.15 }),
  /** 發射後燒紅 */
  rail: std('#cf7a3f', 0.35, 0.6, { emissive: new T.Color('#ff5a1a'), emissiveIntensity: 0 }),
  ghost: new T.MeshBasicMaterial({ color: '#17393c', transparent: true, opacity: 0.16, depthWrite: false }),
  ghostEdge: new T.LineBasicMaterial({ color: '#17393c', transparent: true, opacity: 0.6 }),
};

type Mat = T.Material;
type V3 = [number, number, number];

const put = (mesh: T.Mesh, [x, y, z]: V3) => {
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
};

export const box = (size: V3, mat: Mat, at: V3 = [0, 0, 0]) => put(new T.Mesh(new T.BoxGeometry(...size), mat), at);

export function cyl(r: number, h: number, mat: Mat, at: V3 = [0, 0, 0], axis: 'x' | 'y' | 'z' = 'y', r2 = r, seg = 14) {
  const m = put(new T.Mesh(new T.CylinderGeometry(r2, r, h, seg), mat), at);
  if (axis === 'x') m.rotation.z = -Math.PI / 2;
  if (axis === 'z') m.rotation.x = Math.PI / 2;
  return m;
}

export const torus = (r: number, t: number, mat: Mat, at: V3, axis: 'x' | 'y' | 'z' = 'z') => {
  const m = put(new T.Mesh(new T.TorusGeometry(r, t, 8, 18), mat), at);
  if (axis === 'x') m.rotation.y = Math.PI / 2;
  if (axis === 'y') m.rotation.x = Math.PI / 2;
  return m;
};

export function cable(points: V3[], mat: Mat = M.rubber, r = 0.045) {
  const curve = new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p)));
  const m = new T.Mesh(new T.TubeGeometry(curve, 24, r, 6), mat);
  m.castShadow = true;
  return m;
}

export const group = (...items: T.Object3D[]) => {
  const g = new T.Group();
  g.add(...items);
  return g;
};

/** 只釋放幾何；材質是共用的 */
export const dispose = (o: T.Object3D) => {
  o.traverse((x) => { (x as T.Mesh).geometry?.dispose(); });
  o.removeFromParent();
};
