import { angleDelta, clamp, makeRng, type Rng } from './math';
import { CLUBS, PUTTER, PUTT_RANGES, clubCarry, lieFor, suggestPuttRange } from './clubs';
import { CUP_R, simulate, type Stroke } from './physics';
import { headingTo } from './rules';
import type { Terrain } from './terrain';
import type { ShotResult, Wind } from './types';

export interface BotSkill {
  /** 強さの誤差 (標準偏差) */
  power: number;
  /** タイミングの誤差 (標準偏差) */
  timing: number;
}

const gauss = (rng: Rng): number =>
  Math.sqrt(-2 * Math.log(Math.max(1e-9, rng()))) * Math.cos(2 * Math.PI * rng());

/** 残りの大変さの目安（小さいほど良い） */
function cost(terrain: Terrain, r: ShotResult, pin: { x: number; z: number }): number {
  if (r.end === 'cup') return -5;
  const at = r.end === 'rest' ? r.pos : r.lastSafe;
  const d = Math.hypot(at.x - pin.x, at.z - pin.z);
  let c = d / 165;
  if (r.surface === 'green') c = Math.min(c, 0.12 + d / 60);
  switch (r.surface) {
    case 'rough':
      c += 0.16;
      break;
    case 'deep':
      c += 0.45;
      break;
    case 'bunker':
      c += 0.5;
      break;
    default:
      break;
  }
  if (r.end === 'water') c += 1.5;
  if (r.end === 'ob') c += 2.3;
  // 曲がり角の外側で止まらないよう、中心線からの距離も少し見る
  if (r.surface !== 'green') c += clamp(terrain.distFairway(at.x, at.z), 0, 30) * 0.006;
  return c;
}

/** いまの状況でいちばん良さそうな打ち方を、実際に計算して選ぶ */
export function planShot(
  terrain: Terrain,
  from: { x: number; z: number },
  pin: { x: number; z: number },
  wind: Wind,
): Stroke {
  const surface = terrain.surface(from.x, from.z);
  const dist = Math.hypot(pin.x - from.x, pin.z - from.z);
  const base = { club: 0, puttRange: 0, yaw: 0, power: 1, timing: 0, spinX: 0, spinY: 0, treat: false, seed: 1 };
  const direct = headingTo(from, pin);

  if (surface === 'green') {
    const range = suggestPuttRange(dist);
    let best: Stroke | null = null;
    let bc = Infinity;
    // 強さ3通り x 向きを、まず粗く次に細かく
    for (const over of [0.35, 0.8, 0.12]) {
      const power = clamp((dist + over) / PUTT_RANGES[range]!, 0.02, 1);
      let center = 0;
      let width = clamp(0.5, 0.06, 0.7);
      for (let pass = 0; pass < 3; pass++) {
        let pb = 0;
        let pc = Infinity;
        for (let i = -6; i <= 6; i++) {
          const yaw = direct + center + (i / 6) * width;
          for (const pk of [0.88, 1, 1.16]) {
            const st: Stroke = { ...base, club: PUTTER, puttRange: range, yaw, power: clamp(power * pk, 0.02, 1) };
            const r = simulate(terrain, from, st, { wind: null, pin, noFlag: true, light: true, maxTime: 25 });
            const d = Math.hypot(r.pos.x - pin.x, r.pos.z - pin.z);
            const c = r.end === 'cup' ? -1 + Math.abs(pk - 1) : r.end === 'rest' ? d : 50;
            if (c < pc) {
              pc = c;
              pb = center + (i / 6) * width;
            }
            if (c < bc) {
              bc = c;
              best = st;
            }
          }
        }
        center = pb;
        width /= 5;
        if (bc < 0) break;
      }
      if (bc < 0) break;
    }
    return best ?? { ...base, club: PUTTER, puttRange: range, yaw: direct, power: 0.5 };
  }

  let best: Stroke = { ...base, club: PUTTER - 1, yaw: direct };
  let bc = Infinity;
  const tryShot = (st: Stroke): void => {
    const r = simulate(terrain, from, st, { wind, pin, light: true });
    const c = cost(terrain, r, pin);
    if (c < bc) {
      bc = c;
      best = st;
    }
  };
  const longest = surface === 'tee' ? 0 : surface === 'bunker' ? 3 : 1;
  const aimYaw = headingTo(from, terrain.aim);
  for (let club = longest; club < PUTTER; club++) {
    const lie = lieFor(surface, club);
    const max = clubCarry(club) * ((lie.min + lie.max) / 2);
    if (max < Math.min(dist, 60) * 0.7) break;
    const powers = max > dist * 1.02 ? [clamp(dist / max, 0.05, 1), clamp((dist / max) * 0.93, 0.05, 1), clamp((dist / max) * 1.06, 0.05, 1)] : [1, 0.9, 0.78];
    if (max > dist * 1.9 && CLUBS[club]!.kind !== 'wedge') continue;
    const spread = dist > 190 ? 0.75 : dist > 60 ? 0.16 : 0.2;
    const n = dist > 190 ? 9 : 4;
    for (const power of powers) {
      for (let i = -n; i <= n; i++) tryShot({ ...base, club, power, yaw: direct + (i / n) * spread });
      if (surface === 'tee' && Math.abs(angleDelta(direct, aimYaw)) > 0.02) tryShot({ ...base, club, power, yaw: aimYaw });
    }
  }
  // 仕上げの微調整
  const b = best as Stroke;
  for (const dy of [-0.03, -0.015, 0.015, 0.03])
    for (const dp of [-0.03, 0, 0.03]) tryShot({ ...b, yaw: b.yaw + dy, power: clamp(b.power + dp, 0.03, 1) });
  return best;
}

/** 人間らしいミスを混ぜる */
export function humanize(st: Stroke, skill: BotSkill, seed: number): Stroke {
  const rng = makeRng(seed);
  return {
    ...st,
    power: clamp(st.power * (1 + gauss(rng) * skill.power), 0.01, 1),
    timing: clamp(gauss(rng) * skill.timing, -0.99, 0.99),
    seed,
  };
}

/** パットの読みを1本だけ計算（やさしいモードのガイド線用） */
export function puttReaches(dist: number): boolean {
  return dist > CUP_R;
}
