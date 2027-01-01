import { clamp, headingToDir, makeRng, smoothstep, type Rng, type V3 } from './math';
import { CLUBS, clubCarry, isPutter, lieFor, PUTT_RANGES } from './clubs';
import { TREE_DIM, type Terrain } from './terrain';
import type { EndKind, ShotEvent, ShotResult, Surface, Wind } from './types';

export const G = 9.81;
export const BALL_R = 0.02135;
/** カップの半径。実物(5.4cm)より大きくして入りやすく、見やすくしている */
export const CUP_R = 0.115;
export const PIN_H = 2.4;
const DT = 1 / 240;
const RHO_K = 0.01872; // 0.5 * 空気密度 * 断面積 / 質量
const RPM = (Math.PI * 2) / 60;

interface SurfaceParam {
  /** はね返り */
  e: number;
  /** すべり摩擦 */
  mu: number;
  /** 転がり抵抗 */
  roll: number;
  /** 強く落ちたとき地面に食い込んで失う前向きの勢い 0..1 */
  dig: number;
}

const SURF: Record<Surface, SurfaceParam> = {
  tee: { e: 0.44, mu: 0.36, roll: 0.3, dig: 0.48 },
  fairway: { e: 0.44, mu: 0.36, roll: 0.3, dig: 0.48 },
  fringe: { e: 0.36, mu: 0.36, roll: 0.13, dig: 0.55 },
  green: { e: 0.34, mu: 0.32, roll: 0.056, dig: 0.62 },
  rough: { e: 0.24, mu: 0.5, roll: 0.55, dig: 0.65 },
  deep: { e: 0.14, mu: 0.7, roll: 1.1, dig: 0.8 },
  bunker: { e: 0.05, mu: 0.85, roll: 1.3, dig: 0.85 },
  ob: { e: 0.3, mu: 0.5, roll: 0.5, dig: 0.5 },
  water: { e: 0, mu: 1, roll: 1, dig: 1 },
};

/** 転がりながら回転が抜ける速さ。大きいほど戻りすぎない */
const SPIN_DRAIN = 4;

export const GREEN_DECEL = SURF.green.roll * G;

interface Launch {
  v: V3;
  w: V3;
  /** 最初の着地でバックスピンを何倍にするか（マイナスなら前回転になる） */
  land: number;
}

/** 空中での加速度。返り値は使い回し */
const acc: V3 = { x: 0, y: 0, z: 0 };
function airAccel(v: V3, w: V3, wx: number, wz: number, heightAbove: number): V3 {
  const k = 0.45 + 0.55 * clamp(heightAbove / 16, 0, 1);
  const rx = v.x - wx * k;
  const ry = v.y;
  const rz = v.z - wz * k;
  const s = Math.hypot(rx, ry, rz);
  acc.x = 0;
  acc.y = -G;
  acc.z = 0;
  if (s < 0.01) return acc;
  const wl = Math.hypot(w.x, w.y, w.z);
  const sr = (BALL_R * wl) / Math.max(s, 6);
  const cd = Math.min(0.24 + 0.18 * sr, 0.5);
  const d = RHO_K * cd * s;
  acc.x -= d * rx;
  acc.y -= d * ry;
  acc.z -= d * rz;
  if (wl > 1) {
    const cl = Math.min(0.54 * Math.pow(sr, 0.4), 0.33);
    const l = (RHO_K * cl * s) / wl;
    acc.x += l * (w.y * rz - w.z * ry);
    acc.y += l * (w.z * rx - w.x * rz);
    acc.z += l * (w.x * ry - w.y * rx);
  }
  return acc;
}

/** 平地・無風でのキャリー（表を作るためだけに使う） */
function flatCarry(speed: number, launchDeg: number, spinRpm: number): number {
  const a = (launchDeg * Math.PI) / 180;
  const v: V3 = { x: 0, y: Math.sin(a) * speed, z: -Math.cos(a) * speed };
  const w: V3 = { x: spinRpm * RPM, y: 0, z: 0 };
  let y = 0;
  let z = 0;
  const dt = 1 / 120;
  for (let i = 0; i < 1800; i++) {
    const q = airAccel(v, w, 0, 0, y);
    v.x += q.x * dt;
    v.y += q.y * dt;
    v.z += q.z * dt;
    y += v.y * dt;
    z += v.z * dt;
    const k = 1 - dt / 24;
    w.x *= k;
    if (y < 0 && v.y < 0) break;
  }
  return -z;
}

