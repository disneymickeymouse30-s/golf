import * as THREE from 'three';
import type { App, Control } from '../app';
import type { Sfx } from '../audio/sound';
import { CLUBS, PUTTER, PUTT_RANGES, lieFor } from '../core/clubs';
import { holeYards } from '../core/holes';
import { angleDelta, clamp, headingToDir, lerp, toYard } from '../core/math';
import { qualityOf, simulate, type Stroke } from '../core/physics';
import { dropPoint, headingTo, scoreName, toPar } from '../core/rules';
import type { Terrain } from '../core/terrain';
import type { ShotEvent, ShotResult, Surface } from '../core/types';
import { wearById } from '../render/pug/wear';
import { holeCard, holeResult, multiHole, pauseMenu, turnCard } from '../ui/screens';
import { Quit } from './clock';
import { caddieLine, clubShape, clubYards, firstAim, fullCarry, landing, needPower, pickRange, playsLike, rollPath } from './guide';
import { onHole, onShot } from './progress';
import { makeRivals } from './rivals';
import {
  MAX_TREATS, START_TREATS, finishTurn, flipOf, holeOf, limitOf, moodOf, nextHole, parOf, pinIndex, playerOf, startTurn, stirWind, totalToPar,
  type BallState, type Rival, type RoundState,
} from './round';
import { SWING_TUNE, Swing, type SwingTune } from './swing';

type Phase = 'none' | 'aim' | 'map' | 'swing' | 'watch';

/**
 * 画面に映ってから指が動くまでではなく、「映るまでの遅れ」と「触ってから届くまでの遅れ」の分。
 * これを引かないと、ぴったりで押しても必ず遅れの判定になる
 */
const LAG = 0.026;

const SURFACE_NAME: Record<Surface, string> = {
  tee: 'ティー', fairway: 'フェアウェイ', rough: 'ラフ', deep: 'ふかいラフ', bunker: 'バンカー', green: 'グリーン', fringe: 'カラー', water: '池', ob: 'OB',
};

/** ラウンドの進行。1打の流れは、構える → ゲージ → 飛ぶ → 反応 → 走る */
export class Play implements Control {
  private phase: Phase = 'none';
  private t!: Terrain;
  private loaded = -1;
  private swing: Swing | null = null;
  private club = 0;
  private range = 0;
  private yaw = 0;
  private spinX = 0;
  private spinY = 0;
  private treat = false;
  private surface: Surface = 'tee';
  private like = 0;
  private bend = 0;
  private need: number | null = null;
  private hit: { st: Stroke; r: ShotResult } | null = null;
  /** 早送りのために押された回数 */
  private taps = 0;
  private dirty = false;
  private needDirty = false;
  private needAt = 0;
  private nudges = 0;
  private nudgeAt = 0;
  private speech: string | null = null;
  private speechEnd = 0;
  private readonly head = { x: 0, y: 0 };
  private readonly look = new THREE.Vector3();
  private time = 0;
  /** はじめて遊ぶ人に、3つのタップの意味を出す回数 */
  private coach: number;

  constructor(
    private readonly app: App,
    readonly s: RoundState,
  ) {
    this.coach = app.store.data.tutorial ? 0 : 4;
  }

  // ------------------------------------------------------------ 全体の流れ

  async run(): Promise<'done' | 'quit' | 'other'> {
    const { s, app } = this;
    for (;;) {
      try {
        for (;;) {
          if (s.turn >= s.order.length) {
            if (!nextHole(s)) return 'done';
            this.persist();
          }
          await this.enter();
          await this.turn();
          const after = await this.close();
          if (after === 'quit') return 'other';
          if (after === 'retry') this.reset();
        }
      } catch (e) {
        if (!(e instanceof Quit)) throw e;
        this.leave();
        if (e.why === 'quit') return 'quit';
        this.reset();
      } finally {
        app.stage.aim = null;
        app.stage.putt = null;
      }
    }
  }

  /** 練習で、もう一度ティーから。風とピンの位置は新しくなる */
  private reset(): void {
    const s = this.s;
    s.turn = 0;
    s.ball = null;
    s.scores[0]![s.at] = null;
    s.treats = s.treats.map(() => START_TREATS);
    s.seed = Math.floor(Math.random() * 1e9);
    this.app.stage.setPin(this.t.pins[pinIndex(s, holeOf(s))]!);
  }

  private leave(): void {
    this.phase = 'none';
    this.swing = null;
    this.hit = null;
    this.app.hud.hush();
    this.app.hud.caddie(null);
    this.app.hud.show('none');
    this.app.stage.pug.swinging = false;
    this.app.stage.pug.charge = 0;
    this.speech = null;
  }

  private persist(): void {
    this.app.store.save();
  }

  freshRivals(): Rival[] {
    const s = this.s;
    return s.mode === 'cup' ? makeRivals(s.holes, s.diff, s.back, Math.floor(Math.random() * 1e9)) : [];
  }

  /** ホールに入る */
  private async enter(): Promise<void> {
    const { s, app } = this;
    const def = holeOf(s);
    app.hud.hush();
    app.hud.show('none');
    if (this.loaded !== s.at) {
      await app.wipe(() => {
        const st = app.stage;
        this.t = st.load(def, flipOf(s), moodOf(s, def), pinIndex(s, def));
        st.aim = null;
        st.putt = null;
        st.pug.lookTarget = null;
        app.dress(s.players[playerOf(s)]!.look);
        const at = s.ball ?? { x: this.t.tee.x, z: this.t.tee.z, tee: true };
        st.placeBall(at.x, at.z, at.tee);
        st.stance(headingTo(at, at.tee ? this.t.aim : st.rig.pin));
        st.pug.play('address');
        st.wind = s.wind;
        this.layout();
        this.zoomed = false;
        app.hud.mini.load(this.t, st.world!.pal, ...this.miniSize());
        if (s.ball) st.rig.go({ k: 'address', yaw: headingTo(at, st.rig.pin), putt: false, dist: 50 }, true);
        else st.rig.go({ k: 'intro', t: 0, total: 6 }, true);
      }, true);
      this.loaded = s.at;
    }
    app.audio.music(moodOf(s, def));
  }

