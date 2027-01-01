import { describe, expect, it } from 'vitest';
import { PUTTER } from '../src/core/clubs';
import { HOLES } from '../src/core/holes';
import type { ShotResult } from '../src/core/types';
import { onHole, onRound, onShot } from '../src/game/progress';
import { RIVALS, makeRivals } from '../src/game/rivals';
import { finishTurn, limitOf, newRound, nextHole, pinIndex, playerOf, standings, startTurn, stirWind, totalStrokes, totalToPar, type HoleScore, type RoundState } from '../src/game/round';
import { freshSave, mergeSave } from '../src/game/save';
import { WEAR_ITEMS } from '../src/render/pug/wear';

const look = { coat: 'fawn', hat: 'visor', wear: 'argyle' };
const all = [0, 1, 2, 3, 4, 5, 6, 7, 8];
const make = (o: Partial<Parameters<typeof newRound>[0]> = {}): RoundState => newRound({ mode: 'solo', diff: 'easy', back: false, holes: all, players: [{ name: 'もなか', look }], seed: 7, ...o });

/** いまの人が strokes 打で上がる */
function play(s: RoundState, strokes: number, putts = 1): HoleScore {
  const b = startTurn(s, { x: 0, z: 0 });
  b.strokes = strokes;
  b.putts = putts;
  b.holed = true;
  return finishTurn(s, false).score;
}

describe('ラウンドの進み方', () => {
  it('9ホール回ると終わり、合計が合う', () => {
    const s = make();
    const got = [4, 2, 4, 5, 3, 3, 5, 5, 4];
    got.forEach((n, i) => {
      expect(s.at).toBe(i);
      play(s, n);
      expect(nextHole(s)).toBe(i < 8);
    });
    expect(s.done).toBe(true);
    expect(totalStrokes(s, 0)).toBe(35);
    expect(totalToPar(s, 0)).toBe(35 - 36);
    expect(HOLES.reduce((a, h) => a + h.par, 0)).toBe(36);
  });

  it('みんなで: 前のホールで少なかった人から打つ', () => {
    const s = make({ mode: 'multi', players: ['a', 'b', 'c'].map((name) => ({ name, look })) });
    const order: number[] = [];
    for (const n of [5, 3, 4]) {
      order.push(playerOf(s));
      play(s, n);
    }
    expect(order).toEqual([0, 1, 2]);
    nextHole(s);
    expect(s.order).toEqual([1, 2, 0]);
    // 同じ打数なら、前の順のまま
    for (let i = 0; i < 3; i++) play(s, 3);
    nextHole(s);
    expect(s.order).toEqual([1, 2, 0]);
  });

  it('打ちすぎたら、上限の打数で次へ', () => {
    const s = make();
    const b = startTurn(s, { x: 0, z: 0 });
    b.strokes = 99;
    const { score } = finishTurn(s, true);
    expect(score.gaveUp).toBe(true);
    expect(score.strokes).toBe(limitOf(s));
    expect(limitOf(s)).toBeGreaterThanOrEqual(HOLES[0]!.par + 4);
  });

  it('ピンの位置は、同じラウンドなら同じ。ラウンドが変わると変わる', () => {
    const h = HOLES[3]!;
    expect(pinIndex(make({ seed: 9 }), h)).toBe(pinIndex(make({ seed: 9 }), h));
    const seen = new Set(Array.from({ length: 40 }, (_, i) => pinIndex(make({ seed: i }), h)));
    expect(seen.size).toBe(h.pins.length);
  });

  it('風は1打ごとに少しだけ動き、強くなりすぎない', () => {
    for (const diff of ['easy', 'normal', 'hard'] as const) {
      const s = make({ diff, seed: 3 });
      for (let i = 0; i < 300; i++) {
        const before = s.wind.speed;
        stirWind(s);
        expect(Math.abs(s.wind.speed - before)).toBeLessThan(2.5);
        expect(s.wind.speed).toBeGreaterThanOrEqual(0);
        expect(s.wind.speed).toBeLessThan(13);
      }
    }
  });
});

describe('もこもこカップ', () => {
  it('同じ種なら同じ結果。打数はありえる範囲', () => {
    const a = makeRivals(all, 'normal', false, 5);
    expect(makeRivals(all, 'normal', false, 5)).toEqual(a);
    expect(a).toHaveLength(RIVALS.length);
    for (const r of a) r.scores.forEach((n, i) => {
      expect(n).toBeGreaterThanOrEqual(1);
      expect(n).toBeLessThanOrEqual(HOLES[i]!.par + 3);
    });
  });

  it('むずかしさを上げると、優勝に必要なスコアがきびしくなる', () => {
    const par = HOLES.reduce((a, h) => a + h.par, 0);
    const need = (['easy', 'normal', 'hard'] as const).map((d) => {
      let sum = 0;
      for (let i = 0; i < 200; i++) sum += Math.min(...makeRivals(all, d, false, i * 31 + 1).map((r) => r.scores.reduce((a, b) => a + b, 0))) - par;
      return sum / 200;
    });
    expect(need[0]!).toBeGreaterThan(-5);
    expect(need[0]!).toBeLessThan(1);
    expect(need[1]!).toBeLessThan(need[0]! - 1);
    expect(need[2]!).toBeLessThan(need[1]! - 1);
    expect(need[2]!).toBeGreaterThan(-13);
  });

  it('順位表: 同じ打数は同じ順位で、自分を先に出す', () => {
    const s = make({ mode: 'cup' });
    s.rivals = [{ name: 'x', kind: 'cat', skill: 0, scores: all.map(() => 4) }, { name: 'y', kind: 'bear', skill: 0, scores: all.map(() => 3) }];
    play(s, 4);
    const t = standings(s);
    expect(t.map((e) => [e.name, e.rank])).toEqual([['y', 1], ['もなか', 2], ['x', 2]]);
  });
});

