import { HOLES } from '../src/core/holes';
import { CLUBS } from '../src/core/clubs';
import { humanize, planShot, type BotSkill } from '../src/core/bot';
import { simulate } from '../src/core/physics';
import { dropPoint, makeWind, maxStrokes, nextWind, scoreName } from '../src/core/rules';
import { Terrain } from '../src/core/terrain';

const skills: Record<string, BotSkill> = { 名人: { power: 0, timing: 0 }, 人なみ: { power: 0.035, timing: 0.28 } };
const rounds = Number(process.env.ROUNDS ?? 3);
const only = process.env.HOLE ? Number(process.env.HOLE) : 0;
for (const [name, skill] of Object.entries(skills)) {
  const totals: number[] = Array(rounds).fill(0);
  for (const h of HOLES) {
    if (only && h.no !== only) continue;
    const T = new Terrain(h);
    const row: string[] = [];
    const t0 = performance.now();
    for (let k = 0; k < rounds; k++) {
      const seed = 1000 * k + h.no;
      const pin = T.pins[k % T.pins.length]!;
      let wind = makeWind(h, seed, 'normal', false);
      let pos = { ...T.tee };
      let n = 0;
      const log: string[] = [];
      while (n < maxStrokes(h.par) + 6) {
        n++;
        const st = humanize(planShot(T, pos, pin, wind), skill, seed * 31 + n);
        const r = simulate(T, pos, st, { wind, pin, noFlag: st.club === CLUBS.length - 1 });
        log.push(`${CLUBS[st.club]!.name}${(st.power * 100).toFixed(0)}→${r.surface}${r.end === 'rest' ? '' : '!' + r.end}`);
        if (r.end === 'cup') break;
        if (r.end === 'rest') pos = { x: r.pos.x, z: r.pos.z };
        else {
          n++;
          if (r.end === 'water') pos = dropPoint(T, pos, r);
        }
        wind = nextWind(wind, seed + n);
      }
      totals[k]! += n;
      row.push(`${n}(${scoreName(n, h.par)})`);
      if (rounds <= 3 || only) console.log('   ', h.no, name, k, `風${wind.speed}`, log.join(' '));
    }
    console.log(`${name} ${h.no} ${h.name} par${h.par}: ${row.join(' ')}  ${(performance.now() - t0).toFixed(0)}ms`);
  }
  console.log(`${name} 合計: ${totals.join(', ')} (par 36)\n`);
}