  private miniSize(): [number, number] {
    const { w, h } = this.app;
    if (h < 520 && w > h) return [64, 104];
    return w >= 900 ? [92, 190] : [66, 138];
  }

  /** 1人が1ホールを打ち終えるまで */
  private async turn(): Promise<void> {
    const { s, app } = this;
    const st = app.stage;
    const p = playerOf(s);
    if (!s.ball) {
      if (s.turn === 0 && this.fresh()) await this.intro();
      if (s.mode === 'multi') {
        st.rig.go({ k: 'address', yaw: headingTo(this.t.tee, this.t.aim), putt: false, dist: 200 }, s.turn > 0);
        st.placeBall(this.t.tee.x, this.t.tee.z, true);
        st.stance(headingTo(this.t.tee, this.t.aim));
        app.dress(s.players[p]!.look);
        st.pug.play('wave');
        app.hud.show('none');
        await turnCard(app, s, p);
      }
      startTurn(s, this.t.tee);
      this.persist();
    }
    app.dress(s.players[p]!.look);
    st.ball.setAccent(this.accent());
    st.world!.flag.pull(false, true);
    const def = holeOf(s);
    app.hud.setHole(def.no, def.par, holeYards(def), s.back);
    let prev: BallState | null = null;
    while (!s.ball!.holed && s.ball!.strokes < limitOf(s)) {
      await this.approach(prev);
      prev = { ...s.ball! };
      await this.stroke();
    }
  }

  private introDone = -1;
  private fresh(): boolean {
    if (this.introDone === this.s.at) return false;
    this.introDone = this.s.at;
    return true;
  }

  private accent(): string {
    const s = this.s;
    const own = ['#e9614f', '#3f97c2', '#5da449', '#8d79c4'][playerOf(s)]!;
    return s.mode === 'multi' ? own : '#e9614f';
  }

  /** 空からのコース紹介 */
  private async intro(): Promise<void> {
    const { app, s } = this;
    const rig = app.stage.rig;
    const total = [0, 0, 0, 4.6, 6, 7][holeOf(s).par]!;
    const card = holeCard(s);
    app.cards.append(card);
    app.stage.world!.gallery.hooray(0.8);
    rig.go({ k: 'intro', t: 0, total }, true);
    this.watch(false);
    app.hud.show('intro');
    app.audio.play('start');
    const v = rig.view as { t: number };
    await app.clock.until(() => v.t >= total || (this.taps > 0 && v.t > 0.35));
    card.classList.add('leaving');
    card.style.transition = 'opacity .2s';
    card.style.opacity = '0';
    window.setTimeout(() => card.remove(), 220);
    this.phase = 'none';
  }

  // ------------------------------------------------------------ 打つ前

  /** ボールのところへ行って、構える */
  private async approach(prev: BallState | null): Promise<void> {
    const { s, app, t } = this;
    const st = app.stage;
    const b = s.ball!;
    const pin = st.rig.pin;
    const dist = Math.hypot(pin.x - b.x, pin.z - b.z);
    this.surface = b.tee ? 'tee' : t.surface(b.x, b.z);
    const direct = headingTo(b, pin);
    const moved = prev ? Math.hypot(b.x - prev.x, b.z - prev.z) : 0;
    st.world!.paws.show(0);
    st.world!.flag.pull(false);
    st.wind = s.wind;
    this.need = null;
    const first = firstAim(t, b, pin, this.surface, b.tee, () => app.clock.next());
    if (prev && moved > 12) {
      const [aim] = await Promise.all([first, this.runUp(b, direct)]);
      this.club = aim.club;
      this.yaw = aim.yaw;
    } else {
      const aim = await first;
      this.club = aim.club;
      this.yaw = aim.yaw;
    }
    if (this.club === PUTTER) this.readGreen();
    this.spinX = this.spinY = 0;
    this.treat = false;
    st.placeBall(b.x, b.z, b.tee);
    st.trail.fade(0);
    st.trail.hide();
    st.pug.lookTarget = null;
    st.pug.swing = 0;
    st.pug.swinging = false;
    st.pug.rest = 1;
    st.stance(this.yaw);
    st.pug.setClub(clubShape(this.club));
    st.pug.play('address');
    const rig = st.rig;
    const close = prev !== null && moved <= 12 && Math.abs(angleDelta(prev ? headingTo(prev, pin) : 0, this.yaw)) < 1.2;
    rig.bottom = this.cover();
    rig.go({ k: 'address', yaw: this.yaw, putt: this.surface === 'green', dist }, !(close || prev === null || moved > 12));
    app.hud.setSpin(0, 0);
    app.hud.setPutt(this.club === PUTTER);
    this.chart(dist);
    this.dirty = this.needDirty = true;
  }

  private zoomed = false;
  /** 地図は、グリーンの上ではカップのまわりだけを大きく見せる */
  private chart(dist: number): void {
    const green = this.surface === 'green';
    if (!green && !this.zoomed) return;
    const st = this.app.stage;
    const b = this.s.ball!;
    const pin = st.rig.pin;
    this.zoomed = green;
    this.app.hud.mini.load(this.t, st.world!.pal, ...this.miniSize(), green ? { x: (b.x + pin.x) / 2, z: (b.z + pin.z) / 2, yaw: headingTo(b, pin), r: dist * 0.62 + 1.6 } : undefined);
  }

