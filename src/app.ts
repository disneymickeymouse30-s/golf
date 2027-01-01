import { Sound } from './audio/sound';
import { HOLES } from './core/holes';
import type { Mood } from './core/types';
import { Clock } from './game/clock';
import { Play } from './game/play';
import { onRound } from './game/progress';
import { newRound, type Mode, type RoundState } from './game/round';
import { Store } from './game/save';
import { coatById } from './render/pug/coats';
import type { Look } from './render/pug/pug';
import { Stage, type Quality } from './render/stage';
import { h, icon } from './ui/dom';
import { Hud } from './ui/hud';
import { closetScreen, cupIntro, howScreen, modeScreen, recordsScreen, roundResult, settingsScreen, setupScreen, titleScreen } from './ui/screens';

/** 画面をさわったとき・毎フレームの受け手 */
export interface Control {
  /** どこを押しても届く。true を返すと、ほかの部品には渡さない */
  press?(t: number): boolean;
  drag?(dx: number, dy: number, x: number, y: number): void;
  key?(e: KeyboardEvent, t: number): boolean;
  frame?(dt: number, now: number): void;
  resize?(): void;
}

/** 時刻の基準がずれている古いブラウザでも、いまの時刻に直して秒で返す */
const stamp = (e: Event): number => {
  const now = performance.now();
  return (Math.abs(now - e.timeStamp) < 400 ? e.timeStamp : now) / 1000;
};

const hourMood = (): Mood => {
  const t = new Date().getHours();
  return t >= 5 && t < 10 ? 'morning' : t >= 10 && t < 16 ? 'noon' : t >= 16 && t < 19 ? 'evening' : 'night';
};

/** アプリ全体。画面・入力・毎フレームの更新をまとめる */
export class App {
  readonly store: Store;
  readonly stage: Stage;
  readonly hud: Hud;
  readonly audio = new Sound();
  readonly clock = new Clock();
  control: Control | null = null;
  play: Play | null = null;
  private readonly canvas = h<HTMLCanvasElement>('canvas', { id: 'gl' });
  /** HUD の上、画面の下に出す札（ホール紹介など） */
  readonly cards = h('div.layer', { style: 'pointer-events:none' });
  private readonly layer = h('div.layer', { style: 'pointer-events:none' });
  private readonly cover = h('div.wipe');
  private readonly busy = h('div.loading.off', icon('paw'), h('span', 'コースを ぬっています'));
  private readonly note = h('div.toast', { role: 'status' });
  private readonly screens: HTMLElement[] = [];
  private toasts: [string, string][] = [];
  private toastOn = false;
  private last = 0;
  private sized = false;
  private dressed = '';

  constructor(
    private readonly root: HTMLElement,
    carried: unknown,
    /** 起動したときから出ているおおい。最初の場面ができたら外す */
    private boot: HTMLElement | null,
  ) {
    this.store = new Store(carried);
    const d = this.store.data;
    this.stage = new Stage(this.canvas, d.look, this.quality());
    this.hud = new Hud({
      start: (t) => this.play?.start(t),
      club: (n) => this.play?.changeClub(n),
      spin: (x, y) => this.play?.setSpin(x, y),
      treat: () => this.play?.toggleTreat(),
      map: () => this.play?.toggleMap(),
      nudge: (n) => this.play?.nudge(n),
      menu: () => void this.play?.pause(),
    });
    root.append(this.canvas, this.hud.root, this.cards, this.layer, this.cover, this.busy, this.note);
    this.hud.show('none');
    this.applySettings();
    this.listen();
    this.resize();
  }

  private quality(): Quality {
    const q = this.store.data.settings.quality;
    if (q !== 'auto') return q;
    return matchMedia('(pointer: coarse)').matches ? 'mid' : 'high';
  }

  applySettings(): void {
    const s = this.store.data.settings;
    this.audio.volume(s.bgm, s.se);
    this.stage.auto = s.quality === 'auto';
    this.stage.setQuality(this.quality());
    this.stage.rig.calm = s.calm || matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.play?.settingsChanged();
  }

