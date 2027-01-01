import * as THREE from 'three';
import { build, lumpy, tube, type Part } from '../geo';
import { feltMaterial } from '../felt';
import { drawPaw, drawTexture } from '../textures';
import { bodyShape, type PugParts } from './model';

// きせかえアイテム。すべて手芸っぽい小物として作っている。

export interface WearItem {
  id: string;
  slot: 'hat' | 'wear';
  name: string;
  /** 解放条件の説明（null なら最初から使える） */
  how: string | null;
  make: (p: PugParts) => void;
}

const mat = (o: Parameters<typeof feltMaterial>[0]): THREE.MeshLambertMaterial =>
  feltMaterial({ vertexColors: true, scale: 3.2, grain: 0.35, rim: 0.35, side: THREE.DoubleSide, ...o });
const mesh = (parts: Part[], o: Parameters<typeof feltMaterial>[0] = {}): THREE.Mesh => {
  const m = new THREE.Mesh(build(parts), mat(o));
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
};
const cyl = (rt: number, rb: number, h: number, n = 28, open = false): THREE.BufferGeometry =>
  new THREE.CylinderGeometry(rt, rb, h, n, 1, open);
const lathe = (pts: [number, number][], n = 32): THREE.BufferGeometry =>
  new THREE.LatheGeometry(pts.map((q) => new THREE.Vector2(q[0], q[1])), n);

const CORAL = 0xe86f5b;
const CREAM = 0xfff6e4;
const MUSTARD = 0xf0b64c;
const NAVY = 0x3b4a78;
const MINT = 0x8fd0bb;
const PINK = 0xf29ac0;
const SKY = 0x6fb7d8;

/** 頭は横長なので、輪ものは少し横に伸ばす */
const HAT_SCALE: [number, number, number] = [1.12, 1, 0.98];

