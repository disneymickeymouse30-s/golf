import { clamp, hash2, noise2, smoothstep } from './math';
import { compileShape, type Shape } from './shapes';
import type { HoleDef, Surface, Tree, TreeKind } from './types';

/** グリッドの間隔 (m) */
export const CELL = 0.5;
const COARSE = 4; // 粗い格子は CELL * 4 = 2m
const FAR = 40;
/** フェアウェイからこの距離を超えると深いラフ */
export const DEEP_FROM = 13;
export const FRINGE = 1.4;

/** 木の当たり判定のもとになる寸法（s = 1 のとき） */
export const TREE_DIM: Record<
  TreeKind,
  {
    trunkR: number;
    trunkH: number;
    /** 葉の中心の高さ・水平半径・縦半径。0 なら葉なし */
    canopyY: number;
    canopyR: number;
    canopyH: number;
    /** 固い塊（糸巻き・毛糸玉）の半径と高さ */
    solidR: number;
    solidH: number;
    height: number;
  }
> = {
  pom: { trunkR: 0.24, trunkH: 3.4, canopyY: 5.0, canopyR: 2.5, canopyH: 2.35, solidR: 0, solidH: 0, height: 7.35 },
  cone: { trunkR: 0.26, trunkH: 2.0, canopyY: 5.3, canopyR: 2.1, canopyH: 3.9, solidR: 0, solidH: 0, height: 9.2 },
  pin: { trunkR: 0.13, trunkH: 9.0, canopyY: 0, canopyR: 0, canopyH: 0, solidR: 0, solidH: 0, height: 10.2 },
  spool: { trunkR: 0, trunkH: 0, canopyY: 0, canopyR: 0, canopyH: 0, solidR: 2.0, solidH: 4.6, height: 4.6 },
  yarn: { trunkR: 0, trunkH: 0, canopyY: 0, canopyR: 0, canopyH: 0, solidR: 1.35, solidH: 2.5, height: 2.6 },
};

/** 点の列をなめらかにつなぐ（段差が欲しいところは点を近づけて置く） */
export function profile(pts: readonly (readonly [number, number])[], f: number): number {
  if (pts.length === 0) return 0;
  const first = pts[0]!;
  if (f <= first[0]) return first[1];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    if (f <= b[0]) return a[1] + (b[1] - a[1]) * smoothstep(a[0], b[0], f);
  }
  return pts[pts.length - 1]![1];
}

interface Layer {
  data: Float32Array;
  /** いちばん近い図形の番号 */
  which: Uint8Array;
}

/**
 * ホールの設計図から作った地形。
 * 世界座標は x = 右, z = -前。グリッドに焼いておき、物理も描画も同じ値を読む。
 */
export class Terrain {
  readonly def: HoleDef;
  /** 左右反転（うら面）なら -1 */
  readonly flip: 1 | -1;
  readonly nx: number;
  readonly nz: number;
  /** グリッド原点（世界座標） */
  readonly x0: number;
  readonly z0: number;
  readonly H: Float32Array;
  /** 各エリアの境界までの符号つき距離 */
  readonly dFairway: Float32Array;
  readonly dGreen: Float32Array;
  readonly dBunker: Float32Array;
  readonly dWater: Float32Array;
  readonly dTee: Float32Array;
  readonly dOut: Float32Array;
  /** 池の水面の高さ（池の近くだけ有効） */
  readonly waterLevel: Float32Array;
  readonly trees: Tree[] = [];
  readonly tee: { x: number; z: number };
  readonly greenCenter: { x: number; z: number };
  readonly pins: { x: number; z: number }[];
  /** 進行方向の中心線（世界座標） */
  readonly line: { x: number; z: number }[];
  readonly aim: { x: number; z: number };
  private readonly seed: number;
  private readonly treeCells = new Map<number, Tree[]>();
  /** 高さの基準（遠景の地面と連続させるため公開） */
  readonly base: (x: number, z: number) => number;