interface SpeedTable {
  s: number[];
  c: number[];
}
const tables: (SpeedTable | undefined)[] = [];

const clubSpin = (club: number, speed: number): number =>
  CLUBS[club]!.spin * clamp(0.35 + 0.65 * (speed / refSpeed(club)), 0.35, 1.1);
const refSpeed = (club: number): number => {
  const m = clubCarry(club);
  // おおよその初速。スピン量の正規化にだけ使う
  return Math.sqrt((m * G) / Math.sin((2 * CLUBS[club]!.launch * Math.PI) / 180)) * 1.08;
};

function tableFor(club: number): SpeedTable {
  let t = tables[club];
  if (t) return t;
  t = { s: [0], c: [0] };
  const max = clubCarry(club) * 1.3;
  for (let v = 3; v < 95; v += 3.2) {
    const c = flatCarry(v, CLUBS[club]!.launch, clubSpin(club, v));
    t.s.push(v);
    t.c.push(c);
    if (c > max) break;
  }
  tables[club] = t;
  return t;
}

/** 狙ったキャリー(m)に必要な初速。だからゲージ50%は距離も50%になる */
export function speedForCarry(club: number, carryM: number): number {
  const { s, c } = tableFor(club);
  for (let i = 1; i < c.length; i++) {
    if (c[i]! >= carryM) {
      const u = (carryM - c[i - 1]!) / (c[i]! - c[i - 1]!);
      return s[i - 1]! + (s[i]! - s[i - 1]!) * u;
    }
  }
  return s[s.length - 1]!;
}

export interface Stroke {
  club: number;
  puttRange: number;
  /** 狙いのヨー角 */
  yaw: number;
  /** ゲージの強さ 0..1（おやつショットは内部で割り増し） */
  power: number;
  /** インパクトのずれ -1..1。マイナスは早すぎ、±1 は大ミス */
  timing: number;
  /** 回転: x プラスで右に曲がる / y プラスで転がる、マイナスで戻る */
  spinX: number;
  spinY: number;
  treat: boolean;
  /** 乱数の種（ライの幅の抽選など） */
  seed: number;
}

export const TREAT_BOOST = 1.12;
/** この範囲のずれは「ブヒット！」（完璧） */
export const PERFECT = 0.14;

export type Quality = 'perfect' | 'good' | 'ok' | 'miss';
export const qualityOf = (timing: number): Quality => {
  const a = Math.abs(timing);
  return a <= PERFECT ? 'perfect' : a <= 0.5 ? 'good' : a < 1 ? 'ok' : 'miss';
};

