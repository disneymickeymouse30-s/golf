import * as THREE from 'three';
import { clamp, clamp01, lerp, makeRng, smoothstep } from '../../core/math';
import { build, type Part } from '../geo';
import { feltMaterial } from '../felt';
import { coatById } from './coats';
import { buildPug, HIP_Y, type Limb, type PugParts } from './model';
import { undress, wearById } from './wear';

export interface Look {
  coat: string;
  hat: string;
  wear: string;
}

export const DEFAULT_LOOK: Look = { coat: 'fawn', hat: 'visor', wear: 'argyle' };

export type PugAnim =
  | 'address'
  | 'idle'
  | 'watch'
  | 'nod'
  | 'joy'
  | 'party'
  | 'zoomies'
  | 'sad'
  | 'flop'
  | 'run'
  | 'sit'
  | 'wave';

export type ClubShape = 'wood' | 'iron' | 'wedge' | 'putter';

/** 姿勢を表す数値の束。目標値へなめらかに近づけて動かす */
const KEYS = [
  'hipX', 'hipY', 'hipZ', 'hipP', 'hipW', 'hipR',
  'chP', 'chW', 'chR',
  'hdP', 'hdW', 'hdR',
  'lhx', 'lhy', 'lhz', 'rhx', 'rhy', 'rhz',
  'lfx', 'lfy', 'lfz', 'lfp', 'rfx', 'rfy', 'rfz', 'rfp',
  'ear', 'brow', 'browUp', 'lid', 'tongue', 'wag', 'tailUp', 'grip', 'spin', 'lift', 'squash',
] as const;
type Key = (typeof KEYS)[number];
type Pose = Record<Key, number>;

const STAND: Pose = {
  hipX: 0, hipY: HIP_Y, hipZ: 0, hipP: 0, hipW: 0, hipR: 0,
  chP: 0, chW: 0, chR: 0,
  hdP: 0, hdW: 0, hdR: 0,
  lhx: 0.27, lhy: 0.36, lhz: 0.09, rhx: -0.27, rhy: 0.36, rhz: 0.09,
  lfx: 0.135, lfy: 0.045, lfz: 0.03, lfp: 0, rfx: -0.135, rfy: 0.045, rfz: 0.03, rfp: 0,
  ear: 0, brow: 0, browUp: 0, lid: 0, tongue: 0, wag: 0.25, tailUp: 0, grip: 0, spin: 0, lift: 0, squash: 0,
};

const pose = (p: Partial<Pose>): Pose => ({ ...STAND, ...p });

/** スイングの回転軸の中心と、構えたときの手の位置（パグの座標系） */
const PIVOT = new THREE.Vector3(0, 0.56, 0.2);
const HAND0 = new THREE.Vector3(0, 0.38, 0.325);
/** ボールまでの距離 */
export const REACH = 0.66;
const BALL0 = new THREE.Vector3(0, 0.035, REACH);
const AXIS = new THREE.Vector3(1, 0, 0).cross(new THREE.Vector3().subVectors(BALL0, PIVOT)).normalize();
const SHAFT = HAND0.distanceTo(BALL0);

