import { describe, expect, it } from 'vitest';
import { PERFECT, qualityOf } from '../src/core/physics';
import { SWING_TUNE, Swing } from '../src/game/swing';

const T = SWING_TUNE.normal;

/** 3回のタップを、fps の画面で再生する。third はちょうどの時刻からのずれ（秒） */
function play(power: number, off: number | null, fps = 60, tune = T): Swing {
  const s = new Swing(tune);
  s.begin(0);
  const t2 = power / tune.up;
  let done = false;
  let second = false;
  for (let i = 1; i < fps * 8 && !done; i++) {
    const t = i / fps;
    if (!second && t >= t2) {
      s.tap(t2);
      second = true;
    }
    if (second && off !== null && t >= s.hitTime + off) {
      s.tap(s.hitTime + off);
      done = s.phase === 'hit';
    }
    if (!done) done = s.update(t) || s.over;
  }
  return s;
}

describe('しっぽゲージ', () => {
  it('2回目で強さ、3回目でインパクトが決まる', () => {
    const s = play(0.7, 0);
    expect(s.phase).toBe('hit');
    expect(s.power).toBeCloseTo(0.7, 5);
    expect(s.timing).toBeCloseTo(0, 5);
    expect(qualityOf(s.timing)).toBe('perfect');
  });

  it('早いとマイナス、遅いとプラス。ずれが大きいほどミスになる', () => {
    expect(play(0.8, -T.perfect * 0.9).timing).toBeLessThan(0);
    expect(qualityOf(play(0.8, T.perfect * 0.95).timing)).toBe('perfect');
    expect(Math.abs(play(0.8, T.perfect * 1.05).timing)).toBeGreaterThan(PERFECT);
    expect(play(0.8, T.miss * 0.99).timing).toBeGreaterThan(0.9);
    expect(play(0.8, -T.miss * 2).timing).toBe(-1);
  });

  it('画面のなめらかさが違っても、同じ結果になる', () => {
    const a = play(0.63, 0.021, 144);
    for (const fps of [20, 33, 60, 90]) {
      const b = play(0.63, 0.021, fps);
      expect(b.power).toBeCloseTo(a.power, 6);
      expect(b.timing).toBeCloseTo(a.timing, 6);
    }
  });

  it('満タンちょうどのタップも受けつける', () => {
    const s = new Swing(T);
    s.begin(0);
    const full = 1 / T.up;
    s.update(full);
    expect(s.phase).toBe('fall');
    s.tap(full + 0.001);
    expect(s.phase).toBe('down');
    expect(s.power).toBe(1);
  });

  it('満タンを過ぎてからだと、だんだん弱くなる', () => {
    const s = new Swing(T);
    s.begin(0);
    s.tap(1 / T.up + 0.07 + 0.2 / T.up);
    expect(s.power).toBeCloseTo(0.8, 5);
  });

  it('指のふるえを、2回目・3回目のタップと数えない', () => {
    const s = new Swing(T);
    s.begin(0);
    s.tap(0.03);
    expect(s.phase).toBe('up');
    s.tap(0.6);
    expect(s.phase).toBe('down');
    expect(s.tap(0.65)).toBe(false);
    expect(s.phase).toBe('down');
  });

  it('2回目を押さないと、やめたことになる', () => {
    const s = new Swing(T);
    s.begin(0);
    for (let t = 0; t < 4; t += 0.016) s.update(t);
    expect(s.phase).toBe('cancel');
  });

  it('3回目を押さないと、いちばん遅いミスになる', () => {
    const s = play(0.5, null);
    expect(s.phase).toBe('hit');
    expect(s.timing).toBe(1);
  });

  it('弱い力でも、3回目まで半秒はある', () => {
    for (const tune of Object.values(SWING_TUNE)) {
      const s = new Swing(tune);
      s.begin(0);
      s.tap(0.06);
      expect(s.hitTime - 0.06).toBeGreaterThanOrEqual(0.5 - 1e-9);
    }
  });

  it('おまかせなら3回目は自動。大きくは外さないが、いつも完璧でもない', () => {
    let perfect = 0;
    for (let i = 0; i < 200; i++) {
      const s = new Swing(T, () => (i + 0.5) / 200);
      s.begin(0);
      s.tap(0.8);
      let hit = false;
      for (let t = 0.8; t < 4 && !hit; t += 1 / 60) hit = s.update(t);
      expect(hit).toBe(true);
      expect(Math.abs(s.timing)).toBeLessThan(0.45);
      if (qualityOf(s.timing) === 'perfect') perfect++;
    }
    expect(perfect).toBeGreaterThan(40);
    expect(perfect).toBeLessThan(140);
  });
});
