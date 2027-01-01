import { makeRng } from '../core/math';

// 音の素材づくり。すべて計算で波形を作る（録音や既製の音源は使わない）

export const SR = 32000;
export type Wave = Float32Array;
const TAU = Math.PI * 2;

export const wave = (sec: number): Wave => new Float32Array(Math.max(1, Math.round(sec * SR)));
export const hz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

/** 2次のフィルター。kind: 低域だけ・高域だけ・その付近だけを通す */
export class Filter {
  private a1 = 0;
  private a2 = 0;
  private b0 = 1;
  private b1 = 0;
  private b2 = 0;
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;
  constructor(
    private readonly kind: 'lp' | 'hp' | 'bp',
    f: number,
    private readonly q = 0.707,
  ) {
    this.set(f);
  }
  set(f: number): void {
    const w = (TAU * Math.min(f, SR * 0.47)) / SR;
    const c = Math.cos(w);
    const al = Math.sin(w) / (2 * this.q);
    const a0 = 1 + al;
    if (this.kind === 'bp') {
      this.b0 = al / a0;
      this.b1 = 0;
      this.b2 = -al / a0;
    } else {
      const k = this.kind === 'lp' ? 1 - c : 1 + c;
      this.b0 = k / 2 / a0;
      this.b1 = (this.kind === 'lp' ? k : -k) / a0;
      this.b2 = k / 2 / a0;
    }
    this.a1 = (-2 * c) / a0;
    this.a2 = (1 - al) / a0;
  }
  run(x: number): number {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

/** f(t, i) を足しこむ。at 秒の位置から */
export function put(out: Wave, at: number, sec: number, f: (t: number, i: number) => number): Wave {
  const s = Math.round(at * SR);
  const n = Math.min(out.length - s, Math.round(sec * SR));
  for (let i = Math.max(0, -s); i < n; i++) out[s + i]! += f(i / SR, i);
  return out;
}
export const mixIn = (out: Wave, at: number, w: Wave, gain = 1): Wave => put(out, at, w.length / SR, (_t, i) => w[i]! * gain);

/** 立ち上がりと減り方 */
export const hump = (t: number, attack: number, decay: number): number => (t < attack ? t / attack : Math.exp(-(t - attack) / decay));

/** 最大値をそろえ、はしのプツッという音をなくす */
export function finish(out: Wave, peak: number, fade = 0.008): Wave {
  let m = 0;
  for (const v of out) m = Math.max(m, Math.abs(v));
  const k = m > 0 ? peak / m : 0;
  const f = Math.min(out.length, Math.round(fade * SR));
  for (let i = 0; i < out.length; i++) out[i]! *= k * Math.min(1, (out.length - i) / f);
  return out;
}

/** とちゅうで切れても、プツッと鳴らないように */
const tail = (t: number, sec: number): number => Math.min(1, (sec - t) / 0.02);

/** 高さが f0 から f1 へなめらかに変わるサイン波 */
export function glide(out: Wave, at: number, sec: number, f0: number, f1: number, gain: (t: number) => number, curve = 1): Wave {
  let ph = 0;
  return put(out, at, sec, (t) => {
    const u = curve === 1 ? t / sec : (t / sec) ** curve;
    ph += (f0 + (f1 - f0) * u) / SR;
    return look(SINE, ph) * gain(t) * tail(t, sec);
  });
}

/** フィルターを通した雑音 */
export function hiss(out: Wave, at: number, sec: number, kind: 'lp' | 'hp' | 'bp', f: number | ((t: number) => number), q: number, gain: (t: number) => number, seed = 1): Wave {
  const rng = makeRng(seed);
  const flt = new Filter(kind, typeof f === 'number' ? f : f(0), q);
  return put(out, at, sec, (t, i) => {
    if (typeof f !== 'number' && (i & 31) === 0) flt.set(f(t));
    return flt.run(rng() * 2 - 1) * gain(t) * Math.min(1, (sec - t) / 0.008);
  });
}

/** 倍音を重ねた、たたく楽器。[倍率, 強さ, 減る速さ]。ふりこの式で、三角関数を使わずに減っていく波を作る */
export function strike(out: Wave, at: number, f: number, partials: readonly (readonly [number, number, number])[], gain: number): Wave {
  const s = Math.round(at * SR);
  const ramp = Math.round(0.0012 * SR);
  for (const [r, g, d] of partials) {
    if (f * r > SR * 0.45) continue;
    const w = (TAU * f * r) / SR;
    const k = Math.exp(-1 / (d * SR));
    const a = 2 * Math.cos(w) * k;
    const b = k * k;
    let y1 = 0;
    let y2 = -Math.sin(w) / k;
    const n = Math.min(out.length - s, Math.round(d * 7 * SR));
    for (let i = 0; i < n; i++) {
      out[s + i]! += y1 * g * gain * (i < ramp ? i / ramp : 1);
      const y = a * y1 - b * y2;
      y2 = y1;
      y1 = y;
    }
  }
  return out;
}

/** 1周期ぶんの波形の表。[倍音, 強さ, ずれ] */
const SIZE = 2048;
function cycle(h: readonly (readonly [number, number, number?])[]): Float32Array {
  const t = new Float32Array(SIZE + 1);
  for (let i = 0; i <= SIZE; i++) for (const [n, g, p = 0] of h) t[i]! += Math.sin((TAU * n * i) / SIZE + p) * g;
  return t;
}
const look = (t: Float32Array, ph: number): number => {
  const x = (ph - Math.floor(ph)) * SIZE;
  const i = x | 0;
  return t[i]! + (t[i + 1]! - t[i]!) * (x - i);
};
const WHISTLE = cycle([[1, 1], [2, 0.06], [3, 0.02]]);
const REED = cycle([[1, 1], [2, 0.1], [3, 0.34, 0.3], [5, 0.16], [7, 0.05]]);
const PAD = cycle([[1, 1], [2, 0.14], [3, 0.1]]);
const SINE = cycle([[1, 1]]);

// ---------------------------------------------------------------- 楽器

export type Voice = 'uke' | 'bass' | 'marimba' | 'glock' | 'toy' | 'box' | 'whistle' | 'reed' | 'pad';

/** はじいた弦（カープラス・ストロング法） */
function string(f: number, sec: number, bright: number, life: number, seed: number): Wave {
  const out = wave(sec);
  const rng = makeRng(seed);
  const len = SR / f - 0.5;
  const n = Math.floor(len);
  const frac = len - n;
  const line = new Float32Array(n + 2);
  const soft = new Filter('lp', 900 + bright * 5200, 0.6);
  for (let i = 0; i < n + 2; i++) line[i] = soft.run(rng() * 2 - 1);
  // はじく位置を弦のはしから 1/5 あたりにして、やわらかい音にする
  const pick = Math.max(1, Math.round(n * 0.2));
  const src = line.slice();
  for (let i = 0; i < n + 2; i++) line[i] = src[i]! - src[(i + n + 2 - pick) % (n + 2)]! * 0.9;
  const loss = Math.exp(-1 / (f * life));
  let p = 0;
  let prev = 0;
  const size = n + 2;
  for (let i = 0; i < out.length; i++) {
    const a = line[p]!;
    const b = line[(p + 1) % size]!;
    const v = a + (b - a) * (1 - frac);
    const y = (v * 0.5 + prev * 0.5) * loss;
    prev = v;
    out[i] = v;
    line[p] = y;
    p = (p + 1) % size;
  }
  return out;
}

const memo = new Map<string, Wave>();
/** 同じ音は使いまわす */
export function note(voice: Voice, midi: number, sec: number): Wave {
  const key = `${voice}${midi}:${voice === 'whistle' || voice === 'reed' || voice === 'pad' || voice === 'bass' ? sec : ''}`;
  let w = memo.get(key);
  if (!w) memo.set(key, (w = make(voice, midi, sec)));
  return w;
}
export const forget = (): void => memo.clear();

function make(voice: Voice, midi: number, sec: number): Wave {
  const f = hz(midi);
  switch (voice) {
    case 'uke': {
      const w = string(f, 1.25, 0.62, 0.42, midi * 7 + 1);
      // 胴の鳴り
      const body = new Filter('bp', 420, 1.4);
      const hp = new Filter('hp', 150, 0.7);
      for (let i = 0; i < w.length; i++) w[i] = hp.run(w[i]! + body.run(w[i]!) * 1.1);
      return finish(w, 0.5, 0.15);
    }
    case 'bass': {
      const w = wave(Math.min(1.1, sec + 0.25));
      strike(w, 0, f, [[1, 1, 0.42], [2, 0.42, 0.22], [3, 0.16, 0.12], [4, 0.06, 0.06]], 1);
      hiss(w, 0, 0.02, 'lp', 700, 0.7, (t) => 0.5 * Math.exp(-t / 0.006), midi);
      const end = w.length / SR;
      for (let i = 0; i < w.length; i++) w[i]! *= Math.min(1, Math.max(0, (end - i / SR) / 0.12));
      return finish(w, 0.6, 0.05);
    }
    case 'marimba': {
      const w = wave(0.9);
      strike(w, 0, f, [[1, 1, 0.2], [3.93, 0.26, 0.05], [9.6, 0.07, 0.014]], 1);
      hiss(w, 0, 0.012, 'bp', 1500, 1, (t) => 0.25 * Math.exp(-t / 0.003), midi);
      return finish(w, 0.5, 0.1);
    }
    case 'glock': {
      const w = wave(1.6);
      strike(w, 0, f, [[1, 1, 0.5], [2.76, 0.28, 0.18], [5.4, 0.12, 0.07], [8.93, 0.05, 0.03]], 1);
      return finish(w, 0.4, 0.3);
    }
    case 'toy': {
      const w = wave(0.9);
      strike(w, 0, f, [[1, 0.9, 0.24], [2.01, 0.5, 0.15], [3.02, 0.16, 0.1], [4.17, 0.2, 0.07], [6.3, 0.1, 0.03]], 1);
      hiss(w, 0, 0.01, 'bp', 2600, 1, (t) => 0.3 * Math.exp(-t / 0.002), midi);
      return finish(w, 0.42, 0.12);
    }
    case 'box': {
      const w = wave(2.1);
      strike(w, 0, f, [[1, 1, 0.62], [2.0, 0.16, 0.4], [3.01, 0.2, 0.22], [5.9, 0.08, 0.06]], 1);
      hiss(w, 0, 0.006, 'hp', 4000, 0.7, (t) => 0.12 * Math.exp(-t / 0.0016), midi);
      return finish(w, 0.4, 0.4);
    }
    case 'whistle': {
      const w = wave(sec + 0.1);
      let ph = 0;
      const rng = makeRng(midi * 31);
      const air = new Filter('bp', f * 1.01, 6);
      put(w, 0, sec + 0.1, (t) => {
        const vib = look(SINE, 5.4 * t) * 0.0065 * Math.min(1, Math.max(0, (t - 0.16) / 0.25));
        const scoop = t < 0.2 ? -0.022 * Math.exp(-t / 0.028) : 0;
        ph += (f * (1 + vib + scoop)) / SR;
        const e = Math.min(1, t / 0.035) * Math.min(1, Math.max(0, (sec + 0.1 - t) / 0.09)) * (0.86 + 0.14 * Math.exp(-t / 0.3));
        return (look(WHISTLE, ph) + air.run(rng() * 2 - 1) * 0.5) * e;
      });
      return finish(w, 0.34, 0.02);
    }
    case 'reed': {
      const w = wave(sec + 0.12);
      let ph = 0;
      const lp = new Filter('lp', Math.min(3400, f * 5), 0.6);
      put(w, 0, sec + 0.12, (t) => {
        const vib = look(SINE, 4.9 * t) * 0.004 * Math.min(1, Math.max(0, (t - 0.2) / 0.3));
        ph += (f * (1 + vib)) / SR;
        const e = Math.min(1, t / 0.045) * Math.min(1, Math.max(0, (sec + 0.12 - t) / 0.11)) * (0.84 + 0.16 * Math.exp(-t / 0.25));
        return lp.run(look(REED, ph)) * e;
      });
      return finish(w, 0.34, 0.02);
    }
    case 'pad': {
      const w = wave(sec + 0.5);
      let a = 0;
      let b = 0;
      put(w, 0, sec + 0.5, (t) => {
        a += (f * 1.0017) / SR;
        b += (f * 0.9981) / SR;
        const e = Math.min(1, t / 0.35) * Math.min(1, Math.max(0, (sec + 0.5 - t) / 0.5));
        return (look(PAD, a) + look(PAD, b)) * e;
      });
      return finish(w, 0.2, 0.02);
    }
  }
}

export type Drum = 'kick' | 'shaker' | 'clap' | 'snap' | 'block' | 'brush';

export function drum(kind: Drum): Wave {
  switch (kind) {
    case 'kick': {
      const w = wave(0.3);
      glide(w, 0, 0.3, 125, 46, (t) => hump(t, 0.003, 0.075), 0.35);
      hiss(w, 0, 0.02, 'lp', 900, 0.7, (t) => 0.3 * Math.exp(-t / 0.005), 3);
      return finish(w, 0.55);
    }
    case 'shaker': {
      const w = wave(0.09);
      hiss(w, 0, 0.09, 'hp', 5200, 0.8, (t) => hump(t, 0.012, 0.017), 4);
      return finish(w, 0.16);
    }
    case 'brush': {
      const w = wave(0.22);
      hiss(w, 0, 0.22, 'bp', 3200, 0.7, (t) => hump(t, 0.02, 0.05), 6);
      return finish(w, 0.17);
    }
    case 'clap': {
      const w = wave(0.22);
      for (const [d, g] of [[0, 0.7], [0.011, 0.6], [0.023, 1]] as const) hiss(w, d, 0.16, 'bp', 1350, 1.1, (t) => g * Math.exp(-t / (g === 1 ? 0.035 : 0.005)), 7 + d * 1000);
      return finish(w, 0.34);
    }
    case 'snap': {
      const w = wave(0.14);
      hiss(w, 0, 0.14, 'bp', 2300, 3, (t) => Math.exp(-t / 0.014), 12);
      strike(w, 0, 1900, [[1, 0.4, 0.012]], 1);
      return finish(w, 0.3);
    }
    case 'block': {
      const w = wave(0.16);
      strike(w, 0, 820, [[1, 1, 0.024], [2.7, 0.35, 0.01]], 1);
      return finish(w, 0.3);
    }
  }
}