function clubGeometry(shape: ClubShape): THREE.BufferGeometry {
  // シャフトは竹の編み針。先だけクラブ
  const L = SHAFT;
  const parts: Part[] = [
    { g: new THREE.CylinderGeometry(0.0105, 0.009, L + 0.1, 10), c: 0xe6c48c, at: [0, -L / 2 + 0.05, 0] },
    { g: new THREE.CylinderGeometry(0.0165, 0.0145, 0.2, 12), c: 0xe86f5b, at: [0, 0.02, 0] },
    { g: new THREE.SphereGeometry(0.0215, 14, 10), c: 0xfff6e4, at: [0, 0.125, 0] },
  ];
  for (let i = 0; i < 5; i++) parts.push({ g: new THREE.TorusGeometry(0.016, 0.0028, 5, 14), c: 0xfff6e4, at: [0, -0.06 + i * 0.038, 0], rot: [Math.PI / 2, 0, 0] });
  switch (shape) {
    case 'wood':
      parts.push(
        { g: new THREE.SphereGeometry(1, 24, 18), c: 0x3b4a78, at: [0, -L + 0.022, 0.034], scale: [0.056, 0.041, 0.073] },
        { g: new THREE.SphereGeometry(1, 20, 14), c: 0xfff6e4, at: [0.021, -L + 0.022, 0.034], scale: [0.04, 0.036, 0.062] },
      );
      break;
    case 'iron':
    case 'wedge': {
      const s = new THREE.Shape();
      s.moveTo(-0.012, 0.03);
      s.lineTo(0.09, 0.055);
      s.quadraticCurveTo(0.114, 0.05, 0.108, 0);
      s.quadraticCurveTo(0.05, -0.024, -0.012, -0.012);
      const g = new THREE.ExtrudeGeometry(s, { depth: 0.013, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 1 });
      parts.push({ g, c: 0xc3ccd6, at: [-0.004, -L + 0.006, -0.006], rot: [0, -Math.PI / 2, shape === 'wedge' ? 0.1 : 0], scale: shape === 'wedge' ? 1.12 : 1 });
      break;
    }
    case 'putter':
      // ボビン型のパター
      parts.push(
        { g: new THREE.CylinderGeometry(0.02, 0.02, 0.12, 16), c: 0xe86f5b, at: [0, -L + 0.022, 0.028], rot: [Math.PI / 2, 0, 0] },
        { g: new THREE.CylinderGeometry(0.03, 0.03, 0.014, 18), c: 0xe3bd8c, at: [0, -L + 0.022, -0.035], rot: [Math.PI / 2, 0, 0] },
        { g: new THREE.CylinderGeometry(0.03, 0.03, 0.014, 18), c: 0xe3bd8c, at: [0, -L + 0.022, 0.091], rot: [Math.PI / 2, 0, 0] },
      );
      break;
  }
  return build(parts);
}

export class Pug {
  readonly root = new THREE.Group();
  /** 位置は root、演出の回転やジャンプは body 側で行う */
  private readonly body = new THREE.Group();
  private parts!: PugParts;
  private look: Look | null = null;
  private readonly club = new THREE.Group();
  private readonly clubs = new Map<ClubShape, THREE.Mesh>();
  private cur: Pose = { ...STAND };
  private anim: PugAnim = 'idle';
  private t = 0;
  private clock = 0;
  private blink = 2;
  private glance = 3;
  private glanceOn = 0;
  private tilt = 0;
  private wagPhase = 0;
  private readonly rng = makeRng(20261);
  private earVel = 0;
  private earPos = 0;
  private lastHeadY = 0;
  /** スイング: 1 = 振り上げきった, 0 = インパクト, -1 = 振り抜き */
  swing = 0;
  swingAmp = 1;
  swinging = false;
  /** 構えたとき、クラブをボールの手前で止めておく度合い。インパクトでは 0 にする */
  rest = 1;
  private putter = false;
  /** しっぽに力をためている度合い */
  charge = 0;
  /** 見つめる先（世界座標）。null ならポーズまかせ */
  lookTarget: THREE.Vector3 | null = null;
  runSpeed = 1;

  constructor(look: Look = DEFAULT_LOOK) {
    this.root.add(this.body);
    this.body.add(this.club);
    const m = feltMaterial({ vertexColors: true, grain: 0.06, rim: 0.4, scale: 4 });
    for (const s of ['wood', 'iron', 'wedge', 'putter'] as const) {
      const c = new THREE.Mesh(clubGeometry(s), m);
      c.castShadow = true;
      c.visible = false;
      this.clubs.set(s, c);
      this.club.add(c);
    }
    this.setLook(look);
    this.setClub('wood');
  }

