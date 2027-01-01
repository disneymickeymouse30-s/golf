import * as THREE from 'three';
import { hash2, makeRng } from '../core/math';
import { CELL, FRINGE, type Terrain } from '../core/terrain';
import type { Tree, TreeKind } from '../core/types';
import { along, contours } from './contour';
import { feltMaterial } from './felt';
import { build, lumpy, type Part } from './geo';
import { buttonParts, landmark } from './landmarks';
import type { Palette } from './palette';

const cyl = (rt: number, rb: number, h: number, n: number, open = false): THREE.BufferGeometry =>
  new THREE.CylinderGeometry(rt, rb, h, n, 1, open);

/** 木の形。hi は近く用、lo は遠く用 */
function treeGeometry(kind: TreeKind, hi: boolean, pal: Palette): THREE.BufferGeometry {
  const ao = (base: number, y0: number, y1: number) => (p: THREE.Vector3, n: THREE.Vector3): THREE.Color =>
    new THREE.Color(base).multiplyScalar(0.62 + 0.3 * Math.min(1, Math.max(0, (p.y - y0) / (y1 - y0))) + 0.14 * n.y);
  const trunk: Part = { g: cyl(0.2, 0.34, 3.6, hi ? 9 : 5), c: ao(pal.trunk, -1, 3), at: [0, 1.7, 0] };
  const parts: Part[] = [];
  switch (kind) {
    case 'pom':
      parts.push(trunk, { g: lumpy(hi ? 9 : 3, 0.16, 2.6, 3), c: ao(0xffffff, 2.6, 7), tint: 1, at: [0, 5, 0], scale: [2.55, 2.35, 2.55] });
      if (hi) parts.push({ g: lumpy(6, 0.14, 2.6, 8), c: ao(0xffffff, 3, 7), tint: 1, at: [1.5, 3.9, 0.9], scale: 1.05 });
      break;
    case 'cone': {
      parts.push({ ...trunk, scale: [1, 0.62, 1], at: [0, 1.05, 0] });
      const n = hi ? 22 : 9;
      for (let i = 0; i < 3; i++) {
        const r = 2.15 - i * 0.55;
        const h = 3.7 - i * 0.35;
        const y = 1.5 + i * 2.05;
        const g = new THREE.ConeGeometry(r, h, n, 1, true);
        const p = g.attributes.position!;
        // すそを波形に切った布を重ねる
        for (let k = 0; k < p.count; k++) {
          if (p.getY(k) < 0) {
            const a = Math.atan2(p.getX(k), p.getZ(k));
            const w = 1 + 0.07 * Math.cos(a * (n / 2));
            p.setXYZ(k, p.getX(k) * w, p.getY(k) - 0.16 * Math.cos(a * (n / 2)), p.getZ(k) * w);
          }
        }
        g.computeVertexNormals();
        parts.push({ g, c: (q) => new THREE.Color(0xffffff).multiplyScalar(0.66 + 0.1 * i + 0.3 * Math.min(1, Math.max(0, (q.y - y) / h))), tint: 1, at: [0, y + h / 2, 0] });
      }
      if (hi) parts.push({ g: new THREE.IcosahedronGeometry(0.27, 2), c: 0xffd98a, at: [0, 9.3, 0] });
      break;
    }
    case 'pin':
      parts.push(
        { g: cyl(0.1, 0.1, 9, hi ? 8 : 4), c: 0xc3ccd6, at: [0, 4.5, 0] },
        { g: new THREE.IcosahedronGeometry(0.85, hi ? 5 : 2), c: (_p, n) => new THREE.Color(1, 1, 1).multiplyScalar(0.84 + 0.2 * n.y), tint: 1, at: [0, 9.4, 0] },
      );
      break;
    case 'spool': {
      const core = new THREE.CylinderGeometry(1.6, 1.6, 3.7, hi ? 26 : 12, hi ? 30 : 1, true);
      const p = core.attributes.position!;
      for (let i = 0; i < p.count; i++) {
        const k = 1 + 0.03 * Math.cos(p.getY(i) * 25.4) + 0.05 * Math.sin(p.getY(i) * 1.7);
        p.setX(i, p.getX(i) * k);
        p.setZ(i, p.getZ(i) * k);
      }
      core.computeVertexNormals();
      parts.push(
        { g: core, c: (q) => new THREE.Color(1, 1, 1).multiplyScalar(0.82 + 0.16 * Math.cos(q.y * 25.4)), tint: 1, at: [0, 2.3, 0] },
        { g: cyl(2.0, 2.0, 0.42, 28), c: 0xe3bd8c, at: [0, 0.22, 0] },
        { g: cyl(2.0, 2.0, 0.42, 28), c: 0xe9c798, at: [0, 4.38, 0] },
        { g: cyl(0.5, 0.5, 0.04, 16), c: 0x6b4a36, at: [0, 4.6, 0] },
      );
      break;
    }
    case 'yarn':
      parts.push({ g: new THREE.IcosahedronGeometry(1.35, hi ? 6 : 3), c: (q) => new THREE.Color(1, 1, 1).multiplyScalar(0.68 + 0.16 * (q.y + 1.3) / 1.3), tint: 1, at: [0, 1.25, 0] });
      break;
  }
  return build(parts);
}

