import { clamp, clamp01, makeRng, smoothstep } from '../core/math';
import type { Swing } from '../game/swing';

const W = 216;
const H = 212;
const CX = 108;
const CY = 98;
const A0 = Math.PI / 2;
const SWEEP = (272 / 180) * Math.PI;

const radius = (p: number): number => 73 - 13 * smoothstep(0.35, 1.05, p);
const at = (p: number, off = 0): [number, number, number] => {
  const a = A0 + p * SWEEP;
  const r = radius(p) + off;
  return [CX + Math.cos(a) * r, CY + Math.sin(a) * r, a];
};
const thick = (p: number): number => 25 - 7 * clamp01(p);

export interface GaugeInfo {
  /** 満タンのときの飛距離の数字（表示用） */
  full: number;
  unit: 'y' | 'm';
  /** ピンまで届く強さ（0..1）。null なら旗を出さない */
  need: number | null;
  /** おやつショット中 */
  treat: boolean;
}

/** 巻きしっぽの形をした、3回タップのゲージ */
export class TailGauge {
  readonly canvas = document.createElement('canvas');
  private readonly g: CanvasRenderingContext2D;
  private base: HTMLCanvasElement | null = null;
  private dpr = 1;
  private coat = '#e9c08c';
  private dark = '#46352f';
  private sweet = 0.03;
  private late = 0.2;
  info: GaugeInfo = { full: 230, unit: 'y', need: null, treat: false };
  private shake = 0;

  constructor() {
    this.canvas.className = 'tail';
    this.canvas.tabIndex = 0;
    this.canvas.setAttribute('role', 'button');
    this.canvas.setAttribute('aria-label', 'しっぽゲージ。押すとスイングが始まります');
    this.g = this.canvas.getContext('2d')!;
    this.size();
  }

  size(): void {
    const d = Math.min(3, Math.max(1.5, window.devicePixelRatio || 1));
    if (d === this.dpr && this.canvas.width > 1 && this.base) return;
    this.dpr = d;
    this.canvas.width = W * d;
    this.canvas.height = H * d;
    this.base = null;
  }

  skin(coat: string, dark: string): void {
    if (coat === this.coat && dark === this.dark) return;
    this.coat = coat;
    this.dark = dark;
    this.base = null;
  }

  tune(sweet: number, late: number): void {
    if (sweet === this.sweet && late === this.late) return;
    this.sweet = sweet;
    this.late = late;
    this.base = null;
  }

