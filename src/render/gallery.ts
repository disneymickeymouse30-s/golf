import * as THREE from 'three';
import { makeRng } from '../core/math';
import type { Terrain } from '../core/terrain';
import { build, lumpy, type Part } from './geo';
import { feltMaterial, shared } from './felt';

/** コースを見守る、毛糸ポンポンのひよこたち。良いショットでぴょんぴょん跳ねる */
export class Gallery {
  readonly mesh: THREE.InstancedMesh;
  private readonly uCheer = { value: 0 };
  private cheer = 0;
  readonly spots: { x: number; z: number }[] = [];

  constructor(t: Terrain) {
    const parts: Part[] = [
      { g: lumpy(3, 0.12, 4, 3), c: (_p, n) => new THREE.Color(1, 1, 1).multiplyScalar(0.84 + 0.18 * n.y), tint: 1, at: [0, 0.17, 0], scale: [0.18, 0.17, 0.18] },
      { g: lumpy(3, 0.1, 4, 8), c: (_p, n) => new THREE.Color(1, 1, 1).multiplyScalar(0.88 + 0.16 * n.y), tint: 1, at: [0, 0.37, 0.03], scale: 0.125 },
      { g: new THREE.ConeGeometry(0.036, 0.07, 8), c: 0xf59a3c, at: [0, 0.36, 0.17], rot: [Math.PI / 2, 0, 0] },
      { g: new THREE.SphereGeometry(0.018, 8, 6), c: 0x2b2424, at: [0.052, 0.395, 0.137] },
      { g: new THREE.SphereGeometry(0.018, 8, 6), c: 0x2b2424, at: [-0.052, 0.395, 0.137] },
      { g: new THREE.SphereGeometry(1, 8, 6), c: 0xf9b9a8, at: [0.088, 0.355, 0.112], scale: [0.022, 0.015, 0.012] },
      { g: new THREE.SphereGeometry(1, 8, 6), c: 0xf9b9a8, at: [-0.088, 0.355, 0.112], scale: [0.022, 0.015, 0.012] },
      { g: new THREE.SphereGeometry(1, 10, 8), c: 0xf2f2f2, tint: 1, at: [0.17, 0.19, 0.01], scale: [0.04, 0.09, 0.08], rot: [0, 0, 0.35] },
      { g: new THREE.SphereGeometry(1, 10, 8), c: 0xf2f2f2, tint: 1, at: [-0.17, 0.19, 0.01], scale: [0.04, 0.09, 0.08], rot: [0, 0, -0.35] },
      { g: new THREE.CylinderGeometry(0.008, 0.008, 0.07, 5), c: 0xf59a3c, at: [0.05, 0.02, 0.02] },
      { g: new THREE.CylinderGeometry(0.008, 0.008, 0.07, 5), c: 0xf59a3c, at: [-0.05, 0.02, 0.02] },
      { g: new THREE.ConeGeometry(0.014, 0.07, 5), c: 0xf2f2f2, tint: 1, at: [0, 0.515, 0.02], rot: [0.3, 0, 0.25] },
    ];
    const rng = makeRng(t.def.no * 401 + 7);
    const pin = t.greenCenter;
    const list: { x: number; z: number; face: number; s: number; c: number }[] = [];
    const colors = [0xffdf6b, 0xfff3d0, 0xffc4cf, 0xbfe3f2, 0xffdf6b, 0xd9efb5];
    const ok = (x: number, z: number): boolean => {
      const s = t.surface(x, z);
      return (s === 'rough' || s === 'deep' || s === 'fairway') && t.distWater(x, z) > 1.5 && t.distBunker(x, z) > 1 && t.distGreen(x, z) > 2.6 && t.treesNear(x, z).every((q) => Math.hypot(q.x - x, q.z - z) > 1.2);
    };
    // グリーンの奥と左右。手前は打球のじゃまになるので立たない
    const tee = t.tee;
    const back = Math.atan2(pin.x - tee.x, pin.z - tee.z);
    for (let g = 0; g < 9; g++) {
      const a = back + (rng() - 0.5) * 3.9;
      for (let r = 4; r < 40; r += 0.6) {
        const x = pin.x + Math.sin(a) * r;
        const z = pin.z + Math.cos(a) * r;
        if (t.distGreen(x, z) < 3.2 || !ok(x, z)) continue;
        const n = 2 + Math.floor(rng() * 4);
        for (let k = 0; k < n; k++) {
          const px = x + (rng() - 0.5) * 2.2;
          const pz = z + (rng() - 0.5) * 2.2;
          if (!ok(px, pz) || list.some((q) => Math.hypot(q.x - px, q.z - pz) < 0.42)) continue;
          list.push({ x: px, z: pz, face: Math.atan2(pin.x - px, pin.z - pz) + (rng() - 0.5) * 0.6, s: 0.85 + rng() * 0.7, c: colors[Math.floor(rng() * colors.length)]! });
        }
        break;
      }
    }
    // ティーの両わき
    for (const side of [-1, 1]) {
      const n = 3 + Math.floor(rng() * 3);
      for (let k = 0; k < n; k++) {
        const x = tee.x + side * (6.4 + rng() * 2.4);
        const z = tee.z - 2 - rng() * 7;
        if (!ok(x, z) || list.some((q) => Math.hypot(q.x - x, q.z - z) < 0.42)) continue;
        list.push({ x, z, face: Math.atan2(tee.x - x, tee.z - z) + (rng() - 0.5) * 0.5, s: 0.85 + rng() * 0.6, c: colors[Math.floor(rng() * colors.length)]! });
      }
    }
    const mat = feltMaterial({ vertexColors: true, tintAttr: true, grain: 0.45, rim: 0.5, scale: 2.4, fuzz: 5 });
    const prev = mat.onBeforeCompile;
    mat.onBeforeCompile = (s, r) => {
      prev.call(mat, s, r);
      s.uniforms.uCheer = this.uCheer;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uCheer;').replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          float ph = instanceMatrix[3].x * 2.7 + instanceMatrix[3].z * 1.9;
          float hop = abs(sin(uTime * 7.5 + ph)) * uCheer;
          float idle = 0.012 * sin(uTime * 2.2 + ph);
          transformed.y *= 1.0 + idle - 0.16 * uCheer * (1.0 - abs(sin(uTime * 7.5 + ph)));
          transformed.x += 0.03 * sin(uTime * 3.1 + ph) * transformed.y;
          transformed.y += hop * 0.34;
        }`,
      );
    };
    const key = mat.customProgramCacheKey;
    mat.customProgramCacheKey = () => `${key.call(mat)}-chick`;
    this.mesh = new THREE.InstancedMesh(build(parts), mat, Math.max(1, list.length));
    this.mesh.count = list.length;
    this.mesh.frustumCulled = false;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    list.forEach((c, i) => {
      q.setFromAxisAngle(up, c.face);
      m.compose(new THREE.Vector3(c.x, t.height(c.x, c.z) + 0.02, c.z), q, new THREE.Vector3(c.s, c.s, c.s));
      this.mesh.setMatrixAt(i, m);
      this.mesh.setColorAt(i, new THREE.Color(c.c));
      this.spots.push({ x: c.x, z: c.z });
    });
    void shared;
  }

  /** 喜ばせる（1 で大よろこび） */
  hooray(v: number): void {
    this.cheer = Math.max(this.cheer, v);
  }

  update(dt: number): void {
    this.cheer = Math.max(0, this.cheer - dt * 0.33);
    const want = Math.min(1, this.cheer);
    this.uCheer.value += (want - this.uCheer.value) * (1 - Math.exp(-dt * 8));
  }
}