/** 打ち方から初速とスピンを決める */
export function launch(st: Stroke, surface: Surface, slopeAlong: number, rng: Rng): Launch {
  const e = clamp(st.timing, -1, 1);
  const a = Math.abs(e);
  const q = qualityOf(st.timing);
  const off = q === 'perfect' ? 0 : ((a - PERFECT) / (1 - PERFECT)) * Math.sign(e);
  if (isPutter(st.club)) {
    const range = PUTT_RANGES[st.puttRange]!;
    const dist = range * Math.max(st.power, 0.01) * (q === 'miss' ? 0.55 : 1 - 0.1 * Math.abs(off));
    const speed = Math.sqrt(2 * GREEN_DECEL * dist);
    const dir = headingToDir(st.yaw + off * (q === 'miss' ? 0.14 : 0.05));
    const v = { x: dir.x * speed, y: 0, z: dir.z * speed };
    return { v, w: { x: v.z / BALL_R, y: 0, z: -v.x / BALL_R }, land: 1 };
  }
  const club = CLUBS[st.club]!;
  const lie = lieFor(surface, st.club);
  const lieK = lie.min + (lie.max - lie.min) * rng();
  let carry = clubCarry(st.club) * Math.max(st.power, 0.02) * lieK * (st.treat ? TREAT_BOOST : 1);
  let launchDeg = club.launch;
  let yaw = st.yaw;
  let spinK = lie.spin;
  let side = st.spinX * 0.2;
  if (q === 'miss') {
    carry *= 0.3 + 0.15 * rng();
    launchDeg = 5 + 4 * rng();
    yaw += (rng() - 0.5) * 0.24 + Math.sign(e) * 0.08;
    spinK *= 0.3;
  } else {
    carry *= 1 - 0.13 * Math.abs(off) ** 1.4;
    yaw += off * 0.055;
    side += off * 0.24;
  }
  const speed = speedForCarry(st.club, carry);
  // 戻る回転は高く上がって着地で食いつく。転がる回転は低く出て、着地で前へ走る
  const back = st.spinY < 0 ? 1 - st.spinY * 0.2 : 1 - st.spinY * 0.32;
  const land = st.spinY < 0 ? 1 - st.spinY * 0.4 : 1 - st.spinY * 1.5;
  launchDeg -= st.spinY * 1.6;
  launchDeg += clamp((Math.atan(slopeAlong) * 180) / Math.PI, -14, 14) * 0.45;
  const th = (clamp(launchDeg, 2, 68) * Math.PI) / 180;
  const d = headingToDir(yaw);
  const v = { x: d.x * Math.cos(th) * speed, y: Math.sin(th) * speed, z: d.z * Math.cos(th) * speed };
  const total = clubSpin(st.club, speed) * RPM * back * spinK;
  // バックスピンの軸は進行方向の右、右に曲げる回転は鉛直軸のマイナス
  const rx = -d.z;
  const rz = d.x;
  const sideAbs = -side * clubSpin(st.club, speed) * RPM * (0.5 + 0.5 * lie.spin);
  return { v, w: { x: rx * total, y: sideAbs, z: rz * total }, land };
}

export interface SimOptions {
  wind: Wind | null;
  pin: { x: number; z: number } | null;
  /** ピンを抜く（パットのとき） */
  noFlag?: boolean;
  noTrees?: boolean;
  /** 最初の着地で打ち切る（落下点の予測用） */
  carryOnly?: boolean;
  /** 記録を省いて軽くする（予測や自動プレイ用） */
  light?: boolean;
  maxTime?: number;
}