  private path(g: CanvasRenderingContext2D, a: number, b: number, off = 0): void {
    g.beginPath();
    const n = Math.max(2, Math.ceil(Math.abs(b - a) * 90));
    for (let i = 0; i <= n; i++) {
      const [x, y] = at(a + ((b - a) * i) / n, off);
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
  }

  /** 動かない部分（しっぽ・おしり・インパクトの縫い目）を一度だけ描く */
  private paint(): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = W * this.dpr;
    c.height = H * this.dpr;
    const g = c.getContext('2d')!;
    g.scale(this.dpr, this.dpr);
    const rng = makeRng(9);
    const rgb = (c: string): number[] => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
    const coat = rgb(this.coat);
    /** 毛色を、プラスなら白へ、マイナスなら焦げ茶へ寄せる */
    const mix = (k: number): string => {
      const to = rgb(k > 0 ? '#ffffff' : '#3a2016');
      return `rgb(${coat.map((v, i) => Math.round(v + (to[i]! - v) * Math.abs(k))).join()})`;
    };

    // 下敷きの丸い布
    g.save();
    g.shadowColor = 'rgba(60,36,20,.34)';
    g.shadowBlur = 12;
    g.shadowOffsetY = 4;
    g.fillStyle = 'rgba(255,248,232,.86)';
    g.beginPath();
    g.arc(CX, CY, 90, 0, 7);
    g.fill();
    g.restore();
    g.strokeStyle = 'rgba(226,150,112,.75)';
    g.lineWidth = 1.8;
    g.setLineDash([6, 4.5]);
    g.beginPath();
    g.arc(CX, CY, 86.5, 0, 7);
    g.stroke();
    g.setLineDash([]);

    // 遅れの側: しっぽのない、縫いつけただけの帯
    g.lineCap = 'round';
    this.path(g, -this.late, 0);
    g.strokeStyle = '#e9d9bb';
    g.lineWidth = 17;
    g.stroke();

    // パグのおしり。ここがインパクトの場所
    const butt = (x: number): void => {
      g.fillStyle = mix(0.1);
      g.beginPath();
      g.ellipse(x, 184, 23, 20, 0, 0, 7);
      g.fill();
    };
    g.save();
    g.shadowColor = 'rgba(60,36,20,.3)';
    g.shadowBlur = 6;
    g.shadowOffsetY = 2;
    butt(CX - 16);
    butt(CX + 16);
    g.restore();
    g.strokeStyle = mix(-0.28);
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(CX, 190);
    g.lineTo(CX, 204);
    g.stroke();
    for (const s of [-1, 1]) {
      g.fillStyle = mix(0.3);
      g.beginPath();
      g.ellipse(CX + s * 21, 202, 11, 6.5, 0, 0, 7);
      g.fill();
    }

    // しっぽ: 影 → 本体 → 毛 → 明るい筋
    const seg = (from: number, to: number, w: (p: number) => number, style: (p: number) => string, off = 0): void => {
      const n = 70;
      for (let i = 0; i < n; i++) {
        const a = from + ((to - from) * i) / n;
        const b = from + ((to - from) * (i + 1.4)) / n;
        this.path(g, a, b, off);
        g.strokeStyle = style(a);
        g.lineWidth = w(a);
        g.stroke();
      }
    };
    g.save();
    g.translate(0, 2.5);
    seg(0, 1.045, (p) => thick(p) + 2, () => 'rgba(80,48,28,.3)');
    g.restore();
    seg(0, 1.045, thick, () => mix(0));
    g.lineWidth = 1.5;
    for (let i = 0; i < 1500; i++) {
      const p = rng() * 1.06;
      const w = thick(p) / 2;
      const o = (rng() * 2 - 1) * (w + 0.5);
      const [x, y, a] = at(p, o);
      const lean = a + Math.PI / 2 + (o / w) * -0.75;
      const l = 4 + rng() * 5;
      g.strokeStyle = o > 0 ? mix(0.1 + rng() * 0.32) : mix(rng() * 0.3 - 0.24);
      g.globalAlpha = 0.75;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + Math.cos(lean) * l, y + Math.sin(lean) * l);
      g.stroke();
    }
    g.globalAlpha = 1;
    // 先っぽは濃い色
    for (let i = 0; i < 110; i++) {
      const p = 0.985 + rng() * 0.08;
      const [x, y, a] = at(p, (rng() * 2 - 1) * 8);
      g.strokeStyle = this.dark;
      g.globalAlpha = clamp((p - 0.98) * 14, 0, 0.9);
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + Math.cos(a + Math.PI / 2) * 6, y + Math.sin(a + Math.PI / 2) * 6);
      g.stroke();
    }
    g.globalAlpha = 1;

    // インパクトの帯: 外側ほど悪い
    const zone = (r: number, col: string, w: number): void => {
      this.path(g, -r, r);
      g.lineCap = 'butt';
      g.strokeStyle = col;
      g.lineWidth = w;
      g.stroke();
      g.lineCap = 'round';
    };
    const good = this.sweet + (this.late - this.sweet) * 0.42;
    g.globalAlpha = 0.92;
    zone(good, '#ffe9a8', 21);
    g.globalAlpha = 1;
    zone(this.sweet, '#ef5b4c', 25);
    for (const s of [-1, 1]) {
      const [x0, y0] = at(s * good, -10.5);
      const [x1, y1] = at(s * good, 10.5);
      g.strokeStyle = '#d9a441';
      g.lineWidth = 2;
      g.setLineDash([3.5, 3]);
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(x1, y1);
      g.stroke();
      g.setLineDash([]);
    }
    // ハート
    const [hx, hy] = at(0);
    const hs = Math.min(1, (this.sweet * SWEEP * 73) / 9);
    g.save();
    g.translate(hx, hy + 1);
    g.scale(hs, hs);
    g.fillStyle = '#fff';
    g.beginPath();
    g.moveTo(0, 7);
    g.bezierCurveTo(-13, -2, -7.500, -11, 0, -4.500);
    g.bezierCurveTo(7.500, -11, 13, -2, 0, 7);
    g.fill();
    g.restore();

    // 目盛り
    for (const p of [0.25, 0.5, 0.75, 1]) {
      const w = thick(p) / 2;
      const [x0, y0] = at(p, -w + 1);
      const [x1, y1] = at(p, w - 1);
      g.strokeStyle = this.dark;
      g.globalAlpha = p === 0.5 || p === 1 ? 0.85 : 0.5;
      g.lineWidth = p === 0.5 || p === 1 ? 2.6 : 1.8;
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(x1, y1);
      g.stroke();
    }
    g.globalAlpha = 1;
    return c;
  }

  /** いまの状態を描く。swing が無いときは構えの表示。coach のあいだは、案内の文字を大きく出す */
  draw(swing: Swing | null, time: number, hint: string, coach = false): void {
    const g = this.g;
    if (!this.base) this.base = this.paint();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    const phase = swing?.phase ?? 'idle';
    const active = phase !== 'idle' && phase !== 'cancel';
    const pos = swing?.pos ?? 0;
    // ためるほど、しっぽがぷるぷるする
    this.shake = phase === 'up' || phase === 'fall' ? pos : this.shake * 0.8;
    const sx = Math.sin(time * 90) * this.shake * 1.1;
    g.setTransform(this.dpr, 0, 0, this.dpr, sx * this.dpr, 0);
    g.drawImage(this.base, 0, 0, W, H);

    const { full, unit, need, treat } = this.info;
    // 縫い目のように伸びる糸。つけねのハートには重ねない
    const fill = phase === 'up' || phase === 'fall' ? pos : active ? swing!.power : 0;
    const root = this.sweet + 0.012;
    if (fill > root) {
      this.path(g, root, fill);
      g.lineCap = 'butt';
      g.strokeStyle = treat ? '#f0a52e' : '#ef5b4c';
      g.lineWidth = 8;
      g.setLineDash([8, 4]);
      g.stroke();
      g.setLineDash([]);
      g.lineCap = 'round';
    }

    // ピンまでの強さの旗
    if (need !== null && need <= 1.03) {
      const [x, y, a] = at(Math.min(need, 1.03), thick(need) / 2 + 2);
      const [x2, y2] = at(Math.min(need, 1.03), -thick(need) / 2);
      g.strokeStyle = '#fff';
      g.lineWidth = 5;
      g.beginPath();
      g.moveTo(x2, y2);
      g.lineTo(x, y);
      g.stroke();
      g.strokeStyle = '#2f7fb5';
      g.lineWidth = 2.6;
      g.stroke();
      const fx = x + Math.cos(a) * 9;
      const fy = y + Math.sin(a) * 9;
      g.fillStyle = '#2f7fb5';
      g.strokeStyle = '#fff';
      g.lineWidth = 2.5;
      g.beginPath();
      g.arc(fx, fy, 9.5, 0, 7);
      g.fill();
      g.stroke();
      g.fillStyle = '#fff';
      g.beginPath();
      g.moveTo(fx - 3, fy - 5.5);
      g.lineTo(fx + 5, fy - 2);
      g.lineTo(fx - 3, fy + 1.5);
      g.closePath();
      g.fill();
      g.fillRect(fx - 4, fy - 5.5, 1.8, 11);
    }

    // 決めた強さ
    if (active && phase !== 'up' && phase !== 'fall') {
      const p = swing!.power;
      const [x, y] = at(p);
      g.fillStyle = '#f2c14e';
      g.strokeStyle = '#7a5320';
      g.lineWidth = 2;
      g.beginPath();
      g.arc(x, y, 9, 0, 7);
      g.fill();
      g.stroke();
      g.fillStyle = '#7a5320';
      for (const [dx, dy] of [[-2.4, -2.4], [2.4, -2.4], [-2.4, 2.4], [2.4, 2.4]] as const) {
        g.beginPath();
        g.arc(x + dx, y + dy, 1.3, 0, 7);
        g.fill();
      }
    }

    // 動く針
    if (active) {
      const [x0, y0] = at(pos, -thick(pos) / 2 - 5);
      const [x1, y1] = at(pos, thick(pos) / 2 + 6);
      g.lineCap = 'round';
      g.strokeStyle = '#4b352b';
      g.lineWidth = 6.5;
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(x1, y1);
      g.stroke();
      g.strokeStyle = '#fff';
      g.lineWidth = 3.2;
      g.stroke();
      g.fillStyle = '#ffffff';
      g.strokeStyle = '#4b352b';
      g.lineWidth = 2;
      g.beginPath();
      g.arc(x1, y1, 5.5, 0, 7);
      g.fill();
      g.stroke();
    }

    // まん中の数字
    g.textAlign = 'center';
    g.fillStyle = '#4b352b';
    const show = active ? fill : 1;
    const v = full * show;
    const num = unit === 'm' && v < 10 ? v.toFixed(1) : String(Math.round(v));
    const numY = coach ? CY - 3 : CY + 9;
    g.font = `${coach ? 23 : 30}px "Mochiy Pop One", "Hiragino Maru Gothic ProN", sans-serif`;
    const wNum = g.measureText(num).width;
    g.fillText(num, CX - 6, numY);
    g.font = `${coach ? 13 : 15}px "Mochiy Pop One", "Hiragino Maru Gothic ProN", sans-serif`;
    g.textAlign = 'left';
    g.fillText(unit, CX - 6 + wNum / 2 + 2, numY);
    g.textAlign = 'center';
    if (hint) {
      const beat = active && !coach ? 1 : 1 + 0.045 * Math.sin(time * (active ? 11 : 4.2));
      g.save();
      g.translate(CX, CY + (coach ? 24 : 27));
      g.scale(beat, beat);
      g.font = `${coach ? 19 : 12.5}px "Mochiy Pop One", "Hiragino Maru Gothic ProN", sans-serif`;
      g.fillStyle = '#d8503f';
      g.fillText(hint, 0, 0);
      g.restore();
    }
    if (treat) {
      g.font = '11px "Mochiy Pop One", sans-serif';
      g.fillStyle = '#c07a12';
      g.fillText('おやつ', CX, CY - (coach ? 27 : 21));
    }
  }
}