describe('きせかえと記録', () => {
  const shot = (o: Partial<ShotResult>): ShotResult => ({ end: 'rest', surface: 'green', total: 100, ...o }) as ShotResult;

  it('鍵のかかった物は、どれも手に入る方法がある', () => {
    const d = freshSave();
    const s = make({ mode: 'cup', rivals: [] });
    s.ball = startTurn(s, { x: 0, z: 0 });
    for (let i = 0; i < 30; i++) onShot(d, s, 0, shot({}), true);
    // 6番パー3のワンオン
    s.at = 5;
    s.ball.strokes = 1;
    onShot(d, s, 5, shot({}), false);
    s.at = 0;
    for (let i = 0; i < 9; i++) onHole(d, s, i, { strokes: HOLES[i]!.par, putts: 1, penalty: 0, gaveUp: false }, 0);
    onHole(d, s, 0, { strokes: 2, putts: 1, penalty: 0, gaveUp: false }, 1);
    s.scores[0] = all.map((i) => ({ strokes: HOLES[i]!.par, putts: 1, penalty: 0, gaveUp: false }));
    onRound(d, s);
    onRound(d, { ...s, back: true });
    onRound(d, make({ mode: 'multi' }));
    expect(WEAR_ITEMS.filter((w) => !d.owned.includes(w.id)).map((w) => w.id)).toEqual([]);
    expect(d.backOpen).toBe(true);
    expect(d.stats.cups).toBe(2);
  });

  it('練習は、ラウンドの記録に入らない', () => {
    const d = freshSave();
    const s = make({ mode: 'practice', holes: [2] });
    play(s, 4);
    onRound(d, s);
    expect(d.stats.rounds).toBe(0);
    expect(d.best).toEqual({});
  });

  it('自己ベストは、よくなった時だけ書きかわる', () => {
    const d = freshSave();
    const s = make();
    s.scores[0] = all.map((i) => ({ strokes: HOLES[i]!.par, putts: 2, penalty: 0, gaveUp: false }));
    expect(onRound(d, s).best).toBe(false);
    expect(d.best['f-easy']).toBe(0);
    s.scores[0]![0]!.strokes -= 2;
    expect(onRound(d, s).best).toBe(true);
    expect(d.best['f-easy']).toBe(-2);
    s.scores[0]![0]!.strokes += 5;
    expect(onRound(d, s).best).toBe(false);
    expect(d.best['f-easy']).toBe(-2);
  });

  it('いちばん長いショットに、OB や池は入れない', () => {
    const d = freshSave();
    const s = make();
    onShot(d, s, 0, shot({ total: 240, end: 'ob' }), false);
    expect(d.stats.longest).toBe(0);
    onShot(d, s, 0, shot({ total: 200 }), false);
    expect(d.stats.longest).toBeCloseTo(218.7, 0);
    onShot(d, s, PUTTER, shot({ total: 9, end: 'cup' }), false);
    expect(d.stats.longestPutt).toBe(9);
  });
});

describe('保存データ', () => {
  it('書き出して読みこむと、元どおり', () => {
    const d = freshSave();
    d.name = 'あんこ';
    d.owned.push('crown');
    d.look.hat = 'crown';
    d.round = make();
    startTurn(d.round, { x: 1, z: 2 });
    const back = mergeSave(JSON.parse(JSON.stringify(d)));
    expect(back).toEqual(d);
  });

  it('こわれたデータでも、初期値で始められる', () => {
    for (const raw of [null, 3, 'x', [], {}, { v: 2 }, { v: 1, settings: null, look: 5, owned: 'a', stats: [], round: {} }]) {
      const d = mergeSave(raw);
      expect(d.name).toBe('もなか');
      expect(d.round).toBeNull();
      expect(d.settings.bgm).toBeGreaterThan(0);
    }
  });

  it('持っていない服は着ていられない', () => {
    const d = mergeSave({ v: 1, look: { coat: 'fawn', hat: 'crown', wear: 'なにこれ' }, owned: [] });
    expect(d.look).toEqual({ coat: 'fawn', hat: 'visor', wear: 'argyle' });
  });

  it('続けられない形のラウンドは捨てる', () => {
    const good = make();
    const bad: unknown[] = [
      { ...good, v: 1 }, { ...good, done: true }, { ...good, holes: [] }, { ...good, holes: [0, 99] }, { ...good, at: 9 }, { ...good, players: [] },
      { ...good, scores: [] }, { ...good, scores: [[null]] }, { ...good, order: [4] }, { ...good, wind: null }, { ...good, ball: { x: null, z: 1, strokes: 0 } },
    ];
    expect(mergeSave({ ...freshSave(), round: good }).round).not.toBeNull();
    for (const r of bad) expect(mergeSave({ ...freshSave(), round: r }).round).toBeNull();
  });
});
