import { clamp, makeRng, smoothstep } from '../core/math';
import { Filter, SR, drum, finish, glide, hiss, hump, mixIn, note, put, strike, wave, type Wave } from './dsp';

// 効果音。ぬいぐるみの世界なので、木・布・おもちゃの音でまとめる

export type Sfx =
  | 'tap' | 'no' | 'club' | 'start' | 'set' | 'swing' | 'wood' | 'iron' | 'wedge' | 'putt' | 'duff' | 'perfect'
  | 'snort' | 'whine' | 'bark' | 'bounce' | 'pof' | 'sand' | 'splash' | 'leaf' | 'trunk' | 'pole' | 'lip' | 'cup' | 'step'
  | 'cheer' | 'aww' | 'gift' | 'eagle' | 'birdie' | 'par' | 'bogey' | 'bad' | 'win';

const TAU = Math.PI * 2;

/** 声の通り道（口や鼻の形）で色をつけた、ざらっとした声 */
function voice(sec: number, pitch: (t: number) => number, formants: readonly (readonly [number, number, number])[], rough: number, air: number, env: (t: number) => number, seed: number): Wave {
  const w = wave(sec);
  const rng = makeRng(seed);
  const fl = formants.map(([f, q]) => new Filter('bp', f, q));
  const fa = formants.map(([f, q]) => new Filter('bp', f * 1.05, q * 0.7));
  let ph = 0;
  let wob = 0;
  return put(w, 0, sec, (t) => {
    wob += (rng() - 0.5) * 0.4;
    wob *= 0.97;
    ph += pitch(t) * (1 + wob * rough * 0.12);
    const p = (ph / SR) % 1;
    // 声帯のふるえ: とがった山と、ゆるい谷
    const pulse = p < 0.34 ? Math.sin((p / 0.34) * Math.PI) ** 2 : -0.22;
    const n = rng() * 2 - 1;
    let v = 0;
    for (let i = 0; i < fl.length; i++) v += (fl[i]!.run(pulse) + fa[i]!.run(n) * air) * formants[i]![2];
    return v * env(t) * Math.min(1, (sec - t) / 0.03);
  });
}

type Inst = 'glock' | 'uke' | 'marimba' | 'whistle' | 'bass' | 'toy';
/** [いつ, 高さ, 楽器, 強さ, 長さ] */
type Hit = readonly [at: number, m: number, v: Inst, g?: number, d?: number];
interface Phrase {
  hits: readonly Hit[];
  sec: number;
  peak: number;
  fade: number;
  claps?: readonly number[];
}

const fanfare = (up: number): Phrase => {
  const t = 0.135;
  const mel = [67, 72, 76, 79, 76, 79, 84, 84, 83, 84, 88, 91];
  return {
    hits: [
      ...mel.map((m, i): Hit => [i * t, m + 12 + up, 'glock', 0.8]),
      ...mel.map((m, i): Hit => [i * t, m + up, 'toy', 0.7]),
      ...[0, 4, 8].map((k, i): Hit => [k * t, [48, 53, 55][i]! + up, 'bass', 1, 0.4]),
      [12 * t, 48 + up, 'bass', 1.2, 0.8],
      ...[60, 64, 67, 72, 76, 79, 84].map((m, i): Hit => [12 * t + i * 0.016, m + up, 'uke', 0.9]),
      ...[96, 100, 103].map((m, i): Hit => [12 * t + i * 0.05, m + up - 12, 'glock', 0.9]),
      [12 * t, 84 + up, 'whistle', 0.9, 0.9],
    ],
    sec: 3.2,
    peak: 0.62,
    fade: 0.5,
    claps: [0, 0.27, 0.405, 0.54].map((v) => 12 * t + v),
  };
};

