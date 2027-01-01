import { clamp, fromYard } from './math';
import type { Surface } from './types';

export interface Club {
  id: string;
  /** 画面に出す短い名前 */
  name: string;
  long: string;
  kind: 'wood' | 'iron' | 'wedge' | 'putter';
  /** 平地・無風・満タンのキャリー (ヤード) */
  carry: number;
  /** 打ち出し角 (度) */
  launch: number;
  /** バックスピン (rpm) */
  spin: number;
}

export const CLUBS: readonly Club[] = [
  { id: '1W', name: '1W', long: 'ドライバー', kind: 'wood', carry: 230, launch: 13.5, spin: 2700 },
  { id: '3W', name: '3W', long: 'スプーン', kind: 'wood', carry: 212, launch: 15, spin: 3300 },
  { id: '5W', name: '5W', long: 'クリーク', kind: 'wood', carry: 196, launch: 17, spin: 4000 },
  { id: '4I', name: '4I', long: '4番アイアン', kind: 'iron', carry: 182, launch: 17, spin: 4500 },
  { id: '5I', name: '5I', long: '5番アイアン', kind: 'iron', carry: 171, launch: 18.5, spin: 5000 },
  { id: '6I', name: '6I', long: '6番アイアン', kind: 'iron', carry: 160, launch: 20.5, spin: 5600 },
  { id: '7I', name: '7I', long: '7番アイアン', kind: 'iron', carry: 149, launch: 23, spin: 6300 },
  { id: '8I', name: '8I', long: '8番アイアン', kind: 'iron', carry: 137, launch: 26, spin: 7000 },
  { id: '9I', name: '9I', long: '9番アイアン', kind: 'iron', carry: 124, launch: 29, spin: 7600 },
  { id: 'PW', name: 'PW', long: 'ピッチングウェッジ', kind: 'wedge', carry: 110, launch: 32, spin: 8300 },
  { id: 'AW', name: 'AW', long: 'アプローチウェッジ', kind: 'wedge', carry: 92, launch: 36, spin: 8600 },
  { id: 'SW', name: 'SW', long: 'サンドウェッジ', kind: 'wedge', carry: 74, launch: 42, spin: 8800 },
  { id: 'LW', name: 'LW', long: 'ロブウェッジ', kind: 'wedge', carry: 54, launch: 50, spin: 8600 },
  { id: 'PT', name: 'PT', long: 'パター', kind: 'putter', carry: 0, launch: 0, spin: 0 },
];

export const PUTTER = CLUBS.length - 1;
export const clubIndex = (id: string): number => CLUBS.findIndex((c) => c.id === id);
export const isPutter = (i: number): boolean => i === PUTTER;
export const clubCarry = (i: number): number => fromYard(CLUBS[i]!.carry);

/** パットの強さの目盛り（ゲージ満タンで転がる距離 m） */
export const PUTT_RANGES: readonly number[] = [3, 6, 12, 24, 40];

export interface Lie {
  /** 飛距離の幅 */
  min: number;
  max: number;
  /** スピンのかかりやすさ */
  spin: number;
  label: string;
}

/** 置かれた場所とクラブの相性 */
export function lieFor(surface: Surface, clubIdx: number): Lie {
  const kind = CLUBS[clubIdx]!.kind;
  const id = CLUBS[clubIdx]!.id;
  switch (surface) {
    case 'tee':
      return { min: 1, max: 1, spin: 1, label: 'ティー' };
    case 'fairway':
      return { min: 1, max: 1, spin: 1, label: 'フェアウェイ' };
    case 'green':
      return { min: 1, max: 1, spin: 1, label: 'グリーン' };
    case 'fringe':
      return { min: 0.98, max: 1, spin: 0.95, label: 'カラー' };
    case 'rough': {
      const w = kind === 'wood' ? 0.07 : 0;
      return { min: 0.83 - w, max: 0.93 - w, spin: 0.55, label: 'ラフ' };
    }
    case 'deep': {
      const w = kind === 'wood' ? 0.14 : kind === 'iron' ? 0.04 : 0;
      return { min: 0.62 - w, max: 0.78 - w, spin: 0.3, label: 'ふかいラフ' };
    }
    case 'bunker': {
      if (id === 'SW') return { min: 0.92, max: 1, spin: 0.9, label: 'バンカー' };
      if (kind === 'wedge') return { min: 0.78, max: 0.9, spin: 0.7, label: 'バンカー' };
      const w = kind === 'wood' ? 0.2 : 0;
      return { min: 0.62 - w, max: 0.76 - w, spin: 0.4, label: 'バンカー' };
    }
    case 'water':
    case 'ob':
      return { min: 0.6, max: 0.8, spin: 0.4, label: 'ラフ' };
  }
}

/** 距離 (m) と置かれた場所から、無理なく届くクラブを選ぶ */
export function suggestClub(distM: number, surface: Surface, onGreen: boolean): number {
  if (onGreen) return PUTTER;
  if (surface === 'bunker' && distM < fromYard(80)) return clubIndex('SW');
  for (let i = PUTTER - 1; i >= 0; i--) {
    const l = lieFor(surface, i);
    // 一番大きいクラブはティーから使う。地面からは 3W まで
    if (i === 0 && surface !== 'tee') return 1;
    if (clubCarry(i) * ((l.min + l.max) / 2) >= distM * 0.985) return i;
  }
  return surface === 'tee' ? 0 : 1;
}

export function suggestPuttRange(distM: number): number {
  for (let i = 0; i < PUTT_RANGES.length; i++) if (PUTT_RANGES[i]! >= distM * 1.2 + 0.4) return i;
  return PUTT_RANGES.length - 1;
}

export const clampClub = (i: number): number => clamp(i, 0, PUTTER);
