import type { Difficulty } from '../core/rules';
import { COATS } from '../render/pug/coats';
import { DEFAULT_LOOK, type Look } from '../render/pug/pug';
import { WEAR_ITEMS } from '../render/pug/wear';
import type { RoundState } from './round';

export interface Settings {
  bgm: number;
  se: number;
  quality: 'auto' | 'high' | 'mid' | 'low';
  /** インパクトおまかせ */
  autoHit: boolean;
  /** キャディのひとこと */
  caddie: boolean;
  /** カメラや画面のゆれをひかえめに */
  calm: boolean;
  vibrate: boolean;
}

export interface Stats {
  rounds: number;
  holes: number;
  perfect: number;
  onePutt: number;
  parOrBetter: number;
  birdie: number;
  eagle: number;
  ace: number;
  longest: number;
  longestPutt: number;
  cups: number;
  /** 表コースでカップインしたホール番号 */
  holed: number[];
}

export interface SaveData {
  v: 1;
  settings: Settings;
  name: string;
  look: Look;
  owned: string[];
  /** 手に入れたけれど、まだきせかえで見ていない物 */
  fresh: string[];
  stats: Stats;
  /** 9ホールの自己ベスト（パーとの差）。キーは 面-難易度 */
  best: Record<string, number>;
  /** ホールごとの最少打数。キーは 面-番号 */
  holeBest: Record<string, number>;
  backOpen: boolean;
  tutorial: boolean;
  diff: Difficulty;
  round: RoundState | null;
}

const KEY = 'nuipug-golf';

export function freshSave(): SaveData {
  return {
    v: 1,
    settings: { bgm: 0.6, se: 0.8, quality: 'auto', autoHit: false, caddie: true, calm: false, vibrate: true },
    name: 'もなか',
    look: { ...DEFAULT_LOOK },
    owned: [...COATS.map((c) => c.id), ...WEAR_ITEMS.filter((w) => w.how === null).map((w) => w.id)],
    fresh: [],
    stats: { rounds: 0, holes: 0, perfect: 0, onePutt: 0, parOrBetter: 0, birdie: 0, eagle: 0, ace: 0, longest: 0, longestPutt: 0, cups: 0, holed: [] },
    best: {},
    holeBest: {},
    backOpen: false,
    tutorial: false,
    diff: 'easy',
    round: null,
  };
}

/** 知らない項目は捨て、足りない項目は初期値でうめる */
export function mergeSave(raw: unknown): SaveData {
  const base = freshSave();
  if (typeof raw !== 'object' || raw === null || (raw as { v?: unknown }).v !== 1) return base;
  const r = raw as Partial<SaveData>;
  const num = (v: unknown, d: number, lo = -Infinity, hi = Infinity): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
  const bool = (v: unknown, d: boolean): boolean => (typeof v === 'boolean' ? v : d);
  const s = (r.settings ?? {}) as Partial<Settings>;
  const ids = new Set<string>([...COATS.map((c) => c.id), ...WEAR_ITEMS.map((w) => w.id)]);
  const owned = new Set([...base.owned, ...(Array.isArray(r.owned) ? r.owned.filter((i) => ids.has(i)) : [])]);
  const look = (r.look ?? {}) as Partial<Look>;
  const has = (id: unknown, d: string): string => (typeof id === 'string' && owned.has(id) ? id : d);
  const st = (r.stats ?? {}) as Partial<Stats>;
  const nums = (o: unknown): Record<string, number> =>
    Object.fromEntries(Object.entries((o ?? {}) as Record<string, unknown>).filter((e): e is [string, number] => typeof e[1] === 'number'));
  const round = r.round && r.round.v === 2 && Array.isArray(r.round.holes) && !r.round.done ? r.round : null;
  return {
    v: 1,
    settings: {
      bgm: num(s.bgm, base.settings.bgm, 0, 1),
      se: num(s.se, base.settings.se, 0, 1),
      quality: s.quality === 'high' || s.quality === 'mid' || s.quality === 'low' ? s.quality : 'auto',
      autoHit: bool(s.autoHit, false),
      caddie: bool(s.caddie, true),
      calm: bool(s.calm, false),
      vibrate: bool(s.vibrate, true),
    },
    name: typeof r.name === 'string' && r.name.trim() ? r.name.slice(0, 8) : base.name,
    look: { coat: has(look.coat, 'fawn'), hat: has(look.hat, 'visor'), wear: has(look.wear, 'argyle') },
    owned: [...owned],
    fresh: Array.isArray(r.fresh) ? r.fresh.filter((i) => owned.has(i)) : [],
    stats: {
      rounds: num(st.rounds, 0, 0),
      holes: num(st.holes, 0, 0),
      perfect: num(st.perfect, 0, 0),
      onePutt: num(st.onePutt, 0, 0),
      parOrBetter: num(st.parOrBetter, 0, 0),
      birdie: num(st.birdie, 0, 0),
      eagle: num(st.eagle, 0, 0),
      ace: num(st.ace, 0, 0),
      longest: num(st.longest, 0, 0),
      longestPutt: num(st.longestPutt, 0, 0),
      cups: num(st.cups, 0, 0),
      holed: Array.isArray(st.holed) ? st.holed.filter((n) => Number.isInteger(n) && n >= 1 && n <= 9) : [],
    },
    best: nums(r.best),
    holeBest: nums(r.holeBest),
    backOpen: bool(r.backOpen, false),
    tutorial: bool(r.tutorial, false),
    diff: r.diff === 'normal' || r.diff === 'hard' ? r.diff : 'easy',
    round,
  };
}

/** 保存。ブラウザの設定で保存できないときは、閉じるまで覚えておくだけにする */
export class Store {
  data: SaveData;
  /** 端末に保存できるか */
  lasting = true;
  private timer = 0;

  constructor(carried: unknown = null) {
    let raw: unknown = carried;
    try {
      const text = localStorage.getItem(KEY);
      if (text) raw = JSON.parse(text);
      localStorage.setItem(`${KEY}-test`, '1');
      localStorage.removeItem(`${KEY}-test`);
    } catch {
      this.lasting = false;
    }
    this.data = mergeSave(raw);
  }

  save(): void {
    if (this.timer) return;
    this.timer = window.setTimeout(() => {
      this.timer = 0;
      this.flush();
    }, 120);
  }

  flush(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.data));
    } catch {
      this.lasting = false;
    }
  }

  wipe(): void {
    const keep = this.data.settings;
    this.data = freshSave();
    this.data.settings = keep;
    this.flush();
  }
}
