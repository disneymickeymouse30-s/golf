import * as THREE from 'three';
import type { LandmarkKind } from '../core/types';
import { build, lumpy, slab, tube, type Part } from './geo';
import type { Palette } from './palette';

const cyl = (rt: number, rb: number, h: number, n = 20, open = false): THREE.BufferGeometry =>
  new THREE.CylinderGeometry(rt, rb, h, n, 1, open);
const ball = (r: number, d = 3): THREE.BufferGeometry => new THREE.IcosahedronGeometry(r, d);
const lathe = (pts: [number, number][], n = 28): THREE.BufferGeometry =>
  new THREE.LatheGeometry(pts.map((p) => new THREE.Vector2(p[0], p[1])), n);

const CREAM = 0xfff3dc;
const CORAL = 0xe86f5b;
const MINT = 0x8fd0bb;
const MUSTARD = 0xf0b64c;
const NAVY = 0x3b4a78;
const STEEL = 0xb9c6d2;
const DARK = 0x4a3b38;

const buttonHoles = (r: number, z: number, c = DARK): Part[] =>
  [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ].map(([x, y]) => ({
    g: cyl(r * 0.13, r * 0.13, 0.12, 14),
    c,
    at: [x! * r * 0.24, y! * r * 0.24, z] as [number, number, number],
    rot: [Math.PI / 2, 0, 0] as [number, number, number],
  }));

/** 厚みのあるボタン（+Z 向き） */
export function buttonParts(r: number, h: number, color: number): Part[] {
  return [
    { g: cyl(r, r, h, 36), c: color, rot: [Math.PI / 2, 0, 0] },
    { g: new THREE.TorusGeometry(r * 0.88, h * 0.34, 8, 36), c: new THREE.Color(color).offsetHSL(0, 0, 0.06).getHex(), at: [0, 0, h * 0.42] },
    ...buttonHoles(r, h / 2),
  ];
}

