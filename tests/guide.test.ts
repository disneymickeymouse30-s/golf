import { describe, expect, it } from 'vitest';
import { PUTTER, PUTT_RANGES } from '../src/core/clubs';
import { HOLES } from '../src/core/holes';
import { makeRng } from '../src/core/math';
import { simulate } from '../src/core/physics';
import { headingTo } from '../src/core/rules';
import { Terrain } from '../src/core/terrain';
import { caddieLine, firstAim, needPower, pickRange, playsLike, rollPath, type Scene } from '../src/game/guide';

const stroke = { club: PUTTER, puttRange: 0, yaw: 0, power: 1, timing: 0, spinX: 0, spinY: 0, treat: false, seed: 1 };

describe('目安の計算', () => {
  it('パットの旗の印で打つと、カップまで届いて、行きすぎない', () => {
    const rng = makeRng(4);
    let n = 0;
    for (const i of [0, 3, 6]) {
      const t = new Terrain(HOLES[i]!, 1);
      const pin = t.pins[0]!;
      for (let k = 0; k < 14; k++) {
        const a = rng() * Math.PI * 2;
        const d = 1.5 + rng() * 9;
        const from = { x: pin.x + Math.sin(a) * d, z: pin.z + Math.cos(a) * d };
        if (t.surface(from.x, from.z) !== 'green') continue;
        const range = pickRange(playsLike(t, from, pin));
        const yaw = headingTo(from, pin);
        const need = needPower(t, from, pin, { club: PUTTER, puttRange: range, yaw }, 'green', 'easy');
        expect(need).not.toBeNull();
        expect(need!).toBeLessThanOrEqual(1);
        const r = simulate(t, from, { ...stroke, puttRange: range, yaw, power: need! }, { wind: null, pin: null, noFlag: true });
        const go = (r.pos.x - from.x) * Math.sin(yaw) - (r.pos.z - from.z) * Math.cos(yaw);
        expect(go).toBeGreaterThan(d - 0.05);
        expect(go).toBeLessThan(d + 1.1);
        n++;
      }
    }
    expect(n).toBeGreaterThan(20);
  });

  it('目盛りは、必要な距離よりすこし大きいものを選ぶ', () => {
    for (const d of [0.5, 2, 5, 11, 18]) {
      const r = PUTT_RANGES[pickRange(d)]!;
      expect(r).toBeGreaterThanOrEqual(d);
    }
    expect(pickRange(999)).toBe(PUTT_RANGES.length - 1);
  });

  it('転がる道すじは、ボールから始まる', () => {
    const t = new Terrain(HOLES[0]!, 1);
    const pin = t.pins[0]!;
    const from = { x: pin.x + 3, z: pin.z + 3 };
    const { pts } = rollPath(t, from, pin, { puttRange: 1, yaw: headingTo(from, pin), power: 0.6 });
    expect(pts.slice(0, 2)).toEqual([from.x, from.z]);
    expect(pts.length % 2).toBe(0);
    expect(pts.length).toBeGreaterThan(10);
  });

  it('最初の構えのとおりに打てば、池や OB に入らない', async () => {
    const rng = makeRng(8);
    let n = 0;
    for (const h of HOLES) {
      const t = new Terrain(h, 1);
      const pin = t.pins[1 % t.pins.length]!;
      const starts = [{ ...t.tee, tee: true }];
      for (let k = 0; k < 2; k++) {
        const p = t.line[1 + Math.floor(rng() * (t.line.length - 2))]!;
        starts.push({ x: p.x, z: p.z, tee: false });
      }
      for (const from of starts) {
        const sf = from.tee ? 'tee' : t.surface(from.x, from.z);
        if (sf === 'water' || sf === 'ob') continue;
        const a = await firstAim(t, from, pin, sf, from.tee, async () => undefined);
        const dist = Math.hypot(pin.x - from.x, pin.z - from.z);
        const need = a.club === PUTTER ? null : needPower(t, from, pin, { club: a.club, yaw: a.yaw }, sf, 'easy');
        const r = simulate(t, from, { ...stroke, club: a.club, yaw: a.yaw, power: a.club === PUTTER ? 0.3 : Math.min(1, need ?? 1) }, { wind: null, pin: null });
        expect([h.no, dist.toFixed(0), a.club, r.end]).toEqual([h.no, dist.toFixed(0), a.club, 'rest']);
        n++;
      }
    }
    expect(n).toBeGreaterThan(18);
  });

  it('キャディは、どんな場面でも何か言う', () => {
    const base: Scene = { surface: 'fairway', dist: 120, rise: 0, wind: { yaw: 0, speed: 0 }, yaw: 0, tee: false, reachable: true, bend: 0, like: 0, strokes: 1 };
    expect(caddieLine({ ...base, wind: { yaw: Math.PI / 2, speed: 5 } })).toContain('右に流される');
    expect(caddieLine({ ...base, wind: { yaw: -Math.PI / 2, speed: 5 } })).toContain('左に流される');
    expect(caddieLine({ ...base, wind: { yaw: Math.PI, speed: 5 } })).toContain('むかい風');
    expect(caddieLine({ ...base, wind: { yaw: 0, speed: 5 } })).toContain('おい風');
    expect(caddieLine({ ...base, rise: 8 })).toContain('8m上');
    expect(caddieLine({ ...base, surface: 'green', dist: 5, like: 7 })).toContain('のぼり');
    expect(caddieLine({ ...base, surface: 'green', dist: 5, like: 5.3, bend: 0.4 })).toContain('左ねらい');
    for (const surface of ['tee', 'fairway', 'rough', 'deep', 'bunker', 'green', 'fringe'] as const)
      for (const reachable of [true, false]) expect(caddieLine({ ...base, surface, reachable, like: 120.3 }).length).toBeGreaterThan(4);
  });
});