  setLook(look: Look): void {
    if (!this.look || this.look.coat !== look.coat) {
      if (this.parts) {
        undress(this.parts);
        this.body.remove(this.parts.root);
        this.parts.root.traverse((o) => {
          if (o instanceof THREE.Mesh) {
            (o.geometry as THREE.BufferGeometry).dispose();
            (o.material as THREE.Material).dispose();
          }
        });
      }
      this.parts = buildPug(coatById(look.coat));
      this.body.add(this.parts.root);
    } else undress(this.parts);
    wearById(look.hat)?.make(this.parts);
    wearById(look.wear)?.make(this.parts);
    this.look = { ...look };
  }

  setClub(s: ClubShape): void {
    this.putter = s === 'putter';
    for (const [k, m] of this.clubs) m.visible = k === s;
  }

  play(a: PugAnim, restart = true): void {
    if (a !== this.anim || restart) this.t = 0;
    this.anim = a;
    if (a !== 'address') this.swinging = false;
  }
  get playing(): PugAnim {
    return this.anim;
  }

  /** ボールの横に立つ。yaw は打つ方向 */
  stand(ball: { x: number; y: number; z: number }, yaw: number, ground: (x: number, z: number) => number): void {
    const th = Math.PI / 2 - yaw;
    const x = ball.x - Math.sin(th) * REACH;
    const z = ball.z - Math.cos(th) * REACH;
    this.root.position.set(x, (ground(x, z) + ball.y) / 2, z);
    this.root.rotation.y = th;
  }

  /** 進む方向を向いて置く */
  faceTravel(x: number, y: number, z: number, yaw: number): void {
    this.root.position.set(x, y, z);
    this.root.rotation.y = Math.PI - yaw;
  }

  private readonly vA = new THREE.Vector3();
  private readonly vB = new THREE.Vector3();
  private readonly vC = new THREE.Vector3();
  private readonly qA = new THREE.Quaternion();
  private readonly qB = new THREE.Quaternion();
  private static readonly DOWN = new THREE.Vector3(0, -1, 0);

