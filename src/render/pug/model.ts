import * as THREE from 'three';
import { hash2, noise2, smoothstep } from '../../core/math';
import { build, slab, tube } from '../geo';
import { feltMaterial } from '../felt';
import { furMesh, glossy } from './fur';
import type { Coat } from './coats';

type V = [number, number, number];

/** 頂点ごとに色を決めて塗る */
function paint(g: THREE.BufferGeometry, fn: (x: number, y: number, z: number) => THREE.Color): THREE.BufferGeometry {
  const p = g.attributes.position!;
  const c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) fn(p.getX(i), p.getY(i), p.getZ(i)).toArray(c, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  g.deleteAttribute('uv');
  return g;
}

function deform(g: THREE.BufferGeometry, fn: (v: THREE.Vector3) => void): THREE.BufferGeometry {
  const p = g.attributes.position!;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    fn(v);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  fixSeam(g);
  return g;
}

/** 球の継ぎ目で法線がずれて筋が出るのを直す */
function fixSeam(g: THREE.BufferGeometry): void {
  const p = g.attributes.position!;
  const n = g.attributes.normal!;
  const seen = new Map<string, number[]>();
  for (let i = 0; i < p.count; i++) {
    const k = `${p.getX(i).toFixed(4)},${p.getY(i).toFixed(4)},${p.getZ(i).toFixed(4)}`;
    const l = seen.get(k);
    if (l) l.push(i);
    else seen.set(k, [i]);
  }
  const v = new THREE.Vector3();
  const t = new THREE.Vector3();
  for (const l of seen.values()) {
    if (l.length < 2) continue;
    v.set(0, 0, 0);
    for (const i of l) v.add(t.fromBufferAttribute(n, i));
    v.normalize();
    for (const i of l) n.setXYZ(i, v.x, v.y, v.z);
  }
}

const PATCH = [0xf2b8a0, 0x9fd0c4, 0xf4d488, 0xc9b3dc, 0xf7ecd2, 0x9cc3e0];

/** 毛色。柄つきの子は場所ごとに布を変える */
function coatColor(c: Coat, x: number, y: number, z: number, out: THREE.Color): THREE.Color {
  if (c.pattern === 'patch') {
    const a = Math.atan2(x, z);
    const i = Math.floor(a * 1.6 + 0.3 + Math.sin(y * 9) * 0.25);
    const j = Math.floor(y * 6.2 + Math.sin(a * 2) * 0.25);
    return out.set(PATCH[Math.floor(hash2(i, j, 5) * PATCH.length)]!);
  }
  out.set(c.coat);
  if (c.pattern === 'stars') {
    const s = 17;
    const q = hash2(Math.round(x * s), Math.round(y * s), Math.round(z * s));
    if (q > 0.93) out.set(0xf7e3a1);
  }
  const n = noise2(x * 7 + 3, y * 7 + z * 5, 4) * 0.035;
  return out.multiplyScalar(1 + n);
}

export interface PugParts {
  root: THREE.Group;
  /** 腰（しゃがむ・前に倒す） */
  hips: THREE.Group;
  chest: THREE.Group;
  head: THREE.Group;
  earL: THREE.Group;
  earR: THREE.Group;
  lidL: THREE.Group;
  lidR: THREE.Group;
  browL: THREE.Group;
  browR: THREE.Group;
  eyeL: THREE.Group;
  eyeR: THREE.Group;
  tongue: THREE.Group;
  tail: THREE.Group;
  armL: Limb;
  armR: Limb;
  legL: Limb;
  legR: Limb;
  /** 帽子・服の取りつけ場所 */
  hatSlot: THREE.Group;
  neckSlot: THREE.Group;
  bodySlot: THREE.Group;
}

export interface Limb {
  /** つけ根（親の座標） */
  joint: THREE.Group;
  tube: THREE.Object3D;
  paw: THREE.Group;
  len: number;
}

const HEAD_R: V = [0.326, 0.272, 0.285];
/** 立っているときの腰の高さ */
export const HIP_Y = 0.255;

