// コースの部品になる図形。符号つき距離（内側がマイナス）で扱う。
// 座標は「コース図」の座標: x = 右がプラス, f = 前（グリーン方向）がプラス。単位は m。

export type P2 = readonly [number, number];

export type Shape =
  | { k: 'circle'; x: number; f: number; r: number }
  | { k: 'ellipse'; x: number; f: number; rx: number; rf: number; rot?: number }
  | { k: 'capsule'; a: P2; b: P2; r: number }
  | { k: 'path'; pts: readonly (readonly [number, number, number])[] }
  | { k: 'blob'; c: readonly (readonly [number, number, number])[]; s: number }
  | { k: 'paw'; x: number; f: number; s: number; rot?: number }
  | { k: 'bone'; x: number; f: number; len: number; r: number; rot?: number }
  /** of から by をくり抜いた形（池の中の島など） */
  | { k: 'cut'; of: Shape; by: readonly Shape[] };

export interface Bounds {
  x0: number;
  x1: number;
  f0: number;
  f1: number;
}

const smin = (a: number, b: number, k: number): number => {
  if (k <= 0) return Math.min(a, b);
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};

function segDist(
  px: number,
  pf: number,
  ax: number,
  af: number,
  bx: number,
  bf: number,
): { d: number; t: number } {
  const dx = bx - ax;
  const df = bf - af;
  const l2 = dx * dx + df * df;
  let t = l2 > 0 ? ((px - ax) * dx + (pf - af) * df) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return { d: Math.hypot(px - ax - dx * t, pf - af - df * t), t };
}

/** 制御点を Catmull-Rom でなめらかな折れ線にする（幅も補間） */
export function smoothPath(
  pts: readonly (readonly [number, number, number])[],
  step = 7,
): [number, number, number][] {
  if (pts.length < 2) return pts.map((p) => [p[0], p[1], p[2]]);
  const out: [number, number, number][] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)]!;
    const p1 = pts[i]!;
    const p2 = pts[i + 1]!;
    const p3 = pts[Math.min(pts.length - 1, i + 2)]!;
    const n = Math.max(1, Math.round(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / step));
    for (let j = 0; j < n; j++) {
      const t = j / n;
      const cr = (a: number, b: number, c: number, d: number): number =>
        0.5 *
        (2 * b +
          (c - a) * t +
          (2 * a - 5 * b + 4 * c - d) * t * t +
          (3 * b - a - 3 * c + d) * t * t * t);
      out.push([
        cr(p0[0], p1[0], p2[0], p3[0]),
        cr(p0[1], p1[1], p2[1], p3[1]),
        cr(p0[2], p1[2], p2[2], p3[2]),
      ]);
    }
  }
  const last = pts[pts.length - 1]!;
  out.push([last[0], last[1], last[2]]);
  return out;
}

/** 肉球の形: 大きなパッド1つと指4つ */
export function pawCircles(
  x: number,
  f: number,
  s: number,
  rot = 0,
): { pad: [number, number, number][]; toes: [number, number, number][] } {
  const c = Math.cos(rot);
  const n = Math.sin(rot);
  const at = (dx: number, df: number, r: number): [number, number, number] => [
    x + (dx * c + df * n) * s,
    f + (-dx * n + df * c) * s,
    r * s,
  ];
  return {
    pad: [at(-0.42, -0.36, 0.52), at(0.42, -0.36, 0.52), at(0, 0.02, 0.6)],
    toes: [at(-1.05, 0.32, 0.34), at(-0.4, 0.95, 0.38), at(0.4, 0.95, 0.38), at(1.05, 0.32, 0.34)],
  };
}

