import { hash2 } from '../core/math';
import { HOLES } from '../core/holes';
import { makeWind, maxStrokes, nextWind, type Difficulty } from '../core/rules';
import type { HoleDef, Mood, Wind } from '../core/types';
import type { Look } from '../render/pug/pug';

export type Mode = 'solo' | 'multi' | 'cup' | 'practice';

export interface Player {
  name: string;
  look: Look;
}

export interface HoleScore {
  strokes: number;
  putts: number;
  penalty: number;
  /** 上限に達してあきらめた */
  gaveUp: boolean;
}

/** いま打っている人のボール。1打ごとに保存するので、途中で閉じても同じ場所から続けられる */
export interface BallState {
  x: number;
  z: number;
  strokes: number;
  putts: number;
  penalty: number;
  /** ティーの上にのっているか */
  tee: boolean;
  /** 最後にバンカーから打ったときの打数（実績用） */
  sandAt: number;
  /** カップに入った（演出の途中で閉じても、次に開いたときホールを終えられる） */
  holed: boolean;
}

export interface Rival {
  name: string;
  kind: string;
  /** 1ホールあたりの平均の上手さ（小さいほど強い） */
  skill: number;
  scores: number[];
}

export interface Tally {
  perfect: number;
  onePutt: number;
  longest: number;
  longestPutt: number;
}

export interface RoundState {
  v: 2;
  mode: Mode;
  diff: Difficulty;
  /** うら面（左右反転・夜） */
  back: boolean;
  /** 回るホール（0 始まり） */
  holes: number[];
  players: Player[];
  seed: number;
  /** 何番目のホールか */
  at: number;
  /** このホールでの打順と、いま何人目か */
  order: number[];
  turn: number;
  scores: (HoleScore | null)[][];
  ball: BallState | null;
  wind: Wind;
  treats: number[];
  tally: Tally[];
  rivals: Rival[];
  shots: number;
  done: boolean;
}

export interface RoundOptions {
  mode: Mode;
  diff: Difficulty;
  back: boolean;
  holes: number[];
  players: Player[];
  seed: number;
  rivals?: Rival[];
}

export const START_TREATS = 3;
export const MAX_TREATS = 5;

export function newRound(o: RoundOptions): RoundState {
  const s: RoundState = {
    v: 2,
    mode: o.mode,
    diff: o.diff,
    back: o.back,
    holes: [...o.holes],
    players: o.players.map((p) => ({ name: p.name, look: { ...p.look } })),
    seed: o.seed,
    at: 0,
    order: o.players.map((_, i) => i),
    turn: 0,
    scores: o.players.map(() => o.holes.map(() => null)),
    ball: null,
    wind: { yaw: 0, speed: 0 },
    treats: o.players.map(() => START_TREATS),
    tally: o.players.map(() => ({ perfect: 0, onePutt: 0, longest: 0, longestPutt: 0 })),
    rivals: o.rivals ?? [],
    shots: 0,
    done: false,
  };
  s.wind = holeWind(s);
  return s;
}

export const holeOf = (s: RoundState): HoleDef => HOLES[s.holes[s.at]!]!;
export const playerOf = (s: RoundState): number => s.order[s.turn]!;
export const moodOf = (s: RoundState, h: HoleDef): Mood => (s.back ? 'night' : h.mood);
export const flipOf = (s: RoundState): 1 | -1 => (s.back ? -1 : 1);
/** 同じラウンドの中では全員同じピン位置。ラウンドごとに変わる */
export const pinIndex = (s: RoundState, h: HoleDef): number => Math.floor(hash2(s.seed & 0xffff, h.no, 77) * h.pins.length) % h.pins.length;
const holeWind = (s: RoundState): Wind => makeWind(holeOf(s), s.seed, s.diff, s.back);

export const limitOf = (s: RoundState): number => maxStrokes(holeOf(s).par);

/** ティーに立つ */
export function startTurn(s: RoundState, tee: { x: number; z: number }): BallState {
  s.ball = { x: tee.x, z: tee.z, strokes: 0, putts: 0, penalty: 0, tee: true, sandAt: 0, holed: false };
  s.wind = holeWind(s);
  return s.ball;
}

/** 1打ごとに風を少し動かす */
export function stirWind(s: RoundState): void {
  s.shots++;
  s.wind = nextWind(s.wind, s.seed + s.shots * 131 + s.at * 977);
}

/** いまの人がこのホールを終えた。次の人がいれば true */
export function finishTurn(s: RoundState, gaveUp: boolean): { score: HoleScore; more: boolean } {
  const b = s.ball!;
  const p = playerOf(s);
  const score: HoleScore = { strokes: gaveUp ? limitOf(s) : b.strokes, putts: b.putts, penalty: b.penalty, gaveUp };
  s.scores[p]![s.at] = score;
  if (!gaveUp && b.putts === 1) s.tally[p]!.onePutt++;
  s.ball = null;
  s.turn++;
  return { score, more: s.turn < s.order.length };
}

/** 次のホールへ。終わったら false */
export function nextHole(s: RoundState): boolean {
  if (s.at + 1 >= s.holes.length) {
    s.done = true;
    return false;
  }
  // 前のホールで少ない打数だった人から打つ（同じなら前の順のまま）
  const at = s.at;
  const prev = s.order;
  s.order = [...prev].sort((a, b) => (s.scores[a]![at]?.strokes ?? 99) - (s.scores[b]![at]?.strokes ?? 99) || prev.indexOf(a) - prev.indexOf(b));
  s.at++;
  s.turn = 0;
  s.ball = null;
  s.wind = holeWind(s);
  return true;
}

export const parOf = (s: RoundState, i: number): number => HOLES[s.holes[i]!]!.par;

/** ここまでの通算（パーとの差） */
export function totalToPar(s: RoundState, p: number): number {
  return s.scores[p]!.reduce((a, h, i) => a + (h ? h.strokes - parOf(s, i) : 0), 0);
}
export function totalStrokes(s: RoundState, p: number): number {
  return s.scores[p]!.reduce((a, h) => a + (h ? h.strokes : 0), 0);
}
export const holesPlayed = (s: RoundState, p: number): number => s.scores[p]!.filter((h) => h !== null).length;

export interface Standing {
  name: string;
  kind: string;
  total: number;
  me: boolean;
  rank: number;
}

/** 大会の順位表。同じ打数は同じ順位 */
export function standings(s: RoundState): Standing[] {
  const played = holesPlayed(s, 0);
  const list: Standing[] = [{ name: s.players[0]!.name, kind: 'pug', total: totalToPar(s, 0), me: true, rank: 1 }];
  for (const r of s.rivals)
    list.push({ name: r.name, kind: r.kind, total: r.scores.slice(0, played).reduce((a, n, i) => a + n - parOf(s, i), 0), me: false, rank: 1 });
  list.sort((a, b) => a.total - b.total || Number(b.me) - Number(a.me));
  list.forEach((e, i) => (e.rank = i > 0 && list[i - 1]!.total === e.total ? list[i - 1]!.rank : i + 1));
  return list;
}
