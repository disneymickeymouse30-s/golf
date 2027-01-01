import { angleDelta, clamp, toYard } from '../core/math';
import { btn, h, icon } from './dom';
import { TailGauge } from './gauge';
import { MiniMap } from './minimap';

export interface HudHandlers {
  /** ゲージを押した（押した時刻） */
  start: (t: number) => void;
  club: (d: number) => void;
  spin: (x: number, y: number) => void;
  treat: () => void;
  map: () => void;
  nudge: (d: number) => void;
  menu: () => void;
}

const SHOW = 'on';

/** ラウンド中の画面表示。布のタグと、しっぽゲージ */
export class Hud {
  readonly root: HTMLElement;
  readonly gauge = new TailGauge();
  readonly mini = new MiniMap();
  private readonly hole = h('div.tag.hole');
  private readonly stroke = h('div.tag.stroke');
  private readonly pin = h('div.pinbox');
  private readonly wind = h('div.wind');
  private readonly arrow: SVGElement;
  private readonly windNum = h('b');
  private readonly clubName = h('b');
  private readonly clubDist = h('span');
  private readonly lie = h('div.lie');
  private readonly spinDot = h('i.dot');
  private readonly spinBtn: HTMLButtonElement;
  private readonly treatBtn: HTMLButtonElement;
  private readonly treatNum = h('b');
  private readonly tip = h('div.caddie');
  private readonly tipText = h('span');
  private readonly call = h('div.call');
  private readonly note = h('div.note');
  private readonly bubble = h('div.bubble');
  private readonly panel: HTMLElement;
  private readonly mapBtn: HTMLButtonElement;
  private readonly mapBack: HTMLElement;
  private readonly skip = h('div.skip', 'タップで早送り');
  private readonly pad: HTMLElement;
  private readonly padDot = h('i.dot');
  private readonly clubBox: HTMLElement;
  private pinKey = '';
  private windKey = '';
  private sx = 0;
  private sy = 0;
  private callTimer = 0;
  private noteTimer = 0;