const HATS: WearItem[] = [
  {
    id: 'visor',
    slot: 'hat',
    name: 'サンバイザー',
    how: null,
    make: (p) => {
      const brim = new THREE.Shape();
      brim.absarc(0, 0, 0.215, 0.12, Math.PI - 0.12, false);
      brim.quadraticCurveTo(-0.235, 0.16, -0.17, 0.27);
      brim.quadraticCurveTo(0, 0.36, 0.17, 0.27);
      brim.quadraticCurveTo(0.235, 0.16, 0.213, 0.026);
      const g = new THREE.ExtrudeGeometry(brim, { depth: 0.014, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 2, curveSegments: 18 });
      g.rotateX(Math.PI / 2);
      const m = mesh([
        { g: cyl(0.213, 0.226, 0.06, 36, true), c: CREAM },
        { g: new THREE.TorusGeometry(0.2135, 0.0065, 6, 36), c: CORAL, at: [0, 0.028, 0], rot: [Math.PI / 2, 0, 0] },
        { g: new THREE.TorusGeometry(0.2255, 0.0065, 6, 36), c: CORAL, at: [0, -0.028, 0], rot: [Math.PI / 2, 0, 0] },
        { g, c: CORAL, at: [0, -0.016, 0], rot: [0.16, 0, 0] },
      ]);
      m.scale.set(...HAT_SCALE);
      m.position.set(0, 0.008, 0.012);
      m.rotation.x = -0.1;
      p.hatSlot.add(m);
    },
  },
  {
    id: 'hunting',
    slot: 'hat',
    name: 'ハンチング',
    how: 'ラウンドを1回まわりきる',
    make: (p) => {
      const top = lathe([[0, 0.118], [0.1, 0.112], [0.19, 0.082], [0.238, 0.032], [0.236, -0.006], [0.212, -0.03]]);
      const q = top.attributes.position!;
      for (let i = 0; i < q.count; i++) q.setXYZ(i, q.getX(i), q.getY(i) - q.getZ(i) * 0.14, q.getZ(i) * 1.1 + 0.012);
      top.computeVertexNormals();
      const check = (v: THREE.Vector3): THREE.Color =>
        new THREE.Color(0xb98a5a).lerp(new THREE.Color(0x7a5a42), (Math.floor(v.x * 22 + 50) + Math.floor(v.z * 22 + 50)) & 1 ? 0.5 : 0);
      const m = mesh([
        { g: top, c: check },
        { g: lathe([[0, 0.014], [0.13, 0.01], [0.165, 0], [0.13, -0.008], [0, -0.006]]), c: 0x8a6446, at: [0, -0.046, 0.2], scale: [1.02, 1, 0.66], rot: [0.16, 0, 0] },
        { g: new THREE.SphereGeometry(0.018, 12, 8), c: 0x7a5a42, at: [0, 0.118, 0.01], scale: [1, 0.6, 1] },
      ]);
      m.scale.set(...HAT_SCALE);
      m.position.y = 0.012;
      p.hatSlot.add(m);
    },
  },
  {
    id: 'straw',
    slot: 'hat',
    name: '麦わらぼうし',
    how: 'バーディーを1回とる',
    make: (p) => {
      const weave = (v: THREE.Vector3): THREE.Color => {
        const r = Math.hypot(v.x, v.z);
        return new THREE.Color(0xeecb7e).multiplyScalar(0.92 + 0.12 * Math.sin((r + v.y) * 190));
      };
      const m = mesh(
        [
          { g: lathe([[0, 0.15], [0.1, 0.148], [0.17, 0.128], [0.196, 0.08], [0.208, 0], [0.3, -0.016], [0.37, -0.034], [0.37, -0.042], [0.3, -0.026], [0.2, -0.01]], 40), c: weave },
          { g: cyl(0.2025, 0.2105, 0.042, 40, true), c: CORAL, at: [0, 0.024, 0] },
        ],
        { grain: 0.15 },
      );
      m.scale.set(...HAT_SCALE);
      m.position.set(0, 0.012, 0);
      m.rotation.x = -0.1;
      p.hatSlot.add(m);
    },
  },
  {
    id: 'beanie',
    slot: 'hat',
    name: 'ニットぼう',
    how: 'バンカーから2打以内でカップイン',
    make: (p) => {
      const g = lathe([[0, 0.168], [0.08, 0.158], [0.155, 0.118], [0.205, 0.05], [0.222, -0.02]], 48);
      const q = g.attributes.position!;
      for (let i = 0; i < q.count; i++) {
        const a = Math.atan2(q.getX(i), q.getZ(i));
        const k = 1 + 0.022 * Math.cos(a * 24);
        q.setXYZ(i, q.getX(i) * k, q.getY(i), q.getZ(i) * k);
      }
      g.computeVertexNormals();
      const m = mesh([
        { g, c: (v) => new THREE.Color(Math.floor((v.y + 1) * 26) & 1 ? SKY : CREAM) },
        { g: new THREE.TorusGeometry(0.222, 0.026, 10, 48), c: NAVY, at: [0, -0.02, 0], rot: [Math.PI / 2, 0, 0] },
        { g: lumpy(4, 0.22, 6, 3), c: CREAM, at: [0, 0.205, 0], scale: 0.062 },
      ]);
      m.scale.set(...HAT_SCALE);
      p.hatSlot.add(m);
    },
  },
  {
    id: 'flower',
    slot: 'hat',
    name: 'ボタンの花かざり',
    how: '「ブヒット！」を通算30回',
    make: (p) => {
      const parts: Part[] = [];
      const cols = [PINK, MUSTARD, CREAM, SKY, CORAL];
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2;
        const x = Math.sin(a) * 0.226;
        const z = Math.cos(a) * 0.2;
        const c = cols[i % cols.length]!;
        const big = i % 2 === 0;
        const r = big ? 0.043 : 0.03;
        if (big)
          for (let k = 0; k < 6; k++) {
            const b = (k / 6) * Math.PI * 2;
            parts.push({ g: new THREE.SphereGeometry(0.02, 10, 8), c, at: [x * 1.05 + Math.cos(a) * Math.cos(b) * 0.032, Math.sin(b) * 0.032 + 0.01, z * 1.05 - Math.sin(a) * Math.cos(b) * 0.032], scale: [1, 1, 1] });
          }
        parts.push({ g: new THREE.SphereGeometry(r * 0.55, 12, 8), c: big ? MUSTARD : c, at: [x * 1.14, 0.01, z * 1.14] });
      }
      parts.push({ g: new THREE.TorusGeometry(0.214, 0.011, 8, 40), c: 0x6fa85c, rot: [Math.PI / 2, 0, 0] });
      const m = mesh(parts, { grain: 0.15 });
      m.scale.set(1.1, 1, 0.98);
      m.rotation.x = -0.14;
      m.position.y = -0.002;
      p.hatSlot.add(m);
    },
  },
  {
    id: 'thimble',
    slot: 'hat',
    name: 'ゆびぬきハット',
    how: 'ゆびぬき島（6番）でワンオン',
    make: (p) => {
      const parts: Part[] = [
        { g: lathe([[0, 0.2], [0.06, 0.196], [0.1, 0.17], [0.118, 0.1], [0.134, 0.01], [0.146, 0.008], [0.146, -0.012], [0.13, -0.012]]), c: (v) => new THREE.Color(0xc3ceda).multiplyScalar(0.9 + v.y) },
        { g: new THREE.TorusGeometry(0.131, 0.008, 6, 32), c: CORAL, at: [0, 0.034, 0], rot: [Math.PI / 2, 0, 0] },
      ];
      for (let row = 0; row < 4; row++)
        for (let i = 0; i < 12; i++) {
          const a = ((i + (row & 1) * 0.5) / 12) * Math.PI * 2;
          const r = 0.1265 - row * 0.005;
          parts.push({ g: new THREE.IcosahedronGeometry(0.0085, 1), c: 0x8f9db0, at: [Math.sin(a) * r, 0.062 + row * 0.027, Math.cos(a) * r] });
        }
      const m = mesh(parts, { grain: 0.06, rim: 0.7 });
      m.position.set(0.055, 0.055, 0.01);
      m.rotation.set(-0.1, 0, -0.24);
      p.hatSlot.add(m);
    },
  },
  {
    id: 'party',
    slot: 'hat',
    name: 'パーティーぼうし',
    how: 'みんなでラウンドを1回まわる',
    make: (p) => {
      const m = mesh([
        { g: cyl(0.004, 0.118, 0.27, 32, true), c: (v) => new THREE.Color(Math.floor((v.y * 9 + Math.atan2(v.x, v.z) / (Math.PI * 2) * 2 + 20)) & 1 ? CORAL : CREAM), at: [0, 0.1, 0] },
        { g: lumpy(3, 0.24, 6, 5), c: MUSTARD, at: [0, 0.24, 0], scale: 0.04 },
        { g: new THREE.TorusGeometry(0.117, 0.012, 8, 32), c: MUSTARD, at: [0, -0.034, 0], rot: [Math.PI / 2, 0, 0] },
      ]);
      m.position.set(0, 0.082, 0);
      m.rotation.set(-0.06, 0, 0.1);
      p.hatSlot.add(m);
    },
  },
  {
    id: 'crown',
    slot: 'hat',
    name: 'おうかん',
    how: 'もこもこカップで優勝',
    make: (p) => {
      const n = 60;
      const pos: number[] = [];
      const idx: number[] = [];
      for (let i = 0; i <= n; i++) {
        const a = (i / n) * Math.PI * 2;
        const spike = Math.abs(((i / n) * 6) % 1 - 0.5) * 2;
        for (const [y, r] of [[-0.03, 0.172], [0.05 + spike * 0.085, 0.188 + spike * 0.012]] as const)
          pos.push(Math.sin(a) * r, y, Math.cos(a) * r);
        if (i < n) idx.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      const parts: Part[] = [
        { g, c: 0xf5c542 },
        { g: new THREE.TorusGeometry(0.173, 0.014, 8, 40), c: 0xf9d976, at: [0, -0.028, 0], rot: [Math.PI / 2, 0, 0] },
      ];
      const gem = [CORAL, SKY, MINT, PINK, CORAL, SKY];
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        parts.push(
          { g: new THREE.SphereGeometry(0.017, 12, 10), c: 0xf9d976, at: [Math.sin(a) * 0.2, 0.145, Math.cos(a) * 0.2] },
          { g: new THREE.SphereGeometry(0.018, 12, 10), c: gem[i]!, at: [Math.sin(a + 0.52) * 0.181, 0.008, Math.cos(a + 0.52) * 0.181] },
        );
      }
      const m = mesh(parts, { grain: 0.1, rim: 0.6 });
      m.position.y = 0.066;
      m.rotation.x = -0.08;
      p.hatSlot.add(m);
    },
  },
  { id: 'none', slot: 'hat', name: 'なし', how: null, make: () => undefined },
];

