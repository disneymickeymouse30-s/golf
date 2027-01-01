import type { Mood } from '../core/types';

/** 時間帯ごとの布の色。すべて sRGB の 16進 */
export interface Palette {
  skyTop: number;
  skyMid: number;
  horizon: number;
  sun: number;
  sunLight: number;
  sunPower: number;
  /** 太陽の向き（地面から太陽へ） */
  sunDir: [number, number, number];
  hemiSky: number;
  hemiGround: number;
  hemiPower: number;
  fog: number;
  fogNear: number;
  fogFar: number;
  rough: number;
  rough2: number;
  deep: number;
  fairA: number;
  fairB: number;
  fringe: number;
  green: number;
  green2: number;
  sand: number;
  sand2: number;
  teeA: number;
  teeB: number;
  quilt: readonly number[];
  water: number;
  waterDeep: number;
  waterShine: number;
  hills: readonly [number, number, number];
  cloud: number;
  stitch: number;
  trees: readonly number[];
  trunk: number;
  night: boolean;
}

const morning: Palette = {
  skyTop: 0x6fbfe0,
  skyMid: 0xa9dcea,
  horizon: 0xfdf0d8,
  sun: 0xffd76a,
  sunLight: 0xfff0d2,
  sunPower: 2.5,
  sunDir: [-0.52, 0.66, 0.42],
  hemiSky: 0xe8f6ff,
  hemiGround: 0xdcd2a6,
  hemiPower: 1.75,
  fog: 0xe6ecd9,
  fogNear: 150,
  fogFar: 900,
  rough: 0x5fa04f,
  rough2: 0x70b05a,
  deep: 0x42803f,
  fairA: 0x9bcf5f,
  fairB: 0x88c152,
  fringe: 0x7cb84e,
  green: 0xbfe67c,
  green2: 0xb2dd70,
  sand: 0xf3dcab,
  sand2: 0xe2c287,
  teeA: 0xf7f1e0,
  teeB: 0xe5745f,
  quilt: [0xf1b9a3, 0xf7e3b8, 0xa9cfc2, 0xe8cfe0, 0x9fc0dc, 0xd7dd9b, 0xf4cf8c],
  water: 0x58b3d6,
  waterDeep: 0x2f86b8,
  waterShine: 0xe9fbff,
  hills: [0x9cc98a, 0xb9d6a5, 0xd5e4c4],
  cloud: 0xffffff,
  stitch: 0xfffbea,
  trees: [0x4e9a4a, 0x67ad4f, 0x3d8a58, 0x8cbb4f],
  trunk: 0x9a6b45,
  night: false,
};

const noon: Palette = {
  ...morning,
  skyTop: 0x3c9fdc,
  skyMid: 0x85cdf0,
  horizon: 0xe9f7f4,
  sunLight: 0xfff8e6,
  sunPower: 2.75,
  sunDir: [0.38, 0.82, 0.36],
  hemiSky: 0xe4f4ff,
  hemiGround: 0xdcd4a4,
  fog: 0xd8ecec,
  rough: 0x519a4c,
  rough2: 0x62ab56,
  deep: 0x367a40,
  fairA: 0x8fcd5c,
  fairB: 0x7bbe4f,
  fringe: 0x6fb34b,
  green: 0xb6e573,
  green2: 0xa8da68,
  quilt: [0xef9f8f, 0xffe1a1, 0x8fcbb8, 0xd9b8de, 0x86b6df, 0xc9dc84, 0xf6bf74],
  water: 0x3fa5dc,
  waterDeep: 0x1f74b6,
  hills: [0x86c17c, 0xa5d09c, 0xc7e0c6],
  trees: [0x3f9148, 0x5aa64b, 0x2f7f55, 0x7bb44a],
};

const evening: Palette = {
  ...morning,
  skyTop: 0x7a7fc4,
  skyMid: 0xf0a38c,
  horizon: 0xffdf9e,
  sun: 0xff9a5a,
  sunLight: 0xffc58a,
  sunPower: 2.7,
  sunDir: [-0.66, 0.46, -0.3],
  hemiSky: 0xffdcd0,
  hemiGround: 0xd8b48e,
  hemiPower: 1.7,
  fog: 0xf7d3b0,
  rough: 0x7a9a4a,
  rough2: 0x8ca652,
  deep: 0x5b7c40,
  fairA: 0xbccb60,
  fairB: 0xaabc53,
  fringe: 0x98ad4c,
  green: 0xdbe07c,
  green2: 0xcfd570,
  sand: 0xf8d3a0,
  sand2: 0xe3b27a,
  teeA: 0xfff0dc,
  teeB: 0x7c6bb5,
  quilt: [0xe98b78, 0xf8cf8e, 0xa6b98f, 0xc79bc0, 0x8f9ecb, 0xd6c176, 0xf0a96c],
  water: 0xe79a86,
  waterDeep: 0x7a6bb0,
  waterShine: 0xfff0cf,
  hills: [0xb78f86, 0xd6a58e, 0xefc1a0],
  cloud: 0xfff0e2,
  trees: [0x6f8f45, 0xc98a45, 0x5f8050, 0xb9a04a, 0xd06f4f],
  trunk: 0x8b5d42,
};

const night: Palette = {
  ...morning,
  skyTop: 0x1d2350,
  skyMid: 0x3a4488,
  horizon: 0x7d78b8,
  sun: 0xfff3c4,
  sunLight: 0xcfd8ff,
  sunPower: 2.0,
  sunDir: [0.42, 0.72, 0.4],
  hemiSky: 0xaab6f0,
  hemiGround: 0x6d6a9c,
  hemiPower: 1.75,
  fog: 0x5f63a4,
  rough: 0x3f7d79,
  rough2: 0x4a8a82,
  deep: 0x2f6268,
  fairA: 0x6db592,
  fairB: 0x5fa688,
  fringe: 0x549a80,
  green: 0x9fdcae,
  green2: 0x92d0a3,
  sand: 0xd9cfe0,
  sand2: 0xb7abc9,
  teeA: 0xf0ecff,
  teeB: 0xe07a8f,
  quilt: [0x8f6fa8, 0x6f7fc0, 0x5f9aa6, 0xb088b8, 0x5d6bb0, 0x7fa39a, 0xc49ab0],
  water: 0x4a63c0,
  waterDeep: 0x26337f,
  waterShine: 0xe6ecff,
  hills: [0x4b5494, 0x5d64a6, 0x7275b5],
  cloud: 0xc9cdf2,
  stitch: 0xfdf6da,
  trees: [0x3f8377, 0x4f9580, 0x35706f, 0x6c8fb0],
  trunk: 0x6b5570,
  night: true,
};

export const PALETTES: Record<Mood, Palette> = { morning, noon, evening, night };