  // --- 入力 ---

  private listen(): void {
    const wake = (): void => this.audio.unlock();
    for (const k of ['pointerup', 'touchend', 'click', 'keydown', 'mousedown']) window.addEventListener(k, wake, { capture: true, passive: true });
    window.addEventListener(
      'pointerdown',
      (e) => {
        if (this.screens.length || (e.pointerType === 'mouse' && e.button !== 0)) return;
        if (this.control?.press?.(stamp(e))) {
          e.preventDefault();
          e.stopPropagation();
        }
      },
      true,
    );
    let id = -1;
    let x = 0;
    let y = 0;
    this.canvas.addEventListener('pointerdown', (e) => {
      if (id !== -1) return;
      id = e.pointerId;
      x = e.clientX;
      y = e.clientY;
      this.canvas.setPointerCapture(id);
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id) return;
      this.control?.drag?.(e.clientX - x, e.clientY - y, e.clientX, e.clientY);
      x = e.clientX;
      y = e.clientY;
    });
    for (const k of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
      this.canvas.addEventListener(k, (e) => {
        if (e.pointerId === id) id = -1;
      });
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    // ボタンを押したあと、スペースキーでもう一度押されないように外す
    this.hud.root.addEventListener('pointerup', () => {
      const a = document.activeElement;
      if (a instanceof HTMLElement && this.hud.root.contains(a)) a.blur();
    });
    window.addEventListener('pointerdown', () => this.root.classList.remove('keys-on'), true);
    window.addEventListener('keydown', (e) => {
      // 四角い枠は、キーボードで動かしているときだけ出す
      if (e.key === 'Tab' || e.key.startsWith('Arrow')) this.root.classList.add('keys-on');
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const top = this.screens.at(-1);
      if (top) {
        if (e.key === 'Escape') top.querySelector<HTMLElement>('[data-back]')?.click();
        return;
      }
      const a = document.activeElement;
      const press = e.key === 'Enter' || e.key === ' ';
      if (press && a instanceof HTMLButtonElement && this.root.classList.contains('keys-on')) return;
      if (this.control?.key?.(e, stamp(e))) e.preventDefault();
    });
    // 文字入力のキーボードなどで画面がずれたら、元にもどす（clip が使えない古いブラウザのため）
    const home = (): void => {
      this.root.scrollTop = this.root.scrollLeft = 0;
      if (!(document.activeElement instanceof HTMLInputElement)) window.scrollTo(0, 0);
    };
    this.root.addEventListener('scroll', home);
    window.addEventListener('focusout', () => window.setTimeout(home, 60));
    // 大きさの変化は、つぎのコマの頭でまとめて反映する（途中で絵が消えて、ちらつかないように）
    window.addEventListener('resize', () => (this.sized = true));
    new ResizeObserver(() => (this.sized = true)).observe(this.root);
    document.addEventListener('visibilitychange', () => {
      this.audio.sleep(document.hidden);
      if (!document.hidden) return;
      this.play?.away();
      this.store.flush();
    });
    window.addEventListener('pagehide', () => this.store.flush());
    this.canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
  }

  get w(): number {
    return this.root.clientWidth || window.innerWidth;
  }
  get h(): number {
    return this.root.clientHeight || window.innerHeight;
  }

  private resize(): void {
    this.stage.resize(this.w, this.h);
    this.hud.gauge.size();
    this.control?.resize?.();
    this.fit();
  }

  // --- 画面 ---

  openScreen(el: HTMLElement): void {
    el.style.pointerEvents = 'auto';
    this.layer.append(el);
    this.screens.push(el);
    const main = el.querySelector<HTMLElement>('.btn.big, .btn.coral');
    main?.focus({ preventScroll: true });
    this.fit();
  }

