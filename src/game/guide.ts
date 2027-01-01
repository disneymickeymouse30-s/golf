import { CLUBS, PUTTER, PUTT_RANGES, clubCarry, lieFor, suggestClub } from '../core/clubs';
import { angleDelta, clamp, headingToDir, toYard } from '../core/math';
import { TREAT_BOOST, simulate, type Stroke } from '../core/physics';
import { headingTo, type Difficulty } from '../core/rules';
import type { Terrain } from '../core/terrain';
import type { Surface, Wind } from '../core/types';

// 狙いを決めるときに見せる目安の計算。描画はしない

interface P {
  x: number;
  z: number;
}

const BASE: Stroke = { club: 0, puttRange: 0, yaw: 0, power: 1, timing: 0, spinX: 0, spinY: 0, treat: false, seed: 1 };

/** ライの幅は平均で見積もる */
export const fullCarry = (club: number, surface: Surface, treat: boolean): number => {
  const l = lieFor(surface, club);
  return clubCarry(club) * ((l.min + l.max) / 2) * (treat ? TREAT_BOOST : 1);
};

/** 満タンで打ったとき、風がなければ落ちる場所 */
export function landing(t: Terrain, from: P, st: Partial<Stroke>): P & { carry: number } {
  const r = simulate(t, from, { ...BASE, ...st, power: 1, timing: 0 }, { wind: null, pin: null, carryOnly: true, noTrees: true, light: true });
  return { x: r.pos.x, z: r.pos.z, carry: r.carry };
}

/** 打った方向に沿って、どこまで進むか */
function reach(t: Terrain, from: P, st: Stroke): number {
  const r = simulate(t, from, st, { wind: null, pin: null, noFlag: true, noTrees: true, light: true, maxTime: 30 });
  const d = headingToDir(st.yaw);
  return (r.pos.x - from.x) * d.x + (r.pos.z - from.z) * d.z;
}