  private target(): { p: Pose; rate: number } {
    const t = this.t;
    const c = this.clock;
    const br = Math.sin(c * 2.6);
    switch (this.anim) {
      case 'address': {
        const waggle = this.swinging ? 0 : Math.sin(c * 1.9) * 0.012;
        const a = this.swing;
        const up = Math.max(0, a) * this.swingAmp;
        const fol = Math.max(0, -a) * this.swingAmp;
        return {
          rate: this.swinging ? 30 : 9,
          p: pose({
            grip: 1,
            hipY: HIP_Y - 0.012 + br * 0.003,
            hipZ: -0.045,
            hipP: 0.16,
            hipX: -0.03 * up + 0.055 * fol + waggle,
            hipW: -0.3 * up + 0.85 * fol,
            chW: -0.5 * up + 0.75 * fol,
            chP: 0.06,
            hdP: this.swinging ? 0.2 - fol * 0.25 : 0.2 + br * 0.01,
            hdW: 0.72 * up - 0.35 * fol,
            hdR: -0.1 * up,
            lfx: 0.17, rfx: -0.17 + 0.05 * fol, lfz: 0.02, rfz: 0.02,
            rfy: 0.045 + 0.05 * fol, rfp: 0.7 * fol,
            brow: 0.55,
            ear: -0.15 * fol,
            wag: this.swinging ? 0 : 0.35,
            tailUp: this.charge,
          }),
        };
      }
      case 'idle': {
        const look = this.glanceOn;
        return {
          rate: 6,
          p: pose({
            hipY: HIP_Y + br * 0.004,
            hipX: Math.sin(c * 0.8) * 0.012,
            hdW: look * 0.5,
            hdR: look * this.tilt,
            hdP: br * 0.012,
            browUp: look * 0.5,
            wag: 0.35 + 0.4 * look,
            tongue: 0.0 + look * 0.6,
          }),
        };
      }
      case 'watch': {
        const salute = smoothstep(0.25, 0.6, t);
        return {
          rate: 8,
          p: pose({
            hipW: 0.7, chW: 0.5, hdW: 0.35, hdP: -0.14,
            lhx: lerp(0.3, 0.24, salute), lhy: lerp(0.4, 0.86, salute), lhz: lerp(0.1, 0.18, salute),
            rhx: -0.22, rhy: 0.34, rhz: 0.16,
            browUp: 0.6, ear: 0.45, wag: 0.5,
            hipY: HIP_Y + br * 0.005,
          }),
        };
      }
      case 'nod': {
        const n = Math.max(0, Math.sin(t * 7)) * smoothstep(1.6, 1.0, t);
        return {
          rate: 12,
          p: pose({ hdP: n * 0.34, hipY: HIP_Y - n * 0.014, wag: 0.9, browUp: 0.4, tongue: 0.7, lid: 0.15 }),
        };
      }
      case 'joy': {
        const b = Math.abs(Math.sin(t * 6.2));
        const s = Math.sin(t * 6.2);
        return {
          rate: 16,
          p: pose({
            lift: b * 0.13, squash: (1 - b) * 0.1,
            lhx: 0.3, lhy: 0.62 + 0.2 * Math.max(0, s), lhz: 0.12,
            rhx: -0.3, rhy: 0.62 + 0.2 * Math.max(0, -s), rhz: 0.12,
            lfy: 0.045, rfy: 0.045,
            hdR: s * 0.13, hdP: -0.12, chR: s * 0.06,
            ear: b * 0.8, browUp: 0.9, tongue: 1, wag: 1, lid: 0.25,
          }),
        };
      }
      case 'party': {
        const cyc = t % 1.25;
        const air = cyc < 0.72 ? Math.sin((cyc / 0.72) * Math.PI) : 0;
        const crouch = cyc > 0.72 ? Math.sin(((cyc - 0.72) / 0.53) * Math.PI) : 0;
        return {
          rate: 20,
          p: pose({
            lift: air * 0.42, squash: crouch * 0.24 - air * 0.06,
            spin: (Math.floor(t / 1.25) + smoothstep(0, 0.72, cyc)) * Math.PI * 2,
            lhx: 0.27, lhy: lerp(0.5, 0.86, air), lhz: 0.1, rhx: -0.27, rhy: lerp(0.5, 0.86, air), rhz: 0.1,
            lfx: 0.16 + air * 0.05, rfx: -0.16 - air * 0.05, lfy: 0.045 + air * 0.03, rfy: 0.045 + air * 0.03,
            hdP: -0.15, ear: air, browUp: 1, tongue: 1, wag: 1, lid: 0.9 * smoothstep(0.1, 0.3, cyc) * smoothstep(0.72, 0.55, cyc),
          }),
        };
      }
      case 'sad': {
        const s = Math.sin(t * 2.6) * smoothstep(3.2, 1.2, t);
        return {
          rate: 6,
          p: pose({
            hipY: HIP_Y - 0.03, hipP: 0.16, chP: 0.24, hdP: 0.4, hdW: s * 0.3,
            lhx: 0.2, lhy: 0.24, lhz: 0.24, rhx: -0.2, rhy: 0.24, rhz: 0.24,
            ear: -1, brow: -1, lid: 0.42, wag: 0, tailUp: -0.6,
          }),
        };
      }
      case 'flop': {
        // ばたんと腹ばいになって、足をばたばた
        const d = smoothstep(0.15, 0.5, t);
        const k = Math.sin(t * 9) * smoothstep(0.8, 1.2, t) * smoothstep(3.6, 2.6, t);
        return {
          rate: 14,
          p: pose({
            hipP: 1.45 * d, hipY: lerp(HIP_Y, 0.17, d), hipZ: -0.16 * d, chP: -0.05 * d,
            hdP: -0.7 * d, hdR: d * 0.24 + k * 0.04,
            lhx: 0.34, lhy: lerp(0.4, 0.07, d), lhz: lerp(0.1, 0.42, d), rhx: -0.34, rhy: lerp(0.4, 0.07, d), rhz: lerp(0.1, 0.42, d),
            lfx: 0.17, lfz: lerp(0.03, -0.36, d), lfy: 0.05 + Math.max(0, k) * 0.13 * d, lfp: 1.2 * d,
            rfx: -0.17, rfz: lerp(0.03, -0.36, d), rfy: 0.05 + Math.max(0, -k) * 0.13 * d, rfp: 1.2 * d,
            ear: -1, brow: -1, lid: 0.3, tongue: 0.35 * d, wag: 0, tailUp: -0.4,
          }),
        };
      }
      case 'zoomies':
      case 'run': {
        const w = t * 15.5 * this.runSpeed;
        const f1 = Math.sin(w);
        const f2 = Math.sin(w + 0.7);
        const b1 = Math.sin(w + Math.PI);
        const b2 = Math.sin(w + Math.PI + 0.7);
        const up = (s: number): number => 0.05 + 0.13 * Math.max(0, Math.cos(s));
        return {
          rate: 22,
          p: pose({
            hipP: 1.2 + 0.13 * Math.sin(w), hipY: 0.33 + 0.045 * Math.sin(w * 2 + 0.6), hipZ: -0.17, chP: 0.1 * Math.sin(w + 2),
            hdP: -1.02 - 0.1 * Math.sin(w), hdR: 0.05 * Math.sin(w * 0.5),
            lhx: 0.12, lhz: 0.34 + 0.2 * f1, lhy: up(w), rhx: -0.12, rhz: 0.34 + 0.2 * f2, rhy: up(w + 0.7),
            lfx: 0.12, lfz: -0.2 + 0.2 * b1, lfy: up(w + Math.PI), rfx: -0.12, rfz: -0.2 + 0.2 * b2, rfy: up(w + Math.PI + 0.7),
            lfp: 0.5 * b1, rfp: 0.5 * b2,
            ear: -0.5 + 0.7 * Math.sin(w * 2), browUp: 0.5, tongue: 1, wag: 1, lid: this.anim === 'zoomies' ? 0.35 : 0,
          }),
        };
      }
      case 'sit':
      case 'wave': {
        const look = this.glanceOn;
        const wv = this.anim === 'wave' ? 1 : 0;
        return {
          rate: 7,
          p: pose({
            hipY: 0.17 + br * 0.003, hipP: -0.06, hipZ: -0.04,
            lfx: 0.18, lfz: 0.235, lfy: 0.06, lfp: -0.5, rfx: -0.18, rfz: 0.235, rfy: 0.06, rfp: -0.5,
            lhx: lerp(0.19, 0.34, wv), lhy: lerp(0.15, 0.66 + Math.sin(c * 11) * 0.05, wv), lhz: lerp(0.2, 0.12, wv),
            rhx: -0.19, rhy: 0.15, rhz: 0.2,
            hdP: 0.0 + br * 0.014, hdR: Math.max(look * this.tilt, 0) + Math.min(look * this.tilt, 0), hdW: look * 0.12,
            browUp: 0.3 + 0.4 * look, tongue: 0.75, wag: 0.8, ear: 0.1 + 0.3 * look,
          }),
        };
      }
    }
  }