  /** グリーンの傾きを読んで、目盛りを決める */
  private readGreen(): void {
    const b = this.s.ball!;
    const pin = this.app.stage.rig.pin;
    const dist = Math.hypot(pin.x - b.x, pin.z - b.z);
    this.like = playsLike(this.t, b, pin);
    this.range = pickRange(this.s.diff === 'easy' ? this.like : dist * 1.06);
    const yaw = headingTo(b, pin);
    // まっすぐ打ったら、カップの横でどれだけずれるか
    const r = simulate(this.t, b, { club: PUTTER, puttRange: 4, yaw, power: clamp(this.like / PUTT_RANGES[4]!, 0.01, 1), timing: 0, spinX: 0, spinY: 0, treat: false, seed: 1 }, { wind: null, pin: null, noFlag: true, light: false, maxTime: 30 });
    const d = headingToDir(yaw);
    let side = 0;
    for (let i = 0; i < r.count; i++) {
      const x = r.samples[i * 4 + 1]! - b.x;
      const z = r.samples[i * 4 + 3]! - b.z;
      side = x * -d.z + z * d.x;
      if (x * d.x + z * d.z >= dist) break;
    }
    this.bend = side;
  }

  /** 四つ足で、つぎのボールまで走る */
  private async runUp(b: BallState, yaw: number): Promise<void> {
    const { app, t } = this;
    const st = app.stage;
    const d = headingToDir(yaw);
    // ボールの横の、構える位置へ向かう
    const gx = b.x - Math.cos(yaw) * 0.66;
    const gz = b.z - Math.sin(yaw) * 0.66;
    const from = 7.5;
    st.placeBall(b.x, b.z, false);
    st.trail.hide();
    st.pug.lookTarget = null;
    st.pug.play('run');
    st.pug.runSpeed = 1;
    const put = (u: number): void => {
      const k = from * (1 - u);
      const x = gx - d.x * k;
      const z = gz - d.z * k;
      st.pug.faceTravel(x, t.height(x, z), z, yaw);
    };
    put(0);
    st.rig.bottom = 0.05;
    st.rig.go({ k: 'run', yaw }, true);
    this.watch(false);
    let step = 0;
    await app.clock.tween(1.25, (u) => {
      put(u);
      if (this.app.clock.now > step) {
        step = this.app.clock.now + 0.1;
        app.audio.play('step', { power: 0.3 + 0.7 * u });
        if (Math.random() < 0.4) st.fx.spray({ kind: 'cotton', n: 2, at: st.pug.root.position, spread: 0.1, up: 0.5, out: 0.4, size: 0.11, grow: 1.6, life: 0.45, g: 0.6, drag: 2, colors: [0xffffff] });
      }
      if (this.taps > 0) put(1);
    });
    this.phase = 'none';
  }

  /** ねらって、ゲージを回して、打つところまで待つ */
  private async stroke(): Promise<void> {
    const { s, app } = this;
    const p = playerOf(s);
    const b = s.ball!;
    const pin = app.stage.rig.pin;
    const dist = Math.hypot(pin.x - b.x, pin.z - b.z);
    app.hud.setStroke(b.strokes + 1, toPar(totalToPar(s, p)), s.mode === 'multi' ? s.players[p]!.name : null);
    app.hud.setPin(dist, this.t.height(pin.x, pin.z) - this.t.height(b.x, b.z), this.surface === 'green');
    app.hud.setTreat(s.treats[p]!, false);
    this.tune();
    this.hit = null;
    this.toAim();
    this.advise(dist);
    await app.clock.until(() => this.hit !== null);
    await this.flight();
  }

  private advise(dist: number): void {
    const { s, app, t } = this;
    const pin = app.stage.rig.pin;
    const b = s.ball!;
    if (this.coach > 0 && b.tee && b.strokes === 0) {
      app.hud.caddie('左右にドラッグで ねらいを決めて、しっぽを3回タップ！');
      return;
    }
    if (!app.store.data.settings.caddie) {
      app.hud.caddie(null);
      return;
    }
    if (b.strokes === limitOf(s) - 1) {
      app.hud.caddie('これが さいごの1打だよ。がんばって！');
      return;
    }
    app.hud.caddie(
      caddieLine({
        surface: this.surface, dist, rise: t.height(pin.x, pin.z) - t.height(b.x, b.z), wind: s.wind, yaw: this.yaw, tee: b.tee,
        reachable: this.club === PUTTER || fullCarry(this.club, this.surface, false) > dist * 0.95, bend: this.bend, like: this.like, strokes: b.strokes,
      }),
    );
  }

  /** 画面が裏に回ったら、ゲージを止めて構えに戻す */
  away(): void {
    if (this.phase === 'swing') this.toAim();
  }

  settingsChanged(): void {
    if (!this.app.store.data.settings.caddie) this.app.hud.caddie(null);
  }

  private currentTune(): SwingTune {
    const t = SWING_TUNE[this.s.diff];
    // はじめの何打かは、ゆっくり動かす
    return this.coach > 1 ? { up: t.up * 0.72, down: t.down * 0.72, perfect: t.perfect * 1.2, miss: t.miss * 1.2 } : t;
  }
  private tune(): void {
    const t = this.currentTune();
    this.app.hud.gauge.tune(t.perfect * t.down, t.miss * t.down);
  }

  private toAim(): void {
    this.phase = 'aim';
    this.swing = null;
    this.app.stage.pug.charge = 0;
    this.app.stage.pug.swinging = false;
    this.app.hud.show('aim');
    this.dirty = true;
  }

  // ------------------------------------------------------------ 操作