/** 距離 goal まで進む強さを、二分法で探す。届かなければ null */
function solve(t: Terrain, from: P, st: Stroke, goal: number, steps: number): number | null {
  if (reach(t, from, { ...st, power: 1 }) < goal) return null;
  let lo = 0.02;
  let hi = 1;
  for (let i = 0; i < steps; i++) {
    const m = (lo + hi) / 2;
    if (reach(t, from, { ...st, power: m }) < goal) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
}

/** ピンまで届く強さ。やさしい = 高低差と転がりも計算、ふつう = 平らな地面での目安、むずかしい = なし */
export function needPower(t: Terrain, from: P, pin: P, st: Partial<Stroke>, surface: Surface, diff: Difficulty): number | null {
  if (diff === 'hard') return null;
  const s = { ...BASE, ...st };
  const dist = Math.hypot(pin.x - from.x, pin.z - from.z);
  if (s.club === PUTTER) {
    const range = PUTT_RANGES[s.puttRange]!;
    if (diff === 'normal') return dist / range;
    return solve(t, from, s, dist + 0.3, 9);
  }
  if (diff === 'normal') return dist / fullCarry(s.club, surface, s.treat);
  // 横を向いているときは、ピンの真横に来るところまで
  const goal = dist * Math.cos(clamp(angleDelta(s.yaw, headingTo(from, pin)), -1, 1));
  return solve(t, from, { ...s, timing: 0 }, goal, 7);
}

/** 平らなグリーンに置きかえたときのカップまでの距離（のぼりなら長く、くだりなら短くなる） */
export function playsLike(t: Terrain, from: P, pin: P): number {
  const dist = Math.hypot(pin.x - from.x, pin.z - from.z);
  const last = PUTT_RANGES.length - 1;
  const p = solve(t, from, { ...BASE, club: PUTTER, puttRange: last, yaw: headingTo(from, pin) }, dist + 0.3, 9);
  return p === null ? PUTT_RANGES[last]! : p * PUTT_RANGES[last]!;
}

/** のぼり・くだりも考えて、ちょうどよいパットの目盛りを選ぶ */
export function pickRange(like: number): number {
  for (let i = 0; i < PUTT_RANGES.length; i++) if (PUTT_RANGES[i]! >= like * 1.12) return i;
  return PUTT_RANGES.length - 1;
}

/** 転がる道すじ。[x, z, x, z, …] と、入るかどうか */
export function rollPath(t: Terrain, from: P, pin: P, st: Partial<Stroke>): { pts: number[]; drops: boolean } {
  const r = simulate(t, from, { ...BASE, ...st, club: PUTTER, timing: 0 }, { wind: null, pin, noFlag: true, noTrees: true, maxTime: 30 });
  const pts: number[] = [from.x, from.z];
  let lx = from.x;
  let lz = from.z;
  for (let i = 1; i < r.count; i++) {
    const x = r.samples[i * 4 + 1]!;
    const z = r.samples[i * 4 + 3]!;
    if (Math.hypot(x - lx, z - lz) < 0.12) continue;
    pts.push(x, z);
    lx = x;
    lz = z;
  }
  return { pts, drops: r.end === 'cup' };
}

export interface Aim {
  club: number;
  yaw: number;
}

/**
 * 最初に構える向きとクラブ。ピンに届くならピン、届かないなら次が打ちやすい所。
 * 計算が重いので、breathe で何回かに分ける
 */
export async function firstAim(t: Terrain, from: P, pin: P, surface: Surface, tee: boolean, breathe: () => Promise<void>): Promise<Aim> {
  const dist = Math.hypot(pin.x - from.x, pin.z - from.z);
  const direct = headingTo(from, pin);
  if (surface === 'green') return { club: PUTTER, yaw: direct };
  const club = suggestClub(dist, surface, false);
  const far = fullCarry(club, surface, false) < dist * 0.97;
  if (!far) return { club, yaw: direct };
  if (tee) return { club, yaw: headingTo(from, t.aim) };
  let best: Aim = { club, yaw: direct };
  let bc = Infinity;
  const clubs = surface === 'bunker' ? [4, 6, 8] : surface === 'deep' ? [3, 5, 7] : [1, 3, 5, 7];
  for (const c of clubs) {
    for (let i = -6; i <= 6; i++) {
      const yaw = direct + i * 0.1;
      const r = simulate(t, from, { ...BASE, club: c, yaw }, { wind: null, pin: null, light: true });
      if (i % 3 === 0) await breathe();
      const at = r.end === 'rest' ? r.pos : r.lastSafe;
      let v = Math.hypot(at.x - pin.x, at.z - pin.z) / 165;
      if (r.end === 'water') v += 1.6;
      else if (r.end === 'ob') v += 2.3;
      else if (r.surface === 'bunker') v += 0.5;
      else if (r.surface === 'deep') v += 0.45;
      else if (r.surface === 'rough') v += 0.16;
      v += clamp(t.distFairway(at.x, at.z), 0, 30) * 0.006 + Math.abs(i) * 0.004;
      if (v < bc) {
        bc = v;
        best = { club: c, yaw };
      }
    }
  }
  return best;
}

export interface Scene {
  surface: Surface;
  /** ピンまでの距離 (m) と高低差 (m) */
  dist: number;
  rise: number;
  wind: Wind;
  yaw: number;
  tee: boolean;
  reachable: boolean;
  /** パットのとき、まっすぐ打つとカップの横でどれだけずれるか（右がプラス, m） */
  bend: number;
  like: number;
  strokes: number;
}

/** キャディのひよこのひとこと。いちばん大事なことを1つだけ言う */
export function caddieLine(s: Scene): string {
  if (s.surface === 'green') {
    const slope = s.like - 0.3 - s.dist;
    const parts: string[] = [];
    if (slope > Math.max(0.5, s.dist * 0.12)) parts.push('のぼりだよ。強めに！');
    else if (slope < -Math.max(0.4, s.dist * 0.1)) parts.push('くだりだよ。そーっと');
    if (Math.abs(s.bend) > 0.16) parts.push(s.bend > 0 ? '右に曲がるから、左ねらい' : '左に曲がるから、右ねらい');
    if (parts.length) return parts.join('。').replace('！。', '！ ');
    return s.dist < 2 ? 'まっすぐ。入れちゃおう！' : 'ほぼまっすぐだよ';
  }
  if (s.surface === 'bunker') return s.dist < 74 ? '砂からはサンドウェッジ。強めに打とう' : '砂の上は、あまり飛ばないよ';
  const side = Math.sin(angleDelta(s.yaw, s.wind.yaw)) * s.wind.speed;
  const along = Math.cos(angleDelta(s.yaw, s.wind.yaw)) * s.wind.speed;
  if (s.reachable && Math.abs(side) >= 2.5) return side > 0 ? '右に流される風。少し左をねらおう' : '左に流される風。少し右をねらおう';
  if (s.reachable && along <= -3) return 'むかい風だ。大きめのクラブがいいかも';
  if (s.reachable && along >= 3) return 'おい風だよ。よく飛ぶから気をつけて';
  if (s.reachable && s.rise >= 5) return `ピンは${Math.round(s.rise)}m上。少し強めに！`;
  if (s.reachable && s.rise <= -5) return `ピンは${Math.round(-s.rise)}m下。少し弱めに`;
  if (s.surface === 'deep') return '草がふかい！ まずは脱出しよう';
  if (s.surface === 'rough') return 'ラフは少し飛ばないよ';
  if (s.tee) return s.reachable ? 'グリーンのまん中でOK！' : '広いところへドーンといこう';
  return s.reachable ? 'グリーンに のせちゃおう' : 'つぎが打ちやすい所へ運ぼう';
}

/** 表示用: クラブの目安の距離 */
export const clubYards = (club: number, surface: Surface, treat: boolean): number => Math.round(toYard(fullCarry(club, surface, treat)));
export const clubShape = (club: number): 'wood' | 'iron' | 'wedge' | 'putter' => CLUBS[club]!.kind;
