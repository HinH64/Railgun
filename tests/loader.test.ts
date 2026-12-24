import * as T from 'three';
import { describe, expect, it, vi } from 'vitest';
import { CHAMBER, CUES, Loader, RACK } from '../src/render/loader';

vi.mock('../src/render/paint', async () => { const { MeshBasicMaterial } = await import('three'); const m = () => new MeshBasicMaterial(); return { S: { main: m(), second: m(), trim: m(), iron: m() }, TILE: 1 }; });

const cube = (x: number, y: number) => new T.Group().add(new T.Mesh(new T.BoxGeometry(x, y, y)));
const make = (tier: number, len: number, r: number, armature = true) => {
  const slug = cube(len, 2 * r), arm = armature ? cube(0.5, 0.46) : null, l = new Loader({ tier, slug, len, r, armature: arm, ground: -1.74 });
  return { l, slug, front: () => slug.position.x + len / 2, back: () => slug.position.x - len / 2 };
};
const sizes = [[1, 0.34, 0.17], [1, 0.24, 0.05], [2, 0.9, 0.09], [3, 1.69, 0.2]] as const;

describe.each(sizes)('裝彈：第 %i 級炮管，彈芯長 %f', (tier, len, r) => {
  it('由彈藥車出發，最後整件入膛並收起', () => {
    const { l, slug, back } = make(tier, len, r);
    expect(slug.visible).toBe(false);
    l.pose(0.001);
    expect(slug.position.z).toBeCloseTo(RACK.projectile[1], 1);
    l.pose(0.8);
    expect(Math.hypot(slug.position.y, slug.position.z)).toBeLessThan(0.01);
    expect(back()).toBeGreaterThan(-0.34);
    l.pose(1);
    expect(slug.visible).toBe(false);
  });
  it('對正炮膛之後才推入，過門口時炮閂已經開盡', () => {
    const { l, slug, front, back } = make(tier, len, r), block = l.group.children.find((o) => o.position.z === 0 && o.type === 'Group' && o !== slug && (l.pose(0.3), o.position.z < -0.3))!;
    for (let t = 0; t <= 1; t += 0.005) {
      l.pose(t);
      // 炮閂佔 x -0.55 至 -0.37
      if (slug.visible && t > 0.42 && front() > -0.55 && back() < -0.37) { expect(-block.position.z).toBeGreaterThan(2 * CHAMBER[tier]); expect(Math.abs(slug.position.z)).toBeLessThan(0.01); }
      // 橫移到炮尾附近時，彈尖不可以碰到滑槽
      if (t < CUES.set && slug.position.z < CHAMBER[tier] + 0.13 + r) expect(front()).toBeLessThan(-0.55);
    }
  });
});

it('電樞縮到入得炮膛；沒有電樞也裝得到', () => {
  for (const [tier, len, r] of sizes) {
    const { l } = make(tier, len, r), arm = l.group.children[0];
    l.pose(0.6);
    const s = new T.Box3().setFromObject(arm).getSize(new T.Vector3());
    expect(Math.hypot(s.y, s.z) / 2).toBeLessThan(CHAMBER[tier]);
    const bare = make(tier, len, r, false);
    bare.l.pose(0.8);
    expect(bare.back()).toBeGreaterThan(-0.34);
  }
});