  constructor(on: HudHandlers) {
    this.wind.innerHTML = `<svg viewBox="-40 -40 80 80" aria-hidden="true"><circle r="36" class="hoop"/><circle r="30" class="cloth"/><g class="arrow"><path d="M0 -26L15 -4H6.500V24L0 18L-6.500 24V-4H-15Z"/></g></svg>`;
    this.arrow = this.wind.querySelector('.arrow')!;
    this.wind.append(h('p', this.windNum, h('small', 'm')));
    this.mapBtn = h<HTMLButtonElement>('button.mini', { type: 'button', 'aria-label': 'コースを上から見る', onclick: () => on.map() }, this.mini.canvas);
    this.mapBack = btn('もどる', 'sky.mapback', () => on.map());
    const ud = (d: number, label: string): HTMLButtonElement =>
      h<HTMLButtonElement>('button.ud', { type: 'button', 'aria-label': label, onclick: () => on.club(d) }, icon(d > 0 ? 'down' : 'up'));
    this.clubBox = h('div.club', ud(-1, '大きいクラブ'), h('div.cn', this.clubName, this.clubDist), ud(1, '小さいクラブ'));
    this.spinBtn = h<HTMLButtonElement>('button.round.spin', { type: 'button', 'aria-label': '回転をえらぶ', onclick: () => this.togglePad() }, h('span.ballface', this.spinDot), h('em', 'かいてん'));
    this.treatBtn = h<HTMLButtonElement>('button.round.treat', { type: 'button', 'aria-label': 'おやつショット', onclick: () => on.treat() }, icon('bone'), this.treatNum, h('em', 'おやつ'));
    const nudge = (d: number, label: string): HTMLButtonElement => {
      let timer = 0;
      const stop = (): void => {
        window.clearInterval(timer);
        timer = 0;
      };
      const b = h<HTMLButtonElement>('button.nudge', { type: 'button', 'aria-label': label }, icon(d < 0 ? 'left' : 'right'));
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        on.nudge(d);
        stop();
        timer = window.setInterval(() => on.nudge(d), 60);
      });
      for (const k of ['pointerup', 'pointerleave', 'pointercancel', 'lostpointercapture']) b.addEventListener(k, stop);
      b.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopPropagation();
          on.nudge(d * 2);
        }
      });
      return b;
    };
    const gaugeBox = h('div.gauge', nudge(-1, 'ねらいを左へ'), this.gauge.canvas, nudge(1, 'ねらいを右へ'));
    this.panel = h('div.panel', h('div.left', this.lie, this.clubBox), gaugeBox, h('div.right', this.treatBtn, this.spinBtn));
    this.gauge.canvas.addEventListener('pointerdown', (e) => {
      if (this.panel.classList.contains('live')) return;
      e.preventDefault();
      on.start(e.timeStamp / 1000);
    });

    // --- 回転えらび ---
    const face = h('div.padball', h('span.pl.t', 'ころがる'), h('span.pl.b', 'もどる'), h('span.pl.l', '左へ'), h('span.pl.r', '右へ'), this.padDot);
    const move = (e: PointerEvent): void => {
      const r = face.getBoundingClientRect();
      let x = ((e.clientX - r.left) / r.width) * 2 - 1;
      let y = 1 - ((e.clientY - r.top) / r.height) * 2;
      const l = Math.hypot(x, y);
      if (l > 0.8) {
        x *= 0.8 / l;
        y *= 0.8 / l;
      }
      // まん中の近くは「回転なし」に吸いつく
      if (Math.hypot(x, y) < 0.13) x = y = 0;
      this.setSpin(x / 0.8, y / 0.8);
      on.spin(this.sx, this.sy);
    };
    face.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      face.setPointerCapture(e.pointerId);
      move(e);
    });
    face.addEventListener('pointermove', (e) => {
      if (face.hasPointerCapture(e.pointerId)) move(e);
    });
    this.pad = h('div.pad', { role: 'dialog', 'aria-label': '回転' }, h('p', 'ボールを どう動かす？'), face, h('div.row', btn('なし', 'cream.small', () => {
      this.setSpin(0, 0);
      on.spin(0, 0);
    }), btn('OK', 'coral.small', () => this.togglePad(false))));

    this.tip.append(h('i', { html: '' }), this.tipText);
    this.root = h(
      'div.hud',
      h('div.tl', this.hole, this.stroke),
      this.pin,
      h('div.tr', h('button.menubtn', { type: 'button', 'aria-label': 'メニュー', onclick: () => on.menu() }, icon('menu')), this.wind, this.mapBtn),
      this.tip,
      this.panel,
      this.pad,
      this.mapBack,
      this.call,
      this.note,
      this.bubble,
      this.skip,
    );
  }

  /** どの部品を出すか */
  show(mode: 'aim' | 'swing' | 'watch' | 'map' | 'party' | 'intro' | 'none'): void {
    const c = this.root.classList;
    c.remove('m-aim', 'm-swing', 'm-watch', 'm-map', 'm-party', 'm-intro', 'm-none');
    c.add(`m-${mode}`);
    this.panel.classList.toggle('live', mode === 'swing');
    if (mode !== 'aim') this.togglePad(false);
    if (mode !== 'watch') this.skip.classList.remove(SHOW);
  }

  canSkip(v: boolean): void {
    this.skip.classList.toggle(SHOW, v);
  }

  /** ゲージの上の端。出し入れの動きの途中でも、落ち着く先の位置を返す */
  get gaugeTop(): number {
    return this.panel.offsetTop + this.gauge.canvas.parentElement!.offsetTop;
  }

  setHole(no: number, par: number, yards: number, back: boolean): void {
    this.hole.classList.toggle('back', back);
    this.hole.replaceChildren(h('b', no), h('p', h('span', `PAR ${par}`), h('span', `${yards}y${back ? ' うら' : ''}`)));
  }
  setStroke(n: number, total: string, name: string | null): void {
    this.stroke.replaceChildren(...(name ? [h('em', name)] : []), h('span', `${n}打目`), h('b', total));
  }

  /** ピンまでの距離と高低差 */
  setPin(dist: number, rise: number, putt: boolean): void {
    const d = putt ? (dist < 10 ? dist.toFixed(1) : Math.round(dist)) : Math.round(toYard(dist));
    const up = putt ? Math.round(rise * 100) : Math.round(rise);
    const unit = putt ? 'cm' : 'm';
    const key = `${d}/${up}/${putt}`;
    if (key === this.pinKey) return;
    this.pinKey = key;
    this.pin.replaceChildren(
      h('small', putt ? 'カップまで' : 'ピンまで'),
      h('b', String(d)),
      h('span', putt ? 'm' : 'y'),
      ...(up === 0 ? [] : [h(`em.${up > 0 ? 'up' : 'dn'}`, icon(up > 0 ? 'up' : 'down'), `${Math.abs(up)}${unit}`)]),
    );
  }

  /** 風は、いま向いている方向から見た矢印で表す */
  setWind(speed: number, yaw: number, view: number): void {
    const a = (angleDelta(view, yaw) * 180) / Math.PI;
    const key = `${speed}/${a.toFixed(1)}`;
    if (key === this.windKey) return;
    this.windKey = key;
    this.arrow.setAttribute('transform', `rotate(${a.toFixed(1)}) scale(${(0.72 + clamp(speed, 0, 9) * 0.045).toFixed(3)})`);
    this.wind.classList.toggle('calm', speed === 0);
    this.wind.dataset.power = speed >= 6 ? 'strong' : speed >= 3 ? 'mid' : 'weak';
    this.windNum.textContent = speed === 0 ? '風なし' : String(speed);
    this.wind.setAttribute('aria-label', speed === 0 ? '風なし' : `風 ${speed}メートル`);
  }

  setClub(name: string, dist: string, lie: string, range: string, kind: string): void {
    this.clubName.textContent = name;
    this.clubDist.textContent = dist;
    this.lie.replaceChildren(h('b', lie), ...(range ? [h('span', range)] : []));
    this.lie.dataset.kind = kind;
  }
  setSpin(x: number, y: number): void {
    this.sx = x;
    this.sy = y;
    for (const d of [this.spinDot, this.padDot]) {
      d.style.left = `${50 + x * 38}%`;
      d.style.top = `${50 - y * 38}%`;
    }
    this.spinBtn.classList.toggle('used', x !== 0 || y !== 0);
  }
  setTreat(n: number, active: boolean): void {
    this.treatNum.textContent = `×${n}`;
    this.treatBtn.disabled = n <= 0 && !active;
    this.treatBtn.classList.toggle('used', active);
    this.treatBtn.setAttribute('aria-pressed', String(active));
  }
  /** パットではスピンとおやつを使わない */
  setPutt(v: boolean): void {
    this.root.classList.toggle('putting', v);
  }

  togglePad(v = !this.pad.classList.contains(SHOW)): void {
    this.pad.classList.toggle(SHOW, v);
  }
  get padOpen(): boolean {
    return this.pad.classList.contains(SHOW);
  }

  caddie(text: string | null): void {
    this.tip.classList.toggle(SHOW, text !== null);
    if (text !== null) this.tipText.textContent = text;
  }

  /** まん中に大きく出す掛け声 */
  shout(text: string, kind: 'perfect' | 'good' | 'early' | 'late' | 'miss' | 'score' | 'soso' | 'bad', sec = 1.1): void {
    window.clearTimeout(this.callTimer);
    this.call.className = `call ${kind}`;
    this.call.replaceChildren(...[...text].map((c, i) => h('i', { style: `--i:${i}` }, c)));
    void this.call.offsetWidth;
    this.call.classList.add(SHOW);
    this.callTimer = window.setTimeout(() => this.call.classList.remove(SHOW), sec * 1000);
  }

  /** 結果のひとこと（距離など） */
  say(main: string, sub = '', sec = 1.8): void {
    window.clearTimeout(this.noteTimer);
    this.note.replaceChildren(h('b', main), ...(sub ? [h('span', sub)] : []));
    this.note.classList.add(SHOW);
    this.noteTimer = window.setTimeout(() => this.note.classList.remove(SHOW), sec * 1000);
  }
  hush(): void {
    window.clearTimeout(this.noteTimer);
    window.clearTimeout(this.callTimer);
    this.note.classList.remove(SHOW);
    this.call.classList.remove(SHOW);
    this.bubble.classList.remove(SHOW);
  }

  /** パグのふきだし */
  speak(text: string | null, x = 0, y = 0): void {
    if (text === null) {
      this.bubble.classList.remove(SHOW);
      return;
    }
    if (this.bubble.textContent !== text) this.bubble.textContent = text;
    const w = window.innerWidth;
    this.bubble.style.transform = `translate(${clamp(x, 70, w - 70).toFixed(1)}px, ${Math.max(90, y).toFixed(1)}px) translate(-50%, -100%)`;
    this.bubble.classList.add(SHOW);
  }
}
