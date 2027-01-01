import { makeRng } from '../core/math';
import type { Drum, Voice } from './dsp';

// 曲の楽譜。すべてこのゲームのために書いた曲

export type Tune = 'title' | 'morning' | 'noon' | 'evening' | 'night' | 'result';
export type Nature = 'bird' | 'crow' | 'cricket';

export interface Ev {
  /** ループの頭からの秒数 */
  t: number;
  voice: Voice | Drum;
  /** 音の高さ。打楽器は 0 */
  m: number;
  d: number;
  g: number;
  pan: number;
}

interface Line {
  voice: Voice;
  gain: number;
  pan: number;
  /** 何オクターブずらすか */
  oct?: number;
  /** この番号の小節だけ鳴らす（楽節ごと、0 から） */
  parts?: readonly number[];
}

export interface Score {
  bpm: number;
  /** 1小節の拍の数。1拍は8分音符2つ */
  beats: 3 | 4;
  /** 裏拍のおくれ。0.5 でまっすぐ、0.66 で3連符 */
  swing: number;
  /** 楽節。コードは小節ごとに | で区切る */
  parts: readonly { chords: string; melody: string }[];
  /** 演奏する順 */
  form: readonly number[];
  lead: readonly Line[];
  /** ウクレレの弾き方。D 下へ、U 上へ、1〜4 弦をはじく、. 休み。8分音符ごと */
  uke?: { pat: string; gain: number };
  box?: { pat: string; gain: number };
  bass: { pat: string; gain: number };
  pad?: number;
  drums: Partial<Record<Drum, string>>;
  nature?: Nature;
}

const NAMES: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const KINDS: Record<string, readonly number[]> = {
  '': [0, 4, 7],
  m: [0, 3, 7],
  '6': [0, 4, 7, 9],
  m6: [0, 3, 7, 9],
  '7': [0, 4, 7, 10],
  m7: [0, 3, 7, 10],
  M7: [0, 4, 7, 11],
  m7b5: [0, 3, 6, 10],
  dim: [0, 3, 6, 9],
};

const acc = (s: string): number => (s === '#' ? 1 : s === 'b' ? -1 : 0);

