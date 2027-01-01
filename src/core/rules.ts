import { dirToHeading, makeRng, type V3 } from './math';
import type { Terrain } from './terrain';
import type { HoleDef, ShotResult, Surface, Wind } from './types';

export type Difficulty = 'easy' | 'normal' | 'hard';

/** 1ホールで打てる上限。超えたらギブアップ扱い */
export const maxStrokes = (par: number): number => par * 2 + 4;

export function scoreName(strokes: number, par: number): string {
  if (strokes === 1) return 'ホールインワン';
  const d = strokes - par;
  if (d <= -3) return 'アルバトロス';
  if (d === -2) return 'イーグル';
  if (d === -1) return 'バーディー';
  if (d === 0) return 'パー';
  if (d === 1) return 'ボギー';
  if (d === 2) return 'ダブルボギー';
  if (d === 3) return 'トリプルボギー';
  return `＋${d}`;
}

/** +2 / ±0 / -3 の表記 */
export const toPar = (d: number): string => (d === 0 ? '±0' : d > 0 ? `+${d}` : `−${-d}`);

const WIND_SCALE: Record<Difficulty, number> = { easy: 0.5, normal: 1, hard: 1.3 };

/** ホールごとの風。強さは整数 (m/s) */
export function makeWind(def: HoleDef, seed: number, diff: Difficulty, back: boolean): Wind {
  const rng = makeRng(seed ^ (def.no * 7919));
  const [lo, hi] = def.wind;
  const s = (lo + (hi - lo) * rng()) * WIND_SCALE[diff] + (back ? 1 : 0);
  return { yaw: rng() * Math.PI * 2 - Math.PI, speed: Math.round(s) };
}

/** 打つたびに少しだけ風が動く */
export function nextWind(w: Wind, seed: number): Wind {
  const rng = makeRng(seed);
  const speed = Math.max(0, w.speed + (rng() < 0.25 ? -1 : rng() < 0.33 ? 1 : 0));
  return { yaw: w.yaw + (rng() - 0.5) * 0.5, speed: Math.min(speed, 10) };
}

/** 打ち直す場所の選びやすさ。数字の分（m）だけ遠くても、小さい方の芝を選ぶ */
const DROP: Partial<Record<Surface, number>> = { fairway: 0, fringe: 0, tee: 0, rough: 8, deep: 30 };

/** 池に入ったときに打ち直す場所: 入る直前の地点から、打った場所の方へ戻って、平らで打ちやすい所を探す */
export function dropPoint(terrain: Terrain, from: { x: number; z: number }, r: ShotResult): { x: number; z: number } {
  const entry = findEntry(terrain, r) ?? r.lastSafe;
  const dx = from.x - entry.x;
  const dz = from.z - entry.z;
  const d = Math.hypot(dx, dz);
  if (d < 1) return { x: from.x, z: from.z };
  const ux = dx / d;
  const uz = dz / d;
  let best = { x: from.x, z: from.z };
  let cost = Infinity;
  for (let s = 0.5; s < d && s < cost; s += 0.5) {
    for (const side of [0, 2, -2, 4, -4, 7, -7]) {
      const x = entry.x + ux * s - uz * side;
      const z = entry.z + uz * s + ux * side;
      const rank = DROP[terrain.surface(x, z)];
      if (rank === undefined) continue;
      const c = s + Math.abs(side) * 0.5 + rank;
      if (c >= cost || terrain.distWater(x, z) < 1.6) continue;
      const g = terrain.sample(x, z);
      if (Math.hypot(g.gx, g.gz) > 0.2) continue;
      cost = c;
      best = { x, z };
    }
  }
  return best;
}

/** 軌跡が最後に池の縁をまたいだ地点 */
function findEntry(terrain: Terrain, r: ShotResult): V3 | null {
  const s = r.samples;
  for (let i = r.count - 1; i >= 0; i--) {
    const x = s[i * 4 + 1]!;
    const z = s[i * 4 + 3]!;
    if (terrain.distWater(x, z) >= 0) return { x, y: s[i * 4 + 2]!, z };
  }
  return null;
}

export const headingTo = (from: { x: number; z: number }, to: { x: number; z: number }): number =>
  dirToHeading(to.x - from.x, to.z - from.z);
