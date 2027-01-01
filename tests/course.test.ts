import { describe, expect, it } from 'vitest';
import { PUTTER } from '../src/core/clubs';
import { COURSE_PAR, HOLES, holeLength } from '../src/core/holes';
import { toYard } from '../src/core/math';
import { simulate } from '../src/core/physics';
import { dropPoint, headingTo, makeWind, maxStrokes, nextWind, scoreName, toPar } from '../src/core/rules';
import { Terrain } from '../src/core/terrain';

describe('コース', () => {
  it('9ホール・パー36', () => {
    expect(HOLES.length).toBe(9);
    expect(COURSE_PAR).toBe(36);
  });
  for (const h of HOLES) {
    for (const flip of [1, -1] as const) {
      it(`${h.no}番 ${h.name}${flip < 0 ? '（うら面）' : ''} の配置が正しい`, () => {
        const t = new Terrain(h, flip);
        expect(t.surface(t.tee.x, t.tee.z)).toBe('tee');
        for (const p of t.pins) {
          expect(t.surface(p.x, p.z)).toBe('green');
          expect(t.distGreen(p.x, p.z)).toBeLessThan(-3.2);
          const g = t.sample(p.x, p.z);
          expect(Math.hypot(g.gx, g.gz)).toBeLessThan(0.05);
        }
        for (const q of h.landmarks ?? []) expect(t.distOut(q.x * flip, -q.f)).toBeGreaterThan(0);
        const line = h.par === 3 ? t.greenCenter : t.aim;
        expect(['fairway', 'green']).toContain(t.surface(line.x, line.z));
        // 池の水面は岸より低い
        for (let k = 0; k < t.H.length; k += 97) {
          const d = t.dWater[k]!;
          if (d > 0.3 && d < 1.2) expect(t.H[k]!).toBeGreaterThan(t.waterLevel[k]!);
          if (d < -1.5) expect(t.H[k]!).toBeLessThan(t.waterLevel[k]!);
        }
        const y = toYard(holeLength(h));
        if (h.par === 3) expect(y).toBeLessThan(230);
        if (h.par === 4) expect(y).toBeGreaterThan(250);
        if (h.par === 5) expect(y).toBeGreaterThan(450);
      });
    }
  }
});

describe('ルール', () => {
  it('スコアの呼び名', () => {
    expect(scoreName(1, 3)).toBe('ホールインワン');
    expect(scoreName(2, 5)).toBe('アルバトロス');
    expect(scoreName(3, 5)).toBe('イーグル');
    expect(scoreName(3, 4)).toBe('バーディー');
    expect(scoreName(4, 4)).toBe('パー');
    expect(scoreName(5, 4)).toBe('ボギー');
    expect(scoreName(9, 4)).toBe('＋5');
    expect(toPar(0)).toBe('±0');
    expect(toPar(-3)).toBe('−3');
    expect(maxStrokes(4)).toBe(12);
  });
  it('風は種ごとに決まり、強さは範囲内', () => {
    for (const h of HOLES) {
      const a = makeWind(h, 5, 'normal', false);
      expect(a).toEqual(makeWind(h, 5, 'normal', false));
      expect(a.speed).toBeGreaterThanOrEqual(h.wind[0]);
      expect(a.speed).toBeLessThanOrEqual(h.wind[1]);
      expect(nextWind(a, 3).speed).toBeGreaterThanOrEqual(0);
    }
  });
  it('池に入れたら、池の外の打てる場所にドロップする', () => {
    const t = new Terrain(HOLES[1]!);
    const pin = t.pins[0]!;
    const from = { x: t.tee.x, z: t.tee.z };
    const st = { club: 11, puttRange: 0, yaw: headingTo(from, pin), power: 0.75, timing: 0, spinX: 0, spinY: 0, treat: false, seed: 1 };
    const r = simulate(t, from, st, { wind: null, pin });
    expect(r.end).toBe('water');
    expect(r.events.at(-1)!.type).toBe('splash');
    const d = dropPoint(t, from, r);
    expect(['fairway', 'rough', 'deep', 'fringe', 'tee']).toContain(t.surface(d.x, d.z));
    expect(t.distWater(d.x, d.z)).toBeGreaterThan(1);
  });
  it('大きく曲げると OB になる', () => {
    const t = new Terrain(HOLES[0]!);
    const st = { club: 0, puttRange: 0, yaw: 1.2, power: 1, timing: 0, spinX: 0, spinY: 0, treat: false, seed: 1 };
    expect(simulate(t, t.tee, st, { wind: null, pin: t.pins[0]!, noTrees: true }).end).toBe('ob');
  });
  it('グリーン上のボールは、どのホールでも必ず止まる', () => {
    for (const h of HOLES) {
      const t = new Terrain(h);
      const c = t.greenCenter;
      for (let a = 0; a < 6; a++) {
        const st = { club: PUTTER, puttRange: 1, yaw: a, power: 0.7, timing: 0, spinX: 0, spinY: 0, treat: false, seed: 1 };
        const r = simulate(t, c, st, { wind: null, pin: null });
        expect(r.duration).toBeLessThan(40);
      }
    }
  });
});
