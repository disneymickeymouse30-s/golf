import { HOLES } from '../core/holes';
import { makeRng } from '../core/math';
import type { Difficulty } from '../core/rules';
import type { Rival } from './round';

/** もこもこカップに出てくるぬいぐるみたち */
export const RIVALS: readonly { name: string; kind: string; skill: number; line: string }[] = [
  { name: 'きなこ', kind: 'shiba', skill: -0.45, line: 'しばいぬ。まっすぐ打つのがとくい' },
  { name: 'ナガレ', kind: 'dachs', skill: -0.3, line: 'ダックス。パットの名手' },
  { name: 'ミシン', kind: 'cat', skill: -0.15, line: 'ねこ。きまぐれな天才' },
  { name: 'わたげ', kind: 'rabbit', skill: 0.05, line: 'うさぎ。よくはねる' },
  { name: 'コロモ', kind: 'bear', skill: 0.2, line: 'くま。とにかく飛ばす' },
  { name: 'ボタン', kind: 'frog', skill: 0.35, line: 'かえる。池がだいすき' },
  { name: 'ピンピヨ', kind: 'chick', skill: 0.6, line: 'ひよこ。はじめての大会' },
];

const TOUGH: Record<Difficulty, number> = { easy: 0.62, normal: 0.12, hard: -0.3 };

/** 1ホールの打数。上手さの平均のまわりに、ときどき大当たりと大たたきが混ざる */
function playHole(par: number, mean: number, u: number): number {
  // パーとの差ごとの出やすさ
  const w = [-2, -1, 0, 1, 2, 3].map((d) => {
    const c = d - mean;
    const base = Math.exp(-(c * c) / 1.15);
    if (d === -2) return par === 5 ? base * 0.7 : base * 0.12;
    if (d === 3) return base * 0.6;
    return base;
  });
  let r = u * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < w.length; i++) {
    r -= w[i]!;
    if (r <= 0) return Math.max(1, par - 2 + i);
  }
  return par;
}

/** 大会の相手を全ホールぶん先に決めておく（見せるのは1ホールずつ） */
export function makeRivals(holes: readonly number[], diff: Difficulty, back: boolean, seed: number): Rival[] {
  const rng = makeRng(seed ^ 0x5a17);
  return RIVALS.map((r) => {
    const form = (rng() - 0.5) * 0.4;
    return {
      name: r.name,
      kind: r.kind,
      skill: r.skill,
      scores: holes.map((h) => playHole(HOLES[h]!.par, r.skill + TOUGH[diff] + form + (back ? 0.15 : 0), rng())),
    };
  });
}