/** 図形を距離関数と影響範囲に変換する */
export function compileShape(shape: Shape): { sd: (x: number, f: number) => number; b: Bounds } {
  switch (shape.k) {
    case 'circle': {
      const { x, f, r } = shape;
      return {
        sd: (px, pf) => Math.hypot(px - x, pf - f) - r,
        b: { x0: x - r, x1: x + r, f0: f - r, f1: f + r },
      };
    }
    case 'ellipse': {
      const { x, f, rx, rf } = shape;
      const c = Math.cos(shape.rot ?? 0);
      const s = Math.sin(shape.rot ?? 0);
      const m = Math.max(rx, rf);
      return {
        sd: (px, pf) => {
          const dx = px - x;
          const df = pf - f;
          const u = dx * c - df * s;
          const v = dx * s + df * c;
          const k0 = Math.hypot(u / rx, v / rf);
          const k1 = Math.hypot(u / (rx * rx), v / (rf * rf));
          return k1 < 1e-9 ? -Math.min(rx, rf) : (k0 * (k0 - 1)) / k1;
        },
        b: { x0: x - m, x1: x + m, f0: f - m, f1: f + m },
      };
    }
    case 'capsule': {
      const { a, b, r } = shape;
      return {
        sd: (px, pf) => segDist(px, pf, a[0], a[1], b[0], b[1]).d - r,
        b: {
          x0: Math.min(a[0], b[0]) - r,
          x1: Math.max(a[0], b[0]) + r,
          f0: Math.min(a[1], b[1]) - r,
          f1: Math.max(a[1], b[1]) + r,
        },
      };
    }
    case 'path': {
      const p = smoothPath(shape.pts);
      let x0 = Infinity;
      let x1 = -Infinity;
      let f0 = Infinity;
      let f1 = -Infinity;
      for (const q of p) {
        x0 = Math.min(x0, q[0] - q[2]);
        x1 = Math.max(x1, q[0] + q[2]);
        f0 = Math.min(f0, q[1] - q[2]);
        f1 = Math.max(f1, q[1] + q[2]);
      }
      return {
        sd: (px, pf) => {
          let best = Infinity;
          for (let i = 0; i < p.length - 1; i++) {
            const a = p[i]!;
            const b = p[i + 1]!;
            const { d, t } = segDist(px, pf, a[0], a[1], b[0], b[1]);
            const v = d - (a[2] + (b[2] - a[2]) * t);
            if (v < best) best = v;
          }
          return best;
        },
        b: { x0, x1, f0, f1 },
      };
    }
    case 'blob': {
      const { c, s } = shape;
      let x0 = Infinity;
      let x1 = -Infinity;
      let f0 = Infinity;
      let f1 = -Infinity;
      for (const q of c) {
        x0 = Math.min(x0, q[0] - q[2]);
        x1 = Math.max(x1, q[0] + q[2]);
        f0 = Math.min(f0, q[1] - q[2]);
        f1 = Math.max(f1, q[1] + q[2]);
      }
      return {
        sd: (px, pf) => {
          let d = Infinity;
          for (const q of c) {
            const e = Math.hypot(px - q[0], pf - q[1]) - q[2];
            d = d === Infinity ? e : smin(d, e, s);
          }
          return d;
        },
        b: { x0: x0 - s, x1: x1 + s, f0: f0 - s, f1: f1 + s },
      };
    }
    case 'paw': {
      const { pad, toes } = pawCircles(shape.x, shape.f, shape.s, shape.rot ?? 0);
      const m = 1.6 * shape.s;
      const k = 0.35 * shape.s;
      return {
        sd: (px, pf) => {
          let d = Infinity;
          for (const q of pad) {
            const e = Math.hypot(px - q[0], pf - q[1]) - q[2];
            d = d === Infinity ? e : smin(d, e, k);
          }
          for (const q of toes) d = Math.min(d, Math.hypot(px - q[0], pf - q[1]) - q[2]);
          return d;
        },
        b: { x0: shape.x - m, x1: shape.x + m, f0: shape.f - m, f1: shape.f + m },
      };
    }
    case 'cut': {
      const of = compileShape(shape.of);
      const by = shape.by.map(compileShape);
      return {
        sd: (px, pf) => {
          let d = of.sd(px, pf);
          for (const q of by) d = Math.max(d, -q.sd(px, pf));
          return d;
        },
        b: of.b,
      };
    }
    case 'bone': {
      const { x, f, len, r } = shape;
      const c = Math.cos(shape.rot ?? 0);
      const s = Math.sin(shape.rot ?? 0);
      const h = len / 2;
      const kr = r * 1.45;
      const knobs: P2[] = [
        [-r * 0.95, h],
        [r * 0.95, h],
        [-r * 0.95, -h],
        [r * 0.95, -h],
      ];
      const m = h + kr * 2;
      return {
        sd: (px, pf) => {
          const dx = px - x;
          const df = pf - f;
          const u = dx * c - df * s;
          const v = dx * s + df * c;
          let d = segDist(u, v, 0, -h, 0, h).d - r;
          for (const q of knobs) d = smin(d, Math.hypot(u - q[0], v - q[1]) - kr, r * 0.8);
          return d;
        },
        b: { x0: x - m, x1: x + m, f0: f - m, f1: f + m },
      };
    }
  }
}
