import { clamp } from '../core/math';
import type { Surface } from '../core/types';
import { SR, drum, finish, forget, glide, note, wave, type Drum, type Voice, type Wave } from './dsp';
import { SCORES, arrange, type Ev, type Nature, type Tune } from './music';
import { bounceOf, level, notesOf, sfx, type Sfx } from './sfx';

export type { Sfx } from './sfx';
export type { Tune } from './music';

export interface SfxOption {
  power?: number;
  surface?: Surface;
  delay?: number;
}

/** 効果音の大きさ */
const LOUD: Record<Sfx, number> = {
  tap: 0.5, no: 0.55, club: 0.5, start: 0.6, set: 0.75, swing: 0.5, wood: 1, iron: 0.95, wedge: 0.9, putt: 0.75, duff: 0.85, perfect: 0.75,
  snort: 0.9, whine: 0.75, bark: 0.8, bounce: 0.7, pof: 0.7, sand: 0.8, splash: 0.95, leaf: 0.8, trunk: 0.95, pole: 0.9, lip: 0.75, cup: 1, step: 0.3,
  cheer: 0.8, aww: 0.7, gift: 0.75, eagle: 0.95, birdie: 0.95, par: 0.85, bogey: 0.8, bad: 0.8, win: 0.95,
};
/** 鳴るあいだ、曲を小さくする秒数 */
const DUCK: Partial<Record<Sfx, number>> = { eagle: 2.6, win: 2.8, birdie: 1.8, par: 1.2, bogey: 1.2, bad: 1.4, gift: 0.9 };
/** 高さをすこしずつ変える効果音（同じ音のくり返しに聞こえないように） */
const VARY: Partial<Record<Sfx, number>> = { tap: 0.02, bounce: 0.07, pof: 0.07, sand: 0.05, step: 0.13, leaf: 0.08, snort: 0.05, bark: 0.06, cheer: 0.05, aww: 0.05, club: 0.02 };

/** 先に作っておく順 */
const FIRST: readonly Sfx[] = ['tap', 'no', 'start', 'set', 'swing', 'wood', 'putt', 'perfect', 'snort', 'iron', 'wedge', 'bounce', 'pof', 'cup', 'step', 'club', 'sand', 'duff', 'par', 'birdie', 'bark', 'bogey', 'cheer', 'aww', 'splash', 'whine', 'leaf', 'trunk', 'lip', 'pole', 'gift', 'bad', 'eagle', 'win'];

const AHEAD = 1.1;

interface Player {
  name: Tune;
  out: GainNode;
  events: Ev[];
  len: number;
  /** いまのループの頭の時刻 */
  start: number;
  i: number;
  natureAt: number;
}

const quantum = (f: () => Wave): AudioBuffer => {
  const w = f();
  const b = new AudioBuffer({ length: w.length, sampleRate: SR, numberOfChannels: 1 });
  b.copyToChannel(w as Float32Array<ArrayBuffer>, 0);
  return b;
};

function nature(kind: Nature, k: number): Wave {
  if (kind === 'cricket') {
    // りーん、りーん
    const w = wave(1.5);
    for (let i = 0; i < 3; i++) {
      const t0 = i * 0.46;
      glide(w, t0, 0.42, 4100 + k * 130, 4080 + k * 130, (t) => Math.sin((Math.PI * t) / 0.42) ** 0.8 * (0.5 + 0.5 * Math.sin(Math.PI * 2 * 27 * t)));
    }
    return finish(w, 0.1, 0.05);
  }
  if (kind === 'crow') {
    // とおくで、かあ、かあ
    const w = wave(1.3);
    for (let i = 0; i < 2 + (k % 2); i++) {
      const t0 = i * 0.42;
      for (const [m, g] of [[1, 1], [2, 0.7], [3, 0.5], [4, 0.25]] as const) glide(w, t0, 0.3, 560 * m, 470 * m, (t) => g * Math.sin((Math.PI * t) / 0.3) ** 0.7 * (0.6 + 0.4 * Math.sin(Math.PI * 2 * 61 * t)));
    }
    return finish(w, 0.12, 0.05);
  }
  // 小鳥
  const w = wave(1.1);
  const f = 2700 + k * 360;
  const pat = [[0, 1, 1.18], [0.13, 1.2, 1.02], [0.27, 1, 1.24], [0.42, 1.24, 1.24], [0.5, 1.24, 0.98]].slice(0, 3 + (k % 3));
  for (const [t0, a, b] of pat) glide(w, t0!, 0.1, f * a!, f * b!, (t) => Math.sin((Math.PI * t) / 0.1) ** 1.5);
  return finish(w, 0.13, 0.05);
}

