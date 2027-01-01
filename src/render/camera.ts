import * as THREE from 'three';
import { clamp, clamp01, lerp, smoothstep } from '../core/math';
import type { Terrain } from '../core/terrain';

export type View =
  | { k: 'address'; yaw: number; putt: boolean; dist: number }
  | { k: 'flight'; yaw: number; putt: boolean; t: number; land: number; end: number; nearPin: boolean; cup: boolean }
  | { k: 'run'; yaw: number }
  | { k: 'cheer'; yaw: number; t: number }
  | { k: 'intro'; t: number; total: number }
  | { k: 'map'; yaw: number; target: { x: number; z: number } }
  | { k: 'title'; t: number }
  | { k: 'closet'; yaw: number; zoom: number };

const V = (): THREE.Vector3 => new THREE.Vector3();

/** カメラの演出。どの場面でも「どこに置いて、どこを見るか」を決めて、なめらかに寄せる */
export class Rig {
  readonly cam = new THREE.PerspectiveCamera(50, 1, 0.08, 2600);
  view: View = { k: 'title', t: 0 };
  /** 画面下の操作パネルが隠す高さの割合。主役が隠れないように見上げ角を変える */
  bottom = 0.25;
  top = 0.08;
  /** 横長の画面で、右の札をよけて主役を左へずらす量（画面幅に対する割合） */
  shift = 0;
  private shiftNow = 0;
  ball = V();
  pug = V();
  pin = V();
  private readonly pos = V();
  private readonly look = V();
  private fov = 50;
  private readonly wantPos = V();
  private readonly wantLook = V();
  private wantFov = 50;
  private snap = true;
  private rate = 8;
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly wantUp = new THREE.Vector3(0, 1, 0);
  private shake = 0;
  private side = 1;
  private flightCut = false;
  private readonly cutPos = V();
  private readonly from = V();
  private terrain: Terrain | null = null;
  calm = false;

  bind(t: Terrain): void {
    this.terrain = t;
  }

  /** 場面を切りかえる。cut ならつなぎなしで一気に */
  go(v: View, cut = false): void {
    if (v.k !== this.view.k || (v.k === 'flight' && this.view.k === 'flight' && v.t < this.view.t)) this.flightCut = false;
    if (v.k === 'flight') this.from.copy(this.ball);
    this.view = v;
    if (cut) this.snap = true;
  }

  /** 上から見た地図で、画面の上になる方角 */
  get mapYaw(): number {
    return this.view.k === 'map' ? this.view.yaw - (this.cam.aspect > 1.15 ? Math.PI / 2 : 0) : 0;
  }

  kick(a: number): void {
    if (!this.calm) this.shake = Math.max(this.shake, a);
  }

  get portrait(): boolean {
    return this.cam.aspect < 0.85;
  }

  /** 1m 離れた所の、画面1ピクセルあたりの大きさ */
  px(h: number): number {
    return (2 * Math.tan((this.cam.fov * Math.PI) / 360)) / h;
  }

  private ground(x: number, z: number): number {
    const t = this.terrain;
    if (!t) return 0;
    const h = t.height(x, z);
    return t.inGrid(x, z) && t.distWater(x, z) < 1 ? Math.max(h, t.levelAt(x, z)) : h;
  }

  /**
   * 注目点を画面の上から frac の高さに置くための、見つめる点を返す。
   * ゴルフでは「足もとのボール」と「遠くの旗」を同時に見せたいので、上下の角度で調整する
   */
  private frame(pos: THREE.Vector3, at: THREE.Vector3, yaw: number, frac: number, fov: number, out: THREE.Vector3): void {
    const flat = Math.hypot(at.x - pos.x, at.z - pos.z);
    const down = Math.atan2(pos.y - at.y, flat);
    // 画面の中心からどれだけ下に写すか
    const t = Math.tan((fov * Math.PI) / 360);
    const off = Math.atan((frac - 0.5) * 2 * t);
    const pitch = clamp(down - off, -0.5, 1.2);
    const L = 20;
    out.set(pos.x + Math.sin(yaw) * Math.cos(pitch) * L, pos.y - Math.sin(pitch) * L, pos.z - Math.cos(yaw) * Math.cos(pitch) * L);
  }