  /** しっぽゲージを押した */
  start(t: number): void {
    if (this.phase === 'map') this.toggleMap();
    if (this.phase !== 'aim') return;
    this.app.hud.togglePad(false);
    this.swing = new Swing(this.currentTune(), this.app.store.data.settings.autoHit ? Math.random : null);
    this.swing.begin(t);
    this.phase = 'swing';
    this.refreshNeed();
    this.app.hud.show('swing');
    this.app.audio.play('start');
    this.app.stage.pug.swinging = true;
  }

  press(t: number): boolean {
    if (this.phase === 'swing') {
      const sw = this.swing!;
      const before = sw.phase;
      if (sw.tap(t - LAG)) this.strike();
      else if ((before === 'up' || before === 'fall') && sw.phase !== before) {
        this.app.audio.play('set');
        // ヒュッという音が、インパクトのすこし前に一番大きくなるように
        if (this.club !== PUTTER) this.app.audio.play('swing', { power: sw.power, delay: Math.max(0, sw.hitTime - t + LAG - 0.24) });
        this.buzz(8);
      }
      return true;
    }
    if (this.phase === 'watch') {
      this.taps++;
      return true;
    }
    return false;
  }

  drag(dx: number, _dy: number, x: number, y: number): void {
    if (this.app.hud.padOpen) this.app.hud.togglePad(false);
    if (this.phase === 'map') {
      const p = this.app.stage.pick(x, y);
      const b = this.s.ball!;
      if (p && Math.hypot(p.x - b.x, p.z - b.z) > 3) this.setYaw(headingTo(b, p));
      return;
    }
    if (this.phase !== 'aim') return;
    const wide = (this.surface === 'green' ? 15 : 34) * (Math.PI / 180);
    this.setYaw(this.yaw + (dx / Math.min(this.app.w, 900)) * wide);
  }

  nudge(d: number): void {
    if (this.phase !== 'aim' && this.phase !== 'map') return;
    // 押しつづけると、だんだん速く動く
    this.nudges = this.time - this.nudgeAt < 0.2 ? this.nudges + 1 : 0;
    this.nudgeAt = this.time;
    const k = Math.min(5, 1 + Math.max(0, this.nudges - 4) * 0.16);
    this.setYaw(this.yaw + d * k * (this.surface === 'green' ? 0.0017 : 0.0052));
  }

  private setYaw(y: number): void {
    this.yaw = angleDelta(0, y);
    const st = this.app.stage;
    const v = st.rig.view;
    if (v.k === 'address') v.yaw = this.yaw;
    st.stance(this.yaw);
    this.dirty = this.needDirty = true;
  }

  changeClub(d: number): void {
    if (this.phase !== 'aim' && this.phase !== 'map') return;
    const green = this.surface === 'green';
    const fringe = this.surface === 'fringe' || this.surface === 'fairway';
    const pin = this.app.stage.rig.pin;
    const b = this.s.ball!;
    const near = Math.hypot(pin.x - b.x, pin.z - b.z) < 42;
    if (this.club === PUTTER) {
      // パターのときは、強さの目盛りを切りかえる。大きい方が上
      const r = this.range - d;
      if (r >= 0 && r < PUTT_RANGES.length) this.range = r;
      else if (!green && d < 0) this.club = PUTTER - 1;
      else return this.app.audio.play('no');
    } else {
      const top = b.tee ? 0 : 1;
      const end = green || (fringe && near) ? PUTTER : PUTTER - 1;
      const c = this.club + d;
      if (c < top || c > end) return this.app.audio.play('no');
      this.club = c;
      if (c === PUTTER) this.readGreen();
    }
    if (this.club === PUTTER) this.treat = false;
    this.app.hud.setPutt(this.club === PUTTER);
    this.app.hud.setTreat(this.s.treats[playerOf(this.s)]!, this.treat);
    this.app.stage.pug.setClub(clubShape(this.club));
    this.app.audio.play('club');
    this.dirty = this.needDirty = true;
  }

  setSpin(x: number, y: number): void {
    this.spinX = x;
    this.spinY = y;
    this.dirty = this.needDirty = true;
  }

  toggleTreat(): void {
    if (this.phase !== 'aim' && this.phase !== 'map') return;
    const n = this.s.treats[playerOf(this.s)]!;
    if (this.club === PUTTER || (n <= 0 && !this.treat)) return this.app.audio.play('no');
    this.treat = !this.treat;
    this.app.hud.setTreat(n, this.treat);
    this.app.audio.play(this.treat ? 'bark' : 'tap');
    if (this.treat) this.speak('ブヒッ！', 1);
    this.dirty = this.needDirty = true;
  }

  toggleMap(): void {
    const { app, s } = this;
    const rig = app.stage.rig;
    const b = s.ball;
    if (!b) return;
    const pin = rig.pin;
    const dist = Math.hypot(pin.x - b.x, pin.z - b.z);
    if (this.phase === 'aim') {
      this.phase = 'map';
      app.hud.show('map');
      rig.bottom = app.w > app.h ? 0.1 : 0.14;
      rig.top = 0.12;
      rig.go({ k: 'map', yaw: headingTo(b, pin), target: { x: pin.x, z: pin.z } });
      app.audio.play('tap');
    } else if (this.phase === 'map') {
      rig.bottom = this.cover();
      rig.top = 0.08;
      rig.go({ k: 'address', yaw: this.yaw, putt: this.surface === 'green', dist });
      app.audio.play('tap');
      this.toAim();
    }
  }

  async pause(): Promise<void> {
    if (this.phase === 'map') this.toggleMap();
    if (this.phase !== 'aim') return;
    this.phase = 'none';
    this.app.audio.play('tap');
    this.app.hud.togglePad(false);
    const pick = await pauseMenu(this.app, this.s);
    if (pick === 'quit' || pick === 'redo') {
      this.app.clock.abort(pick);
      return;
    }
    this.phase = 'aim';
    this.tune();
  }

