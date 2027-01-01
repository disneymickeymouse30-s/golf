import { expect } from 'vitest';
import { PUTTER } from '../src/core/clubs';
import { planShot } from '../src/core/bot';
import { HOLES } from '../src/core/holes';
import { simulate } from '../src/core/physics';
import { dropPoint, makeWind, nextWind } from '../src/core/rules';
import { Terrain } from '../src/core/terrain';

/** bot が1ホールを打ち切れるか */
export function playHole(no: number, flip: 1 | -1, seed: number): number {
  const h = HOLES[no - 1]!;
  const t = new Terrain(h, flip);
  const pin = t.pins[seed % t.pins.length]!;
  let wind = makeWind(h, seed, 'normal', flip < 0);
  let pos = { ...t.tee };
  let n = 0;
  while (n < 12) {
    n++;
    const st = planShot(t, pos, pin, wind);
    const r = simulate(t, pos, st, { wind, pin, noFlag: st.club === PUTTER });
    if (r.end === 'cup') return n;
    if (r.end === 'rest') pos = { x: r.pos.x, z: r.pos.z };
    else {
      n++;
      if (r.end === 'water') pos = dropPoint(t, pos, r);
    }
    wind = nextWind(wind, seed + n);
  }
  return n;
}

export function expectPlayable(no: number, flip: 1 | -1): void {
  const n = playHole(no, flip, no * 3 + 1);
  expect(n).toBeGreaterThan(0);
  expect(n).toBeLessThanOrEqual(HOLES[no - 1]!.par + 1);
}
