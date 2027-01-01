import * as THREE from 'three';
import { hash2, smoothstep } from '../core/math';
import type { Terrain } from '../core/terrain';
import type { Palette } from './palette';

/** 1株ぶんの毛束。根元は暗く、先は明るい */
function tuftGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const tip: number[] = [];
  const idx: number[] = [];
  // 太めに切ったフェルトの帯を束ねた形。先は丸い
  const blades = 6;
  for (let i = 0; i < blades; i++) {
    const a = (i / blades) * Math.PI * 2 + i * 1.7;
    const r = 0.25 + 0.75 * ((i * 37) % 10) / 10;
    const bx = Math.cos(a) * 0.1 * r;
    const bz = Math.sin(a) * 0.1 * r;
    const h = 0.68 + 0.32 * (((i * 53) % 10) / 10);
    const out = 0.16 + 0.16 * r;
    const sx = -Math.sin(a) * 0.05;
    const sz = Math.cos(a) * 0.05;
    const k = pos.length / 3;
    const add = (x: number, y: number, z: number, t: number): void => {
      pos.push(x, y, z);
      nor.push(Math.cos(a) * 0.35, 0.94, Math.sin(a) * 0.35);
      tip.push(t);
    };
    const row = (u: number, y: number, w: number, t: number): void => {
      add(bx + Math.cos(a) * out * u - sx * w, y, bz + Math.sin(a) * out * u - sz * w, t);
      add(bx + Math.cos(a) * out * u + sx * w, y, bz + Math.sin(a) * out * u + sz * w, t);
    };
    row(0, -0.06, 0.8, 0);
    row(0.3, h * 0.55, 1, 0.5);
    row(0.85, h * 0.95, 0.75, 1);
    add(bx + Math.cos(a) * out, h, bz + Math.sin(a) * out, 1);
    idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3, k + 2, k + 4, k + 3, k + 3, k + 4, k + 5, k + 4, k + 6, k + 5);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aTip', new THREE.Float32BufferAttribute(tip, 1));
  g.setIndex(idx);
  return g;
}

/**
 * ラフの毛足。カメラの近くだけに生やし、動きに合わせて植えかえる。
 * 場所ごとに乱数を決めているので、行き来しても同じ所に同じ毛が生える。
 */
export class Tufts {
  readonly mesh: THREE.InstancedMesh;
  private readonly cA: THREE.Color;
  private readonly cB: THREE.Color;
  private readonly cD: THREE.Color;
  private lastX = Infinity;
  private lastZ = Infinity;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly n = new THREE.Vector3();
  private readonly q2 = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly c = new THREE.Color();

  constructor(
    private readonly t: Terrain,
    pal: Palette,
    private readonly max: number,
    private readonly range: number,
  ) {
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide });
    mat.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aTip; varying float vTip;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTip = aTip;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vTip;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= 0.8 + 0.42 * vTip;')
        // 裏面でも暗くならないようにする
        .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;');
    };
    this.mesh = new THREE.InstancedMesh(tuftGeometry(), mat, max);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.cA = new THREE.Color(pal.rough);
    this.cB = new THREE.Color(pal.rough2);
    this.cD = new THREE.Color(pal.deep);
  }

  /** (x, z) のまわりに植えなおす */
  update(x: number, z: number): void {
    if (Math.hypot(x - this.lastX, z - this.lastZ) < 0.7) return;
    this.lastX = x;
    this.lastZ = z;
    const t = this.t;
    const cell = 0.34;
    const R = this.range;
    const i0 = Math.floor((x - R) / cell);
    const i1 = Math.ceil((x + R) / cell);
    const j0 = Math.floor((z - R) / cell);
    const j1 = Math.ceil((z + R) / cell);
    let n = 0;
    for (let j = j0; j <= j1 && n < this.max; j++) {
      for (let i = i0; i <= i1 && n < this.max; i++) {
        const a = hash2(i, j, 1);
        const b = hash2(i, j, 2);
        const px = (i + a) * cell;
        const pz = (j + b) * cell;
        const d = Math.hypot(px - x, pz - z);
        if (d > R || !t.inGrid(px, pz, 1)) continue;
        const k = hash2(i, j, 3);
        // 遠くほどまばらに
        if (k > 1.15 - 0.95 * smoothstep(R * 0.3, R, d)) continue;
        const df = t.distFairway(px, pz);
        if (df < 0.25) continue;
        const kind = t.surface(px, pz);
        if (kind !== 'rough' && kind !== 'deep') continue;
        if (t.distBunker(px, pz) < 0.45 || t.distWater(px, pz) < 0.9 || t.distGreen(px, pz) < 1.7) continue;
        const grow = smoothstep(0.2, 2.2, df);
        const deep = smoothstep(11.5, 14.5, df);
        const h = (0.055 + 0.05 * grow + 0.085 * deep) * (0.75 + 0.5 * hash2(i, j, 4)) * (1 - smoothstep(R * 0.72, R, d));
        if (h < 0.015) continue;
        const g = t.sample(px, pz);
        this.p.set(px, g.h, pz);
        this.n.set(-g.gx, 1, -g.gz).normalize();
        this.q.setFromUnitVectors(this.up, this.n).multiply(this.q2.setFromAxisAngle(this.up, a * 6.28));
        const w = 0.42 + 0.5 * hash2(i, j, 5);
        this.s.set(w, h, w);
        this.mesh.setMatrixAt(n, this.m.compose(this.p, this.q, this.s));
        this.c.copy(this.cA).lerp(this.cB, hash2(i, j, 6)).lerp(this.cD, deep * 0.8);
        this.mesh.setColorAt(n, this.c);
        n++;
      }
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