  constructor(def: HoleDef, flip: 1 | -1 = 1) {
    this.def = def;
    this.flip = flip;
    this.seed = def.no * 101;
    const margin = def.margin ?? 27;

    // --- プレー可能エリアの外形から範囲を決める ---
    const inPlay: Shape[] = [
      { k: 'path', pts: [[def.tee[0], def.tee[1], 10], ...def.path].map((p) => [p[0]!, p[1]!, p[2]! + margin] as const) },
      { k: 'circle', x: def.greenCenter[0], f: def.greenCenter[1], r: 40 },
      { k: 'circle', x: def.tee[0], f: def.tee[1], r: 24 },
    ];
    let bx0 = Infinity;
    let bx1 = -Infinity;
    let bf0 = Infinity;
    let bf1 = -Infinity;
    for (const s of inPlay) {
      const { b } = compileShape(s);
      bx0 = Math.min(bx0, b.x0);
      bx1 = Math.max(bx1, b.x1);
      bf0 = Math.min(bf0, b.f0);
      bf1 = Math.max(bf1, b.f1);
    }
    const pad = 26;
    bx0 -= pad;
    bx1 += pad;
    bf0 -= pad;
    bf1 += pad;
    if (flip === -1) [bx0, bx1] = [-bx1, -bx0];
    const step = CELL * COARSE;
    this.x0 = Math.floor(bx0 / step) * step;
    this.z0 = Math.floor(-bf1 / step) * step;
    this.nx = Math.ceil((bx1 - this.x0) / step) * COARSE + 1;
    this.nz = Math.ceil((-bf0 - this.z0) / step) * COARSE + 1;

    const n = this.nx * this.nz;
    this.H = new Float32Array(n);
    this.waterLevel = new Float32Array(n).fill(-1000);

    this.dFairway = this.bake([{ k: 'path', pts: def.path }, ...(def.fairwayAdd ?? [])], 0.9).data;
    this.dGreen = this.bake([def.green]).data;
    const bunkerLayer = this.bake(def.bunkers.map((b) => b.s));
    const waterLayer = this.bake(def.waters.map((w) => w.s));
    this.dBunker = bunkerLayer.data;
    this.dWater = waterLayer.data;
    this.dTee = this.bake([
      { k: 'capsule', a: [def.tee[0], def.tee[1] - 3], b: [def.tee[0], def.tee[1] + 2.5], r: 4.2 },
    ]).data;
    this.dOut = this.bake(inPlay).data;

    // --- 高さ ---
    const hills = def.hills ?? [];
    const amp = def.bumpy ?? 0.5;
    const seed = this.seed;
    this.base = (x: number, z: number): number => {
      const mx = x * flip;
      const f = -z;
      let h = profile(def.elev, f);
      for (const q of hills) {
        const c = Math.cos(q.rot ?? 0);
        const s = Math.sin(q.rot ?? 0);
        const dx = mx - q.x;
        const df = f - q.f;
        const u = (dx * c - df * s) / q.rx;
        const v = (dx * s + df * c) / q.rf;
        const e = u * u + v * v;
        if (e < 9) h += q.h * Math.exp(-e);
      }
      h += noise2(mx / 62, f / 62, seed) * 1.3 * amp;
      return h;
    };

    const [gcx, gcf] = def.greenCenter;
    const greenBase = this.base(gcx * flip, -gcf) + def.greenLift;
    const greenH = (mx: number, f: number): number => {
      let h = greenBase + (mx - gcx) * def.greenTilt[0] + (f - gcf) * def.greenTilt[1];
      for (const q of def.greenBumps ?? []) {
        const u = (mx - q.x) / q.rx;
        const v = (f - q.f) / q.rf;
        const e = u * u + v * v;
        if (e < 9) h += q.h * Math.exp(-e);
      }
      const t = def.greenTier;
      if (t) {
        const s = (mx - t.x) * Math.sin(t.rot) + (f - t.f) * Math.cos(t.rot);
        h += t.h * (smoothstep(-t.w, t.w, s) - 0.5);
      }
      return h;
    };
    const teeH = this.base(def.tee[0] * flip, -def.tee[1]) + 0.45;

    for (let j = 0; j < this.nz; j++) {
      const z = this.z0 + j * CELL;
      const f = -z;
      for (let i = 0; i < this.nx; i++) {
        const k = j * this.nx + i;
        const x = this.x0 + i * CELL;
        const mx = x * flip;
        const dF = this.dFairway[k]!;
        const dG = this.dGreen[k]!;
        const dB = this.dBunker[k]!;
        const dW = this.dWater[k]!;
        const dT = this.dTee[k]!;
        let h = this.base(x, z);
        // 細かいうねりはラフで強く、フェアウェイで弱く
        const edge = Math.min(i, j, this.nx - 1 - i, this.nz - 1 - j) * CELL;
        const wob = (0.25 + 0.75 * smoothstep(-3, 12, dF)) * smoothstep(1, 12, edge);
        h += (noise2(mx / 17, f / 17, seed + 7) * 0.38 + noise2(mx / 7, f / 7, seed + 13) * 0.1) * wob * amp;
        // グリーンとその周辺
        if (dG < 11) h = greenH(mx, f) + (h - greenH(mx, f)) * smoothstep(1.2, 10.5, dG);
        // ティーグラウンドは平ら
        if (dT < 6) h = teeH + (h - teeH) * smoothstep(0.2, 6, dT);
        // バンカーのくぼみと縁
        if (dB < 3) {
          const depth = def.bunkers[bunkerLayer.which[k]!]!.depth;
          h -= depth * smoothstep(0, 2.4, -dB);
          h += 0.12 * Math.exp(-((dB - 0.4) * (dB - 0.4)) / 0.5) * (dG > 0.5 ? 1 : 0);
        }
        // 池: 水辺へなだらかに下り、池の底は水面より低くする
        if (dW < 12) {
          const level = def.waters[waterLayer.which[k]!]!.level;
          this.waterLevel[k] = level;
          const bank = dG < 10 || dT < 6 ? 3 : 9;
          if (dW > 0) h = level + 0.28 + (h - level - 0.28) * smoothstep(0, bank, dW);
          else h = level + 0.28 - 1.6 * smoothstep(0, 3, -dW);
        }
        this.H[k] = h;
      }
    }

    this.tee = { x: def.tee[0] * flip, z: -def.tee[1] };
    this.greenCenter = { x: gcx * flip, z: -gcf };
    this.pins = def.pins.map((p) => ({ x: p[0] * flip, z: -p[1] }));
    this.line = [def.tee, ...def.path.map((p) => [p[0], p[1]] as const), def.greenCenter].map((p) => ({
      x: p[0] * flip,
      z: -p[1],
    }));
    this.aim = { x: def.aim[0] * flip, z: -def.aim[1] };
    this.plantTrees();
  }