  private aim(dt: number): void {
    const v = this.view;
    const P = this.wantPos;
    const L = this.wantLook;
    const portrait = this.portrait;
    this.wantUp.set(0, 1, 0);
    this.rate = 8;
    switch (v.k) {
      case 'address': {
        const s = Math.sin(v.yaw);
        const c = Math.cos(v.yaw);
        const visible = 1 - this.bottom;
        if (v.putt) {
          // 長いパットほど高く引いて、カップまで見わたす
          const d = clamp(v.dist, 1, 45);
          const back = 2.0 + Math.min(d, 30) * 0.11 + (portrait ? 0.7 : 0);
          // 縦長の画面では、左に立つパグが切れないよう少し左へ寄る
          const sx = portrait ? -0.24 : 0.1;
          const h = 1.05 + Math.min(d, 30) * 0.105;
          this.wantFov = portrait ? 56 : 40;
          P.set(this.ball.x - s * back + c * sx, this.ball.y + h, this.ball.z + c * back + s * sx);
          this.frame(P, this.ball, v.yaw, visible - (portrait ? 0.06 : 0.1), this.wantFov, L);
        } else {
          const back = portrait ? 3.5 : 3.6;
          const h = portrait ? 1.42 : 1.35;
          this.wantFov = portrait ? 60 : 44;
          P.set(this.ball.x - s * back + c * (portrait ? -0.1 : 0.05), this.ball.y + h, this.ball.z + c * back + s * (portrait ? -0.1 : 0.05));
          this.frame(P, this.ball, v.yaw, visible - (portrait ? 0.045 : 0.07), this.wantFov, L);
        }
        this.rate = 11;
        break;
      }
      case 'flight': {
        const s = Math.sin(v.yaw);
        const c = Math.cos(v.yaw);
        const b = this.ball;
        if (v.putt) {
          const d = Math.hypot(this.pin.x - b.x, this.pin.z - b.z);
          const gone = Math.hypot(b.x - this.from.x, b.z - this.from.z);
          const k = smoothstep(2.6, 0.5, d);
          // 見る先は、ボールの少し向こう。カップに近づいたら、ボールとカップの間
          L.set(lerp(b.x + s * 0.9, (b.x + this.pin.x) / 2, k), b.y + 0.05, lerp(b.z - c * 0.9, (b.z + this.pin.z) / 2, k));
          this.wantFov = portrait ? 54 : 38;
          if (gone < 2.3) {
            // 打ってすぐは、その場で見守る
            P.copy(this.pos);
            this.rate = 2.4;
            break;
          }
          const back = 2.2 + Math.min(d, 10) * 0.1;
          P.set(b.x - s * back + c * 0.75, b.y + 1.15 + Math.min(d, 10) * 0.05, b.z + c * back + s * 0.75);
          this.rate = 1.7;
          break;
        }
        const t = v.t;
        if (v.nearPin && t > v.land - 1.15) {
          // ピンの向こう側から、落ちてくるボールを待ちうける
          if (!this.flightCut) {
            this.flightCut = true;
            const px = this.pin.x + s * 9 + c * 5.5 * this.side;
            const pz = this.pin.z - c * 9 + s * 5.5 * this.side;
            this.cutPos.set(px, Math.max(this.ground(px, pz), this.ground(this.pin.x, this.pin.z)) + 2.7, pz);
            this.snap = true;
          }
          const settle = smoothstep(v.land, v.land + 2.2, t);
          const d = b.distanceTo(this.cutPos);
          P.copy(this.cutPos);
          L.copy(b).lerp(this.pin, 0.22 + 0.1 * settle);
          this.wantFov = clamp(lerp(portrait ? 58 : 44, 24, smoothstep(9, 70, d)), 20, 60) * lerp(1, 0.8, settle);
          this.rate = 9;
          break;
        }
        if (t < Math.min(0.75, v.land * 0.3)) {
          // 打った直後は、その場で見送る
          P.copy(this.pos);
          L.copy(b);
          this.wantFov = portrait ? 60 : 44;
          this.rate = 6;
          break;
        }
        const h = Math.max(0, b.y - this.ground(b.x, b.z));
        const back = 9 + h * 0.34;
        P.set(b.x - s * back, b.y + 2.4 + h * 0.06, b.z + c * back);
        L.set(b.x + s * 5, b.y - 0.8 - h * 0.12, b.z - c * 5);
        this.wantFov = portrait ? 60 : 46;
        this.rate = t < v.land ? 2.5 : 2.1;
        break;
      }
      case 'run': {
        // ボールの前から、走ってくるパグを迎える
        const s = Math.sin(v.yaw);
        const c = Math.cos(v.yaw);
        P.set(this.ball.x + s * 2.5 + c * 0.85, this.ball.y + 0.62, this.ball.z - c * 2.5 + s * 0.85);
        L.set(this.pug.x, this.pug.y + 0.42, this.pug.z);
        this.wantFov = portrait ? 46 : 36;
        this.rate = 7;
        break;
      }
      case 'cheer': {
        const a = v.yaw + Math.sin(v.t * 0.5) * 0.3;
        this.wantFov = portrait ? 50 : 40;
        this.portraitOf(a, portrait ? 2.75 : 2.6, 1.3, 0.12, P, L);
        this.rate = 5;
        break;
      }
      case 'intro':
        this.flyover(v.t, v.total, P, L);
        this.rate = 60;
        break;
      case 'map': {
        // 横長の画面では、ホールを横に寝かせて（左がティー、右がグリーン）大きく見せる
        const lay = this.cam.aspect > 1.15;
        const mx = (this.ball.x + v.target.x) / 2;
        const mz = (this.ball.z + v.target.z) / 2;
        const len = Math.max(26, Math.hypot(v.target.x - this.ball.x, v.target.z - this.ball.z));
        this.wantFov = 32;
        const vis = Math.max(0.3, 1 - this.bottom - this.top - 0.08);
        const t = Math.tan((this.wantFov * Math.PI) / 360);
        const need = lay ? Math.max((len * 1.3) / this.cam.aspect, 62 / vis, len * 0.3) : Math.max((len * 1.08) / vis, 34 / this.cam.aspect);
        const H = need / (2 * t);
        const s = Math.sin(this.mapYaw);
        const c = Math.cos(this.mapYaw);
        // パネルの分だけ中心を下げる
        const sh = ((this.bottom - this.top) / 2) * need;
        const cx = mx - s * sh;
        const cz = mz + c * sh;
        const g = this.ground(mx, mz);
        P.set(cx - s * H * 0.12, g + H, cz + c * H * 0.12);
        L.set(cx, g, cz);
        this.wantUp.set(s, 0, -c);
        this.rate = 7;
        break;
      }
      case 'title': {
        const a = 0.34 + Math.sin(v.t * 0.16) * 0.3;
        const d = portrait ? 3.0 : 2.7;
        P.set(this.pug.x + Math.sin(a) * d, this.pug.y + 0.74, this.pug.z + Math.cos(a) * d);
        L.set(this.pug.x, this.pug.y + (portrait ? 0.62 : 0.52), this.pug.z);
        this.wantFov = portrait ? 47 : 38;
        this.rate = 2.5;
        break;
      }
      case 'closet': {
        this.wantFov = portrait ? 46 : 38;
        this.portraitOf(v.yaw, 2.5 * v.zoom, 1.3, 0.1, P, L);
        this.rate = 9;
        break;
      }
    }
    void dt;
  }

