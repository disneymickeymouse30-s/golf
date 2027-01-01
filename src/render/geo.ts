import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { noise2 } from '../core/math';

type Paint = number | ((p: THREE.Vector3, n: THREE.Vector3) => THREE.Color | number);

export interface Part {
  g: THREE.BufferGeometry;
  c: Paint;
  /** 個体ごとの色づけを受けるか（木の葉は受ける、幹は受けない） */
  tint?: number;
  at?: [number, number, number];
  rot?: [number, number, number];
  scale?: number | [number, number, number];
}

const tmpC = new THREE.Color();

/** 部品を1つの形にまとめ、頂点に色を塗る。1回の描画で済むので軽い */
export function build(parts: readonly Part[]): THREE.BufferGeometry {
  const list = parts.map((p) => {
    let g = p.g.clone();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    if (!g.index) {
      const n = g.attributes.position!.count;
      g.setIndex(Array.from({ length: n }, (_, i) => i));
    }
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(...(p.at ?? [0, 0, 0])),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...(p.rot ?? [0, 0, 0]))),
      typeof p.scale === 'number' ? new THREE.Vector3(p.scale, p.scale, p.scale) : new THREE.Vector3(...(p.scale ?? [1, 1, 1])),
    );
    g = g.applyMatrix4(m);
    const pos = g.attributes.position!;
    const nor = g.attributes.normal!;
    const col = new Float32Array(pos.count * 3);
    const tint = new Float32Array(pos.count).fill(p.tint ?? 0);
    const vp = new THREE.Vector3();
    const vn = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      if (typeof p.c === 'number') tmpC.set(p.c);
      else {
        vp.fromBufferAttribute(pos, i);
        vn.fromBufferAttribute(nor, i);
        const r = p.c(vp, vn);
        if (typeof r === 'number') tmpC.set(r);
        else tmpC.copy(r);
      }
      tmpC.toArray(col, i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aTint', new THREE.BufferAttribute(tint, 1));
    return g;
  });
  const out = mergeGeometries(list, false)!;
  for (const g of list) g.dispose();
  return out;
}

/** 色を明るさだけ変える */
export const shadeOf = (hex: number, k: number): THREE.Color => new THREE.Color(hex).multiplyScalar(k);

/** でこぼこした毛糸玉のような球 */
export function lumpy(detail: number, amp: number, freq: number, seed: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.attributes.position!;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n =
      noise2(v.x * freq + 9, v.y * freq + v.z * 1.7 * freq, seed) * 0.6 + noise2(v.z * freq * 2.1, v.x * freq * 2 - v.y * freq, seed + 1) * 0.4;
    v.multiplyScalar(1 + n * amp);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  // 面ごとに分かれた頂点の法線を球の向きに寄せて、やわらかく見せる
  const q = g.attributes.normal!;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    q.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
}

/** 角の丸い板（布タグや看板） */
export function slab(w: number, h: number, d: number, r: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  const g = new THREE.ExtrudeGeometry(s, { depth: d - 0.02, bevelEnabled: true, bevelSize: 0.01, bevelThickness: 0.01, bevelSegments: 1, curveSegments: 5 });
  g.translate(0, 0, -d / 2 + 0.01);
  return g;
}

/** 点列に沿った管（糸・しっぽ） */
export function tube(pts: [number, number, number][], r: number, seg = 32, radial = 7, closed = false): THREE.BufferGeometry {
  const c = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), closed);
  return new THREE.TubeGeometry(c, seg, r, radial, closed);
}