const YARN_COLORS = [0xe8798a, 0xf0b64c, 0x6fb7d8, 0xb58bd0, 0xf2f0e4, 0x8fd0bb];

/** 近い木は細かく、遠い木は粗く描く */
class Grove {
  readonly group = new THREE.Group();
  private readonly hi: THREE.InstancedMesh;
  private readonly lo: THREE.InstancedMesh;
  private readonly mats: THREE.Matrix4[];
  private readonly cols: THREE.Color[];

  constructor(
    private readonly trees: Tree[],
    kind: TreeKind,
    pal: Palette,
  ) {
    const leafy = kind === 'pom' || kind === 'cone';
    const mat = feltMaterial({
      vertexColors: true,
      tintAttr: true,
      seeThrough: true,
      scale: kind === 'pin' ? 0.2 : 0.55,
      grain: kind === 'pin' ? 0.08 : kind === 'spool' || kind === 'yarn' ? 0.25 : 0.7,
      rim: kind === 'pin' ? 0.8 : 0.5,
      sway: leafy ? 1 : 0,
      side: kind === 'cone' ? THREE.DoubleSide : THREE.FrontSide,
      yarn: kind === 'yarn',
      fuzz: kind === 'pom' ? 1.1 : 0,
    });
    this.hi = new THREE.InstancedMesh(treeGeometry(kind, true, pal), mat, trees.length);
    this.lo = new THREE.InstancedMesh(treeGeometry(kind, false, pal), mat, trees.length);
    for (const m of [this.hi, this.lo]) {
      m.frustumCulled = false;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    }
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    this.mats = trees.map((t) => {
      const lean = kind === 'pin' ? 0.13 : 0.035;
      e.set((hash2(t.x * 7, t.z * 3) - 0.5) * lean * 2, t.rot, (hash2(t.x * 3, t.z * 7) - 0.5) * lean * 2);
      q.setFromEuler(e);
      return new THREE.Matrix4().compose(new THREE.Vector3(t.x, t.y - 0.12, t.z), q, new THREE.Vector3(t.s, t.s, t.s));
    });
    this.cols = trees.map((t) => {
      const list = leafy ? pal.trees : YARN_COLORS;
      const c = new THREE.Color(list[Math.floor(t.tint * list.length) % list.length]!);
      return c.offsetHSL((hash2(t.x, t.z, 4) - 0.5) * 0.03, 0, (hash2(t.x, t.z, 5) - 0.5) * 0.07);
    });
    this.group.add(this.hi, this.lo);
  }