/** 音の出口。最初のタップで音が出せるようになる */
export class Sound {
  private ctx: BaseAudioContext | null = null;
  private readonly bank = new Map<string, AudioBuffer>();
  private readonly scores = new Map<Tune, { events: Ev[]; len: number }>();
  private bgm!: GainNode;
  private duck!: GainNode;
  private se!: GainNode;
  private room!: GainNode;
  private vBgm = 0.6;
  private vSe = 0.8;
  private want: Tune | null = null;
  private now: Player | null = null;
  private timer = 0;
  private hidden = false;
  private readonly last = new Map<Sfx, number>();
  private todo: (() => void)[] = [];
  private busy = 0;

  constructor() {
    if (typeof AudioBuffer === 'undefined') return;
    for (const n of FIRST) {
      for (const f of notesOf(n)) this.later(f);
      this.later(() => void this.buffer(`fx:${n}`, () => sfx(n)));
    }
    // 混ぜおわったら、材料の音は手ばなす
    this.later(forget);
  }

  // --- 素材を、手のあいた時に少しずつ作る ---

  private later(f: () => void): void {
    this.todo.push(f);
    this.work();
  }
  private work(): void {
    if (this.busy || !this.todo.length) return;
    this.busy = window.setTimeout(() => {
      this.busy = 0;
      const t0 = performance.now();
      // 1回に 5 ミリ秒まで。コマ落ちさせない
      while (this.todo.length && performance.now() - t0 < 5) this.todo.shift()!();
      this.work();
    }, 24);
  }
  private buffer(key: string, f: () => Wave): AudioBuffer {
    let b = this.bank.get(key);
    if (!b) this.bank.set(key, (b = quantum(f)));
    return b;
  }
  private key(e: Ev): string {
    if (e.m === 0) return `dr:${e.voice}`;
    const held = e.voice === 'whistle' || e.voice === 'reed' || e.voice === 'pad';
    return `nt:${e.voice}:${e.m}${held ? `:${e.d}` : ''}`;
  }
  private voice(e: Ev): AudioBuffer {
    return this.buffer(this.key(e), () => (e.m === 0 ? drum(e.voice as Drum) : note(e.voice as Voice, e.m, e.d)));
  }

  // --- 準備 ---

  unlock(): void {
    if (typeof AudioContext === 'undefined') return;
    if (!this.ctx) {
      try {
        this.build(new AudioContext({ latencyHint: 'interactive' }));
      } catch {
        return;
      }
    }
    const c = this.ctx as AudioContext;
    if (c.state !== 'running' && !this.hidden) void c.resume().then(() => this.tune(), () => undefined);
    else this.tune();
  }

