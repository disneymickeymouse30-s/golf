import { PUTTER } from '../core/clubs';
import type { ShotResult } from '../core/types';
import { toYard } from '../core/math';
import type { SaveData } from './save';
import { holeOf, parOf, standings, totalToPar, type HoleScore, type RoundState } from './round';

/** 手に入った物の番号を返す。きせかえの解放条件は wear.ts の how と対応している */
function give(d: SaveData, id: string, got: string[]): void {
  if (d.owned.includes(id)) return;
  d.owned.push(id);
  d.fresh.push(id);
  got.push(id);
}

/** 1打のあとの記録。対象は1人で遊ぶモードの自分だけ */
export function onShot(d: SaveData, s: RoundState, club: number, r: ShotResult, perfect: boolean): string[] {
  const got: string[] = [];
  const st = d.stats;
  if (perfect) {
    st.perfect++;
    if (st.perfect >= 30) give(d, 'flower', got);
  }
  if (club !== PUTTER && r.end !== 'ob' && r.end !== 'water') st.longest = Math.max(st.longest, toYard(r.total));
  if (club === PUTTER && r.end === 'cup') st.longestPutt = Math.max(st.longestPutt, r.total);
  if (holeOf(s).no === 6 && s.ball?.strokes === 1 && (r.end === 'cup' || (r.end === 'rest' && r.surface === 'green'))) give(d, 'thimble', got);
  return got;
}

/** ホールが終わったときの記録 */
export function onHole(d: SaveData, s: RoundState, at: number, score: HoleScore, sandAt: number): string[] {
  const got: string[] = [];
  const st = d.stats;
  const no = s.holes[at]! + 1;
  const par = parOf(s, at);
  st.holes++;
  if (score.gaveUp) return got;
  const diff = score.strokes - par;
  const key = `${s.back ? 'b' : 'f'}-${no}`;
  if (d.holeBest[key] === undefined || score.strokes < d.holeBest[key]!) d.holeBest[key] = score.strokes;
  if (score.putts === 1) {
    st.onePutt++;
    if (st.onePutt >= 10) give(d, 'bow', got);
  }
  if (diff <= 0) {
    st.parOrBetter++;
    if (st.parOrBetter >= 10) give(d, 'bandana', got);
  }
  if (diff <= -1) {
    st.birdie++;
    give(d, 'straw', got);
  }
  if (diff <= -2) {
    st.eagle++;
    give(d, 'cape', got);
  }
  if (score.strokes === 1) st.ace++;
  if (sandAt > 0 && score.strokes - sandAt < 2) give(d, 'beanie', got);
  if (!st.holed.includes(no)) st.holed.push(no);
  if (st.holed.length >= 9) give(d, 'border', got);
  return got;
}

export interface RoundEnd {
  got: string[];
  best: boolean;
  openedBack: boolean;
  rank: number;
}

/** ラウンドが終わったときの記録 */
export function onRound(d: SaveData, s: RoundState): RoundEnd {
  const got: string[] = [];
  const out: RoundEnd = { got, best: false, openedBack: false, rank: 0 };
  const full = s.holes.length === 9;
  if (s.mode === 'practice') return out;
  d.stats.rounds++;
  if (s.mode === 'multi') {
    give(d, 'party', got);
    give(d, 'hunting', got);
    return out;
  }
  if (full) give(d, 'hunting', got);
  const total = totalToPar(s, 0);
  if (full && !s.scores[0]!.some((h) => h === null)) {
    const key = `${s.back ? 'b' : 'f'}-${s.diff}`;
    if (d.best[key] === undefined || total < d.best[key]!) {
      out.best = d.best[key] !== undefined;
      d.best[key] = total;
    }
    if (!s.back && !d.backOpen) {
      d.backOpen = true;
      out.openedBack = true;
    }
    if (s.back) give(d, 'scarf', got);
  }
  if (s.mode === 'cup') {
    out.rank = standings(s).find((e) => e.me)!.rank;
    if (out.rank === 1) {
      d.stats.cups++;
      give(d, 'crown', got);
    }
  }
  return out;
}