  /** パグの全身を、札に隠れていない範囲のまん中に写す。a は写す側の角度、tall は写したい高さ (m) */
  private portraitOf(a: number, near: number, tall: number, top: number, P: THREE.Vector3, L: THREE.Vector3): void {
    const k = 2 * Math.tan((this.wantFov * Math.PI) / 360);
    const d = Math.max(near, tall / Math.max(0.2, 1 - this.bottom - top) / k);
    const y = this.pug.y + 0.56 - ((this.bottom - top) / 2) * d * k;
    P.set(this.pug.x + Math.sin(a) * d, this.pug.y + 0.72, this.pug.z + Math.cos(a) * d);
    L.set(this.pug.x, y, this.pug.z);
  }

  /** ホール紹介: グリーンの上からティーまで、コースをさかのぼって飛ぶ */
  private flyover(t: number, total: number, P: THREE.Vector3, L: THREE.Vector3): void {
    const T = this.terrain!;
    const line = T.line;
    const portrait = this.portrait;
    const hold = Math.min(1.5, total * 0.3);
    // 曲線の長さに沿った位置（0 = ティー, 1 = グリーン）
    const at = (u: number, out: THREE.Vector3): THREE.Vector3 => {
      const n = line.length - 1;
      let len = 0;
      const seg: number[] = [];
      for (let i = 0; i < n; i++) {
        const d = Math.hypot(line[i + 1]!.x - line[i]!.x, line[i + 1]!.z - line[i]!.z);
        seg.push(d);
        len += d;
      }
      let w = clamp01(u) * len;
      for (let i = 0; i < n; i++) {
        if (w <= seg[i]! || i === n - 1) {
          const k = clamp01(w / Math.max(0.01, seg[i]!));
          return out.set(lerp(line[i]!.x, line[i + 1]!.x, k), 0, lerp(line[i]!.z, line[i + 1]!.z, k));
        }
        w -= seg[i]!;
      }
      return out;
    };
    const a = at(1, V());
    const b = at(0.88, V());
    const gy = Math.atan2(a.x - b.x, -(a.z - b.z));
    this.wantFov = portrait ? 58 : 44;
    if (t < hold) {
      // まず旗のまわりを少し回る
      const k = t / hold;
      const ang = gy + 0.55 - k * 0.4;
      const d = 17 - k * 2;
      P.set(this.pin.x - Math.sin(ang) * d, this.pin.y + 5.2, this.pin.z + Math.cos(ang) * d);
      L.set(this.pin.x, this.pin.y + 1.2, this.pin.z);
      return;
    }
    const k = smoothstep(0, 1, (t - hold) / (total - hold));
    const len = Math.hypot(a.x - line[0]!.x, a.z - line[0]!.z);
    const high = clamp(len * 0.075, 10, 24);
    const u = 1 - k;
    // カーブでカクつかないよう、前後の平均をとる
    const avg = (q: number, out: THREE.Vector3): void => {
      out.set(0, 0, 0);
      const tmp = V();
      for (let i = -3; i <= 3; i++) out.add(at(q + i * 0.03, tmp));
      out.multiplyScalar(1 / 7);
    };
    avg(u * 0.93, P);
    avg(Math.min(1, u * 0.93 + 0.16 + 0.1 * u), L);
    const start = smoothstep(0, 0.25, k);
    const stop = smoothstep(0.8, 1, k);
    const s = Math.sin(gy);
    const c = Math.cos(gy);
    if (start < 1) {
      const ang = gy + 0.15;
      const q = V().set(this.pin.x - Math.sin(ang) * 15, this.pin.y + 5.2, this.pin.z + Math.cos(ang) * 15);
      P.y = this.ground(P.x, P.z) + high;
      P.lerpVectors(q, P, start);
      L.y = this.pin.y;
      L.lerpVectors(this.pin, L, start);
    } else P.y = this.ground(P.x, P.z) + lerp(high, 3.2, stop);
    if (stop > 0) {
      const yaw = Math.atan2(T.aim.x - T.tee.x, -(T.aim.z - T.tee.z));
      const e = V().set(T.tee.x - Math.sin(yaw) * 7, T.height(T.tee.x, T.tee.z) + 3.1, T.tee.z + Math.cos(yaw) * 7);
      P.lerp(e, stop);
    }
    L.y = this.ground(L.x, L.z) + 1;
    void s;
    void c;
  }