/** 1打を最後まで計算する。同じ入力なら必ず同じ結果 */
export function simulate(
  terrain: Terrain,
  from: { x: number; z: number },
  st: Stroke,
  opt: SimOptions,
): ShotResult {
  const rng = makeRng(st.seed);
  const surface0 = terrain.surface(from.x, from.z);
  const dir0 = headingToDir(st.yaw);
  const s0 = terrain.sample(from.x, from.z);
  const along = s0.gx * dir0.x + s0.gz * dir0.z;
  const y0 = s0.h;
  const { v, w, land } = launch(st, surface0, along, rng);
  const p: V3 = { x: from.x, y: y0 + BALL_R, z: from.z };
  const wd = opt.wind ? headingToDir(opt.wind.yaw) : { x: 0, z: 0 };
  const wx = wd.x * (opt.wind?.speed ?? 0);
  const wz = wd.z * (opt.wind?.speed ?? 0);
  const pin = opt.pin;
  const pinY = pin ? terrain.height(pin.x, pin.z) : 0;

  const out: number[] = [];
  const events: ShotEvent[] = [];
  let ground = isPutter(st.club);
  let t = 0;
  let nextRec = 0;
  let carry = -1;
  let apex = 0;
  let end: EndKind = 'rest';
  const safe: V3 = { x: from.x, y: y0, z: from.z };
  let inLeaf: unknown = null;
  let lipArmed = true;
  let rolled = false;
  let still = 0;
  let poleHit = false;
  const maxTime = opt.maxTime ?? 60;
  const ev = (type: ShotEvent['type'], surface: Surface, power: number): void => {
    if (!opt.light) events.push({ t, type, surface, power, x: p.x, y: p.y, z: p.z });
  };

  let surf: Surface = surface0;
  let steps = 0;
  loop: while (t < maxTime) {
    if (!opt.light && t >= nextRec) {
      out.push(t, p.x, p.y, p.z);
      nextRec += 1 / 60;
    }
    t += DT;
    steps++;

    // --- 旗ざお ---
    if (pin && !opt.noFlag) {
      const dx = p.x - pin.x;
      const dz = p.z - pin.z;
      const d = Math.hypot(dx, dz);
      const near = 0.05 + Math.hypot(v.x, v.z) * DT;
      if (d < near && p.y < pinY + PIN_H && !poleHit) {
        const vn = (v.x * dx + v.z * dz) / Math.max(d, 1e-6);
        const sp = Math.hypot(v.x, v.z);
        if (vn < 0 || d < 0.03) {
          poleHit = true;
          // さおに当たると勢いの大半を失って真下近くに落ちる
          const keep = 0.12 + 0.1 * rng();
          const nx = dx / Math.max(d, 1e-6);
          const nz = dz / Math.max(d, 1e-6);
          v.x = nx * sp * keep;
          v.z = nz * sp * keep;
          v.y *= 0.4;
          w.x *= 0.2;
          w.y *= 0.2;
          w.z *= 0.2;
          ev('pole', surf, sp);
        }
      } else if (d > 0.5) poleHit = false;
    }

    // --- 木・置きもの ---
    if (!opt.noTrees && (steps & 1) === 0) {
      const list = terrain.treesNear(p.x, p.z);
      let leaf: unknown = null;
      for (const tr of list) {
        const dim = TREE_DIM[tr.kind];
        const dx = p.x - tr.x;
        const dz = p.z - tr.z;
        const d = Math.hypot(dx, dz);
        const hy = p.y - tr.y;
        const solidR = Math.max(dim.solidR, dim.trunkR) * tr.s;
        const solidH = Math.max(dim.solidH, dim.trunkH) * tr.s;
        if (hy < solidH && d < solidR + BALL_R) {
          const nx = dx / Math.max(d, 1e-6);
          const nz = dz / Math.max(d, 1e-6);
          if (dim.solidR > 0 && hy > solidH - 0.35 && v.y < 0) {
            // 上に乗ったら弾む
            const hit = -v.y;
            v.y = hit * 0.5 + 0.6;
            v.x = v.x * 0.7 + nx * 0.8;
            v.z = v.z * 0.7 + nz * 0.8;
            p.y = tr.y + solidH + BALL_R;
            ev('trunk', surf, hit);
          } else {
            const vn = v.x * nx + v.z * nz;
            if (vn < 0) {
              const hit = -vn;
              v.x -= 1.42 * vn * nx;
              v.z -= 1.42 * vn * nz;
              v.x += (rng() - 0.5) * hit * 0.2;
              v.z += (rng() - 0.5) * hit * 0.2;
              w.x *= 0.3;
              w.y *= 0.3;
              w.z *= 0.3;
              if (hit > 0.4) ev('trunk', surf, hit);
            }
            const push = solidR + BALL_R;
            p.x = tr.x + nx * push;
            p.z = tr.z + nz * push;
          }
        }
        if (dim.canopyR > 0 && !ground) {
          const cy = (hy - dim.canopyY * tr.s) / (dim.canopyH * tr.s);
          const cr = d / (dim.canopyR * tr.s);
          let inside: boolean;
          if (tr.kind === 'cone') {
            const u = (cy + 1) / 2; // 0 すそ .. 1 てっぺん
            inside = u > 0 && u < 1 && cr < 1 - u * 0.92;
          } else inside = cr * cr + cy * cy < 1;
          if (inside) {
            leaf = tr;
            const s = Math.hypot(v.x, v.y, v.z);
            if (inLeaf !== tr) {
              ev('leaf', surf, s);
              // 葉に入った瞬間に少しだけ向きが散る
              v.x += (rng() - 0.5) * s * 0.16;
              v.y += (rng() - 0.6) * s * 0.1;
              v.z += (rng() - 0.5) * s * 0.16;
            }
            const k = Math.max(0, 1 - 5.2 * DT * 2);
            if (s > 3) {
              v.x *= k;
              v.z *= k;
              v.y *= v.y > 0 ? k : 1;
            }
            w.x *= 0.97;
            w.y *= 0.97;
            w.z *= 0.97;
          }
        }
      }
      inLeaf = leaf;
    }

    if (!ground) {
      // --- 空中 ---
      const g0 = terrain.height(p.x, p.z);
      const q = airAccel(v, w, wx, wz, p.y - g0);
      v.x += q.x * DT;
      v.y += q.y * DT;
      v.z += q.z * DT;
      p.x += v.x * DT;
      p.y += v.y * DT;
      p.z += v.z * DT;
      const k = 1 - DT / 24;
      w.x *= k;
      w.y *= k;
      w.z *= k;
      if (p.y - y0 > apex) apex = p.y - y0;
      if (!terrain.inGrid(p.x, p.z, 1.5)) {
        if (p.y < terrain.base(p.x, p.z) + BALL_R) {
          end = 'ob';
          surf = 'ob';
          if (carry < 0) carry = Math.hypot(p.x - from.x, p.z - from.z);
          break;
        }
        continue;
      }
      const gs = terrain.sample(p.x, p.z);
      const h = gs.h;
      if (terrain.distWater(p.x, p.z) < 0) {
        const level = terrain.levelAt(p.x, p.z);
        if (p.y < level) {
          p.y = level;
          if (carry < 0) carry = Math.hypot(p.x - from.x, p.z - from.z);
          surf = 'water';
          ev('splash', 'water', Math.hypot(v.x, v.y, v.z));
          end = 'water';
          break;
        }
        continue;
      }
      if (p.y - BALL_R > h) continue;

      // --- 着地 ---
      if (carry < 0) {
        carry = Math.hypot(p.x - from.x, p.z - from.z);
        if (opt.carryOnly) {
          surf = terrain.surface(p.x, p.z);
          break;
        }
        w.x *= land;
        w.z *= land;
      }
      if (pin) {
        const d = Math.hypot(p.x - pin.x, p.z - pin.z);
        if (d < CUP_R * 0.85 && Math.hypot(v.x, v.z) < 9) {
          ev('cup', 'green', Math.hypot(v.x, v.y, v.z));
          end = 'cup';
          p.x = pin.x;
          p.z = pin.z;
          break;
        }
      }
      surf = terrain.surface(p.x, p.z);
      if (surf !== 'ob') {
        safe.x = p.x;
        safe.y = h;
        safe.z = p.z;
      }
      const sp = SURF[surf];
      const nl = 1 / Math.hypot(gs.gx, 1, gs.gz);
      const nx = -gs.gx * nl;
      const ny = nl;
      const nz = -gs.gz * nl;
      const vn = v.x * nx + v.y * ny + v.z * nz;
      p.y = h + BALL_R;
      if (vn < 0) {
        const hit = -vn;
        // 強く落ちるほど地面がへこんで弾みにくい
        const e = sp.e * (1 - 0.45 * smoothstep(6, 28, hit));
        const keep = 1 - sp.dig * smoothstep(0, 21, hit);
        const tx = (v.x - vn * nx) * keep;
        const ty = (v.y - vn * ny) * keep;
        const tz = (v.z - vn * nz) * keep;
        // 接地点のすべり速度 u = v_t + w x (-r n)
        const ux = tx - BALL_R * (w.y * nz - w.z * ny);
        const uy = ty - BALL_R * (w.z * nx - w.x * nz);
        const uz = tz - BALL_R * (w.x * ny - w.y * nx);
        const ul = Math.hypot(ux, uy, uz);
        let jx = 0;
        let jy = 0;
        let jz = 0;
        if (ul > 1e-5) {
          // 強い衝突では芝がずれるので、摩擦は頭打ちになる
          const mu = sp.mu * (1 - 0.55 * smoothstep(4, 16, hit));
          const j = Math.min(mu * (1 + e) * hit, (2 / 7) * ul);
          jx = (-j * ux) / ul;
          jy = (-j * uy) / ul;
          jz = (-j * uz) / ul;
        }
        const out2 = e * hit;
        v.x = tx + jx + out2 * nx;
        v.y = ty + jy + out2 * ny;
        v.z = tz + jz + out2 * nz;
        const c = -2.5 / BALL_R;
        w.x += c * (ny * jz - nz * jy);
        w.y += c * (nz * jx - nx * jz);
        w.z += c * (nx * jy - ny * jx);
        if (hit > 0.25) ev('bounce', surf, hit);
        if (out2 < 0.42) {
          ground = true;
          const vn2 = v.x * nx + v.y * ny + v.z * nz;
          v.x -= vn2 * nx;
          v.y -= vn2 * ny;
          v.z -= vn2 * nz;
        }
      }
      continue;
    }

    // --- 地面の上（すべり → 転がり） ---
    if (!terrain.inGrid(p.x, p.z, 1.5)) {
      end = 'ob';
      surf = 'ob';
      break;
    }
    const gs = terrain.sample(p.x, p.z);
    const hx = gs.gx;
    const hz = gs.gz;
    if ((steps & 3) === 0 || t < 0.1) surf = terrain.surface(p.x, p.z);
    if (surf === 'water') {
      const level = terrain.levelAt(p.x, p.z);
      if (p.y - BALL_R < level + 0.02) {
        ev('splash', 'water', Math.hypot(v.x, v.y, v.z) + 1);
        end = 'water';
        break;
      }
    } else if (surf !== 'ob') {
      safe.x = p.x;
      safe.y = gs.h;
      safe.z = p.z;
    }
    if (!rolled) {
      rolled = true;
      ev('roll', surf, Math.hypot(v.x, v.z));
    }
    const sp = SURF[surf];
    const nl = 1 / Math.hypot(hx, 1, hz);
    const nx = -hx * nl;
    const ny = nl;
    const nz = -hz * nl;
    // 重力の斜面方向
    const gx = G * ny * nx;
    const gy = -G + G * ny * ny;
    const gz = G * ny * nz;
    const ux = v.x - BALL_R * (w.y * nz - w.z * ny);
    const uy = v.y - BALL_R * (w.z * nx - w.x * nz);
    const uz = v.z - BALL_R * (w.x * ny - w.y * nx);
    const ul = Math.hypot(ux, uy, uz);
    const speed = Math.hypot(v.x, v.y, v.z);
    let kg = 5 / 7;
    if (ul > 0.12) {
      // まだすべっている（バックスピンで戻る動きはここで生まれる）
      kg = 1;
      const j = Math.min(sp.mu * 0.55 * G * ny * DT, (2 / 7) * ul);
      const jx = (-j * ux) / ul;
      const jy = (-j * uy) / ul;
      const jz = (-j * uz) / ul;
      v.x += jx;
      v.y += jy;
      v.z += jz;
      const c = (-2.5 * SPIN_DRAIN) / BALL_R;
      w.x += c * (ny * jz - nz * jy);
      w.y += c * (nz * jx - nx * jz);
      w.z += c * (nx * jy - ny * jx);
    }
    v.x += gx * kg * DT;
    v.y += gy * kg * DT;
    v.z += gz * kg * DT;
    const res = sp.roll * G * ny * DT;
    const sp2 = Math.hypot(v.x, v.y, v.z);
    const slope = (Math.hypot(gx, gy, gz) * 5) / 7;
    if (sp2 <= res * 1.02 && slope <= sp.roll * G * ny * 1.05) {
      v.x = v.y = v.z = 0;
    } else if (sp2 > 0) {
      const k = Math.max(0, 1 - res / sp2);
      v.x *= k;
      v.y *= k;
      v.z *= k;
    }
    if (ul <= 0.12) {
      // 純粋な転がり: 回転を速度に合わせる
      w.x = (ny * v.z - nz * v.y) / BALL_R;
      w.y = (nz * v.x - nx * v.z) / BALL_R;
      w.z = (nx * v.y - ny * v.x) / BALL_R;
    }

    // --- カップ ---
    if (pin && (surf === 'green' || surf === 'fringe')) {
      const dx = p.x - pin.x;
      const dz = p.z - pin.z;
      const d = Math.hypot(dx, dz);
      if (d < CUP_R) {
        // 中心に近いほど速くても入る
        const off = speed > 0.01 ? Math.abs(dx * v.z - dz * v.x) / Math.max(speed, 0.01) : 0;
        const crit = 2.35 * Math.sqrt(Math.max(0, 1 - (off / CUP_R) ** 2)) + 0.12;
        if (speed < crit) {
          ev('cup', 'green', speed);
          end = 'cup';
          p.x = pin.x;
          p.z = pin.z;
          break loop;
        }
        if (lipArmed) {
          lipArmed = false;
          // けられる: 縁で減速し、中心側へ少し曲がる
          const side = Math.sign(dx * v.z - dz * v.x) || 1;
          const turn = side * (0.25 + 0.55 * (off / CUP_R)) * clamp(crit / speed, 0.2, 1);
          const c = Math.cos(turn);
          const s = Math.sin(turn);
          const keep = 0.72;
          const nvx = (v.x * c - v.z * s) * keep;
          const nvz = (v.x * s + v.z * c) * keep;
          v.x = nvx;
          v.z = nvz;
          w.x = v.z / BALL_R;
          w.z = -v.x / BALL_R;
          ev('lip', 'green', speed);
        }
      } else if (d > CUP_R * 2.2) lipArmed = true;
    }

    p.x += v.x * DT;
    p.z += v.z * DT;
    const h2 = terrain.height(p.x, p.z);
    const free = p.y + v.y * DT - 0.5 * G * DT * DT;
    if (free > h2 + BALL_R + 0.012 && speed > 2.2) {
      // 山の頂上などで浮いたら空中に戻る
      ground = false;
      p.y = free;
      continue;
    }
    // 斜面に沿わせる（速さは保つ）
    p.y = h2 + BALL_R;
    const hv = Math.hypot(v.x, v.z);
    v.y = hv > 0 ? v.x * hx + v.z * hz : 0;

    if (hv < 0.03) {
      still += DT;
      if (still > 0.12) break;
    } else still = 0;
  }

  if (!opt.light) out.push(t, p.x, p.y, p.z);
  if (end === 'rest' && !opt.carryOnly) {
    surf = terrain.surface(p.x, p.z);
    if (surf === 'ob') end = 'ob';
    if (surf === 'water') end = 'water';
  }
  return {
    samples: Float32Array.from(out),
    count: out.length / 4,
    duration: t,
    events,
    end,
    pos: { x: p.x, y: p.y, z: p.z },
    lastSafe: safe,
    surface: surf,
    carry: carry < 0 ? 0 : carry,
    total: Math.hypot(p.x - from.x, p.z - from.z),
    apex,
  };
}

/** 記録された軌跡を時刻 t で読む */
export function sampleAt(r: ShotResult, t: number, out: V3): V3 {
  const s = r.samples;
  const n = r.count;
  if (n === 0) {
    out.x = r.pos.x;
    out.y = r.pos.y;
    out.z = r.pos.z;
    return out;
  }
  let lo = 0;
  let hi = n - 1;
  if (t >= s[hi * 4]!) {
    out.x = s[hi * 4 + 1]!;
    out.y = s[hi * 4 + 2]!;
    out.z = s[hi * 4 + 3]!;
    return out;
  }
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (s[mid * 4]! <= t) lo = mid;
    else hi = mid;
  }
  const t0 = s[lo * 4]!;
  const t1 = s[hi * 4]!;
  const u = t1 > t0 ? clamp((t - t0) / (t1 - t0), 0, 1) : 0;
  out.x = s[lo * 4 + 1]! + (s[hi * 4 + 1]! - s[lo * 4 + 1]!) * u;
  out.y = s[lo * 4 + 2]! + (s[hi * 4 + 2]! - s[lo * 4 + 2]!) * u;
  out.z = s[lo * 4 + 3]! + (s[hi * 4 + 3]! - s[lo * 4 + 3]!) * u;
  return out;
}