/** 胴にそった服の面。top は前と後ろで高さを変えられる */
function garment(top: (front: number, x: number) => number, bottom: number, grow: number, u0 = 0, u1 = 1): THREE.BufferGeometry {
  const U = 48;
  const W = 14;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const v = new THREE.Vector3();
  for (let i = 0; i <= U; i++) {
    const u = u0 + ((u1 - u0) * i) / U;
    const a = (u - 0.5) * Math.PI * 2;
    for (let j = 0; j <= W; j++) {
      const t = top(Math.cos(a), Math.sin(a));
      const y = t + (bottom - t) * (j / W);
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      v.set(Math.sin(a) * r, y, Math.cos(a) * r);
      bodyShape(v, grow);
      pos.push(v.x, v.y, v.z);
      uv.push(u, (y + 1) / 2);
    }
  }
  for (let i = 0; i < U; i++)
    for (let j = 0; j < W; j++) {
      const a = i * (W + 1) + j;
      const b = a + W + 1;
      idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** 服のふちどり（リブ編み） */
function trim(y: (front: number, x: number) => number, grow: number, r: number): THREE.BufferGeometry {
  const pts: [number, number, number][] = [];
  const v = new THREE.Vector3();
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    const h = y(Math.cos(a), Math.sin(a));
    const q = Math.sqrt(Math.max(0, 1 - h * h));
    v.set(Math.sin(a) * q, h, Math.cos(a) * q);
    bodyShape(v, grow);
    pts.push([v.x, v.y, v.z]);
  }
  return tube(pts, r, 80, 7, true);
}

const vneck = (front: number, x: number): number => 0.84 - (front > 0 ? 0.5 * Math.exp(-((x / 0.3) ** 2)) : 0);

function knit(p: PugParts, tex: THREE.Texture, edge: number): void {
  tex.wrapS = THREE.RepeatWrapping;
  const body = new THREE.Mesh(garment(vneck, -0.52, 0.021), feltMaterial({ map: tex, scale: 4, grain: 0.3, rim: 0.3, side: THREE.DoubleSide }));
  body.castShadow = body.receiveShadow = true;
  p.bodySlot.add(body);
  p.bodySlot.add(mesh([
    { g: trim(vneck, 0.022, 0.0125), c: edge },
    { g: trim(() => -0.52, 0.022, 0.0145), c: edge },
  ]));
}

const WEARS: WearItem[] = [
  {
    id: 'argyle',
    slot: 'wear',
    name: 'アーガイルベスト',
    how: null,
    make: (p) =>
      knit(
        p,
        drawTexture(1024, 512, (g, w, h) => {
          g.fillStyle = '#e86f5b';
          g.fillRect(0, 0, w, h);
          const cw = w / 9;
          const ch = h / 4;
          for (let j = -1; j < 5; j++)
            for (let i = 0; i < 10; i++) {
              const x = i * cw + (j & 1 ? cw / 2 : 0);
              const y = j * (ch / 2) * 1.0 + h * 0.2;
              g.fillStyle = (i + j) % 2 ? '#fff1da' : '#f4a890';
              g.beginPath();
              g.moveTo(x, y - ch * 0.46);
              g.lineTo(x + cw * 0.46, y);
              g.lineTo(x, y + ch * 0.46);
              g.lineTo(x - cw * 0.46, y);
              g.fill();
            }
          g.strokeStyle = 'rgba(70,80,130,.75)';
          g.lineWidth = 3.5;
          g.setLineDash([9, 7]);
          for (let i = -6; i < 18; i++) {
            g.beginPath();
            g.moveTo((i * cw) / 1, h * 0.2 - ch);
            g.lineTo(i * cw + (cw / ch) * (h + ch), h * 1.2);
            g.moveTo(i * cw + cw, h * 0.2 - ch);
            g.lineTo(i * cw + cw - (cw / ch) * (h + ch), h * 1.2);
            g.stroke();
          }
        }),
        CREAM,
      ),
  },
  {
    id: 'border',
    slot: 'wear',
    name: 'ボーダーベスト',
    how: '9ホールすべてでカップイン',
    make: (p) =>
      knit(
        p,
        drawTexture(64, 512, (g, w, h) => {
          g.fillStyle = '#fff6e4';
          g.fillRect(0, 0, w, h);
          g.fillStyle = '#3b6fa8';
          for (let y = 0; y < h; y += 56) g.fillRect(0, y, w, 26);
        }),
        0x3b6fa8,
      ),
  },
  {
    id: 'bandana',
    slot: 'wear',
    name: '肉球バンダナ',
    how: 'パー以下のホールを通算10回',
    make: (p) => {
      const tex = drawTexture(512, 512, (g, w, h) => {
        g.fillStyle = '#d9503f';
        g.fillRect(0, 0, w, h);
        for (let j = 0; j < 9; j++) for (let i = 0; i < 12; i++) drawPaw(g, i * 46 + (j & 1 ? 23 : 0), j * 60 + 20, 11, '#fff3df');
      });
      // 首から胸へ三角にたれる布
      const g = new THREE.BufferGeometry();
      const pos: number[] = [];
      const uv: number[] = [];
      const idx: number[] = [];
      const v = new THREE.Vector3();
      const N = 12;
      for (let j = 0; j <= N; j++) {
        const t = j / N;
        const y = 0.84 - 0.86 * t;
        const half = 1.15 * (1 - t) + 0.02;
        for (let i = 0; i <= N; i++) {
          const a = ((i / N) * 2 - 1) * half;
          const r = Math.sqrt(1 - y * y);
          v.set(Math.sin(a) * r, y, Math.cos(a) * r);
          bodyShape(v, 0.034);
          pos.push(v.x, v.y, v.z);
          uv.push(0.5 + Math.sin(a) * 0.5, 1 - t);
          if (i < N && j < N) {
            const k = j * (N + 1) + i;
            idx.push(k, k + N + 1, k + 1, k + 1, k + N + 1, k + N + 2);
          }
        }
      }
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, feltMaterial({ map: tex, scale: 4, grain: 0.25, rim: 0.3, side: THREE.DoubleSide }));
      m.castShadow = true;
      p.bodySlot.add(m);
      p.bodySlot.add(mesh([{ g: trim(() => 0.84, 0.03, 0.021), c: 0xd9503f }, { g: new THREE.SphereGeometry(0.03, 12, 10), c: 0xd9503f, at: [0, 0.235, -0.165] }]));
    },
  },
  {
    id: 'bow',
    slot: 'wear',
    name: 'ちょうネクタイ',
    how: 'ワンパットを通算10回',
    make: (p) => {
      const wing = (s: number): Part => {
        const g = new THREE.SphereGeometry(1, 20, 14);
        const q = g.attributes.position!;
        for (let i = 0; i < q.count; i++) {
          const x = (q.getX(i) + 1) / 2;
          q.setXYZ(i, s * x * 0.105, q.getY(i) * (0.018 + 0.046 * x), q.getZ(i) * (0.014 + 0.012 * x));
        }
        g.computeVertexNormals();
        return { g, c: NAVY };
      };
      const m = mesh([
        wing(1),
        wing(-1),
        { g: new THREE.SphereGeometry(0.024, 14, 10), c: MUSTARD, scale: [0.9, 1.1, 0.9] },
      ]);
      m.position.set(0, 0.2, 0.208);
      m.rotation.x = -0.2;
      p.bodySlot.add(m, mesh([{ g: trim(() => 0.82, 0.022, 0.012), c: CREAM }]));
    },
  },
  {
    id: 'scarf',
    slot: 'wear',
    name: 'しましまマフラー',
    how: 'うら面を1ラウンドまわる',
    make: (p) => {
      const stripe = (v: THREE.Vector3): THREE.Color =>
        new THREE.Color(Math.floor((Math.atan2(v.x, v.z) / (Math.PI * 2)) * 18 + 40) & 1 ? MINT : CREAM);
      const tail = new THREE.BoxGeometry(0.085, 0.24, 0.026, 1, 12, 1);
      const m = mesh([
        { g: trim(() => 0.84, 0.03, 0.041), c: stripe },
        { g: tail, c: (v) => new THREE.Color(Math.floor(v.y * 24 + 50) & 1 ? MINT : CREAM), at: [0.085, 0.09, 0.262], rot: [0.05, 0.25, 0.1] },
      ]);
      p.bodySlot.add(m);
    },
  },
  {
    id: 'cape',
    slot: 'wear',
    name: 'ヒーローマント',
    how: 'イーグル以上を1回とる',
    make: (p) => {
      const U = 16;
      const W = 14;
      const pos: number[] = [];
      const idx: number[] = [];
      for (let j = 0; j <= W; j++)
        for (let i = 0; i <= U; i++) {
          const t = j / W;
          const s = (i / U) * 2 - 1;
          const half = 0.15 + 0.17 * t;
          const fold = Math.cos(s * Math.PI * 2.5) * 0.02 * t;
          pos.push(s * half, 0.23 - t * 0.5, -0.17 - 0.16 * Math.sin(t * 1.5) + Math.abs(s) * 0.06 * (1 - t) - fold);
          if (i < U && j < W) {
            const k = j * (U + 1) + i;
            idx.push(k, k + 1, k + U + 1, k + 1, k + U + 2, k + U + 1);
          }
        }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      const m = mesh([
        { g, c: (v) => new THREE.Color(v.y < -0.235 ? MUSTARD : 0xd94a4a) },
        { g: trim(() => 0.84, 0.026, 0.018), c: 0xd94a4a },
        { g: new THREE.SphereGeometry(0.032, 14, 12), c: MUSTARD, at: [0, 0.212, 0.202], scale: [1, 1, 0.55] },
      ]);
      p.bodySlot.add(m);
    },
  },
  { id: 'bare', slot: 'wear', name: 'なし', how: null, make: () => undefined },
];

export const WEAR_ITEMS: readonly WearItem[] = [...HATS, ...WEARS];
export const wearById = (id: string): WearItem | undefined => WEAR_ITEMS.find((w) => w.id === id);

/** しまう。作ったときの形と素材も片付ける */
export function undress(p: PugParts): void {
  for (const slot of [p.hatSlot, p.neckSlot, p.bodySlot]) {
    for (const c of [...slot.children]) {
      c.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          (o.geometry as THREE.BufferGeometry).dispose();
          const m = o.material as THREE.MeshLambertMaterial;
          m.map?.dispose();
          m.dispose();
        }
      });
      slot.remove(c);
    }
  }
}