  closeScreen(el: HTMLElement): void {
    const i = this.screens.indexOf(el);
    if (i >= 0) this.screens.splice(i, 1);
    el.classList.add('leaving');
    el.style.pointerEvents = 'none';
    window.setTimeout(() => el.remove(), 180);
    this.fit();
  }

  /** 画面の札が隠す分だけ、カメラの見せ方をずらす */
  private fit(): void {
    const top = this.screens.at(-1);
    const rig = this.stage.rig;
    rig.shift = 0;
    if (!top) return;
    if (top.dataset.title) {
      if (this.w > this.h) rig.shift = 0.23;
      return;
    }
    const panel = top.querySelector<HTMLElement>(top.dataset.closet ? '[data-panel]' : '.sheet');
    if (!panel || !(top.dataset.closet || top.dataset.low)) return;
    const r = panel.getBoundingClientRect();
    const wide = this.w > this.h;
    rig.bottom = wide ? 0.04 : Math.min(0.72, 1 - r.top / this.h);
    if (wide) rig.shift = (this.w - r.left) / this.w / 2;
  }

  /** 布でおおって、そのあいだに場面を入れかえる */
  async wipe(work: () => void | Promise<void>, heavy = false): Promise<void> {
    const first = this.boot;
    const el = first ?? (heavy ? this.busy : this.cover);
    if (heavy) el.classList.remove('off');
    else el.classList.add('on');
    await new Promise((r) => window.setTimeout(r, first ? 30 : heavy ? 360 : 140));
    await work();
    if (heavy) await this.stage.warm();
    // 1コマ目の重い準備が終わるまで、おおったままにする
    await this.clock.next();
    await this.clock.next();
    await this.clock.next();
    if (heavy) el.classList.add('off');
    else el.classList.remove('on');
    if (first) {
      this.boot = null;
      window.setTimeout(() => first.remove(), 400);
    }
  }

  toast(title: string, sub: string): void {
    this.toasts.push([title, sub]);
    if (!this.toastOn) this.nextToast();
  }
  private nextToast(): void {
    const t = this.toasts.shift();
    this.toastOn = t !== undefined;
    if (!t) return;
    this.audio.play('gift');
    this.note.replaceChildren(icon('star'), h('div', h('b', t[0]), h('span', t[1])));
    this.note.classList.add('on');
    window.setTimeout(() => {
      this.note.classList.remove('on');
      window.setTimeout(() => this.nextToast(), 380);
    }, 2600);
  }

  // --- パグ ---

  dress(look: Look, joy = false): void {
    const key = `${look.coat}/${look.hat}/${look.wear}`;
    if (key !== this.dressed) {
      this.dressed = key;
      this.stage.pug.setLook(look);
      const c = coatById(look.coat);
      const hex = (n: number): string => `#${n.toString(16).padStart(6, '0')}`;
      this.hud.gauge.skin(hex(c.coat), hex(c.mask));
    }
    if (joy) this.stage.pug.play('joy');
  }

  // --- 進行 ---

  /** タイトルの場面: ティーの横でおすわり */
  private async lounge(): Promise<void> {
    await this.wipe(() => {
      const st = this.stage;
      const def = HOLES[0]!;
      const t = st.load(def, 1, hourMood(), 0);
      st.aim = null;
      st.putt = null;
      st.wind = { yaw: 1.2, speed: 2 };
      st.placeBall(t.tee.x + 0.42, t.tee.z + 0.12, true);
      this.dress(this.store.data.look);
      this.sitAt(t.tee.x, t.tee.z);
      st.rig.bottom = 0.3;
      st.rig.go({ k: 'title', t: 0 }, true);
    }, true);
  }

  private sitAt(x: number, z: number): void {
    const p = this.stage.pug;
    p.lookTarget = null;
    p.root.position.set(x, this.stage.terrain.height(x, z), z);
    p.root.rotation.y = 0;
    p.play('sit');
  }

  async main(): Promise<never> {
    for (;;) {
      await this.lounge();
      await this.title();
    }
  }

  /** 練習で「ほかのホールへ」を選んだら、準備の画面から始める */
  private again = false;