export function pitch(s: string): number {
  const m = /^([A-G])([#b]?)(\d)$/.exec(s);
  if (!m) throw new Error(`音の名前がへん: ${s}`);
  return NAMES[m[1]!]! + acc(m[2]!) + (Number(m[3]) + 1) * 12;
}

export interface Chord {
  root: number;
  tones: readonly number[];
}
export function chord(s: string): Chord {
  const m = /^([A-G])([#b]?)(.*)$/.exec(s);
  const k = m && KINDS[m[3]!];
  if (!m || !k) throw new Error(`コードの名前がへん: ${s}`);
  const root = (NAMES[m[1]!]! + acc(m[2]!) + 12) % 12;
  return { root, tones: k.map((v) => (root + v) % 12) };
}

/** 弦ごとに、開放弦よりうえで一番近いコードの音を選ぶ（＝本物の押さえ方になる） */
const STRINGS = [67, 60, 64, 69] as const;
export function fingering(c: Chord): number[] {
  const out = STRINGS.map((open) => {
    for (let k = 0; k < 12; k++) if (c.tones.includes((open + k) % 12)) return open + k;
    return open;
  });
  return out;
}

const bars = (s: string): string[] =>
  s
    .split('|')
    .map((b) => b.trim())
    .filter(Boolean);

export interface Note {
  at: number;
  m: number;
  len: number;
}
/** 旋律を読む。単位は8分音符。小節の長さが合わなければ知らせる */
export function readMelody(s: string, steps: number): Note[] {
  const out: Note[] = [];
  bars(s).forEach((b, i) => {
    let at = 0;
    for (const w of b.split(/\s+/)) {
      const [n, l] = w.split(':');
      const len = Number(l ?? 1);
      if (n !== '-') out.push({ at: i * steps + at, m: pitch(n!), len });
      at += len;
    }
    if (at !== steps) throw new Error(`${i + 1}小節目の長さが ${at}（${steps} のはず）: ${b}`);
  });
  return out;
}
/** コードを読む。1小節に2つまで */
export function readChords(s: string): Chord[][] {
  return bars(s).map((b) => b.split(/\s+/).map(chord));
}

export const SCORES: Record<Tune, Score> = {
  // ぬいパグのテーマ。口笛とウクレレの、おさんぽの曲
  title: {
    bpm: 112,
    beats: 4,
    swing: 0.62,
    form: [0, 1, 0, 2],
    parts: [
      {
        chords: 'F | Dm7 | Gm7 | C7 | F | Dm7 | Gm7 C7 | F',
        melody: `C5 F5 A5:2 G5 F5 A5:2 | D5 F5 A5:2 G5 F5 D5:2 | G5 A5 Bb5:2 A5 G5 F5:2 | E5:3 F5 G5:2 -:2 |
          C5 F5 A5:2 G5 F5 A5:2 | D5 F5 A5:2 C6:2 A5:2 | Bb5 A5 G5:2 E5 F5 G5:2 | F5:4 -:4`,
      },
      {
        chords: 'Bb | Bbm6 | F | D7 | Gm7 | C7 | F | C7',
        melody: `D6:3 C6 Bb5:2 D6:2 | Db6:3 C6 Bb5:2 Db6:2 | C6:3 A5 F5:2 A5:2 | F#5:2 A5:2 C6:4 |
          Bb5 A5 G5:2 D5:2 G5:2 | E5 F5 G5:2 Bb5:2 G5:2 | A5:2 C6:2 F6:2 -:2 | E5 G5 C6:2 -:4`,
      },
      {
        chords: 'Dm7 | G7 | Dm7 | G7 | Gm7 | Am7 | Bb | C7',
        melody: `-:2 D5 F5 A5:2 F5:2 | -:2 B4 D5 F5:2 D5:2 | -:2 D5 F5 A5 C6 A5:2 | B5:2 A5 G5 F5:2 D5:2 |
          Bb5:2 D6:2 Bb5 A5 G5:2 | C6:2 E6:2 C6 B5 A5:2 | D6:2 F6:2 D6 C6 Bb5:2 | C6:4 -:4`,
      },
    ],
    lead: [
      { voice: 'whistle', gain: 0.5, pan: 0, parts: [0, 1] },
      { voice: 'toy', gain: 0.42, pan: 0.12, parts: [2] },
      { voice: 'glock', gain: 0.13, pan: 0.3, oct: 1, parts: [1, 2] },
    ],
    uke: { pat: 'D.DU.UDU', gain: 0.3 },
    bass: { pat: 'R...5...', gain: 0.44 },
    drums: { shaker: 'xoXoxoXo', snap: '..X...X.', kick: 'X...x...' },
    nature: 'bird',
  },
  // 朝の3ホール。木琴とつま弾きで、ゆったり
  morning: {
    bpm: 100,
    beats: 4,
    swing: 0.54,
    form: [0, 1, 2, 1],
    parts: [
      {
        chords: 'G | Em7 | C | D | G | Em7 | Am7 D7 | G',
        melody: `B4:2 D5 E5 G5:2 E5 D5 | B4:2 D5 E5 D5:4 | C5:2 E5 G5 A5:2 G5 E5 | D5:2 E5 F#5 A5:4 |
          B5:2 A5 G5 E5:2 G5 A5 | G5:2 E5 D5 B4:4 | C5 D5 E5:2 F#5 E5 D5:2 | G5:4 -:4`,
      },
      {
        chords: 'C | D | Bm7 | Em7 | C | D | G | D7',
        melody: `E5:2 G5:2 C6:3 B5 | A5:2 F#5:2 D5:3 F#5 | F#5:2 A5:2 B5:3 A5 | G5:2 E5:2 B4:4 |
          E5 F#5 G5:2 A5:2 G5 E5 | F#5 G5 A5:2 D5:2 F#5 A5 | G5:3 B4 D5:2 G5:2 | A5:2 F#5 E5 D5:2 -:2`,
      },
      {
        chords: 'Em7 | Bm7 | C | G | Am7 | Bm7 | C | D7',
        melody: `-:2 E5 G5 B5:2 G5:2 | -:2 D5 F#5 A5:2 F#5:2 | -:2 C5 E5 G5:2 E5:2 | D5:2 B4:2 D5:4 |
          C5 E5 A5:2 G5 E5 C5:2 | D5 F#5 B5:2 A5 F#5 D5:2 | E5 G5 C6:2 B5 G5 E5:2 | D5:4 -:4`,
      },
    ],
    lead: [
      { voice: 'marimba', gain: 0.62, pan: 0.05 },
      { voice: 'glock', gain: 0.1, pan: -0.3, oct: 1, parts: [1] },
    ],
    uke: { pat: '2.341.34', gain: 0.34 },
    bass: { pat: 'R.....5.', gain: 0.4 },
    drums: { shaker: 'x.o.x.o.', block: '......o.' },
    nature: 'bird',
  },
  // 昼の3ホール。けんばんハーモニカと手びょうしで、はずむ
  noon: {
    bpm: 124,
    beats: 4,
    swing: 0.64,
    form: [0, 0, 1, 0],
    parts: [
      {
        chords: 'C | A7 | Dm7 | G7 | C | A7 | Dm7 G7 | C',
        melody: `C5 E5 G5 A5 G5:2 E5:2 | C#5 E5 G5 A5 G5:2 E5:2 | D5 F5 A5 B5 A5:2 F5:2 | G5 F5 D5 B4 D5:4 |
          C5 E5 G5 A5 G5:2 C6:2 | B5 A5 G5 E5 C#5:2 E5:2 | F5 A5 D6:2 B5 A5 G5:2 | C6:2 G5 E5 C5:2 -:2`,
      },
      {
        chords: 'F | F#dim | C | A7 | D7 | D7 | G7 | G7',
        melody: `A5:2 F5 A5 C6:2 A5:2 | A5:2 F#5 A5 C6:2 A5:2 | G5:2 E5 G5 C6:2 G5:2 | E5:2 C#5 E5 A5:4 |
          F#5 A5 D6:2 C6:2 A5:2 | F#5 A5 C6:2 A5:2 F#5:2 | G5 A5 B5:2 D6:2 B5:2 | G5:2 -:2 G5 G5 G5:2`,
      },
    ],
    lead: [
      { voice: 'reed', gain: 0.42, pan: 0 },
      { voice: 'marimba', gain: 0.2, pan: 0.28, parts: [0] },
    ],
    uke: { pat: '..D...DU', gain: 0.34 },
    bass: { pat: 'R...5...', gain: 0.46 },
    drums: { shaker: 'x.oxx.ox', clap: '..o...o.', kick: 'X...X...' },
    nature: 'bird',
  },
  // 夕方の3ホール。帰り道の曲
  evening: {
    bpm: 88,
    beats: 4,
    swing: 0.55,
    form: [0, 1],
    parts: [
      {
        chords: 'FM7 | Em7b5 A7 | Dm7 | Cm7 F7 | BbM7 | Am7 Dm7 | Gm7 | C7',
        melody: `A5:3 G5 F5:2 E5:2 | G5:2 F5 E5 C#5:2 E5:2 | F5:3 E5 D5:2 C5:2 | Eb5:2 D5 C5 A4:2 C5:2 |
          D5:3 F5 A5:2 G5:2 | G5:2 E5:2 F5:2 A5:2 | Bb5:3 A5 G5:2 D5:2 | E5:2 F5 G5 C5:4`,
      },
      {
        chords: 'BbM7 | Bbm6 | Am7 | D7 | Gm7 | C7 | F6 | C7',
        melody: `D6:3 C6 A5:2 F5:2 | Db6:3 C6 Bb5:2 F5:2 | C6:3 A5 G5:2 E5:2 | F#5:2 A5:2 C6:4 |
          Bb5:2 A5 G5 F5:2 D5:2 | E5:2 G5 Bb5 A5:2 G5:2 | F5:6 -:2 | -:2 C5 D5 E5:2 G5:2`,
      },
    ],
    lead: [
      { voice: 'reed', gain: 0.4, pan: 0 },
      { voice: 'glock', gain: 0.08, pan: 0.3, parts: [1] },
    ],
    uke: { pat: '2.3.4.1.', gain: 0.36 },
    bass: { pat: 'R...5.R.', gain: 0.38 },
    pad: 0.16,
    drums: { brush: '..x...x.', shaker: 'o.o.o.o.' },
    nature: 'crow',
  },
  // うら面。ふたを開けたオルゴール
  night: {
    bpm: 96,
    beats: 3,
    swing: 0.5,
    form: [0, 1, 2],
    parts: [
      {
        chords: 'Am | Em | F | C | Dm | Am | B7 | E7',
        melody: `E5:2 A5:2 C6:2 | B5:3 G5 E5:2 | A5:2 F5:2 C5:2 | G5:4 E5:2 | F5:2 A5:2 D6:2 | C6:3 B5 A5:2 | F#5:2 B5:2 A5:2 | G#5:4 -:2`,
      },
      {
        chords: 'Am | Em | F | C | Dm | E7 | Am | Am',
        melody: `E5:2 A5:2 C6:2 | B5:3 C6 D6:2 | C6:2 A5:2 F5:2 | G5:4 C5:2 | D5:2 F5:2 A5:2 | G#5:3 A5 B5:2 | A5:6 | E5:2 -:4`,
      },
      {
        chords: 'F | G | Em | Am | F | C | Dm | E7',
        melody: `A5:2 C6:2 F6:2 | E6:3 D6 B5:2 | D6:2 B5:2 G5:2 | C6:4 A5:2 | A5:2 C6:2 A5:2 | G5:2 E5:2 C5:2 | D5:2 F5:2 D5:2 | E5:2 G#5:2 B5:2`,
      },
    ],
    lead: [{ voice: 'box', gain: 0.5, pan: 0.05, oct: 0 }],
    box: { pat: '..3.4.', gain: 0.2 },
    bass: { pat: 'R.....', gain: 0.32 },
    pad: 0.2,
    drums: {},
    nature: 'cricket',
  },
  // 結果発表。おもちゃのピアノ
  result: {
    bpm: 120,
    beats: 4,
    swing: 0.6,
    form: [0, 1],
    parts: [
      {
        chords: 'C | G | Am | F | C | G | F G | C',
        melody: `E5 G5 C6:2 B5 C6 G5:2 | D5 G5 B5:2 A5 B5 G5:2 | C5 E5 A5:2 G5 A5 E5:2 | F5 A5 C6:2 A5:2 F5:2 |
          E5 G5 C6:2 D6 C6 G5:2 | B5 A5 G5:2 D5:2 G5:2 | A5 G5 F5:2 G5 A5 B5:2 | C6:4 -:4`,
      },
      {
        chords: 'F | C | Dm | G | Em7 | A7 | Dm7 | G7',
        melody: `A5:3 G5 F5:2 A5:2 | G5:3 F5 E5:2 G5:2 | F5:3 E5 D5:2 F5:2 | D5 E5 F5 G5 B5:4 |
          G5:3 A5 B5:2 D6:2 | C#6:3 B5 A5:2 G5:2 | F5 A5 D6:2 C6 A5 F5:2 | G5 A5 B5:2 D6:2 -:2`,
      },
    ],
    lead: [
      { voice: 'toy', gain: 0.5, pan: 0 },
      { voice: 'glock', gain: 0.12, pan: 0.3, oct: 1 },
    ],
    uke: { pat: 'D.DUD.DU', gain: 0.28 },
    bass: { pat: 'R...5...', gain: 0.44 },
    drums: { shaker: 'xoXoxoXo', clap: '..x...x.', kick: 'X...x.x.' },
  },
};

const HIT: Record<string, number> = { X: 1, x: 0.7, o: 0.42 };
const DRUM_GAIN: Record<Drum, number> = { kick: 0.42, shaker: 0.62, clap: 0.44, snap: 0.42, block: 0.24, brush: 0.6 };
const DRUM_PAN: Record<Drum, number> = { kick: 0, shaker: 0.38, clap: -0.14, snap: -0.2, block: -0.32, brush: 0.2 };

/** 楽譜を、鳴らす順の音のならびにする */
export function arrange(s: Score, seed = 1): { events: Ev[]; len: number } {
  const ev: Ev[] = [];
  const rng = makeRng(seed);
  const steps = s.beats * 2;
  const beat = 60 / s.bpm;
  const time = (step: number): number => {
    const b = Math.floor(step / 2);
    const u = step - b * 2;
    return (b + (u < 1 ? u * s.swing : s.swing + (u - 1) * (1 - s.swing))) * beat;
  };
  // 人が弾いているような、ほんの少しのゆれ
  const wob = (k = 0.007): number => (rng() - 0.5) * 2 * k;
  const vel = (): number => 0.92 + rng() * 0.16;
  const add = (t: number, voice: Ev['voice'], m: number, d: number, g: number, pan: number): void => void ev.push({ t: Math.max(0, t), voice, m, d, g, pan });

  let at = 0;
  s.form.forEach((pi, round) => {
    const p = s.parts[pi]!;
    const ch = readChords(p.chords);
    for (const line of s.lead) {
      if (line.parts && !line.parts.includes(pi)) continue;
      for (const n of readMelody(p.melody, steps)) {
        const t = time(at + n.at);
        const long = time(at + n.at + n.len) - t;
        add(t + wob(0.005), line.voice, n.m + (line.oct ?? 0) * 12, Math.round(Math.max(0.12, long * 0.92) * 20) / 20, line.gain * vel(), line.pan);
      }
    }
    ch.forEach((list, bar) => {
      const b0 = at + bar * steps;
      const of = (k: number): Chord => list[Math.min(list.length - 1, Math.floor((k / steps) * list.length))]!;
      for (let k = 0; k < steps; k++) {
        const c = of(k);
        const t = time(b0 + k);
        // 低音
        const bs = s.bass.pat[k];
        const turn = list.length > 1 && k === steps / 2;
        if (bs && bs !== '.') {
          // 根音は E2〜D#3。5度は、近いほうのオクターブで
          const root = 40 + ((c.root + 8) % 12);
          const five = root + ((c.tones[2]! - c.root + 12) % 12);
          add(t + wob(0.004), 'bass', bs === 'R' || turn ? root : five > 50 ? five - 12 : five, 0.4, s.bass.gain * vel(), 0);
        }
        // ウクレレ
        const u = s.uke?.pat[k];
        if (u && u !== '.') {
          const f = fingering(c);
          const g = s.uke!.gain;
          if (u === 'D') f.forEach((m, i) => add(t + i * 0.011 + wob(0.003), 'uke', m, 1, g * (0.8 + i * 0.07) * vel(), -0.22));
          else if (u === 'U') [3, 2, 1].forEach((i, j) => add(t + j * 0.008 + wob(0.003), 'uke', f[i]!, 1, g * 0.56 * vel(), -0.22));
          else add(t + wob(0.006), 'uke', f[Number(u) - 1]!, 1, g * 1.25 * (k === 0 ? 1.1 : 0.94) * vel(), -0.22);
        }
        // オルゴールの伴奏
        const x = s.box?.pat[k];
        if (x && x !== '.') add(t + wob(0.004), 'box', fingering(c)[Number(x) - 1]!, 1, s.box!.gain * vel(), -0.25);
        for (const [kind, pat] of Object.entries(s.drums) as [Drum, string][]) {
          const h = HIT[pat[k] ?? '.'];
          if (h) add(t + wob(0.004), kind, 0, 0.1, DRUM_GAIN[kind] * h * vel(), DRUM_PAN[kind]);
        }
      }
      if (s.pad) {
        list.forEach((c, i) => {
          const t0 = time(b0 + (i * steps) / list.length);
          const t1 = time(b0 + ((i + 1) * steps) / list.length);
          // まん中の3つの音だけ、やわらかく
          const f = [...new Set(fingering(c))].sort((a, b) => a - b).slice(0, 3);
          for (const m of f) add(Math.max(0, t0 - 0.06), 'pad', m - (round % 2 === 1 && m > 67 ? 12 : 0), Math.round((t1 - t0) * 20) / 20, s.pad!, 0);
        });
      }
    });
    at += ch.length * steps;
  });
  ev.sort((a, b) => a.t - b.t);
  return { events: ev, len: time(at) };
}