  key(e: KeyboardEvent, t: number): boolean {
    const k = e.key;
    if (k === ' ' || k === 'Enter') {
      if (e.repeat) return true;
      if (this.phase === 'swing' || this.phase === 'watch') this.press(t);
      else this.start(t);
      return true;
    }
    if (k === 'Escape') {
      if (this.app.hud.padOpen) this.app.hud.togglePad(false);
      else if (this.phase === 'map') this.toggleMap();
      else void this.pause();
      return true;
    }
    if (this.phase !== 'aim' && this.phase !== 'map') return false;
    switch (k) {
      case 'ArrowLeft':
      case 'ArrowRight':
        this.nudge((k === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 0.3 : 1));
        return true;
      case 'ArrowUp':
      case 'ArrowDown':
        this.changeClub(k === 'ArrowUp' ? -1 : 1);
        return true;
      case 'm':
      case 'M':
        if (!e.repeat) this.toggleMap();
        return true;
      case 's':
      case 'S':
        if (!e.repeat && this.club !== PUTTER) this.app.hud.togglePad();
        return true;
      case 't':
      case 'T':
        if (!e.repeat) this.toggleTreat();
        return true;
      default:
        return false;
    }
  }

  // ------------------------------------------------------------ 打った

  private strike(): void {
    const { s, app, t } = this;
    const sw = this.swing!;
    const b = s.ball!;
    const p = playerOf(s);
    const putt = this.club === PUTTER;
    const st: Stroke = {
      club: this.club, puttRange: this.range, yaw: this.yaw, power: sw.power, timing: sw.timing,
      spinX: putt ? 0 : this.spinX, spinY: putt ? 0 : this.spinY, treat: !putt && this.treat, seed: (s.seed + s.shots * 7919 + 13) >>> 0,
    };
    const from = { x: b.x, z: b.z };
    const r = simulate(t, from, st, { wind: s.wind, pin: app.stage.rig.pin, noFlag: putt });
    const perfect = qualityOf(st.timing) === 'perfect';
    this.hit = { st, r };
    this.phase = 'none';

    // 結果はこの瞬間に決まる。演出の前に記録するので、途中で閉じても打ち直しにならない
    b.strokes++;
    if (this.surface === 'green') b.putts++;
    if (this.surface === 'bunker') b.sandAt = b.strokes;
    if (st.treat && !perfect) s.treats[p]!--;
    const y = s.tally[p]!;
    if (perfect) y.perfect++;
    if (!putt && r.end !== 'ob' && r.end !== 'water') y.longest = Math.max(y.longest, toYard(r.total));
    if (putt && r.end === 'cup') y.longestPutt = Math.max(y.longestPutt, r.total);
    const got = s.mode === 'multi' ? [] : onShot(app.store.data, s, this.club, r, perfect);
    switch (r.end) {
      case 'cup':
        b.holed = true;
        break;
      case 'rest':
        b.x = r.pos.x;
        b.z = r.pos.z;
        b.tee = false;
        break;
      case 'water': {
        const d = dropPoint(t, from, r);
        b.strokes++;
        b.penalty++;
        b.x = d.x;
        b.z = d.z;
        b.tee = b.tee && Math.hypot(d.x - from.x, d.z - from.z) < 0.01;
        break;
      }
      case 'ob':
        b.strokes++;
        b.penalty++;
        break;
    }
    stirWind(s);
    if (this.coach > 0 && --this.coach === 0) app.store.data.tutorial = true;
    this.persist();
    this.got.push(...got);
  }
  private got: string[] = [];

  private watch(skippable = true): void {
    this.phase = 'watch';
    this.taps = 0;
    this.app.hud.show('watch');
    this.app.hud.canSkip(skippable);
  }

  /** sec 秒待つ。タップで飛ばせる */
  private async beat(sec: number): Promise<void> {
    const n = this.taps;
    const at = this.app.clock.now + sec;
    await this.app.clock.until(() => this.app.clock.now >= at || this.taps > n);
  }

  private buzz(ms: number | number[]): void {
    if (!this.app.store.data.settings.vibrate) return;
    try {
      navigator.vibrate?.(ms);
    } catch {
      // 使えない端末では何もしない
    }
  }

  private speak(text: string, sec: number): void {
    this.speech = text;
    this.speechEnd = this.app.clock.now + sec;
  }