/** 楽器で鳴らす短い曲。音をひとつずつ先に作れるように、一覧で持つ */
const PHRASES: Partial<Record<Sfx, Phrase>> = {
  gift: { hits: [[0, 77, 'glock'], [0.07, 81, 'glock'], [0.14, 84, 'glock'], [0.21, 89, 'glock', 1.1], [0.21, 65, 'uke', 0.8], [0.225, 69, 'uke', 0.8], [0.24, 72, 'uke', 0.8]], sec: 1.6, peak: 0.46, fade: 0.4 },
  par: { hits: [[0, 72, 'uke', 0.9], [0.015, 76, 'uke', 0.9], [0.03, 79, 'uke', 0.9], [0, 84, 'glock', 0.8], [0.16, 88, 'glock', 0.8], [0.32, 91, 'glock', 1], [0.32, 48, 'bass', 1, 0.4]], sec: 1.7, peak: 0.5, fade: 0.4 },
  birdie: {
    hits: [
      [0, 79, 'glock'], [0.13, 84, 'glock'], [0.26, 88, 'glock'], [0.39, 91, 'glock'], [0.58, 88, 'glock', 0.8], [0.71, 96, 'glock', 1.1],
      [0, 48, 'bass', 1, 0.3], [0.39, 55, 'bass', 1, 0.2], [0.71, 48, 'bass', 1.1, 0.5],
      [0.39, 67, 'uke', 0.7], [0.4, 72, 'uke', 0.7], [0.41, 76, 'uke', 0.7], [0.71, 67, 'uke', 0.9], [0.722, 72, 'uke', 0.9], [0.734, 76, 'uke', 0.9], [0.746, 79, 'uke', 0.9],
    ],
    sec: 2.3, peak: 0.55, fade: 0.5,
  },
  eagle: fanfare(0),
  win: fanfare(5),
  bogey: { hits: [[0, 76, 'marimba'], [0.2, 74, 'marimba'], [0.4, 71, 'marimba'], [0.6, 72, 'marimba', 1.1], [0.6, 48, 'bass', 0.8, 0.4], [0.6, 64, 'uke', 0.7], [0.615, 67, 'uke', 0.7]], sec: 1.6, peak: 0.46, fade: 0.3 },
  bad: { hits: [[0, 67, 'marimba'], [0.24, 66, 'marimba'], [0.48, 65, 'marimba'], [0.72, 64, 'marimba', 1.1], [0.72, 40, 'bass', 1, 0.6]], sec: 1.7, peak: 0.46, fade: 0.3 },
};

/** この効果音に使う楽器の音（先にひとつずつ作っておくため） */
export const notesOf = (name: Sfx): (() => unknown)[] => (PHRASES[name]?.hits ?? []).map(([, m, v, , d = 0.3]) => () => note(v, m, d));

/** ひよこの鳴き声 */
function chirp(w: Wave, at: number, up: number, g: number, rng: () => number): void {
  const f = 2300 + rng() * 1300;
  glide(w, at, 0.075, f, f * (1 + up), (t) => g * Math.sin((Math.PI * t) / 0.075) ** 1.4);
  if (rng() < 0.7) glide(w, at + 0.1, 0.06, f * 1.12, f * (1.12 + up * 0.6), (t) => g * 0.8 * Math.sin((Math.PI * t) / 0.06) ** 1.4);
}