/** 単位球の点を胴の表面に移す。服を着せるときは grow で少し外側にふくらませる */
export function bodyShape(v: THREE.Vector3, grow: number): void {
  const low = Math.max(0, -v.y);
  v.x *= 0.25 * (1 + 0.1 * low) + grow;
  v.z *= 0.232 * (1 + 0.12 * low) * (v.z > 0 ? 1.05 : 1) + grow;
  v.y *= 0.27 + grow * 0.6;
}

export function buildPug(coat: Coat): PugParts {
  const col = new THREE.Color();
  const mask = new THREE.Color(coat.mask);
  const belly = new THREE.Color(coat.belly);
  const root = new THREE.Group();
  const hips = new THREE.Group();
  hips.position.y = HIP_Y;
  root.add(hips);

  // --- 胴: 下がぽってりした卵形 ---
  const bodyGeo = deform(new THREE.SphereGeometry(1, 34, 24), (v) => bodyShape(v, 0));
  paint(bodyGeo, (x, y, z) => {
    coatColor(coat, x, y, z, col);
    const t = smoothstep(0.03, 0.17, z) * smoothstep(0.16, 0.05, Math.abs(x)) * smoothstep(0.24, 0.05, y);
    return col.lerp(belly, t * 0.9);
  });
  const body = furMesh(bodyGeo, { len: 0.02, density: 92 });
  body.position.y = 0.16;
  hips.add(body);

  // おなかの縫い目と、ぬいぐるみの布タグ
  const seam = [];
  for (let i = 0; i < 6; i++) {
    const y = -0.14 + i * 0.05;
    seam.push({
      g: new THREE.CapsuleGeometry(0.0075, 0.024, 2, 6),
      c: 0xc98f5c,
      at: [0, 0.16 + y, 0.2436 * Math.sqrt(Math.max(0, 1 - (y / 0.27) ** 2)) * (1 + 0.12 * Math.max(0, -y / 0.27)) + 0.017] as V,
      rot: [-y * 2.6, 0, 0] as V,
    });
  }
  const stitched = new THREE.Mesh(build(seam), feltMaterial({ vertexColors: true, grain: 0.1, rim: 0.1 }));
  hips.add(stitched);
  const tag = new THREE.Mesh(
    build([
      { g: slab(0.07, 0.085, 0.012, 0.01), c: 0xfffaf0 },
      { g: slab(0.07, 0.02, 0.014, 0.006), c: 0xe86f5b, at: [0, 0.033, 0] },
    ]),
    feltMaterial({ vertexColors: true, grain: 0.1, rim: 0.2, side: THREE.DoubleSide }),
  );
  tag.position.set(-0.24, 0.06, -0.1);
  tag.rotation.set(0.1, -1.15, 0.25);
  tag.castShadow = true;
  hips.add(tag);

  const bodySlot = new THREE.Group();
  bodySlot.position.y = 0.16;
  hips.add(bodySlot);

  // --- しっぽ: くるんと巻く ---
  const tail = new THREE.Group();
  tail.position.set(0.0, 0.19, -0.222);
  hips.add(tail);
  {
    const N = 46;
    const pts: V[] = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const a = -0.9 + t * Math.PI * 2.75;
      const r = 0.112 - 0.07 * t;
      // 横からも後ろからも渦が見えるよう、巻きの面を斜めにする
      const back = -0.07 - Math.cos(a) * r * 0.95;
      const side = 0.01 + 0.05 * t;
      pts.push([side * 0.8 - (back + 0.07) * 0.62, 0.095 + Math.sin(a) * r, back * 0.8 - side * 0.5]);
    }
    pts.unshift([0, -0.03, 0.05]);
    const g = tube(pts, 0.046, 54, 10);
    // 先を細く
    const p = g.attributes.position!;
    const ring = 11;
    const c = new THREE.Vector3();
    const v = new THREE.Vector3();
    for (let i = 0; i <= 54; i++) {
      c.set(0, 0, 0);
      for (let k = 0; k < ring - 1; k++) c.add(v.fromBufferAttribute(p, i * ring + k));
      c.divideScalar(ring - 1);
      const s = i < 46 ? 1 - 0.25 * (i / 54) : Math.sqrt(Math.max(0, 1 - ((i - 46) / 8) ** 2)) * 0.79;
      for (let k = 0; k < ring; k++) {
        v.fromBufferAttribute(p, i * ring + k).sub(c).multiplyScalar(s).add(c);
        p.setXYZ(i * ring + k, v.x, v.y, v.z);
      }
    }
    paint(g, (x, y, z) => coatColor(coat, x + 0.3, y, z, col).multiplyScalar(0.97));
    tail.add(furMesh(g, { len: 0.013, density: 105 }));
  }

  // --- 胸から上 ---
  const chest = new THREE.Group();
  chest.position.y = 0.3;
  hips.add(chest);
  const neckSlot = new THREE.Group();
  neckSlot.position.y = 0.075;
  chest.add(neckSlot);

  const head = new THREE.Group();
  head.position.set(0, 0.255, 0.015);
  chest.add(head);

  const eyeAt: V = [0.15, 0.028, 0.222];
  const headGeo = deform(new THREE.SphereGeometry(1, 50, 36), (v) => {
    const side = Math.abs(v.x);
    const cheek = Math.exp(-(((side - 0.62) / 0.42) ** 2) - ((v.y + 0.34) / 0.42) ** 2) * 0.125 * (v.z > -0.2 ? 1 : 0.4);
    v.multiplyScalar(1 + cheek);
    // 鼻ぺちゃの平らな顔
    if (v.z > 0) v.z *= 0.93 - 0.05 * Math.exp(-(v.x * v.x + v.y * v.y) * 3);
    // ひたいのしわ
    if (v.z > 0.3) {
      const w = Math.exp(-((v.x / 0.42) ** 2)) * smoothstep(0.12, 0.3, v.y) * smoothstep(0.86, 0.6, v.y);
      v.multiplyScalar(1 - 0.034 * w * (0.5 + 0.5 * Math.cos((v.y - 0.16 * Math.cos(v.x * 5)) * 26)));
    }
    v.set(v.x * HEAD_R[0], v.y * HEAD_R[1], v.z * HEAD_R[2]);
  });
  paint(headGeo, (x, y, z) => {
    coatColor(coat, x + 0.11, y + 0.4, z, col);
    if (z > 0.02) {
      // ほお・あごは明るく
      col.lerp(belly, 0.35 * smoothstep(0.02, -0.16, y) * smoothstep(0.05, 0.2, z));
      // 黒いマスク: 鼻まわりと目のまわり
      const mz = Math.hypot(x / 0.165, (y + 0.07) / 0.125);
      const ex = Math.hypot((Math.abs(x) - eyeAt[0]) / 0.088, (y - eyeAt[1] + 0.004) / 0.092);
      const br = Math.hypot(x / 0.05, (y - 0.03) / 0.1);
      const m = Math.max(smoothstep(1.3, 0.86, mz), smoothstep(1.28, 0.92, ex), smoothstep(1.2, 0.6, br) * 0.85);
      col.lerp(mask, m * 0.96);
      // しわの線
      const w = Math.exp(-((x / 0.12) ** 2)) * smoothstep(0.045, 0.075, y) * smoothstep(0.215, 0.17, y);
      const line = Math.pow(0.5 + 0.5 * Math.cos(((y / HEAD_R[1]) - 0.16 * Math.cos((x / HEAD_R[0]) * 5)) * 26), 2.2);
      col.lerp(mask, w * line * 0.62);
    }
    return col;
  });
  head.add(furMesh(headGeo, { len: 0.0165, density: 98 }));

  // --- 口まわり ---
  const muzzleGeo = new THREE.BufferGeometry();
  {
    const g = deform(new THREE.SphereGeometry(1, 36, 24), (v) => {
      // 左右にふくらんだ「ω」の形
      const split = Math.exp(-((v.x / 0.16) ** 2)) * smoothstep(0.25, -0.35, v.y);
      v.set(v.x * 0.132 * (1 + 0.12 * Math.max(0, -v.y)), v.y * 0.082 - 0.012 * Math.abs(v.x), v.z * 0.088 * (1 - 0.17 * split));
    });
    const lighter = new THREE.Color(coat.mask).lerp(new THREE.Color(0xffffff), 0.05);
    paint(g, (_x, y) => col.copy(lighter).multiplyScalar(0.94 + y * 1.6));
    muzzleGeo.copy(g);
  }
  const muzzle = furMesh(muzzleGeo, { len: 0.008, density: 130 });
  muzzle.position.set(0, -0.07, 0.235);
  head.add(muzzle);

  const thread = new THREE.Color(coat.mask).multiplyScalar(0.35).getHex();
  const toeThread = new THREE.Color(coat.coat).lerp(mask, 0.62).getHex();
  const mouth = new THREE.Mesh(
    build([
      { g: tube([[0, -0.052, 0.325], [0, -0.086, 0.329], [0, -0.103, 0.321]], 0.0048, 10, 6), c: thread },
      { g: tube([[0, -0.102, 0.322], [0.032, -0.121, 0.316], [0.07, -0.112, 0.302], [0.094, -0.09, 0.286]], 0.0048, 16, 6), c: thread },
      { g: tube([[0, -0.102, 0.322], [-0.032, -0.121, 0.316], [-0.07, -0.112, 0.302], [-0.094, -0.09, 0.286]], 0.0048, 16, 6), c: thread },
    ]),
    feltMaterial({ vertexColors: true, grain: 0.05, rim: 0 }),
  );
  head.add(mouth);

  const tongue = new THREE.Group();
  tongue.position.set(0, -0.106, 0.296);
  {
    const g = deform(new THREE.SphereGeometry(1, 18, 12), (v) => {
      v.set(v.x * 0.034, v.y * 0.046 - 0.03, v.z * 0.013 + (v.y < 0 ? 0.008 * v.y : 0) + 0.006);
    });
    tongue.add(new THREE.Mesh(g, feltMaterial({ color: 0xf48a9a, grain: 0.1, rim: 0.3 })));
    const l = new THREE.Mesh(new THREE.CapsuleGeometry(0.003, 0.035, 2, 6), feltMaterial({ color: 0xd8667a, grain: 0, rim: 0 }));
    l.position.set(0, -0.03, 0.0185);
    tongue.add(l);
  }
  head.add(tongue);

  const nose = new THREE.Mesh(
    deform(new THREE.SphereGeometry(1, 24, 16), (v) => {
      v.set(v.x * (0.045 + 0.012 * v.y), v.y * 0.03, v.z * 0.026);
    }),
    glossy(new THREE.Color(coat.mask).multiplyScalar(0.3).getHex()),
  );
  nose.position.set(0, -0.022, 0.313);
  head.add(nose);
  const shine = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const noseShine = new THREE.Mesh(new THREE.SphereGeometry(0.0075, 8, 6), shine);
  noseShine.scale.set(1.9, 0.8, 0.6);
  noseShine.position.set(-0.012, -0.006, 0.336);
  head.add(noseShine);

  // --- 目 ---
  const mkEye = (s: 1 | -1): { eye: THREE.Group; lid: THREE.Group } => {
    const eye = new THREE.Group();
    eye.position.set(eyeAt[0] * s, eyeAt[1], eyeAt[2]);
    eye.rotation.set(-0.02, s * 0.42, 0);
    const white = new THREE.Mesh(new THREE.SphereGeometry(0.0705, 24, 18), new THREE.MeshLambertMaterial({ color: 0xfffaf2 }));
    white.scale.set(1, 1.02, 0.66);
    eye.add(white);
    const irisGeo = new THREE.SphereGeometry(0.0635, 26, 20);
    const ip = irisGeo.attributes.position!;
    const ic = new Float32Array(ip.count * 3);
    for (let i = 0; i < ip.count; i++) {
      const y = ip.getY(i) / 0.0635;
      const r = Math.hypot(ip.getX(i), ip.getY(i)) / 0.0635;
      col.set(0x1a0f0d).lerp(new THREE.Color(0x8a5430), smoothstep(-0.15, -0.95, y) * smoothstep(0.3, 0.75, r));
      col.toArray(ic, i * 3);
    }
    irisGeo.setAttribute('color', new THREE.BufferAttribute(ic, 3));
    const iris = new THREE.Mesh(irisGeo, new THREE.MeshPhongMaterial({ vertexColors: true, specular: 0x888888, shininess: 90 }));
    iris.scale.set(1, 1.02, 0.66);
    iris.position.set(-s * 0.006, 0, 0.0095);
    eye.add(iris);
    const h1 = new THREE.Mesh(new THREE.SphereGeometry(0.0185, 12, 10), shine);
    h1.position.set(-0.017 - s * 0.006, 0.026, 0.0435);
    h1.scale.z = 0.4;
    const h2 = new THREE.Mesh(new THREE.SphereGeometry(0.0085, 10, 8), shine);
    h2.position.set(0.022 - s * 0.006, -0.02, 0.044);
    h2.scale.z = 0.4;
    eye.add(h1, h2);
    // まぶた: 半球を回して閉じる
    const lid = new THREE.Group();
    const lidGeo = new THREE.SphereGeometry(0.0755, 22, 12, 0, Math.PI * 2, 0, Math.PI / 2);
    const lm = new THREE.Mesh(lidGeo, feltMaterial({ color: new THREE.Color(coat.mask).lerp(new THREE.Color(0xffffff), 0.1).getHex(), grain: 0.2, rim: 0.2, side: THREE.DoubleSide }));
    lid.add(lm);
    lid.scale.set(1, 1, 0.72);
    eye.add(lid);
    head.add(eye);
    return { eye, lid };
  };
  const eL = mkEye(1);
  const eR = mkEye(-1);

  // --- まゆ（表情のかなめ） ---
  const mkBrow = (s: 1 | -1): THREE.Group => {
    const g = new THREE.Group();
    g.position.set(0.13 * s, 0.128, 0.222);
    const c = new THREE.Color(coat.coat).multiplyScalar(0.8).lerp(mask, 0.42).getHex();
    const m = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.0155, 0.042, 4, 10),
      feltMaterial({ color: c, grain: 0.35, rim: 0.3 }),
    );
    m.rotation.set(0, s * 0.35, Math.PI / 2);
    g.add(m);
    head.add(g);
    return g;
  };
  const browL = mkBrow(1);
  const browR = mkBrow(-1);

  // --- 耳: 前に折れたボタン耳 ---
  const mkEar = (s: 1 | -1): THREE.Group => {
    const g = new THREE.Group();
    g.position.set(0.222 * s, 0.15, 0.03);
    const spine = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.04, -0.02, -0.035),
      new THREE.Vector3(0.026, 0.05, -0.006),
      new THREE.Vector3(0.084, 0.046, 0.038),
      new THREE.Vector3(0.118, -0.018, 0.072),
      new THREE.Vector3(0.12, -0.1, 0.086),
    ]);
    const U = 14;
    const W = 12;
    const pos: number[] = [];
    const idx: number[] = [];
    const p = new THREE.Vector3();
    const t = new THREE.Vector3();
    const n = new THREE.Vector3();
    const side = new THREE.Vector3();
    const across = new THREE.Vector3(0.7, 0.1, -0.7);
    for (let i = 0; i <= U; i++) {
      const u = i / U;
      spine.getPoint(u, p);
      spine.getTangent(u, t);
      side.copy(across).addScaledVector(t, -t.dot(across)).normalize();
      n.crossVectors(t, side).normalize();
      const w = 0.108 * Math.pow(1 - u, 0.56) * (0.86 + 0.3 * Math.sin(u * Math.PI)) + 0.005;
      for (let k = 0; k < W; k++) {
        const a = (k / W) * Math.PI * 2;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        pos.push(
          (p.x + side.x * ca * w + n.x * sa * 0.019) * s,
          p.y + side.y * ca * w + n.y * sa * 0.019,
          p.z + side.z * ca * w + n.z * sa * 0.019,
        );
      }
    }
    for (let i = 0; i < U; i++) {
      for (let k = 0; k < W; k++) {
        const a = i * W + k;
        const b = i * W + ((k + 1) % W);
        const c = a + W;
        const d = b + W;
        if (s > 0) idx.push(a, c, b, b, c, d);
        else idx.push(a, b, c, b, d, c);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const c0 = new THREE.Color(coat.ear);
    paint(geo, (_x, y) => col.copy(c0).multiplyScalar(1.05 + y * 1.2));
    g.add(furMesh(geo, { len: 0.007, density: 130 }));
    head.add(g);
    return g;
  };
  const earL = mkEar(1);
  const earR = mkEar(-1);

  const hatSlot = new THREE.Group();
  hatSlot.position.set(0, 0.2, -0.01);
  head.add(hatSlot);

  // --- 手足: つけ根から目標点まで伸びちぢみする ---
  const mkLimb = (parent: THREE.Group, at: V, r0: number, r1: number, len: number, pawR: V, salt: number): Limb => {
    const joint = new THREE.Group();
    joint.position.set(...at);
    parent.add(joint);
    const cap = new THREE.CapsuleGeometry((r0 + r1) / 2, len, 5, 16, 3);
    cap.translate(0, -len / 2, 0);
    deform(cap, (v) => {
      const t = Math.min(1, Math.max(0, -v.y / len));
      const k = (r0 + (r1 - r0) * t) / ((r0 + r1) / 2);
      v.x *= k;
      v.z *= k;
    });
    paint(cap, (x, y, z) => coatColor(coat, x + salt, y, z, col));
    const tubeMesh = furMesh(cap, { len: 0.014, density: 98 });
    joint.add(tubeMesh);
    const paw = new THREE.Group();
    joint.add(paw);
    const pg = deform(new THREE.SphereGeometry(1, 20, 14), (v) => {
      // 指のふくらみ
      if (v.z > 0.2) v.z *= 1 + 0.06 * Math.cos(v.x * 7.5);
      v.set(v.x * pawR[0], v.y * pawR[1], v.z * pawR[2]);
    });
    paint(pg, (x, y, z) => coatColor(coat, x + salt, y + 0.2, z, col).lerp(belly, 0.35 * smoothstep(-0.02, 0.08, z)));
    paw.add(furMesh(pg, { len: 0.011, density: 110 }));
    const toe = [];
    for (const s of [-1, 1])
      toe.push({
        g: tube([[s * pawR[0] * 0.3, pawR[1] * 0.5, pawR[2] * 0.96], [s * pawR[0] * 0.32, pawR[1] * 0.1, pawR[2] * 1.085], [s * pawR[0] * 0.3, -pawR[1] * 0.3, pawR[2] * 1.05]], 0.0038, 8, 5),
        c: toeThread,
      });
    paw.add(new THREE.Mesh(build(toe), feltMaterial({ vertexColors: true, grain: 0, rim: 0 })));
    return { joint, tube: tubeMesh, paw, len };
  };
  const armL = mkLimb(chest, [0.19, 0.02, 0.03], 0.072, 0.06, 0.19, [0.074, 0.066, 0.078], 1.3);
  const armR = mkLimb(chest, [-0.19, 0.02, 0.03], 0.072, 0.06, 0.19, [0.074, 0.066, 0.078], 2.3);
  const legL = mkLimb(hips, [0.118, 0.02, 0], 0.104, 0.08, 0.13, [0.092, 0.058, 0.122], 3.3);
  const legR = mkLimb(hips, [-0.118, 0.02, 0], 0.104, 0.08, 0.13, [0.092, 0.058, 0.122], 4.3);

  return {
    root, hips, chest, head, earL, earR, tongue, tail,
    lidL: eL.lid, lidR: eR.lid, eyeL: eL.eye, eyeR: eR.eye, browL, browR,
    armL, armR, legL, legR, hatSlot, neckSlot, bodySlot,
  };
}