  /** ボールが止まるまで見送って、反応する */
  private async flight(): Promise<void> {
    const { s, app } = this;
    const st = app.stage;
    const { st: stroke, r } = this.hit!;
    const b = s.ball!;
    const putt = stroke.club === PUTTER;
    const q = qualityOf(stroke.timing);
    const perfect = q === 'perfect';
    const from = { x: st.ball.pos.x, z: st.ball.pos.z };
    const away = Math.hypot(st.rig.pin.x - from.x, st.rig.pin.z - from.z);
    st.aim = null;
    st.putt = null;
    st.world!.paws.show(0);
    st.world!.peg.visible = st.world!.peg.visible && !putt;
    // パットは、打った瞬間に旗を抜いてもらう
    if (putt) st.world!.flag.pull(true);
    app.hud.caddie(null);
    this.watch(false);

    // インパクト
    const kind = CLUBS[stroke.club]!.kind;
    const hitSound: Sfx = q === 'miss' ? 'duff' : kind === 'putter' ? 'putt' : kind;
    app.audio.play(hitSound, { power: stroke.power, surface: this.surface });
    st.impact(perfect, stroke.power, putt);
    if (this.surface === 'bunker') {
      const at = st.ball.pos.clone();
      st.fx.spray({ kind: 'sand', n: 34, at, spread: 0.12, up: 3.4, out: 1.3, dir: { ...headingToDir(stroke.yaw), k: 1.6 }, size: 0.06, life: 1, g: 8, colors: [st.world!.pal.sand, st.world!.pal.sand2], floor: at.y - 0.02 });
      app.audio.play('sand', { power: 1 });
    }
    if (perfect) {
      st.hitStop = putt ? 0.05 : 0.1;
      if (!putt) st.rig.kick(0.05 + 0.05 * stroke.power);
      app.audio.play('perfect', { power: stroke.power });
      app.audio.play('snort', { delay: 0.05 });
      app.hud.shout('ブヒット！', 'perfect', putt ? 0.8 : 1.1);
      this.buzz([18, 30, 26]);
    } else {
      this.buzz(14);
      if (q === 'miss') app.hud.shout(putt ? 'よろっ…' : 'ダフった！', 'miss', 1);
      else if (q === 'good') app.hud.shout('ナイス！', 'good', 0.7);
      else app.hud.shout(stroke.timing < 0 ? 'はやい！' : 'おそい！', stroke.timing < 0 ? 'early' : 'late', 0.9);
    }

    let over = false;
    const color = perfect ? 0xffb52e : stroke.treat ? 0xff8f3c : [0xff6f5b, 0x49a8dc, 0x6fc05a, 0xa78be0][s.mode === 'multi' ? playerOf(s) : 0]!;
    st.play(r, putt, color, (e) => this.event(e), () => (over = true));
    const pug = st.pug;
    pug.swinging = true;
    pug.rest = 0;
    pug.lookTarget = this.look;
    const amp = pug.swingAmp;
    void app.clock.tween(putt ? 0.34 : 0.26, (u) => {
      pug.swing = -(1 - (1 - u) ** 2.2) * (putt ? 0.8 : 1);
      pug.swingAmp = amp;
    }).catch(() => undefined);
    await app.clock.wait(putt ? 0.16 : 0.1);
    st.follow(stroke.yaw);
    if (!putt) st.rig.flip();
    app.hud.canSkip(r.duration > 2.4);

    let shown = 0;
    let posed = false;
    await app.clock.until(() => {
      if (!posed && st.shotTime > (putt ? 1.1 : 0.85)) {
        posed = true;
        if (!putt) pug.play('watch');
      }
      if (this.taps !== shown) {
        shown = this.taps;
        if (shown === 1) st.hurry(4);
        else st.finish();
      }
      return over;
    });
    app.hud.canSkip(false);
    st.hurry(1);

    // 結果のひとこと
    for (const id of this.got.splice(0)) app.toast(wearById(id)?.name ?? id, 'きせかえに入ったよ');
    if (r.end === 'cup') return;
    const pin = st.rig.pin;
    const left = Math.hypot(r.pos.x - pin.x, r.pos.z - pin.z);
    if (r.end === 'water') return this.mishap('flop', 'ぼちゃん…', '池に入った', '1打たして、手前から打とう');
    if (r.end === 'ob') return this.mishap('sad', 'しょんぼり…', 'OB', '1打たして、もういちど ここから');
    const near = left < 10 ? `${left.toFixed(1)}m` : r.surface === 'green' ? `${Math.round(left)}m` : `${Math.round(toYard(left))}y`;
    if (putt) {
      const close = left < 0.5;
      app.hud.say(close ? 'おしい！' : `あと ${near}`, '', 1);
      if (close) app.audio.play('aww');
      await this.beat(0.75);
    } else {
      const great = r.surface === 'green' && left < 4.5 && away > 30;
      const on = r.surface === 'green' && this.surface !== 'green';
      app.hud.say(`${Math.round(toYard(r.total))}y`, `${SURFACE_NAME[r.surface]} ・ のこり ${near}`, 1.9);
      if (great) {
        app.hud.shout('ベタピン！', 'good', 1.2);
        st.world!.gallery.hooray(1);
        app.audio.play('cheer', { power: 1 });
      } else if (on) {
        app.hud.shout(b.strokes === 1 && holeOf(s).par === 3 ? 'ワンオン！' : 'ナイスオン！', 'good', 1.1);
        st.world!.gallery.hooray(0.6);
        app.audio.play('cheer', { power: 0.6 });
      }
      await this.beat(great || on ? 1.5 : 1.15);
    }
    this.phase = 'none';
  }

  /** 弾む・水に落ちるなど、途中の出来事 */
  private event(e: ShotEvent): void {
    const { app } = this;
    const st = app.stage;
    if (e.type === 'bounce' && e.power < 0.7) return;
    st.burst(e);
    const power = clamp(e.power / 14, 0.1, 1);
    switch (e.type) {
      case 'bounce':
        app.audio.play(e.surface === 'bunker' ? 'sand' : 'bounce', { power, surface: e.surface });
        break;
      case 'splash':
        app.audio.play('splash');
        app.audio.play('aww', { delay: 0.35 });
        break;
      case 'cup':
        app.audio.play('cup');
        app.audio.play('cheer', { power: 1, delay: 0.15 });
        st.world!.gallery.hooray(1.3);
        this.buzz([20, 40, 60]);
        break;
      case 'lip':
        app.audio.play('lip');
        break;
      case 'leaf':
        app.audio.play('leaf');
        break;
      case 'trunk':
        app.audio.play('trunk', { power });
        break;
      case 'pole':
        app.audio.play('pole');
        st.world!.gallery.hooray(0.5);
        app.hud.shout('カコン！', 'good', 0.8);
        break;
      case 'roll':
        break;
    }
  }

