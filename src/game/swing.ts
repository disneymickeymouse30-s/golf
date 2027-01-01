import { clamp, lerp } from '../core/math';
import { PERFECT } from '../core/physics';
import type { Difficulty } from '../core/rules';

export interface SwingTune {
  /** ゲージが伸びる速さ（1秒あたり） */
  up: number;
  /** 戻ってくる速さ */
  down: number;
  /** 「ブヒット！」になる、ずれの許容（秒） */
  perfect: number;
  /** これ以上ずれると大ミス（秒） */
  miss: number;
}

export const SWING_TUNE: Record<Difficulty, SwingTune> = {
  easy: { up: 0.72, down: 0.8, perfect: 0.046, miss: 0.27 },
  normal: { up: 0.9, down: 1.05, perfect: 0.031, miss: 0.19 },
  hard: { up: 1.12, down: 1.35, perfect: 0.02, miss: 0.13 },
};

/** 弱い力でも3回目のタップが間に合うように、戻りはじめるまで少し待つ */
const MIN_RETURN = 0.5;
/** 2回目のタップの指の揺れを3回目と数えないための間 */
const GUARD = 0.09;

export type SwingPhase = 'idle' | 'up' | 'fall' | 'hold' | 'down' | 'hit' | 'cancel';

/**
 * しっぽゲージの3回タップ。時刻だけで決まるので、画面のコマ落ちに影響されない。
 * 位置 0 がインパクト、1 が満タン。マイナスは遅れ
 */
export class Swing {
  phase: SwingPhase = 'idle';
  pos = 0;
  power = 0;
  timing = 0;
  private t0 = 0;
  private tDown = 0;
  private tHit = 0;
  private autoAt = Infinity;

  constructor(
    readonly tune: SwingTune,
    /** インパクトを自動にするとき、ずれの大きさを決める乱数。null なら手動 */
    private readonly auto: (() => number) | null = null,
  ) {}

  /** 終わった（打った・やめた）か */
  get over(): boolean {
    return this.phase === 'hit' || this.phase === 'cancel';
  }
  /** ちょうど良いインパクトの時刻 */
  get hitTime(): number {
    return this.tHit;
  }
  /** 遅れの側に見せるゲージの長さ */
  get late(): number {
    return this.tune.miss * this.tune.down;
  }
  /** 完璧の範囲（ゲージ上の長さ） */
  get sweet(): number {
    return this.tune.perfect * this.tune.down;
  }

  begin(t: number): void {
    this.phase = 'up';
    this.t0 = t;
    this.pos = 0;
  }

  /** 押した時刻を渡す。打ったら true */
  tap(t: number): boolean {
    this.update(t);
    if (this.phase === 'up' || this.phase === 'fall') {
      // はじめのタップの指の揺れを、2回目と数えない
      if (this.phase === 'up' && t - this.t0 < 0.05) return false;
      this.power = clamp(this.pos, 0.02, 1);
      const back = this.power / this.tune.down;
      const wait = Math.max(0, MIN_RETURN - back);
      this.tDown = t + wait;
      this.tHit = this.tDown + back;
      this.phase = wait > 0 ? 'hold' : 'down';
      if (this.auto) this.autoAt = this.tHit + (this.auto() * 2 - 1) * this.tune.perfect * 2.4;
      this.t0 = t;
      return false;
    }
    if (this.phase === 'hold' || this.phase === 'down') {
      if (this.auto || t - this.t0 < GUARD) return false;
      // ゆっくり戻る前に押してしまったら、早すぎの扱い
      this.hit(t - this.tHit);
      return true;
    }
    return false;
  }

  private hit(dt: number): void {
    const { perfect, miss } = this.tune;
    const a = Math.abs(dt);
    const m = a <= perfect ? (a / perfect) * PERFECT : PERFECT + 0.001 + ((a - perfect) / (miss - perfect)) * (1 - PERFECT);
    this.timing = Math.sign(dt) * Math.min(1, m);
    this.phase = 'hit';
  }

  /** 時刻を進める。自動インパクトや押し忘れで打ったら true */
  update(t: number): boolean {
    const { up, down, miss } = this.tune;
    if (this.phase === 'up') {
      this.pos = (t - this.t0) * up;
      if (this.pos >= 1) {
        this.phase = 'fall';
        this.t0 += 1 / up;
      }
    }
    if (this.phase === 'fall') {
      // 満タンで一瞬とまってから戻る
      const d = t - this.t0 - 0.07;
      this.pos = d <= 0 ? 1 : 1 - d * up;
      if (this.pos <= 0) {
        this.pos = 0;
        this.phase = 'cancel';
      }
    }
    if (this.phase === 'hold') {
      this.pos = this.power;
      if (t >= this.tDown) this.phase = 'down';
    }
    if (this.phase === 'down') {
      this.pos = this.power - (t - this.tDown) * down;
      if (t >= this.autoAt) {
        this.pos = -(this.autoAt - this.tHit) * down;
        this.hit(this.autoAt - this.tHit);
        return true;
      }
      if (t - this.tHit >= miss) {
        this.pos = -miss * down;
        this.hit(miss);
        return true;
      }
    }
    return false;
  }

  /**
   * パグの振り上げ具合（1 = 振りかぶりきった, 0 = インパクト）。
   * 下りはゲージが 0 に着くのに合わせて、だんだん速く振り下ろす
   */
  get lift(): number {
    const top = lerp(0.28, 1, this.power || this.pos);
    switch (this.phase) {
      case 'up':
      case 'fall':
        return lerp(0, 1, Math.min(1, this.pos * 1.05)) * lerp(0.6, 1, this.pos);
      case 'hold':
        return top;
      case 'down': {
        const u = clamp(this.pos / this.power, 0, 1);
        return top * (1 - (1 - u) ** 2.6);
      }
      default:
        return 0;
    }
  }
}