/** コースの外に立つ、巨大な裁縫道具たち。原点が地面、+Z が正面 */
export function landmark(kind: LandmarkKind, pal: Palette): THREE.BufferGeometry {
  const parts: Part[] = [];
  switch (kind) {
    case 'thimble': {
      parts.push({
        g: lathe([[0, 8], [1.6, 7.8], [2.5, 7.2], [2.9, 6.4], [3.3, 3], [3.7, 0.6], [3.9, 0.55], [3.9, 0], [3.5, 0]]),
        c: (p) => new THREE.Color(STEEL).multiplyScalar(0.85 + p.y * 0.03),
      });
      for (let row = 0; row < 6; row++) {
        const y = 2.2 + row * 0.85;
        const r = 3.42 - (y - 2.2) * 0.13;
        const n = 18;
        for (let i = 0; i < n; i++) {
          const a = ((i + (row & 1) * 0.5) / n) * Math.PI * 2;
          parts.push({ g: ball(0.2, 1), c: 0x8795a8, at: [Math.sin(a) * r, y, Math.cos(a) * r], scale: [1, 1, 0.5] });
        }
      }
      parts.push({ g: new THREE.TorusGeometry(3.66, 0.18, 8, 36), c: CORAL, at: [0, 1.25, 0], rot: [Math.PI / 2, 0, 0] });
      break;
    }
    case 'machine': {
      parts.push(
        { g: slab(15, 1.6, 6.4, 0.6), c: 0xd9b48a, at: [0, 0.8, 0] },
        { g: slab(14, 1.8, 5.4, 0.8), c: MINT, at: [0, 2.4, 0] },
        { g: slab(3.6, 8, 4, 1.1), c: MINT, at: [5, 7, 0] },
        { g: slab(12.6, 3.2, 3.8, 1.2), c: MINT, at: [0.4, 10.2, 0] },
        { g: slab(3.2, 4.6, 3.6, 1.0), c: CREAM, at: [-4.9, 9.2, 0] },
        { g: cyl(0.16, 0.05, 3.2, 8), c: STEEL, at: [-4.9, 5.3, 0] },
        { g: slab(1.5, 0.3, 1.3, 0.12), c: STEEL, at: [-4.9, 3.7, 0] },
        { g: cyl(1.5, 1.5, 0.8, 24), c: CORAL, at: [7.2, 9.6, 0], rot: [0, 0, Math.PI / 2] },
        { g: cyl(0.75, 0.75, 1.9, 16), c: CORAL, at: [3.2, 12.9, 0] },
        { g: cyl(1.05, 1.05, 0.25, 18), c: 0xe7c79a, at: [3.2, 11.95, 0] },
        { g: cyl(1.05, 1.05, 0.25, 18), c: 0xe7c79a, at: [3.2, 13.9, 0] },
        { g: tube([[3.2, 13, 0.75], [0, 12.6, 1], [-3, 12.3, 1], [-4.6, 11, 1.9], [-4.9, 7, 1.2], [-4.9, 4.2, 0.2]], 0.07, 30, 5), c: CORAL },
      );
      for (const [dx, dy, r] of [[0, -0.2, 0.62], [-0.72, 0.48, 0.27], [-0.26, 0.86, 0.3], [0.26, 0.86, 0.3], [0.72, 0.48, 0.27]] as const)
        parts.push({ g: cyl(r, r, 0.2, 16), c: CREAM, at: [1.4 + dx, 10.0 + dy, 1.95], rot: [Math.PI / 2, 0, 0] });
      break;
    }
    case 'scissors': {
      for (const s of [1, -1]) {
        const blade = new THREE.Shape();
        blade.moveTo(-0.95, 0);
        blade.quadraticCurveTo(-0.7, -6.4, 0.1, -10.5);
        blade.quadraticCurveTo(0.75, -5, 0.85, 0);
        blade.lineTo(0.5, 2.4);
        blade.lineTo(-0.5, 2.4);
        const g = new THREE.ExtrudeGeometry(blade, { depth: 0.3, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.08, bevelSegments: 1 });
        const lean = s * 0.24;
        parts.push(
          { g, c: STEEL, at: [0, 10.3, s * 0.22 - 0.15], rot: [0, 0, lean], scale: [s, 1, 1] },
          { g: new THREE.TorusGeometry(1.9, 0.5, 10, 28), c: s > 0 ? CORAL : MUSTARD, at: [-s * 1.95, 14.8, s * 0.22], rot: [0, 0, lean], scale: [0.85, 1.25, 1] },
        );
      }
      parts.push({ g: cyl(0.42, 0.42, 1.1, 16), c: 0x8795a8, at: [0, 10.3, 0], rot: [Math.PI / 2, 0, 0] });
      break;
    }
    case 'cushion': {
      const g = new THREE.SphereGeometry(6, 40, 20);
      const p = g.attributes.position!;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i);
        const y = p.getY(i);
        const z = p.getZ(i);
        const a = Math.atan2(x, z);
        const r = Math.hypot(x, z) / 6;
        const crease = 1 - 0.1 * (1 - Math.abs(Math.cos(a * 4))) * r;
        const dip = 1 - 0.28 * Math.max(0, 1 - r * 1.8) * Math.sign(y);
        p.setXYZ(i, x * crease, y * 0.66 * (y > 0 ? dip : 1), z * crease);
      }
      g.computeVertexNormals();
      parts.push({ g, c: (q) => new THREE.Color(0xe58fa6).multiplyScalar(0.82 + q.y * 0.05), at: [0, 3.9, 0] });
      const heads = [CORAL, MUSTARD, 0x6fb7d8, CREAM, MINT, 0xb58bd0];
      for (let i = 0; i < 9; i++) {
        const a = i * 2.4;
        const r = 1.2 + (i % 3) * 1.3;
        const tilt = 0.12 + r * 0.08;
        const x = Math.sin(a) * r;
        const z = Math.cos(a) * r;
        const h = 3.6 + (i % 4) * 0.7;
        parts.push(
          { g: cyl(0.07, 0.07, h, 6), c: STEEL, at: [x + Math.sin(a) * tilt * h * 0.5, 6.2 + h / 2, z + Math.cos(a) * tilt * h * 0.5], rot: [Math.cos(a) * tilt, 0, -Math.sin(a) * tilt] },
          { g: ball(0.48, 3), c: heads[i % 6]!, at: [x + Math.sin(a) * tilt * h, 6.2 + h, z + Math.cos(a) * tilt * h] },
        );
      }
      break;
    }
    case 'tape': {
      for (let i = 0; i < 3; i++)
        parts.push({ g: new THREE.TorusGeometry(4.6 - i * 0.95, 0.5, 4, 40), c: i & 1 ? 0xf7d774 : MUSTARD, at: [0, 5.2, 0], rot: [0, Math.PI / 2, 0], scale: [1, 1, 3.4] });
      parts.push({ g: cyl(1.5, 1.5, 3.3, 22), c: NAVY, at: [0, 5.2, 0], rot: [0, 0, Math.PI / 2] });
      const L = 20;
      parts.push({ g: new THREE.BoxGeometry(3.3, 0.16, L), c: MUSTARD, at: [0, 0.55, L / 2] });
      for (let i = 0; i < 20; i++)
        parts.push({ g: new THREE.BoxGeometry(i % 5 === 0 ? 1.7 : 0.9, 0.05, 0.12), c: DARK, at: [1.65 - (i % 5 === 0 ? 0.85 : 0.45), 0.66, 0.8 + i] });
      break;
    }
    case 'needle': {
      // 針と、地面をくぐり抜ける赤い糸
      parts.push(
        { g: cyl(0.32, 0.02, 13, 12), c: STEEL, at: [0, 7.4, 0], rot: [0.5, 0, 0] },
        { g: new THREE.TorusGeometry(0.5, 0.17, 8, 18), c: STEEL, at: [0, 13.6, 3.38], rot: [0.5, 0, 0], scale: [0.62, 1.5, 1] },
        { g: tube([[0, 13.6, 3.4], [1.2, 11, 7], [0.3, 5, 9.5], [0, -0.8, 10.5]], 0.16, 36, 7), c: CORAL },
      );
      for (let i = 0; i < 5; i++)
        parts.push({ g: new THREE.TorusGeometry(2.6, 0.16, 7, 20, Math.PI), c: CORAL, at: [0, -0.7, 15 + i * 8], rot: [0, Math.PI / 2, 0], scale: [1, 0.72, 1] });
      break;
    }
    case 'button':
      for (const p of buttonParts(5.4, 1.3, 0x7cc0d8)) {
        parts.push({ ...p, at: [p.at?.[0] ?? 0, (p.at?.[1] ?? 0) + 5.1, p.at?.[2] ?? 0] });
      }
      for (const p of buttonParts(2.7, 0.9, MUSTARD)) {
        parts.push({ ...p, at: [(p.at?.[0] ?? 0) + 6.6, (p.at?.[1] ?? 0) + 2.5, (p.at?.[2] ?? 0) + 2] });
      }
      parts.push(
        { g: tube([[-1.3, 6.4, 0.7], [0, 5.2, 0.95], [1.3, 3.8, 0.7]], 0.16, 12, 6), c: CREAM },
        { g: tube([[1.3, 6.4, 0.7], [0, 5.2, 1.0], [-1.3, 3.8, 0.7]], 0.16, 12, 6), c: CREAM },
      );
      break;
    case 'doghouse': {
      const roof = new THREE.Shape();
      roof.moveTo(-7.4, 0);
      roof.lineTo(0, 6.2);
      roof.lineTo(7.4, 0);
      roof.lineTo(6.2, -0.7);
      roof.lineTo(0, 4.5);
      roof.lineTo(-6.2, -0.7);
      const gable = new THREE.Shape();
      gable.moveTo(-5.8, 0);
      gable.lineTo(-5.8, 6);
      gable.lineTo(0, 10.9);
      gable.lineTo(5.8, 6);
      gable.lineTo(5.8, 0);
      parts.push(
        { g: new THREE.ExtrudeGeometry(gable, { depth: 9, bevelEnabled: false }), c: CREAM, at: [0, 0, -9] },
        { g: new THREE.ExtrudeGeometry(roof, { depth: 11, bevelEnabled: false }), c: CORAL, at: [0, 6.2, -10] },
        { g: cyl(2.3, 2.3, 0.3, 28), c: DARK, at: [0, 3.2, 0.05], rot: [Math.PI / 2, 0, 0] },
        { g: new THREE.BoxGeometry(4.6, 3.2, 0.3), c: DARK, at: [0, 1.6, 0.05] },
        { g: slab(5.4, 1.5, 0.3, 0.6), c: 0xe7c79a, at: [0, 7.1, 0.25] },
      );
      for (const [dx, dy, r] of [[0, -0.1, 0.34], [-0.42, 0.22, 0.15], [-0.15, 0.42, 0.16], [0.15, 0.42, 0.16], [0.42, 0.22, 0.15]] as const)
        parts.push({ g: cyl(r, r, 0.1, 14), c: DARK, at: [dx, 7.0 + dy, 0.45], rot: [Math.PI / 2, 0, 0] });
      // 三角旗のガーランド
      const flags = [MUSTARD, MINT, 0xe58fa6, 0x6fb7d8];
      const tri = new THREE.Shape();
      tri.moveTo(-0.6, 0);
      tri.lineTo(0.6, 0);
      tri.lineTo(0, -1.5);
      for (const s of [1, -1]) {
        parts.push({ g: cyl(0.16, 0.16, 9, 8), c: 0xe7c79a, at: [s * 17, 4.5, 2] });
        for (let i = 0; i < 7; i++) {
          const u = (i + 0.5) / 7;
          const x = s * (7.5 + u * 9.5);
          const y = 6.4 + u * 2.4 - Math.sin(u * Math.PI) * 1.6;
          parts.push({ g: new THREE.ExtrudeGeometry(tri, { depth: 0.08, bevelEnabled: false }), c: flags[i % 4]!, at: [x, y, 1 + u] });
        }
      }
      break;
    }
    case 'bowl': {
      parts.push({
        g: lathe([[0, 0.3], [5.4, 0.3], [6.4, 0], [6.6, 0.3], [5.2, 4.4], [4.9, 4.7], [4.6, 4.4], [4.4, 3.2], [0, 3.0]], 36),
        c: (p) => new THREE.Color(Math.hypot(p.x, p.z) < 4.55 && p.y > 1 ? CREAM : 0x6fb7d8),
      });
      for (let i = 0; i < 34; i++) {
        const a = i * 2.39996;
        const r = Math.sqrt((i + 0.5) / 34) * 3.9;
        parts.push({ g: lumpy(1, 0.1, 2, i), c: i % 3 === 0 ? 0xc98a52 : 0xb27443, at: [Math.sin(a) * r, 3.3 + (1 - r / 4) * 1.3, Math.cos(a) * r], scale: 0.72 });
      }
      for (const [dx, dy, r] of [[0, -0.35, 0.95], [-1.15, 0.6, 0.42], [-0.42, 1.2, 0.46], [0.42, 1.2, 0.46], [1.15, 0.6, 0.42]] as const)
        parts.push({ g: cyl(r, r, 0.25, 16), c: CREAM, at: [dx, 2.05 + dy * 0.9, 6.02 - (dy + 0.35) * 0.3], rot: [Math.PI / 2 - 0.31, 0, 0] });
      break;
    }
  }
  void pal;
  return build(parts);
}