  /** 池・OB。パグががっかりする */
  private async mishap(anim: 'flop' | 'sad', words: string, main: string, sub: string): Promise<void> {
    const { app } = this;
    const st = app.stage;
    await this.beat(0.55);
    st.pug.lookTarget = null;
    st.pug.play(anim);
    st.rig.bottom = 0.05;
    st.rig.go({ k: 'cheer', yaw: st.pug.root.rotation.y + 0.25, t: 0 }, true);
    app.audio.play('whine', { delay: 0.25 });
    app.hud.say(main, sub, 2.2);
    this.speak(words, 2);
    st.fx.spray({ kind: 'sweat', n: 4, at: st.pug.root.position.clone().setY(st.pug.root.position.y + 0.95), up: 1.1, out: 0.7, size: 0.1, life: 0.9, g: 3, colors: [0x9fdcf5] });
    await this.beat(2.1);
    this.speech = null;
    this.phase = 'none';
  }

  // ------------------------------------------------------------ ホールの終わり

  private async close(): Promise<'next' | 'retry' | 'quit'> {
    const { s, app } = this;
    const d = app.store.data;
    const b = s.ball!;
    const p = playerOf(s);
    const at = s.at;
    const par = parOf(s, at);
    const gaveUp = !b.holed;
    const sand = b.sandAt;
    const { score, more } = finishTurn(s, gaveUp);
    const diff = score.strokes - par;
    if (!gaveUp && diff <= -1) s.treats[p] = Math.min(MAX_TREATS, s.treats[p]! + 1);
    const got = s.mode === 'multi' ? [] : onHole(d, s, at, score, sand);
    this.persist();

    await this.celebrate(gaveUp ? 9 : diff, gaveUp ? 'ギブアップ' : scoreName(score.strokes, par), score.strokes === 1);
    const last = s.at + 1 >= s.holes.length;
    app.hud.show('none');
    let after: 'next' | 'retry' | 'quit' = 'next';
    if (s.mode === 'multi') {
      if (!more) after = (await multiHole(app, s, last)) ?? 'next';
    } else after = (await holeResult(app, s, p, score, last, got)) ?? 'next';
    this.leave();
    return after;
  }

  /** カップの横で、スコアに合わせた喜び方をする */
  private async celebrate(diff: number, name: string, ace: boolean): Promise<void> {
    const { app, t } = this;
    const st = app.stage;
    const pug = st.pug;
    const pin = st.rig.pin;
    this.watch(false);
    if (this.hit) await this.beat(0.55);
    const d = headingToDir(this.yaw);
    // 旗が画面の右はしに小さく入る位置
    const x = pin.x - d.x * 3 + d.z * 0.95;
    const z = pin.z - d.z * 3 - d.x * 0.95;
    pug.lookTarget = null;
    pug.swing = 0;
    pug.swinging = false;
    pug.charge = 0;
    pug.root.position.set(x, t.height(x, z), z);
    // 旗を背にして、打ってきた方を向く
    pug.root.rotation.y = -this.yaw;
    pug.play(diff <= -1 ? 'party' : diff === 0 ? 'joy' : diff === 1 ? 'nod' : 'sad');
    st.hideBall(true);
    st.trail.hide();
    st.world!.flag.pull(false, true);
    st.rig.bottom = 0.05;
    // 横長の画面では、左に出る文字のぶんだけパグを右へ
    st.rig.shift = app.w > app.h ? -0.09 : 0;
    st.rig.go({ k: 'cheer', yaw: pug.root.rotation.y + 0.22, t: 0 }, true);
    app.hud.show('party');
    app.hud.shout(name, diff <= 0 ? 'score' : diff === 1 ? 'soso' : 'bad', 2.3);
    app.audio.play(ace || diff <= -2 ? 'eagle' : diff === -1 ? 'birdie' : diff === 0 ? 'par' : diff === 1 ? 'bogey' : 'bad');
    if (diff <= 0) app.audio.play('bark', { delay: 0.5 });
    this.speak(ace || diff <= -2 ? 'ブヒーーッ！！' : diff === -1 ? 'やったー！' : diff === 0 ? 'ブヒッ！' : diff === 1 ? 'ドンマイ！' : 'つぎ がんばる…', 2.2);
    if (diff <= 0) {
      const at = pug.root.position.clone();
      at.y += 0.25;
      st.confetti(at, ace || diff <= -2 ? 1.8 : diff === -1 ? 1.2 : 0.35);
      st.world!.gallery.hooray(diff <= -1 ? 1.5 : 0.9);
      if (diff <= -1)
        void (async () => {
          for (let i = 0; i < (diff <= -2 ? 3 : 1); i++) {
            await app.clock.wait(0.8);
            st.confetti(at, 1);
          }
        })().catch(() => undefined);
    }
    await this.beat(0.6);
    await this.beat(1.9);
    st.rig.shift = 0;
    this.speech = null;
    app.hud.hush();
    this.phase = 'none';
  }

  /** ラウンドの終わりの場面 */
  async podium(win: boolean): Promise<void> {
    const { app } = this;
    const st = app.stage;
    if (!st.world) return;
    if (this.loaded !== this.s.at) return;
    st.pug.play(win ? 'party' : 'wave');
    if (win) {
      app.audio.play('win');
      const at = st.pug.root.position.clone();
      at.y += 0.25;
      st.confetti(at, 2);
    }
  }

  // ------------------------------------------------------------ 画面の更新

  /** 下のパネルが隠す割合 */
  private cover(): number {
    const { app } = this;
    if (app.w > app.h) return 0.06;
    return clamp(1 - (app.hud.gaugeTop + 8) / app.h, 0.18, 0.42);
  }

  private layout(): void {
    this.app.stage.rig.bottom = this.cover();
  }

  resize(): void {
    this.app.hud.mini.load(this.t, this.app.stage.world!.pal, ...this.miniSize());
    this.zoomed = false;
    if (this.s.ball) this.chart(Math.hypot(this.app.stage.rig.pin.x - this.s.ball.x, this.app.stage.rig.pin.z - this.s.ball.z));
    if (this.phase === 'aim' || this.phase === 'swing') this.layout();
    this.dirty = true;
  }