  /** 部品をつなぐ。確認用に、録音用の出口（OfflineAudioContext）でも動く */
  build(c: BaseAudioContext): void {
    this.ctx = c;
    const lim = c.createDynamicsCompressor();
    lim.threshold.value = -9;
    lim.knee.value = 8;
    lim.ratio.value = 9;
    lim.attack.value = 0.003;
    lim.release.value = 0.16;
    lim.connect(c.destination);
    this.bgm = c.createGain();
    this.duck = c.createGain();
    this.se = c.createGain();
    this.duck.connect(this.bgm).connect(lim);
    this.se.connect(lim);
    // 布ばりの小部屋のような、短くてやわらかいひびき
    this.room = c.createGain();
    this.room.gain.value = 0.2;
    const ir = c.createConvolver();
    ir.normalize = true;
    const n = Math.round(c.sampleRate * 1.1);
    const b = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      let lp = 0;
      let s = 12345 + ch * 777;
      for (let i = 0; i < n; i++) {
        s = (s * 1103515245 + 12345) & 0x7fffffff;
        const t = i / c.sampleRate;
        const k = 0.5 - 0.36 * Math.min(1, t / 0.5);
        lp += ((s / 0x3fffffff - 1) - lp) * k;
        d[i] = lp * Math.exp(-t / 0.24) * Math.min(1, t / 0.004);
      }
    }
    ir.buffer = b;
    this.room.connect(ir).connect(this.bgm);
    this.volume(this.vBgm, this.vSe);
  }

  volume(bgm: number, se: number): void {
    this.vBgm = bgm;
    this.vSe = se;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.bgm.gain.setTargetAtTime(level(bgm) * 1.35, t, 0.03);
    this.se.gain.setTargetAtTime(level(se) * 1.3, t, 0.03);
  }

  sleep(v: boolean): void {
    this.hidden = v;
    const c = this.ctx as AudioContext | null;
    if (!c) return;
    if (v) void c.suspend().catch(() => undefined);
    else void c.resume().then(() => this.tune(), () => undefined);
  }

  // --- 効果音 ---

  play(name: Sfx, o: SfxOption = {}): void {
    const c = this.ctx;
    if (!c || this.vSe <= 0 || (c.state !== 'running' && !(c instanceof OfflineAudioContext))) return;
    const id = name === 'bounce' && o.surface ? bounceOf(o.surface) : name;
    const at = c.currentTime + (o.delay ?? 0);
    if (at - (this.last.get(id) ?? -1) < 0.03) return;
    this.last.set(id, at);
    const src = c.createBufferSource();
    src.buffer = this.buffer(`fx:${id}`, () => sfx(id));
    const p = clamp(o.power ?? 1, 0, 1);
    const v = VARY[id] ?? 0;
    // 強く打つほど、わずかに高く硬い音に
    src.playbackRate.value = (1 + (Math.random() * 2 - 1) * v) * (o.power === undefined ? 1 : 0.94 + 0.08 * p);
    const g = c.createGain();
    g.gain.value = LOUD[id] * (o.power === undefined ? 1 : 0.24 + 0.76 * p ** 0.8);
    src.connect(g).connect(this.se);
    src.start(at);
    const d = DUCK[id];
    if (d) {
      const k = this.duck.gain;
      k.cancelScheduledValues(at);
      k.setTargetAtTime(0.22, at, 0.05);
      k.setTargetAtTime(1, at + d, 0.45);
    }
  }

  // --- 曲 ---

  music(name: Tune | null): void {
    this.want = name;
    if (name) this.prepare(name);
    this.tune();
  }

  private score(name: Tune): { events: Ev[]; len: number } {
    let s = this.scores.get(name);
    if (!s) this.scores.set(name, (s = arrange(SCORES[name], name.length * 7 + 3)));
    return s;
  }

  /** 使う音を先に作っておく */
  private prepare(name: Tune): void {
    if (typeof AudioBuffer === 'undefined') return;
    const list = new Map<string, Ev>();
    for (const e of this.score(name).events) list.set(this.key(e), e);
    // 前の曲だけで使っていた音は、消えていくのを待ってから片づける
    window.setTimeout(() => {
      if (this.want !== name) return;
      for (const k of this.bank.keys()) if (k.startsWith('nt:') && !list.has(k)) this.bank.delete(k);
      this.later(forget);
    }, 6000);
    for (const e of list.values()) this.later(() => void this.voice(e));
  }

  private tune(): void {
    const c = this.ctx;
    if (!c || (c.state !== 'running' && !(c instanceof OfflineAudioContext))) return;
    if (this.now?.name === this.want) return;
    if (this.now) {
      const old = this.now.out;
      old.gain.cancelScheduledValues(c.currentTime);
      old.gain.setTargetAtTime(0, c.currentTime, 0.28);
      window.setTimeout(() => old.disconnect(), 3200);
      this.now = null;
    }
    if (!this.want) return;
    const s = this.score(this.want);
    const out = c.createGain();
    out.connect(this.duck);
    out.connect(this.room);
    this.now = { name: this.want, out, events: s.events, len: s.len, start: c.currentTime + 0.45, i: 0, natureAt: c.currentTime + 3 };
    if (!this.timer) this.timer = window.setInterval(() => this.feed(), 110);
    this.feed();
  }

  /** すこし先までの音を予約する。重い処理でとまっても、曲はとぎれない */
  feed(until?: number): void {
    const c = this.ctx;
    const p = this.now;
    if (!c || !p || (until === undefined && c.state !== 'running')) return;
    const end = until ?? c.currentTime + AHEAD;
    for (let guard = 0; guard < 4000; guard++) {
      const e = p.events[p.i];
      if (!e) {
        p.start += p.len;
        p.i = 0;
        continue;
      }
      const at = p.start + e.t;
      if (at > end) break;
      p.i++;
      // 間に合わなかった音は、とばす
      if (at < c.currentTime - 0.02) continue;
      this.sound(p.out, this.voice(e), at, e.g, e.pan);
    }
    const kind = SCORES[p.name].nature;
    while (kind && p.natureAt < end) {
      const k = Math.floor(Math.random() * 4);
      this.sound(p.out, this.buffer(`na:${kind}:${k}`, () => nature(kind, k)), p.natureAt, kind === 'cricket' ? 0.16 : 0.5, Math.random() * 1.4 - 0.7);
      p.natureAt += kind === 'cricket' ? 2.1 + Math.random() * 2.5 : kind === 'crow' ? 16 + Math.random() * 22 : 5 + Math.random() * 9;
    }
  }

  private sound(out: AudioNode, buf: AudioBuffer, at: number, gain: number, pan: number): void {
    const c = this.ctx!;
    const src = c.createBufferSource();
    src.buffer = buf;
    const g = c.createGain();
    g.gain.value = gain;
    src.connect(g);
    if (pan && typeof c.createStereoPanner === 'function') {
      const q = c.createStereoPanner();
      q.pan.value = pan;
      g.connect(q).connect(out);
    } else g.connect(out);
    src.start(Math.max(at, c.currentTime));
  }
}