  update(dt: number): void {
    dt = Math.min(dt, 0.1);
    this.t += dt;
    this.clock += dt;
    const P = this.parts;
    const c = this.cur;

    // まばたきと、ときどきの首かしげ
    this.blink -= dt;
    let lid = 0;
    if (this.blink < 0.14) lid = Math.sin(clamp01(this.blink / 0.14) * Math.PI);
    if (this.blink <= 0) this.blink = 1.6 + this.rng() * 3.4;
    this.glance -= dt;
    if (this.glance <= 0) {
      if (this.glanceOn > 0) {
        this.glanceOn = 0;
        this.glance = 2.2 + this.rng() * 3.2;
      } else {
        this.glanceOn = 1;
        this.tilt = (this.rng() < 0.5 ? -1 : 1) * (0.24 + this.rng() * 0.14);
        this.glance = 1.5 + this.rng() * 1.4;
      }
    }

    const { p, rate } = this.target();
    const k = 1 - Math.exp(-rate * dt);
    for (const key of KEYS) {
      if (key === 'spin') c.spin = p.spin;
      else c[key] += (p[key] - c[key]) * k;
    }

    // --- 体 ---
    const sq = c.squash;
    this.body.position.y = c.lift;
    this.body.rotation.y = c.spin;
    this.body.scale.set(1 + sq * 0.5, 1 - sq, 1 + sq * 0.5);
    P.hips.position.set(c.hipX, c.hipY, c.hipZ);
    P.hips.rotation.set(c.hipP, c.hipW, c.hipR, 'YXZ');
    P.chest.rotation.set(c.chP, c.chW, c.chR, 'YXZ');
    let hw = c.hdW;
    let hp = c.hdP;
    if (this.lookTarget) {
      this.root.updateWorldMatrix(true, true);
      const v = P.chest.worldToLocal(this.vA.copy(this.lookTarget)).sub(P.head.position);
      hw = clamp(Math.atan2(v.x, v.z), -1.15, 1.15);
      hp = clamp(-Math.atan2(v.y, Math.hypot(v.x, v.z)), -0.6, 0.55) + c.hdP * 0.3;
    }
    P.head.rotation.set(hp, hw, c.hdR, 'YXZ');

    // --- 耳: 頭の上下におくれてゆれる ---
    const headY = this.body.position.y + P.hips.position.y + c.hipP * -0.3;
    const vel = dt > 0 ? (headY - this.lastHeadY) / dt : 0;
    this.lastHeadY = headY;
    const want = c.ear - clamp(vel * 0.5, -0.9, 0.9);
    this.earVel += ((want - this.earPos) * 210 - this.earVel * 15) * dt;
    this.earPos = clamp(this.earPos + this.earVel * dt, -1.6, 1.6);
    P.earL.rotation.set(-this.earPos * 0.55, 0, this.earPos * 0.3);
    P.earR.rotation.set(-this.earPos * 0.55, 0, -this.earPos * 0.3);

    // --- 表情 ---
    const shut = clamp01(Math.max(c.lid, lid));
    const sadLid = Math.max(0, -c.brow) * 0.35;
    P.lidL.rotation.set(lerp(-1.32, 0.16, shut) + sadLid * 0.6, 0, sadLid * 0.5);
    P.lidR.rotation.set(lerp(-1.32, 0.16, shut) + sadLid * 0.6, 0, -sadLid * 0.5);
    const by = 0.128 + c.browUp * 0.026 - Math.max(0, c.brow) * 0.014;
    P.browL.position.y = P.browR.position.y = by;
    P.browL.rotation.z = c.brow * 0.5 + c.browUp * 0.12;
    P.browR.rotation.z = -c.brow * 0.5 - c.browUp * 0.12;
    const pant = this.anim === 'run' || this.anim === 'zoomies' ? 14 : 7;
    P.tongue.scale.set(1, Math.max(0.02, c.tongue * (0.93 + 0.1 * Math.sin(this.clock * pant))), 1);
    P.tongue.visible = c.tongue > 0.06;

    // --- しっぽ: 力をためると締まってふるえる ---
    this.wagPhase += dt * (7 + c.wag * 15);
    const shake = Math.max(0, c.tailUp) * Math.sin(this.clock * 62) * 0.07;
    P.tail.rotation.set(-c.tailUp * 0.3, shake + Math.sin(this.wagPhase) * 0.42 * c.wag, Math.sin(this.wagPhase) * 0.22 * c.wag + shake);
    P.tail.scale.setScalar(1 + Math.max(0, c.tailUp) * 0.2);

    // --- クラブと手 ---
    this.root.updateWorldMatrix(true, true);
    const lh = this.vB.set(c.lhx, c.lhy, c.lhz);
    const rh = this.vC.set(c.rhx, c.rhy, c.rhz);
    const inMouth = this.anim === 'run' || this.anim === 'zoomies';
    if (c.grip > 0.5) {
      const amp = this.swingAmp;
      // 構えたときはボールの少し後ろに置く（ボールが隠れないように）
      const rest = (this.putter ? 0.36 : 0.22) * this.rest;
      const a = (this.swing >= 0 ? this.swing * 1.92 * amp : this.swing * 2.0 * amp) + rest;
      const wr = this.swing >= 0 ? smoothstep(0.3, 1, this.swing) * 0.85 * amp * amp : -smoothstep(0.25, 1, -this.swing) * 0.7 * amp * amp;
      this.qA.setFromAxisAngle(AXIS, a);
      const hand = this.vA.subVectors(HAND0, PIVOT).applyQuaternion(this.qA).add(PIVOT);
      const dir = new THREE.Vector3().subVectors(BALL0, HAND0).normalize().applyQuaternion(this.qB.setFromAxisAngle(AXIS, a + wr));
      this.club.position.copy(hand);
      this.club.quaternion.setFromUnitVectors(Pug.DOWN, dir);
      // ヘッドの向きをスイングの面に合わせる
      const fwd = new THREE.Vector3(1, 0, 0).applyQuaternion(this.club.quaternion);
      const wantX = new THREE.Vector3(1, 0, 0).applyQuaternion(this.qB);
      const roll = Math.atan2(new THREE.Vector3().crossVectors(fwd, wantX).dot(dir), fwd.dot(wantX));
      this.club.quaternion.premultiply(this.qA.setFromAxisAngle(dir, roll));
      rh.copy(hand).addScaledVector(dir, 0.05);
      lh.copy(hand).addScaledVector(dir, -0.02);
    } else if (inMouth) {
      // クラブを口にくわえて走る
      P.head.updateWorldMatrix(true, false);
      const m = this.body.worldToLocal(P.head.localToWorld(this.vA.set(0.2, -0.105, 0.3)));
      this.club.position.copy(m);
      P.head.getWorldQuaternion(this.qA);
      this.body.getWorldQuaternion(this.qB).invert();
      this.club.quaternion.copy(this.qB.multiply(this.qA)).multiply(this.qA.setFromEuler(new THREE.Euler(0, 0, -Math.PI / 2)));
    } else {
      // 右手に軽く持つ
      this.club.position.copy(rh);
      this.club.quaternion.setFromEuler(new THREE.Euler(this.anim === 'watch' ? 2.5 : 0.15, 0, this.anim === 'watch' ? 0.3 : -0.5));
    }
    const noClub = this.anim === 'sit' || this.anim === 'wave' || this.anim === 'flop' || this.anim === 'idle';
    this.club.visible = !noClub;

    this.limb(P.armL, lh, null, c.grip);
    this.limb(P.armR, rh, null, c.grip);
    this.limb(P.legL, this.vB.set(c.lfx, c.lfy, c.lfz), c.lfp, 0, 0.1);
    this.limb(P.legR, this.vC.set(c.rfx, c.rfy, c.rfz), c.rfp, 0, -0.1);
  }

  /** つけ根から目標点まで、ぬいぐるみの手足を向けて伸ばす */
  private limb(l: Limb, at: THREE.Vector3, footPitch: number | null, grip: number, toe = 0): void {
    const parent = l.joint.parent!;
    parent.updateWorldMatrix(true, false);
    const v = parent.worldToLocal(this.body.localToWorld(at)).sub(l.joint.position);
    const d = clamp(v.length(), 0.05, 0.62);
    v.normalize();
    l.joint.quaternion.setFromUnitVectors(Pug.DOWN, v);
    const reach = Math.max(0.04, d - 0.012);
    l.tube.scale.set(1, reach / l.len, 1);
    l.paw.position.set(0, -d, 0);
    if (footPitch !== null) {
      // 足裏は体の向きに水平
      l.joint.updateWorldMatrix(false, false);
      l.joint.getWorldQuaternion(this.qA).invert();
      this.body.getWorldQuaternion(this.qB);
      l.paw.quaternion.copy(this.qA).multiply(this.qB).multiply(this.qA.setFromEuler(new THREE.Euler(footPitch, toe * 2, 0)));
    } else l.paw.quaternion.identity();
    void grip;
  }
}
