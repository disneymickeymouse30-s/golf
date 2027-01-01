import { describe, expect, it } from 'vitest';
import { CLUBS, PUTTER, PUTT_RANGES, clubCarry, clubIndex } from '../src/core/clubs';
import { toYard } from '../src/core/math';
import { sampleAt, simulate, type Stroke } from '../src/core/physics';
import { Terrain } from '../src/core/terrain';
import type { HoleDef } from '../src/core/types';

const flat: HoleDef = {
  no: 99, name: '平ら', blurb: '', par: 5, tee: [0, 0],
  path: [[0, 5, 60], [0, 300, 60]],
  green: { k: 'capsule', a: [0, 380], b: [0, 440], r: 40 }, greenCenter: [0, 410], greenLift: 0, greenTilt: [0, 0],
  pins: [[0, 410]], bunkers: [], waters: [], elev: [[0, 0]], bumpy: 0, forest: 0, forestKinds: [],
  wind: [0, 0], mood: 'noon', aim: [0, 200],
};
const T = new Terrain(flat);
const base: Stroke = { club: 0, puttRange: 0, yaw: 0, power: 1, timing: 0, spinX: 0, spinY: 0, treat: false, seed: 7 };
const tee = { x: 0, z: -30 }; // ティーの盛り土の外の平らな所
const hit = (st: Partial<Stroke>, wind = 0, yaw = 0) =>
  simulate(T, tee, { ...base, ...st }, { wind: wind ? { yaw, speed: wind } : null, pin: null });

describe('飛距離', () => {
  it.each(CLUBS.slice(0, PUTTER).map((c, i) => [c.name, i] as const))('%s は表示どおりのキャリーが出る', (_n, i) => {
    expect(Math.abs(hit({ club: i }).carry - clubCarry(i))).toBeLessThan(clubCarry(i) * 0.03);
  });
  it('ゲージ50%なら距離も約50%', () => {
    for (const i of [0, 4, 8, 11]) {
      const r = hit({ club: i, power: 0.5 });
      expect(r.carry / clubCarry(i)).toBeGreaterThan(0.45);
      expect(r.carry / clubCarry(i)).toBeLessThan(0.55);
    }
  });
  it('追い風で伸び、向かい風で縮み、横風で流される', () => {
    const c = hit({}).carry;
    expect(hit({}, 5, 0).carry).toBeGreaterThan(c + 5);
    expect(hit({}, 5, Math.PI).carry).toBeLessThan(c - 8);
    expect(hit({}, 5, Math.PI / 2).pos.x).toBeGreaterThan(8);
  });
  it('おやつショットは飛ぶ', () => {
    expect(hit({ treat: true }).carry).toBeGreaterThan(hit({}).carry * 1.08);
  });
});

describe('曲がりと回転', () => {
  it('右回転は右へ、左回転は左へ曲がる', () => {
    expect(hit({ spinX: 1 }).pos.x).toBeGreaterThan(10);
    expect(hit({ spinX: -1 }).pos.x).toBeLessThan(-10);
  });
  it('タイミングが早いと左、遅いと右。ぴったりなら真っすぐ', () => {
    expect(hit({ timing: -0.6 }).pos.x).toBeLessThan(-6);
    expect(hit({ timing: 0.6 }).pos.x).toBeGreaterThan(6);
    expect(Math.abs(hit({ timing: 0.05 }).pos.x)).toBeLessThan(1);
  });
  it('グリーンでは、戻る回転 < 標準 < 転がる回転 の順に転がる', () => {
    const sw = clubIndex('PW');
    const from = { x: 0, z: -(400 - clubCarry(sw)) };
    const run = (spinY: number) => {
      const r = simulate(T, from, { ...base, club: sw, spinY }, { wind: null, pin: null });
      return r.total - r.carry;
    };
    expect(run(-1)).toBeLessThan(run(0));
    expect(run(0)).toBeLessThan(run(1));
    expect(run(0)).toBeLessThan(6);
  });
});

describe('パット', () => {
  const start = { x: 0, z: -400 };
  it.each(PUTT_RANGES.map((m, i) => [m, i] as const))('%s m の目盛りは満タンでその距離だけ転がる', (m, i) => {
    const r = simulate(T, { x: 0, z: -385 }, { ...base, club: PUTTER, puttRange: i }, { wind: null, pin: null });
    expect(Math.abs(r.total - m)).toBeLessThan(m * 0.03 + 0.05);
  });
  it('まっすぐ5mはカップに入り、強すぎると入らない', () => {
    const pin = { x: 0, z: -405 };
    const ok = simulate(T, start, { ...base, club: PUTTER, puttRange: 1, power: 5.4 / 6 }, { wind: null, pin, noFlag: true });
    expect(ok.end).toBe('cup');
    const hard = simulate(T, start, { ...base, club: PUTTER, puttRange: 4, power: 0.9 }, { wind: null, pin, noFlag: true });
    expect(hard.end).toBe('rest');
    expect(hard.events.some((e) => e.type === 'lip')).toBe(true);
  });
});

describe('記録', () => {
  it('同じ入力なら必ず同じ結果になる', () => {
    const a = hit({ timing: 0.3, spinX: 0.4 }, 4, 1);
    const b = hit({ timing: 0.3, spinX: 0.4 }, 4, 1);
    expect(a.pos).toEqual(b.pos);
    expect(a.samples).toEqual(b.samples);
  });
  it('軌跡は打った場所から始まり、止まった場所で終わる', () => {
    const r = hit({});
    const p = { x: 0, y: 0, z: 0 };
    sampleAt(r, 0, p);
    expect(Math.hypot(p.x - tee.x, p.z - tee.z)).toBeLessThan(0.5);
    sampleAt(r, 999, p);
    expect(Math.hypot(p.x - r.pos.x, p.z - r.pos.z)).toBeLessThan(0.01);
    expect(toYard(r.apex)).toBeGreaterThan(20);
  });
});