export function sfx(name: Sfx): Wave {
  const p = PHRASES[name];
  if (p) {
    const w = wave(p.sec);
    for (const [at, m, v, g = 1, d = 0.3] of p.hits) mixIn(w, at, note(v, m, d), g);
    for (const t of p.claps ?? []) mixIn(w, t, drum('clap'), 1.1);
    return finish(w, p.peak, p.fade);
  }
  switch (name) {
    case 'tap': {
      const w = wave(0.1);
      glide(w, 0, 0.1, 640, 330, (t) => hump(t, 0.003, 0.022));
      hiss(w, 0, 0.03, 'lp', 1400, 0.7, (t) => 0.3 * Math.exp(-t / 0.006), 1);
      return finish(w, 0.32);
    }
    case 'no': {
      const w = wave(0.26);
      for (const d of [0, 0.11]) glide(w, d, 0.12, 210, 165, (t) => hump(t, 0.005, 0.035));
      return finish(w, 0.36);
    }
    case 'club': {
      const w = wave(0.14);
      strike(w, 0, 1020, [[1, 1, 0.02], [2.6, 0.3, 0.008]], 1);
      strike(w, 0.045, 1360, [[1, 0.6, 0.016], [2.6, 0.2, 0.006]], 1);
      return finish(w, 0.27);
    }
    case 'start': {
      const w = wave(0.2);
      glide(w, 0, 0.16, 480, 900, (t) => hump(t, 0.006, 0.045));
      strike(w, 0.02, 1318, [[1, 0.35, 0.05]], 1);
      return finish(w, 0.27);
    }
    case 'set': {
      const w = wave(0.3);
      mixIn(w, 0, drum('block'), 1);
      strike(w, 0.006, 1976, [[1, 0.35, 0.09], [2.76, 0.08, 0.03]], 1);
      return finish(w, 0.34);
    }
    case 'swing': {
      const w = wave(0.34);
      hiss(w, 0, 0.34, 'bp', (t) => 380 + 1500 * smoothstep(0, 0.2, t) - 900 * smoothstep(0.2, 0.34, t), 1.3, (t) => smoothstep(0, 0.17, t) * smoothstep(0.34, 0.2, t), 5);
      return finish(w, 0.25);
    }
    case 'wood': {
      // 木のヘッドで、フェルトの球を「カポーン」
      const w = wave(0.55);
      strike(w, 0, 1120, [[1, 0.75, 0.03], [1.71, 0.4, 0.018], [3.1, 0.2, 0.008]], 1);
      glide(w, 0, 0.2, 250, 92, (t) => 1.25 * hump(t, 0.002, 0.05), 0.5);
      glide(w, 0.012, 0.42, 420, 940, (t) => 0.3 * hump(t, 0.02, 0.1), 0.6);
      hiss(w, 0, 0.05, 'hp', 2400, 0.7, (t) => 0.7 * Math.exp(-t / 0.005), 8);
      return finish(w, 0.85);
    }
    case 'iron': {
      const w = wave(0.4);
      strike(w, 0, 1680, [[1, 0.6, 0.026], [2.32, 0.34, 0.016], [3.9, 0.16, 0.01]], 1);
      glide(w, 0, 0.14, 270, 120, (t) => hump(t, 0.002, 0.034), 0.5);
      hiss(w, 0.002, 0.12, 'bp', 3300, 0.8, (t) => 0.9 * Math.exp(-t / 0.018), 9);
      return finish(w, 0.74);
    }
    case 'wedge': {
      const w = wave(0.36);
      strike(w, 0, 1380, [[1, 0.45, 0.02], [2.4, 0.2, 0.012]], 1);
      glide(w, 0, 0.13, 220, 110, (t) => 0.9 * hump(t, 0.002, 0.03), 0.5);
      hiss(w, 0.002, 0.2, 'bp', 2300, 0.7, (t) => 0.9 * hump(t, 0.006, 0.034), 10);
      return finish(w, 0.62);
    }
    case 'putt': {
      const w = wave(0.3);
      strike(w, 0, 740, [[1, 1, 0.034], [2.02, 0.45, 0.02], [3.9, 0.18, 0.008]], 1);
      hiss(w, 0, 0.02, 'lp', 1800, 0.7, (t) => 0.4 * Math.exp(-t / 0.004), 11);
      return finish(w, 0.56);
    }
    case 'duff': {
      const w = wave(0.55);
      hiss(w, 0, 0.3, 'lp', 520, 0.9, (t) => 2.4 * hump(t, 0.004, 0.06), 13);
      glide(w, 0.05, 0.42, 330, 120, (t) => 0.4 * hump(t, 0.02, 0.14));
      return finish(w, 0.6);
    }
    case 'perfect': {
      const w = wave(1.3);
      [84, 88, 91, 96].forEach((m, i) => mixIn(w, i * 0.045, note('glock', m, 0.4), 1 - i * 0.1));
      hiss(w, 0, 0.5, 'hp', 7000, 0.7, (t) => 0.16 * hump(t, 0.05, 0.12), 14);
      return finish(w, 0.42, 0.3);
    }
    case 'snort': {
      // 「ブ」で鼻をならして、「ヒッ」で息を吸う
      const w = wave(0.42);
      mixIn(w, 0, voice(0.15, (t) => 96 + 50 * smoothstep(0, 0.13, t), [[330, 3, 1], [820, 4, 0.7], [2100, 5, 0.25]], 1, 0.5, (t) => hump(t, 0.014, 0.07) * (0.62 + 0.38 * Math.sin(TAU * 38 * t)), 21), 1);
      mixIn(w, 0.125, voice(0.25, (t) => 210 + 190 * smoothstep(0, 0.1, t) - 60 * smoothstep(0.1, 0.24, t), [[520, 4, 0.55], [1900, 6, 1], [3100, 6, 0.6]], 0.6, 0.9, (t) => hump(t, 0.018, 0.065), 22), 1.5);
      return finish(w, 0.6, 0.03);
    }
    case 'bark': {
      const w = wave(0.3);
      mixIn(w, 0, voice(0.24, (t) => 330 * Math.exp(-t * 2.4) + 40 * smoothstep(0, 0.03, t), [[560, 3, 1], [1250, 4, 0.8], [2600, 5, 0.25]], 0.5, 0.35, (t) => hump(t, 0.01, 0.055), 23), 1);
      return finish(w, 0.55, 0.03);
    }
    case 'whine': {
      // 「クゥ〜ン」
      const w = wave(1.0);
      let ph = 0;
      put(w, 0, 0.95, (t) => {
        const f = 640 + 420 * smoothstep(0, 0.28, t) - 470 * smoothstep(0.3, 0.92, t) + 16 * Math.sin(TAU * 6.5 * t) * smoothstep(0.2, 0.5, t);
        ph += (TAU * f) / SR;
        return (Math.sin(ph) + 0.25 * Math.sin(2 * ph) + 0.1 * Math.sin(3 * ph)) * smoothstep(0, 0.09, t) * smoothstep(0.95, 0.5, t);
      });
      hiss(w, 0, 0.9, 'bp', 1900, 2, (t) => 0.1 * smoothstep(0, 0.1, t) * smoothstep(0.9, 0.4, t), 24);
      return finish(w, 0.36, 0.05);
    }
    case 'bounce': {
      // 布の上にぽとん
      const w = wave(0.22);
      glide(w, 0, 0.16, 190, 88, (t) => hump(t, 0.003, 0.03), 0.6);
      hiss(w, 0, 0.14, 'lp', 1100, 0.7, (t) => 0.9 * hump(t, 0.003, 0.018), 25);
      return finish(w, 0.55);
    }
    case 'pof': {
      // 深い草にぼふっ
      const w = wave(0.3);
      hiss(w, 0, 0.3, 'bp', 620, 0.6, (t) => hump(t, 0.008, 0.05), 26);
      hiss(w, 0.01, 0.2, 'hp', 3000, 0.7, (t) => 0.3 * hump(t, 0.02, 0.035), 27);
      return finish(w, 0.45);
    }
    case 'sand': {
      const w = wave(0.42);
      const rng = makeRng(28);
      hiss(w, 0, 0.4, 'bp', 3600, 0.6, (t) => hump(t, 0.008, 0.07) * (0.55 + 0.45 * rng()), 28);
      hiss(w, 0, 0.16, 'lp', 480, 0.7, (t) => 1.3 * hump(t, 0.004, 0.035), 29);
      return finish(w, 0.5);
    }
    case 'splash': {
      const w = wave(1.3);
      glide(w, 0, 0.16, 260, 110, (t) => 0.8 * hump(t, 0.003, 0.045));
      hiss(w, 0.01, 1.0, 'bp', (t) => 2600 - 1700 * smoothstep(0, 0.6, t), 0.7, (t) => 1.5 * hump(t, 0.03, 0.19), 30);
      const rng = makeRng(31);
      for (let i = 0; i < 9; i++) {
        const f = 380 + rng() * 620;
        glide(w, 0.16 + rng() * 0.75, 0.07, f, f * 1.9, (t) => 0.4 * Math.sin((Math.PI * t) / 0.07));
      }
      return finish(w, 0.6, 0.1);
    }
    case 'leaf': {
      const w = wave(0.5);
      const rng = makeRng(32);
      for (let i = 0; i < 13; i++) hiss(w, rng() * 0.32, 0.09, 'bp', 3000 + rng() * 3000, 1, (t) => (0.4 + rng() * 0.02) * hump(t, 0.008, 0.018), 40 + i);
      return finish(w, 0.42);
    }
    case 'trunk': {
      const w = wave(0.3);
      strike(w, 0, 430, [[1, 1, 0.045], [2.71, 0.5, 0.02], [5.2, 0.2, 0.008]], 1);
      return finish(w, 0.7);
    }
    case 'pole': {
      const w = wave(1.1);
      strike(w, 0, 1290, [[1, 0.8, 0.3], [1.62, 0.5, 0.2], [2.74, 0.45, 0.13], [4.3, 0.25, 0.06]], 1);
      hiss(w, 0, 0.02, 'hp', 3000, 0.7, (t) => 0.7 * Math.exp(-t / 0.003), 33);
      return finish(w, 0.55, 0.2);
    }
    case 'lip': {
      const w = wave(0.5);
      strike(w, 0, 560, [[1, 1, 0.03], [2.6, 0.3, 0.012]], 1);
      glide(w, 0.08, 0.36, 620, 380, (t) => 0.35 * Math.sin((Math.PI * t) / 0.36));
      return finish(w, 0.42);
    }
    case 'cup': {
      // コトン、コロコロ
      const w = wave(0.95);
      [[0, 590, 1], [0.1, 520, 0.62], [0.18, 560, 0.42], [0.245, 500, 0.3], [0.3, 530, 0.2]].forEach(([d, f, g]) => strike(w, d!, f!, [[1, 1, 0.045], [2.8, 0.4, 0.018], [5.1, 0.16, 0.007]], g!));
      mixIn(w, 0.3, note('glock', 91, 0.4), 0.5);
      return finish(w, 0.72, 0.2);
    }
    case 'step': {
      const w = wave(0.09);
      hiss(w, 0, 0.09, 'lp', 620, 0.8, (t) => hump(t, 0.004, 0.014), 34);
      return finish(w, 0.3);
    }
    case 'cheer': {
      const w = wave(2.1);
      const rng = makeRng(35);
      for (let i = 0; i < 30; i++) chirp(w, rng() ** 1.3 * 1.75, 0.22 + rng() * 0.3, 0.3 + rng() * 0.5, rng);
      // 小さな羽の拍手
      for (let i = 0; i < 70; i++) {
        const at = rng() * 1.9;
        hiss(w, at, 0.03, 'bp', 1100 + rng() * 900, 1.2, (t) => 1.1 * smoothstep(2.0, 1.1, at) * Math.exp(-t / 0.006), 60 + i);
      }
      return finish(w, 0.36, 0.4);
    }
    case 'aww': {
      const w = wave(0.9);
      const rng = makeRng(36);
      for (let i = 0; i < 6; i++) {
        const f = 1500 + rng() * 800;
        glide(w, rng() * 0.16, 0.6, f, f * 0.66, (t) => 0.3 * smoothstep(0, 0.07, t) * smoothstep(0.6, 0.2, t));
      }
      return finish(w, 0.22, 0.1);
    }
    default:
      throw new Error(`音がない: ${name}`);
  }
}

/** 面ごとの、弾む音 */
export const bounceOf = (surface: string): Sfx => (surface === 'rough' || surface === 'deep' ? 'pof' : surface === 'bunker' ? 'sand' : 'bounce');
export const level = (v: number): number => clamp(v, 0, 1) ** 1.6;