  /** 複数の図形の和集合の距離を焼く。境界の近くだけ正確に、遠くは粗い格子から補間 */
  private bake(shapes: readonly Shape[], wobble = 0): Layer {
    const { nx, nz } = this;
    const data = new Float32Array(nx * nz).fill(FAR);
    const which = new Uint8Array(nx * nz);
    if (shapes.length === 0) return { data, which };
    const cs = shapes.map(compileShape);
    const seed = this.seed;
    const flip = this.flip;
    let hit = 0;
    const sd = (x: number, z: number): number => {
      const mx = x * flip;
      const f = -z;
      let d = Infinity;
      hit = 0;
      for (let n = 0; n < cs.length; n++) {
        const c = cs[n]!;
        const ex = Math.max(c.b.x0 - mx, 0, mx - c.b.x1);
        const ef = Math.max(c.b.f0 - f, 0, f - c.b.f1);
        const far = Math.hypot(ex, ef);
        if (far > FAR && far > 0) continue;
        // 枠の外なら、そこまでの距離より近くなることはない
        if (far > 0 && far > d) continue;
        const e = c.sd(mx, f);
        if (e < d) {
          d = e;
          hit = n;
        }
      }
      if (d > FAR) return FAR;
      return wobble > 0 ? d + noise2(mx / 11, f / 11, seed + 3) * wobble : d;
    };
    const cx = (nx - 1) / COARSE + 1;
    const cz = (nz - 1) / COARSE + 1;
    const step = CELL * COARSE;
    const c = new Float32Array(cx * cz);
    const cw = new Uint8Array(cx * cz);
    for (let j = 0; j < cz; j++) {
      for (let i = 0; i < cx; i++) {
        c[j * cx + i] = sd(this.x0 + i * step, this.z0 + j * step);
        cw[j * cx + i] = hit;
      }
    }
    for (let j = 0; j < cz - 1; j++) {
      for (let i = 0; i < cx - 1; i++) {
        const a = c[j * cx + i]!;
        const b = c[j * cx + i + 1]!;
        const p = c[(j + 1) * cx + i]!;
        const q = c[(j + 1) * cx + i + 1]!;
        const near = Math.min(Math.abs(a), Math.abs(b), Math.abs(p), Math.abs(q)) < 3;
        const w0 = cw[j * cx + i]!;
        // 右端・下端の列は隣のマスが書くので、最後のマスだけ含める
        const ue = i === cx - 2 ? COARSE : COARSE - 1;
        const ve = j === cz - 2 ? COARSE : COARSE - 1;
        for (let v = 0; v <= ve; v++) {
          for (let u = 0; u <= ue; u++) {
            const gi = i * COARSE + u;
            const gj = j * COARSE + v;
            const k = gj * nx + gi;
            if (near) {
              data[k] = sd(this.x0 + gi * CELL, this.z0 + gj * CELL);
              which[k] = hit;
            } else {
              which[k] = w0;
              const fu = u / COARSE;
              const fv = v / COARSE;
              data[k] = (a + (b - a) * fu) * (1 - fv) + (p + (q - p) * fu) * fv;
            }
          }
        }
      }
    }
    return { data, which };
  }

