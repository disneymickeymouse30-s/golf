import type { P2, Shape } from './shapes';
import type { V3 } from './math';

/** ボールが止まる・当たる面の種類 */
export type Surface =
  | 'tee'
  | 'fairway'
  | 'rough'
  | 'deep'
  | 'bunker'
  | 'green'
  | 'fringe'
  | 'water'
  | 'ob';

export type TreeKind = 'pom' | 'cone' | 'pin' | 'spool' | 'yarn';

export interface TreeSpec {
  kind: TreeKind;
  x: number;
  f: number;
  /** 大きさの倍率 */
  s?: number;
}

/** 目印になる大きな置きもの（見た目だけ。プレー範囲の外に置く） */
export type LandmarkKind =
  | 'thimble'
  | 'machine'
  | 'scissors'
  | 'cushion'
  | 'tape'
  | 'needle'
  | 'button'
  | 'doghouse'
  | 'bowl';

export interface Landmark {
  kind: LandmarkKind;
  x: number;
  f: number;
  s?: number;
  /** 向き（ヨー角）。0 でティー側を向く */
  rot?: number;
}

export interface Hill {
  x: number;
  f: number;
  rx: number;
  rf: number;
  h: number;
  rot?: number;
}

export type Mood = 'morning' | 'noon' | 'evening' | 'night';

/** コース図の座標（x: 右, f: 前）で書くホールの設計図 */
export interface HoleDef {
  no: number;
  name: string;
  blurb: string;
  par: 3 | 4 | 5;
  tee: P2;
  /** フェアウェイの中心線 [x, f, 半分の幅] */
  path: readonly (readonly [number, number, number])[];
  /** フェアウェイに足す・くり抜く図形 */
  fairwayAdd?: readonly Shape[];
  green: Shape;
  greenCenter: P2;
  /** まわりの地面からの持ち上げ量 */
  greenLift: number;
  /** グリーン全体の傾き [右上がり, 奥上がり]（m/m） */
  greenTilt: P2;
  greenBumps?: readonly Hill[];
  /** 段差: 中心・向き(ラジアン)・高さ・なだらかさ */
  greenTier?: { x: number; f: number; rot: number; h: number; w: number };
  pins: readonly P2[];
  bunkers: readonly { s: Shape; depth: number }[];
  waters: readonly { s: Shape; level: number }[];
  /** 前方向の標高 [f, 高さ] */
  elev: readonly P2[];
  hills?: readonly Hill[];
  /** 地面の細かいうねりの大きさ */
  bumpy?: number;
  trees?: readonly TreeSpec[];
  landmarks?: readonly Landmark[];
  /** ファスナーの歯を並べる線（見た目だけ） */
  zipper?: { a: P2; b: P2; w: number };
  /** 自動で生やす林の濃さ 0..1 */
  forest: number;
  forestKinds: readonly TreeKind[];
  /** フェアウェイ外側のプレー可能な幅 */
  margin?: number;
  wind: P2;
  mood: Mood;
  /** パー4/5で最初に狙う地点 */
  aim: P2;
}

export interface Tree {
  kind: TreeKind;
  x: number;
  z: number;
  /** 地面の高さ */
  y: number;
  s: number;
  /** 見た目の回転と色の個体差 */
  rot: number;
  tint: number;
}

export interface Wind {
  /** 吹いていく向き（ヨー角） */
  yaw: number;
  /** m/s */
  speed: number;
}

export type EndKind = 'rest' | 'water' | 'ob' | 'cup';

export type ShotEventType =
  | 'bounce'
  | 'leaf'
  | 'trunk'
  | 'pole'
  | 'splash'
  | 'lip'
  | 'cup'
  | 'roll';

export interface ShotEvent {
  t: number;
  type: ShotEventType;
  surface: Surface;
  /** 衝突の強さ (m/s) */
  power: number;
  x: number;
  y: number;
  z: number;
}

export interface ShotResult {
  /** 1/60 秒ごとの [t, x, y, z] */
  samples: Float32Array;
  count: number;
  duration: number;
  events: ShotEvent[];
  end: EndKind;
  /** 止まった場所（池・OBなら入った場所） */
  pos: V3;
  /** 池に入ったときのドロップ候補を決めるための「最後に無事だった地点」 */
  lastSafe: V3;
  surface: Surface;
  /** 最初に地面に触れるまでの水平距離 */
  carry: number;
  /** 出発点から終点までの水平距離 */
  total: number;
  apex: number;
}
