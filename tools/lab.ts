// 開発用: 物理とコースの数字を確認する。  npx vite-node 相当なしで動くよう node の型はがし実行を使う
import { CLUBS, PUTTER, clubCarry, PUTT_RANGES } from '../src/core/clubs';
import { HOLES, holeLength } from '../src/core/holes';
import { fromYard, toYard } from '../src/core/math';
import { simulate, type Stroke } from '../src/core/physics';
import { Terrain } from '../src/core/terrain';
import type { HoleDef } from '../src/core/types';

const flat: HoleDef = {
  no: 99, name: 'flat', blurb: '', par: 5, tee: [0, 0],
  path: [[0, 10, 60], [0, 400, 60]], green: { k: 'circle', x: 0, f: 500, r: 5 }, greenCenter: [0, 500], greenLift: 0,
  greenTilt: [0, 0], pins: [[0, 500]], bunkers: [], waters: [], elev: [[0, 0]], bumpy: 0, forest: 0, forestKinds: [],
  wind: [0, 0], mood: 'noon', aim: [0, 200],
};
const base: Stroke = { club: 0, puttRange: 0, yaw: 0, power: 1, timing: 0, spinX: 0, spinY: 0, treat: false, seed: 1 };
const T = new Terrain(flat);
const run = (st: Partial<Stroke>, wind = 0, yaw = 0, from = { x: 0, z: -12 }) =>
  simulate(T, from, { ...base, ...st }, { wind: wind ? { yaw, speed: wind } : null, pin: null });

console.log('club  狙い  carry total apex 時間 | 追5 向5 横5(曲) | 戻るスピン 転がるスピン');
for (let i = 0; i < PUTTER; i++) {
  const r = run({ club: i });
  const tail = run({ club: i }, 5, 0);
  const head = run({ club: i }, 5, Math.PI);
  const side = run({ club: i }, 5, Math.PI / 2);
  const back = run({ club: i, spinY: -1 });
  const top = run({ club: i, spinY: 1 });
  const y = (m: number) => toYard(m).toFixed(0).padStart(4);
  console.log(
    CLUBS[i]!.name.padEnd(4), y(clubCarry(i)), y(r.carry), y(r.total), y(r.apex), r.duration.toFixed(1).padStart(5), '|',
    y(tail.carry), y(head.carry), y(side.pos.x), '|', y(back.carry), y(back.total), '/', y(top.carry), y(top.total),
  );
}
console.log('半分の力:', [0, 6, 11].map((c) => `${CLUBS[c]!.name} ${toYard(run({ club: c, power: 0.5 }).carry).toFixed(0)}y`).join('  '));
console.log('曲げる spinX=1 :', [0, 3, 6, 9].map((c) => `${CLUBS[c]!.name} ${toYard(run({ club: c, spinX: 1 }).pos.x).toFixed(0)}y`).join('  '));
console.log('ずれ 0.5 / 0.95:', [0, 3, 6, 9].map((c) => `${CLUBS[c]!.name} ${toYard(run({ club: c, timing: 0.5 }).pos.x).toFixed(0)}/${toYard(run({ club: c, timing: 0.95 }).pos.x).toFixed(0)}y`).join('  '));
const miss = run({ timing: 1 });
console.log('大ミス 1W:', toYard(miss.total).toFixed(0), 'y');

console.log('\nホール  par  長さ  格子  木  生成ms');
for (const h of HOLES) {
  const t0 = performance.now();
  const t = new Terrain(h);
  const ms = performance.now() - t0;
  const pins = t.pins.map((p) => `${t.surface(p.x, p.z)}(${t.distGreen(p.x, p.z).toFixed(1)},${(() => { const g = t.sample(p.x, p.z); return (Math.hypot(g.gx, g.gz) * 100).toFixed(1); })()}%)`);
  console.log(`${h.no} ${h.name.padEnd(9, '　')} ${h.par} ${toYard(holeLength(h)).toFixed(0)}y ${t.nx}x${t.nz} ${t.trees.length} ${ms.toFixed(0)}ms tee=${t.surface(t.tee.x, t.tee.z)} pins=${pins.join(' ')}`);
}
console.log('合計', HOLES.reduce((a, h) => a + toYard(holeLength(h)), 0).toFixed(0), 'y');

// パットの距離感（平らなグリーン）
const gdef: HoleDef = { ...flat, green: { k: 'circle', x: 0, f: 200, r: 60 }, greenCenter: [0, 200], path: [[0, 10, 10], [0, 60, 10]] };
const TG = new Terrain(gdef);
console.log('\nパット:', PUTT_RANGES.map((m, i) => {
  const r = simulate(TG, { x: 0, z: -170 }, { ...base, club: PUTTER, puttRange: i, power: 1 }, { wind: null, pin: null });
  return `${m}m→${r.total.toFixed(2)}m(${r.duration.toFixed(1)}s)`;
}).join('  '));
const ga = simulate(TG, { x: 0, z: -(200 - fromYard(110)) }, { ...base, club: 9 }, { wind: null, pin: null });
console.log('PWがグリーンに落ちた後:', (ga.total - ga.carry).toFixed(1), 'm / バックスピン', (() => { const r = simulate(TG, { x: 0, z: -(200 - fromYard(110)) }, { ...base, club: 9, spinY: -1 }, { wind: null, pin: null }); return (r.total - r.carry).toFixed(1); })(), 'm', '7I', (() => { const r = simulate(TG, { x: 0, z: -(200 - fromYard(149)) }, { ...base, club: 6 }, { wind: null, pin: null }); return (r.total - r.carry).toFixed(1); })(), 'm');