  update(cam: THREE.Vector3, range: number): void {
    let a = 0;
    let b = 0;
    for (let i = 0; i < this.trees.length; i++) {
      const t = this.trees[i]!;
      const near = (t.x - cam.x) ** 2 + (t.z - cam.z) ** 2 < range * range;
      const m = near ? this.hi : this.lo;
      const k = near ? a++ : b++;
      m.setMatrixAt(k, this.mats[i]!);
      m.setColorAt(k, this.cols[i]!);
    }
    this.hi.count = a;
    this.lo.count = b;
    for (const m of [this.hi, this.lo]) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }
}

export interface Scenery {
  group: THREE.Group;
  /** 木の粗さの切り替え。カメラが動いたときに呼ぶ */
  updateLod: (cam: THREE.Vector3, range: number) => void;
}

/** 細長い縫い目の1針 */
function stitchGeometry(): THREE.BufferGeometry {
  const g = new THREE.CapsuleGeometry(0.5, 1, 2, 6);
  g.rotateX(Math.PI / 2);
  return g;
}

export function buildScenery(t: Terrain, pal: Palette, farHeight: (x: number, z: number) => number): Scenery {
  const group = new THREE.Group();
  const groves: Grove[] = [];
  for (const kind of ['pom', 'cone', 'pin', 'spool', 'yarn'] as const) {
    const list = t.trees.filter((q) => q.kind === kind);
    if (list.length === 0) continue;
    const g = new Grove(list, kind, pal);
    groves.push(g);
    group.add(g.group);
  }

  // --- 縫い目 ---
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const vx = new THREE.Vector3();
  const vy = new THREE.Vector3();
  const vz = new THREE.Vector3();
  const basis = new THREE.Matrix4();
  const mats: THREE.Matrix4[] = [];
  const cols: THREE.Color[] = [];
  const sew = (
    data: Float32Array,
    iso: number,
    step: number,
    spacing: number,
    len: number,
    width: number,
    color: number,
    skip: (x: number, z: number) => boolean,
  ): void => {
    const c = new THREE.Color(color);
    for (const line of contours(data, t.nx, t.nz, iso, step)) {
      const world = new Float32Array(line.length);
      for (let i = 0; i < line.length; i += 2) {
        world[i] = t.x0 + line[i]! * CELL;
        world[i + 1] = t.z0 + line[i + 1]! * CELL;
      }
      along(world, spacing, (x, z, tx, tz) => {
        if (skip(x, z)) return;
        const s = t.sample(x, z);
        const h = s.h;
        vz.set(tx, s.gx * tx + s.gz * tz, tz).normalize();
        vy.set(-s.gx, 1, -s.gz).normalize();
        vx.crossVectors(vy, vz).normalize();
        vy.crossVectors(vz, vx);
        basis.makeBasis(vx, vy, vz);
        q.setFromRotationMatrix(basis);
        mats.push(
          new THREE.Matrix4().compose(
            new THREE.Vector3(x, h + width * 0.12, z),
            q,
            new THREE.Vector3(width, width * 0.55, len * 0.5),
          ),
        );
        cols.push(c);
      });
    }
  };
  const never = (): boolean => false;
  const light = pal.stitch;
  const fairThread = new THREE.Color(pal.fairA).lerp(new THREE.Color(0xffffff), 0.55).getHex();
  sew(t.dFairway, -0.7, 2, 1.9, 1.15, 0.13, fairThread, (x, z) =>
    t.distGreen(x, z) < FRINGE + 0.3 || t.distBunker(x, z) < 0.3 || t.distWater(x, z) < 1 || t.surface(x, z) === 'tee');
  sew(t.dGreen, -0.38, 1, 0.78, 0.46, 0.07, light, never);
  sew(t.dTee, -0.4, 1, 0.8, 0.48, 0.08, pal.teeB, never);
  sew(t.dBunker, 0.34, 1, 1.0, 0.56, 0.09, pal.sand, (x, z) => t.distWater(x, z) < 1);
  sew(t.dWater, 0.38, 1, 1.1, 0.6, 0.09, pal.waterDeep, never);
  const stitches = new THREE.InstancedMesh(stitchGeometry(), new THREE.MeshLambertMaterial({ color: 0xffffff }), mats.length);
  mats.forEach((m, i) => {
    stitches.setMatrixAt(i, m);
    stitches.setColorAt(i, cols[i]!);
  });
  stitches.frustumCulled = false;
  stitches.receiveShadow = true;
  group.add(stitches);

  // --- OB を示すまち針 ---
  const pinM: THREE.Matrix4[] = [];
  const pinC: THREE.Color[] = [];
  const rng = makeRng(t.def.no * 31);
  const heads = [0xf25f5c, 0xffe066, 0x6fb7d8, 0xffffff, 0xf29ac0];
  for (const line of contours(t.dOut, t.nx, t.nz, -0.5, 2)) {
    const world = line.map((v, i) => (i & 1 ? t.z0 : t.x0) + v * CELL);
    along(world, 11, (x, z) => {
      if (t.distWater(x, z) < 1) return;
      q.setFromEuler(new THREE.Euler((rng() - 0.5) * 0.3, rng() * 6, (rng() - 0.5) * 0.3));
      pinM.push(new THREE.Matrix4().compose(new THREE.Vector3(x, t.height(x, z) - 0.15, z), q, new THREE.Vector3(1, 1, 1)));
      pinC.push(new THREE.Color(heads[Math.floor(rng() * heads.length)]!));
    });
  }
  const pinGeo = build([
    { g: cyl(0.035, 0.02, 1.5, 5), c: 0xd3dae2, at: [0, 0.75, 0] },
    { g: new THREE.IcosahedronGeometry(0.2, 3), c: 0xffffff, tint: 1, at: [0, 1.6, 0] },
  ]);
  const pins = new THREE.InstancedMesh(pinGeo, feltMaterial({ vertexColors: true, tintAttr: true, grain: 0.05, rim: 0.9, seeThrough: true }), pinM.length);
  pinM.forEach((m, i) => {
    pins.setMatrixAt(i, m);
    pins.setColorAt(i, pinC[i]!);
  });
  pins.frustumCulled = false;
  group.add(pins);

  // --- ラフに咲くボタンの花 ---
  const flowerM: THREE.Matrix4[] = [];
  const flowerC: THREE.Color[] = [];
  const fr = makeRng(t.def.no * 97);
  for (let i = 0; i < 900 && flowerM.length < 240; i++) {
    const x = t.x0 + fr() * (t.nx - 1) * CELL;
    const z = t.z0 + fr() * (t.nz - 1) * CELL;
    const d = t.distFairway(x, z);
    if (d < 3 || d > 24 || t.distOut(x, z) > -2 || t.distGreen(x, z) < 5 || t.distWater(x, z) < 2 || t.distBunker(x, z) < 2) continue;
    // ティーのまわりと、打ち出していく道すじには生やさない（パグや狙いの線を隠さないように）
    const ahead = t.tee.z - z;
    if (Math.hypot(x - t.tee.x, ahead) < 16 || (ahead > 0 && ahead < 50 && Math.abs(x - t.tee.x) < 6)) continue;
    for (let k = 0; k < 2 + Math.floor(fr() * 3); k++) {
      const fx = x + (fr() - 0.5) * 2.4;
      const fz = z + (fr() - 0.5) * 2.4;
      q.setFromEuler(new THREE.Euler((fr() - 0.5) * 0.4, fr() * 6.28, (fr() - 0.5) * 0.4));
      const s = 0.75 + fr() * 0.55;
      flowerM.push(new THREE.Matrix4().compose(new THREE.Vector3(fx, t.height(fx, fz), fz), q, new THREE.Vector3(s, s, s)));
      flowerC.push(new THREE.Color(YARN_COLORS[Math.floor(fr() * 5)]!));
    }
  }
  const flowerGeo = build([
    { g: cyl(0.025, 0.03, 0.46, 4), c: 0x4f8f48, at: [0, 0.23, 0] },
    { g: cyl(0.2, 0.2, 0.06, 10), c: 0xffffff, tint: 1, at: [0, 0.48, 0], rot: [0.35, 0, 0] },
    { g: cyl(0.13, 0.13, 0.065, 8), c: 0xe6e6e6, tint: 1, at: [0, 0.484, 0.002], rot: [0.35, 0, 0] },
    { g: cyl(0.03, 0.03, 0.07, 5), c: 0x5a4640, at: [0.05, 0.487, 0], rot: [0.35, 0, 0] },
    { g: cyl(0.03, 0.03, 0.07, 5), c: 0x5a4640, at: [-0.05, 0.487, 0], rot: [0.35, 0, 0] },
  ]);
  const flowers = new THREE.InstancedMesh(flowerGeo, feltMaterial({ vertexColors: true, tintAttr: true, grain: 0.1, rim: 0.3, seeThrough: true }), flowerM.length);
  flowerM.forEach((m, i) => {
    flowers.setMatrixAt(i, m);
    flowers.setColorAt(i, flowerC[i]!);
  });
  flowers.frustumCulled = false;
  group.add(flowers);

  // --- ティーの目印: 大きなボタン ---
  const teeGeo = build(buttonParts(0.3, 0.12, pal.teeB));
  for (const s of [-1, 1]) {
    const x = t.tee.x + s * 2.6;
    const z = t.tee.z - 0.6;
    const b = new THREE.Mesh(teeGeo, feltMaterial({ vertexColors: true, grain: 0.06, rim: 0.5, scale: 2 }));
    b.position.set(x, t.height(x, z) + 0.28, z);
    b.rotation.set(-0.18, s * -0.25, 0);
    b.castShadow = true;
    group.add(b);
  }

  // --- ファスナーの歯 ---
  const zip = t.def.zipper;
  if (zip) {
    const ax = zip.a[0] * t.flip;
    const az = -zip.a[1];
    const bx = zip.b[0] * t.flip;
    const bz = -zip.b[1];
    const L = Math.hypot(bx - ax, bz - az);
    const ux = (bx - ax) / L;
    const uz = (bz - az) / L;
    const n = Math.floor(L / 1.15);
    const teeth = new THREE.InstancedMesh(new THREE.BoxGeometry(0.62, 0.3, 1.25), feltMaterial({ color: 0xf2c14e, grain: 0.06, rim: 0.7 }), n * 2);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(-uz, ux));
    for (let i = 0; i < n; i++) {
      for (const s of [0, 1]) {
        const d = (i + s * 0.5) * 1.15;
        const o = (s ? 1 : -1) * (zip.w + 0.28);
        const x = ax + ux * d - uz * o;
        const z = az + uz * d + ux * o;
        m4.compose(new THREE.Vector3(x, t.height(x, z) + 0.1, z), q, new THREE.Vector3(1, 1, 1));
        teeth.setMatrixAt(i * 2 + s, m4);
      }
    }
    teeth.frustumCulled = false;
    group.add(teeth);
  }

  // --- 巨大な裁縫道具 ---
  for (const l of t.def.landmarks ?? []) {
    const mesh = new THREE.Mesh(
      landmark(l.kind, pal),
      feltMaterial({ vertexColors: true, scale: 0.35, grain: 0.22, rim: 0.4, side: THREE.DoubleSide }),
    );
    const x = l.x * t.flip;
    const z = -l.f;
    mesh.position.set(x, farHeight(x, z) - 0.3, z);
    mesh.scale.setScalar(l.s ?? 1);
    mesh.rotation.y = (l.rot ?? 0) * t.flip;
    group.add(mesh);
  }

  return {
    group,
    updateLod: (cam, range) => {
      for (const g of groves) g.update(cam, range);
    },
  };
}