  private bilinear(a: Float32Array, x: number, z: number): number {
    const u = clamp((x - this.x0) / CELL, 0, this.nx - 1.001);
    const v = clamp((z - this.z0) / CELL, 0, this.nz - 1.001);
    const i = Math.floor(u);
    const j = Math.floor(v);
    const fu = u - i;
    const fv = v - j;
    const k = j * this.nx + i;
    return (
      (a[k]! * (1 - fu) + a[k + 1]! * fu) * (1 - fv) +
      (a[k + this.nx]! * (1 - fu) + a[k + this.nx + 1]! * fu) * fv
    );
  }

  /** 範囲の中かどうか（ふちの余白を除く） */
  inGrid(x: number, z: number, pad = 2): boolean {
    return (
      x > this.x0 + pad &&
      z > this.z0 + pad &&
      x < this.x0 + (this.nx - 1) * CELL - pad &&
      z < this.z0 + (this.nz - 1) * CELL - pad
    );
  }

  private readonly g = { h: 0, gx: 0, gz: 0 };

  /**
   * 高さと傾き。2次 B スプラインなので傾きが途切れず、転がりがなめらか。
   * 返り値は使い回しなので、すぐ読み取ること。
   */
  sample(x: number, z: number): { h: number; gx: number; gz: number } {
    const u = clamp((x - this.x0) / CELL, 1, this.nx - 2.001);
    const v = clamp((z - this.z0) / CELL, 1, this.nz - 2.001);
    const i = Math.min(this.nx - 2, Math.max(1, Math.round(u)));
    const j = Math.min(this.nz - 2, Math.max(1, Math.round(v)));
    const s = u - i;
    const t = v - j;
    const wx0 = 0.5 * (0.5 - s) * (0.5 - s);
    const wx1 = 0.75 - s * s;
    const wx2 = 0.5 * (0.5 + s) * (0.5 + s);
    const wz0 = 0.5 * (0.5 - t) * (0.5 - t);
    const wz1 = 0.75 - t * t;
    const wz2 = 0.5 * (0.5 + t) * (0.5 + t);
    const H = this.H;
    const n = this.nx;
    const k = j * n + i;
    const r0a = H[k - n - 1]!;
    const r0b = H[k - n]!;
    const r0c = H[k - n + 1]!;
    const r1a = H[k - 1]!;
    const r1b = H[k]!;
    const r1c = H[k + 1]!;
    const r2a = H[k + n - 1]!;
    const r2b = H[k + n]!;
    const r2c = H[k + n + 1]!;
    const r0 = r0a * wx0 + r0b * wx1 + r0c * wx2;
    const r1 = r1a * wx0 + r1b * wx1 + r1c * wx2;
    const r2 = r2a * wx0 + r2b * wx1 + r2c * wx2;
    const dx0 = -(0.5 - s);
    const dx1 = -2 * s;
    const dx2 = 0.5 + s;
    const q0 = r0a * dx0 + r0b * dx1 + r0c * dx2;
    const q1 = r1a * dx0 + r1b * dx1 + r1c * dx2;
    const q2 = r2a * dx0 + r2b * dx1 + r2c * dx2;
    this.g.h = r0 * wz0 + r1 * wz1 + r2 * wz2;
    this.g.gx = (q0 * wz0 + q1 * wz1 + q2 * wz2) / CELL;
    this.g.gz = (r0 * -(0.5 - t) + r1 * (-2 * t) + r2 * (0.5 + t)) / CELL;
    return this.g;
  }

  height(x: number, z: number): number {
    if (!this.inGrid(x, z, 1)) return this.base(x, z);
    return this.sample(x, z).h;
  }

  distGreen(x: number, z: number): number {
    return this.bilinear(this.dGreen, x, z);
  }
  distFairway(x: number, z: number): number {
    return this.bilinear(this.dFairway, x, z);
  }
  distWater(x: number, z: number): number {
    return this.bilinear(this.dWater, x, z);
  }
  distBunker(x: number, z: number): number {
    return this.bilinear(this.dBunker, x, z);
  }
  distOut(x: number, z: number): number {
    return this.bilinear(this.dOut, x, z);
  }
  /** いちばん近い池の水面の高さ */
  levelAt(x: number, z: number): number {
    const i = clamp(Math.round((x - this.x0) / CELL), 0, this.nx - 1);
    const j = clamp(Math.round((z - this.z0) / CELL), 0, this.nz - 1);
    return this.waterLevel[j * this.nx + i]!;
  }