  private async title(): Promise<void> {
    const st = this.stage;
    const d = this.store.data;
    for (;;) {
      this.audio.music('title');
      st.rig.go({ k: 'title', t: 0 });
      const pick = this.again ? 'play' : await titleScreen(this);
      if (pick === 'resume') {
        await this.round(d.round!);
        return;
      }
      if (pick === 'records') await recordsScreen(this);
      if (pick === 'how') await howScreen(this);
      if (pick === 'settings') await settingsScreen(this);
      if (pick === 'closet') await this.closet();
      if (pick === 'play') {
        for (;;) {
          const mode = this.again ? 'practice' : await modeScreen(this);
          this.again = false;
          if (!mode) break;
          const s = await setupScreen(this, mode);
          if (!s) continue;
          if (mode === 'cup') await cupIntro(this);
          await this.round(s);
          return;
        }
      }
    }
  }

  private async closet(): Promise<void> {
    const st = this.stage;
    const view = { k: 'closet' as const, yaw: 0.2, zoom: 1 };
    st.rig.go(view);
    let spin = 0;
    st.pug.play('idle');
    this.control = {
      drag: (dx) => {
        view.yaw -= (dx / Math.min(this.w, 700)) * 4.4;
        spin = 0;
      },
      frame: (dt) => {
        spin += dt;
        if (st.pug.playing === 'joy' && spin > 1.6) st.pug.play('idle');
      },
    };
    const dress = this.dress.bind(this);
    this.dress = (look, joy) => {
      spin = 0;
      dress(look, joy);
    };
    await closetScreen(this);
    this.dress = dress;
    this.control = null;
    st.pug.play('sit');
  }

  /** 1ラウンド。終わったらタイトルへ戻る */
  private async round(first: RoundState): Promise<void> {
    let s = first;
    const d = this.store.data;
    for (;;) {
      if (s.mode !== 'practice') d.round = s;
      this.store.save();
      const play = new Play(this, s);
      this.play = play;
      this.control = play;
      const end = await play.run();
      this.play = null;
      this.control = null;
      this.hud.show('none');
      this.dress(d.look);
      if (end !== 'done') {
        this.again = end === 'other';
        this.store.flush();
        return;
      }
      const result = onRound(d, s);
      d.round = null;
      this.store.flush();
      this.audio.music('result');
      await play.podium(result.rank === 1);
      const next = await roundResult(this, s, result);
      if (next !== 'again') return;
      const again: RoundState = newRound({ mode: s.mode as Mode, diff: s.diff, back: s.back, holes: s.holes, players: s.players, seed: Math.floor(Math.random() * 1e9), rivals: play.freshRivals() });
      s = again;
    }
  }

  // --- 毎フレーム ---

  start(): void {
    // 1秒に120コマの端末では2コマに1回だけ動かして、スマホの発熱と電池の減りをおさえる
    const saver = matchMedia('(pointer: coarse)').matches;
    let gap = 1 / 60;
    let before = 0;
    let n = 0;
    const tick = (now: number): void => {
      requestAnimationFrame(tick);
      const t = now / 1000;
      if (saver) {
        if (before && t > before && t - before < 0.05) gap += (t - before - gap) * 0.05;
        before = t;
        if (++n % Math.max(1, Math.floor(1 / 60 / gap + 0.15)) !== 0) return;
      }
      if (this.sized) {
        this.sized = false;
        this.resize();
      }
      const dt = this.last ? Math.min(0.25, Math.max(0, t - this.last)) : 1 / 60;
      this.last = t;
      const v = this.stage.rig.view;
      if (v.k === 'cheer' || v.k === 'title' || v.k === 'intro') v.t += Math.min(dt, 0.05);
      this.clock.step(Math.min(dt, 0.1));
      this.control?.frame?.(Math.min(dt, 0.1), t);
      this.stage.frame(dt);
    };
    requestAnimationFrame(tick);
  }

  hot(): unknown {
    return this.store.data;
  }
}