  update(dt: number, h: number): void {
    this.aim(dt);
    const safe = this.view.k === 'map' ? -1 : 0.38;
    if (safe > 0) {
      const g = this.ground(this.wantPos.x, this.wantPos.z) + safe;
      if (this.wantPos.y < g) this.wantPos.y = g;
    }
    if (this.snap) {
      this.snap = false;
      this.pos.copy(this.wantPos);
      this.look.copy(this.wantLook);
      this.up.copy(this.wantUp);
      this.fov = this.wantFov;
    } else {
      const k = 1 - Math.exp(-this.rate * dt);
      const kl = 1 - Math.exp(-this.rate * (this.view.k === 'flight' ? 2.6 : 1) * dt);
      this.pos.lerp(this.wantPos, k);
      this.look.lerp(this.wantLook, kl);
      this.up.lerp(this.wantUp, k).normalize();
      this.fov += (this.wantFov - this.fov) * k;
    }
    if (safe > 0) {
      const g = this.ground(this.pos.x, this.pos.z) + 0.3;
      if (this.pos.y < g) this.pos.y = g;
    }
    this.cam.position.copy(this.pos);
    if (this.shake > 0.0005) {
      this.shake *= Math.exp(-dt * 9);
      const t = performance.now() * 0.045;
      this.cam.position.x += Math.sin(t * 1.3) * this.shake;
      this.cam.position.y += Math.sin(t * 1.9 + 1) * this.shake;
    }
    this.cam.up.copy(this.up);
    this.cam.lookAt(this.look);
    if (Math.abs(this.cam.fov - this.fov) > 0.001) {
      this.cam.fov = this.fov;
      this.cam.updateProjectionMatrix();
    }
    const slide = this.shiftNow + (this.shift - this.shiftNow) * (1 - Math.exp(-7 * dt));
    if (Math.abs(slide - this.shiftNow) > 1e-5 || slide !== 0) {
      this.shiftNow = Math.abs(slide) < 1e-4 && this.shift === 0 ? 0 : slide;
      const w = h * this.cam.aspect;
      if (this.shiftNow === 0) this.cam.clearViewOffset();
      else this.cam.setViewOffset(w, h, this.shiftNow * w, 0, w, h);
    }
  }

  /** 次の見送りで、左右どちらから撮るか */
  flip(): void {
    this.side = -this.side;
  }

  forward(out: THREE.Vector3): THREE.Vector3 {
    return this.cam.getWorldDirection(out);
  }
}