  private refreshNeed(): void {
    const b = this.s.ball!;
    const pin = this.app.stage.rig.pin;
    this.need = needPower(this.t, b, pin, { club: this.club, puttRange: this.range, yaw: this.yaw, spinX: this.spinX, spinY: this.spinY, treat: this.treat }, this.surface, this.s.diff);
    this.needDirty = false;
    this.needAt = this.time;
  }

  /** ねらいが変わったときの、目安の線・数字の描きなおし */
  private refresh(): void {
    const { s, app, t } = this;
    const st = app.stage;
    const b = s.ball!;
    const pin = st.rig.pin;
    const dist = Math.hypot(pin.x - b.x, pin.z - b.z);
    this.dirty = false;
    const info = app.hud.gauge.info;
    info.treat = this.treat;
    info.need = this.need;
    const lie = lieFor(this.surface, this.club);
    if (this.club === PUTTER) {
      const range = PUTT_RANGES[this.range]!;
      info.full = range;
      info.unit = 'm';
      st.aim = null;
      st.world!.paws.show(s.diff === 'hard' ? 0.55 : 1);
      app.hud.setClub('パター', `${range}m`, SURFACE_NAME[this.surface], '', this.surface);
      const d = headingToDir(this.yaw);
      if (s.diff === 'easy') {
        const path = rollPath(t, b, pin, { puttRange: this.range, yaw: this.yaw, power: clamp(this.need ?? 1, 0.02, 1) });
        st.putt = path.pts;
        st.puttLine.color(path.drops ? 0xffd23f : 0xffffff);
      } else {
        const L = s.diff === 'normal' ? Math.min(dist, 2.6) : 0.9;
        st.putt = [b.x + d.x * 0.15, b.z + d.z * 0.15, b.x + d.x * L, b.z + d.z * L];
        st.puttLine.color(0xffffff);
      }
      return;
    }
    const y = clubYards(this.club, this.surface, this.treat);
    info.full = y;
    info.unit = 'y';
    st.putt = null;
    st.world!.paws.show(this.surface === 'green' ? 1 : 0);
    const range = lie.max < 0.99 ? `${Math.round(lie.min * 100)}〜${Math.round(lie.max * 100)}%` : '';
    app.hud.setClub(CLUBS[this.club]!.name, `${y}y`, SURFACE_NAME[this.surface], range, this.surface);
    const l = landing(t, b, { club: this.club, yaw: this.yaw, spinX: this.spinX, spinY: this.spinY, treat: this.treat, seed: 1 });
    const len = Math.hypot(l.x - b.x, l.z - b.z);
    st.aim = { pts: [b.x, b.z, l.x, l.z], spacing: Math.max(1, len / 42), hoop: { x: l.x, z: l.z } };
  }

  frame(dt: number, now: number): void {
    const { app } = this;
    const st = app.stage;
    this.time = now;
    const pug = st.pug;
    const aiming = this.phase === 'aim' || this.phase === 'map';

    if (aiming) {
      if (this.needDirty && now - this.needAt > 0.11) {
        this.refreshNeed();
        this.dirty = true;
      }
      if (this.dirty) this.refresh();
    }

    if (this.phase === 'swing') {
      const sw = this.swing!;
      const hit = sw.update(now);
      const putt = this.club === PUTTER;
      pug.swing = sw.lift;
      pug.swingAmp = putt ? lerp(0.16, 0.34, sw.power || sw.pos) : 1;
      pug.charge = sw.phase === 'up' || sw.phase === 'fall' ? sw.pos : Math.max(0, pug.charge - dt * 4);
      pug.rest = sw.phase === 'down' ? clamp((sw.pos / sw.power) * 2, 0, 1) : 1;
      if (hit) this.strike();
      else if (sw.phase === 'cancel') {
        app.audio.play('no');
        this.toAim();
      }
    } else if (this.phase === 'none' && this.hit === null) pug.charge = 0;
    if (this.hit) pug.charge = Math.max(0, pug.charge - dt * 5);

    // ゲージ
    if (aiming || this.phase === 'swing' || this.phase === 'none') {
      const ph = this.swing?.phase;
      let hint = 'タップ！';
      if (this.phase === 'swing') hint = ph === 'up' || ph === 'fall' ? (this.need !== null && this.need <= 1 ? '旗で！' : 'つよさで！') : 'ハートで！';
      if (this.phase === 'swing' && app.store.data.settings.autoHit && ph !== 'up' && ph !== 'fall') hint = 'おまかせ';
      app.hud.gauge.draw(this.phase === 'swing' ? this.swing : null, now, hint, this.coach > 0);
    }

    // 風と地図
    const v = st.rig.view;
    const face = v.k === 'map' ? st.rig.mapYaw : v.k === 'address' || v.k === 'flight' ? v.yaw : this.yaw;
    // 飛んでいるあいだは、打ったときの風のまま
    app.hud.setWind(st.wind.speed, st.wind.yaw, face);
    if (this.phase === 'aim' && this.s.ball) {
      const h = st.aim?.hoop ?? null;
      app.hud.mini.draw(this.s.ball, st.rig.pin, h, this.club === PUTTER ? null : this.yaw, st.putt);
    }

    // 打球を目で追う
    this.look.copy(st.ball.pos);
    if (this.phase === 'watch' && st.busy) {
      const pin = st.rig.pin;
      const green = this.club === PUTTER;
      app.hud.setPin(Math.hypot(pin.x - st.ball.pos.x, pin.z - st.ball.pos.z), 0, green);
    }

    // ふきだし
    if (this.speech && app.clock.now < this.speechEnd) {
      st.headOnScreen(this.head);
      app.hud.speak(this.speech, this.head.x, this.head.y);
    } else {
      this.speech = null;
      app.hud.speak(null);
    }
  }
}
