import type { Surface } from '../core/types';

export type Sfx =
  | 'tap' | 'no' | 'club' | 'start' | 'set' | 'swing' | 'wood' | 'iron' | 'wedge' | 'putt' | 'duff' | 'perfect'
  | 'snort' | 'whine' | 'bark' | 'bounce' | 'sand' | 'splash' | 'leaf' | 'trunk' | 'pole' | 'lip' | 'cup' | 'step'
  | 'cheer' | 'aww' | 'gift' | 'eagle' | 'birdie' | 'par' | 'bogey' | 'bad' | 'win';
export type Tune = 'title' | 'morning' | 'noon' | 'evening' | 'night' | 'result';

export interface SfxOption {
  power?: number;
  surface?: Surface;
  delay?: number;
}

/** 音（仮） */
export class Sound {
  unlock(): void {}
  volume(_bgm: number, _se: number): void {}
  play(_name: Sfx, _o: SfxOption = {}): void {}
  music(_name: Tune | null): void {}
  sleep(_v: boolean): void {}
}