  surface(x: number, z: number): Surface {
    if (!this.inGrid(x, z)) return 'ob';
    if (this.distWater(x, z) < 0) return 'water';
    if (this.distOut(x, z) > 0) return 'ob';
    if (this.distBunker(x, z) < 0) return 'bunker';
    const g = this.distGreen(x, z);
    if (g < 0) return 'green';
    if (g < FRINGE) return 'fringe';
    if (this.bilinear(this.dTee, x, z) < 0) return 'tee';
    const d = this.distFairway(x, z);
    if (d < 0) return 'fairway';
    return d < DEEP_FROM ? 'rough' : 'deep';
  }

  // --- 木 ---

  private treeKey(x: number, z: number): number {
    return Math.floor((x + 4096) / 8) * 4096 + Math.floor((z + 4096) / 8);
  }

  private addTree(kind: TreeKind, x: number, z: number, s: number, salt: number): void {
    const t: Tree = {
      kind,
      x,
      z,
      y: this.height(x, z),
      s,
      rot: hash2(salt, 5, this.seed) * Math.PI * 2,
      tint: hash2(salt, 9, this.seed),
    };
    this.trees.push(t);
    const reach = Math.ceil((Math.max(TREE_DIM[kind].canopyR, TREE_DIM[kind].solidR, 0.5) * s + 0.5) / 8);
    for (let a = -reach; a <= reach; a++) {
      for (let b = -reach; b <= reach; b++) {
        const key = this.treeKey(x + a * 8, z + b * 8);
        const list = this.treeCells.get(key);
        if (list) list.push(t);
        else this.treeCells.set(key, [t]);
      }
    }
  }

  treesNear(x: number, z: number): readonly Tree[] {
    return this.treeCells.get(this.treeKey(x, z)) ?? NO_TREES;
  }

  private plantTrees(): void {
    const { def, flip, seed } = this;
    let salt = 0;
    const taken: { x: number; z: number; r: number }[] = [];
    const room = (x: number, z: number, r: number): boolean =>
      taken.every((t) => Math.hypot(t.x - x, t.z - z) > t.r + r);
    for (const t of def.trees ?? []) {
      const s = t.s ?? 1;
      this.addTree(t.kind, t.x * flip, -t.f, s, salt++);
      taken.push({ x: t.x * flip, z: -t.f, r: 2.4 * s });
    }
    if (def.forest <= 0) return;
    // ゆらぎのある格子に、林の濃淡ノイズで間引きながら植える
    const step = 8.5;
    const cols = Math.floor(((this.nx - 1) * CELL) / step);
    const rows = Math.floor(((this.nz - 1) * CELL) / step);
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const x = this.x0 + (i + 0.15 + 0.7 * hash2(i, j, seed + 21)) * step;
        const z = this.z0 + (j + 0.15 + 0.7 * hash2(i, j, seed + 22)) * step;
        if (!this.inGrid(x, z, 6)) continue;
        const dF = this.distFairway(x, z);
        if (dF < 7.5) continue;
        if (this.distGreen(x, z) < 9 || this.distWater(x, z) < 3 || this.distBunker(x, z) < 3) continue;
        // ティーの前とうしろはあけておく
        const tx = x - this.tee.x;
        const tz = this.tee.z - z;
        const ahead = def.path[0]![1] - def.tee[1];
        const laneX = tx - ((def.path[0]![0] - def.tee[0]) * flip * tz) / Math.max(1, ahead);
        if (tz > -26 && tz < ahead + 12 && Math.abs(laneX) < 13 + Math.max(0, -tz) * 0.2) continue;
        const patch = noise2((x * flip) / 34, z / 34, seed + 31) * 0.5 + 0.5;
        const edge = smoothstep(7, 20, dF);
        // OB のずっと外は間引く（遠景としてだけ見えればよい）
        const out = 1 - 0.75 * smoothstep(4, 18, this.distOut(x, z));
        const p = def.forest * (0.25 + 0.95 * patch) * (0.45 + 0.55 * edge) * out;
        if (hash2(i, j, seed + 23) > p) continue;
        const kind = def.forestKinds[Math.floor(hash2(i, j, seed + 24) * def.forestKinds.length)]!;
        const s = 0.72 + 0.55 * hash2(i, j, seed + 25);
        const r = Math.max(TREE_DIM[kind].canopyR, TREE_DIM[kind].solidR, 0.6) * s * 0.8;
        if (!room(x, z, r)) continue;
        taken.push({ x, z, r });
        this.addTree(kind, x, z, s, salt++);
      }
    }
  }
}

const NO_TREES: readonly Tree[] = [];
