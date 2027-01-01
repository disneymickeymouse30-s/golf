import * as THREE from 'three';
import { clamp, headingToDir, lerp } from '../core/math';
import { BALL_R, CUP_R, sampleAt } from '../core/physics';
import { Terrain } from '../core/terrain';
import type { HoleDef, Mood, ShotEvent, ShotResult, Wind } from '../core/types';
import { Rig } from './camera';
import { shared } from './felt';
import { Fx } from './fx';
import { Gallery } from './gallery';
import { build } from './geo';
import { buildGround, type Ground } from './ground';
import { PALETTES, type Palette } from './palette';
import { Ball, Flag, GroundLine, Hoop, SlopePaws, Trail } from './props';
import { Pug, type Look } from './pug/pug';
import { furQuality } from './pug/fur';
import { buildScenery, type Scenery } from './scenery';
import { buildSky, type Sky } from './sky';
import { Tufts } from './tufts';
import { buildWater } from './water';
import { feltMaterial } from './felt';

export type Quality = 'high' | 'mid' | 'low';

interface Playing {
  r: ShotResult;
  putt: boolean;
  t: number;
  ev: number;
  speed: number;
  land: number;
  nearPin: boolean;
  raised: number;
  onEvent: (e: ShotEvent) => void;
  onEnd: () => void;
  done: boolean;
}

interface World {
  root: THREE.Group;
  terrain: Terrain;
  pal: Palette;
  ground: Ground;
  scenery: Scenery;
  sky: Sky;
  tufts: Tufts;
  flag: Flag;
  paws: SlopePaws;
  gallery: Gallery;
  peg: THREE.Mesh;
}

/** 3D の舞台。コースを組み立て、1打を再生し、毎フレーム描く */
export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly rig = new Rig();
  readonly ball = new Ball();
  readonly fx = new Fx();
  readonly trail = new Trail();
  readonly aimLine = new GroundLine(0xffffff);
  readonly puttLine = new GroundLine(0xfff2a8, 70);
  readonly hoop = new Hoop();
  pug: Pug;
  world: World | null = null;
  quality: Quality;
  wind: Wind = { yaw: 0, speed: 0 };
  private readonly sun = new THREE.DirectionalLight(0xffffff, 2);
  private readonly hemi = new THREE.HemisphereLight(0xffffff, 0xffffff, 1);
  private playing: Playing | null = null;
  private dpr = 1;
  private w = 1;
  private h = 1;
  private readonly tmp = new THREE.Vector3();
  private readonly lodAt = new THREE.Vector3(1e9, 0, 0);
  private ballHidden = false;
  private ballInCup = false;
  private teeUp = false;
  private frames = 0;
  private slow = 0;
  private heavy = 0;
  private readonly fog = new THREE.Fog(0xffffff, 100, 900);
  /** 自動の画質調整を許すか */
  auto = true;
  aim: { pts: number[]; spacing: number; hoop: { x: number; z: number } | null } | null = null;
  putt: number[] | null = null;
  /** ゆっくり再生（入るかどうかの瞬間） */
  private slowmo = 1;
  hitStop = 0;

  constructor(canvas: HTMLCanvasElement, look: Look, quality: Quality) {
    this.quality = quality;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = quality !== 'low';
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    furQuality.shells = quality === 'high' ? 9 : quality === 'mid' ? 7 : 5;
    this.pug = new Pug(look);
    this.sun.castShadow = quality !== 'low';
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.normalBias = 0.02;
    Object.assign(this.sun.shadow.camera, { left: -2.1, right: 2.1, top: 2.1, bottom: -2.1, near: 1, far: 26 });
    this.scene.fog = this.fog;
    this.scene.add(
      this.sun, this.sun.target, this.hemi,
      this.pug.root, this.ball.group, this.fx.mesh, this.trail.mesh,
      this.aimLine.mesh, this.puttLine.mesh, this.hoop.group,
    );
    this.aimLine.visible = this.puttLine.visible = false;
    this.hoop.group.visible = false;
  }

  private maxDpr(): number {
    const d = window.devicePixelRatio || 1;
    return Math.min(d, this.quality === 'high' ? 2 : this.quality === 'mid' ? 1.5 : 1.15);
  }

  resize(w: number, h: number): void {
    this.w = Math.max(1, w);
    this.h = Math.max(1, h);
    this.dpr = this.maxDpr();
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(this.w, this.h, false);
    this.rig.cam.aspect = this.w / this.h;
    this.rig.cam.updateProjectionMatrix();
  }

  setQuality(q: Quality): void {
    if (q === this.quality) return;
    this.quality = q;
    this.sun.castShadow = q !== 'low';
    this.resize(this.w, this.h);
  }

  /** 前のホール。新しいホールを1回描くまで残して、同じシェーダーを使いまわす */
  private old: World | null = null;
  private warming = false;

  /** シェーダーを裏で準備する。画面をおおっている間に呼ぶ。終わるまで描画は休む */
  async warm(): Promise<void> {
    this.warming = true;
    const limit = new Promise<void>((ok) => window.setTimeout(ok, 8000));
    try {
      await Promise.race([this.renderer.compileAsync(this.scene, this.rig.cam).then(() => undefined), limit]);
    } catch {
      // 失敗しても、最初に描くときに準備される
    }
    this.warming = false;
  }

  /** ホールを組み立てる */
  load(def: HoleDef, flip: 1 | -1, mood: Mood, pin: { x: number; z: number } | number): Terrain {
    if (this.old) this.drop(this.old);
    this.old = this.world;
    this.playing = null;
    if (this.old) this.scene.remove(this.old.root);
    const t = new Terrain(def, flip);
    const pal = PALETTES[mood];
    const root = new THREE.Group();
    const ground = buildGround(t, pal);
    const water = buildWater(t, pal);
    const scenery = buildScenery(t, pal, ground.farHeight);
    const sky = buildSky(pal, def.no + (flip < 0 ? 20 : 0), t.greenCenter);
    const tufts = new Tufts(t, pal, this.quality === 'low' ? 700 : 2400, this.quality === 'low' ? 6 : 10);
    const flag = new Flag(def.no, pal);
    const paws = new SlopePaws(t);
    const gallery = new Gallery(t);
    const peg = new THREE.Mesh(
      build([
        { g: new THREE.CylinderGeometry(0.03, 0.045, 0.05, 18), c: 0xf2c14e, at: [0, 0.025, 0] },
        { g: new THREE.TorusGeometry(0.033, 0.008, 6, 20).rotateX(Math.PI / 2), c: 0xfff6e4, at: [0, 0.05, 0] },
      ]),
      feltMaterial({ vertexColors: true, grain: 0.05, rim: 0.5, scale: 4 }),
    );
    peg.castShadow = true;
    root.add(ground.group, scenery.group, sky.group, tufts.mesh, flag.group, paws.mesh, gallery.mesh, peg);
    if (water) root.add(water);
    this.scene.add(root);
    this.world = { root, terrain: t, pal, ground, scenery, sky, tufts, flag, paws, gallery, peg };
    this.sun.color.set(pal.sunLight);
    this.sun.intensity = pal.sunPower;
    this.hemi.color.set(pal.hemiSky);
    this.hemi.groundColor.set(pal.hemiGround);
    this.hemi.intensity = pal.hemiPower;
    this.fog.color.set(pal.fog);
    shared.rim.value.set(pal.night ? 0xaab4ff : 0xffffff);
    this.renderer.setClearColor(pal.quilt[1]!);
    this.rig.bind(t);
    this.setPin(typeof pin === 'number' ? t.pins[pin % t.pins.length]! : pin);
    this.lodAt.set(1e9, 0, 0);
    this.trail.hide();
    this.fx.clear();
    peg.visible = false;
    return t;
  }

  /** 使いおわったホールを片づける */
  private drop(w: World): void {
    w.ground.dispose();
    w.root.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) {
        (o.geometry as THREE.BufferGeometry).dispose();
        const m = o.material as THREE.Material | THREE.Material[];
        for (const q of Array.isArray(m) ? m : [m]) {
          const map = (q as THREE.MeshBasicMaterial).map;
          map?.dispose();
          q.dispose();
        }
        if (o instanceof THREE.InstancedMesh) o.dispose();
      }
    });
  }

  get terrain(): Terrain {
    return this.world!.terrain;
  }

  setPin(p: { x: number; z: number }): void {
    const w = this.world!;
    const y = w.terrain.height(p.x, p.z);
    this.rig.pin.set(p.x, y, p.z);
    w.flag.group.position.set(p.x, y, p.z);
    w.ground.uniforms.uCup.value.set(p.x, p.z, CUP_R);
  }

  /** ボールを地面に置く。tee なら台の上にのせる */
  placeBall(x: number, z: number, tee = false): void {
    const t = this.terrain;
    const y = t.height(x, z);
    this.ballHidden = false;
    this.ballInCup = false;
    this.teeUp = tee;
    this.ball.place(x, y + BALL_R + (tee ? 0.05 : 0), z);
    this.rig.ball.copy(this.ball.pos);
    const peg = this.world!.peg;
    peg.visible = tee;
    peg.position.set(x, y, z);
  }

  hideBall(v: boolean): void {
    this.ballHidden = v;
  }

  /** パグをボールの横に立たせる */
  stance(yaw: number): void {
    this.pug.stand(this.ball.pos, yaw, (x, z) => this.terrain.height(x, z));
    this.rig.pug.copy(this.pug.root.position);
  }

  /** 1打を再生する。終わったら onEnd */
  play(r: ShotResult, putt: boolean, color: number, onEvent: (e: ShotEvent) => void, onEnd: () => void): void {
    const first = r.events.find((e) => e.type === 'bounce' || e.type === 'splash');
    const land = putt ? 0 : (first?.t ?? r.duration);
    const pin = this.rig.pin;
    let lx = r.pos.x;
    let lz = r.pos.z;
    if (first) {
      lx = first.x;
      lz = first.z;
    }
    const far = Math.hypot(r.samples[1]! - pin.x, r.samples[3]! - pin.z);
    const nearPin = !putt && land > 1.6 && Math.hypot(lx - pin.x, lz - pin.z) < 30 && far > 45;
    this.playing = { r, putt, t: 0, ev: 0, speed: 1, land, nearPin, raised: this.teeUp ? 0.05 : 0, onEvent, onEnd, done: false };
    if (!putt) this.trail.set(r, color, Math.min(r.duration, land + 1.3));
    else this.trail.hide();
    this.slowmo = 1;
  }

  /** 早送り */
  hurry(k: number): void {
    if (this.playing) this.playing.speed = k;
  }
  get busy(): boolean {
    return this.playing !== null;
  }
  get shotTime(): number {
    return this.playing?.t ?? 0;
  }

  /** 残りをとばして結果だけにする */
  finish(): void {
    const p = this.playing;
    if (p) p.speed = 60;
  }

  private step(dt: number): void {
    const p = this.playing;
    if (!p) return;
    const r = p.r;
    const pin = this.rig.pin;
    // カップ目前の転がりは、少しだけゆっくり見せる
    let slow = 1;
    if (p.speed <= 1.01) {
      const d = Math.hypot(this.ball.pos.x - pin.x, this.ball.pos.z - pin.z);
      if (p.putt && d < 0.75 && p.t > 0.5 && r.duration > 1.1) slow = 0.62;
    }
    this.slowmo += (slow - this.slowmo) * (1 - Math.exp(-dt * 8));
    p.t += dt * p.speed * this.slowmo;
    const s = sampleAt(r, p.t, this.tmp);
    const lift = p.raised * Math.max(0, 1 - p.t / 0.12);
    this.ball.pos.set(s.x, s.y + lift, s.z);
    while (p.ev < r.events.length && r.events[p.ev]!.t <= p.t) {
      const e = r.events[p.ev++]!;
      if (e.type === 'cup') this.ballInCup = true;
      if (e.type === 'splash') this.ballHidden = true;
      p.onEvent(e);
    }
    this.rig.ball.copy(this.ball.pos);
    if (this.rig.view.k === 'flight') this.rig.view.t = p.t;
    this.trail.head(p.t, this.rig.px(this.h) * 2.1);
    if (!p.done && p.t >= r.duration) {
      p.done = true;
      this.playing = null;
      p.onEnd();
    }
  }

  /** 打った瞬間から見送りのカメラへ */
  follow(yaw: number): void {
    const p = this.playing;
    if (!p) return;
    this.rig.go({ k: 'flight', yaw, putt: p.putt, t: 0, land: p.land, end: p.r.duration, nearPin: p.nearPin, cup: p.r.end === 'cup' });
  }

  frame(dt: number): void {
    const w = this.world;
    if (!w || this.warming) return;
    const real = Math.min(dt, 0.1);
    let d = real;
    if (this.hitStop > 0) {
      this.hitStop -= real;
      d = real * 0.06;
    }
    shared.time.value += real;
    const wd = headingToDir(this.wind.yaw);
    shared.wind.value.set(wd.x * this.wind.speed, wd.z * this.wind.speed);
    this.step(d);
    this.pug.update(d);
    const rig = this.rig;
    rig.pug.copy(this.pug.root.position);
    rig.update(real, this.h);
    const cam = rig.cam;
    const px = rig.px(this.h);
    const isMap = rig.view.k === 'map';

    const ground = (x: number, z: number): number => {
      const h = w.terrain.height(x, z);
      return w.terrain.distWater(x, z) < 0 ? Math.max(h, w.terrain.levelAt(x, z)) : h;
    };
    this.ball.group.visible = !this.ballHidden;
    this.ball.update(ground, cam.position, px * (isMap ? 7 : this.playing && !this.playing.putt ? 3.4 : 2.6), this.ballInCup);
    w.flag.update(real, cam.position, this.wind.yaw, this.wind.speed);
    w.paws.update(real, px);
    w.gallery.update(real);
    this.fx.update(d, px);

    // 狙いの線
    const aim = this.aim;
    this.aimLine.visible = aim !== null;
    this.hoop.group.visible = aim !== null && aim.hoop !== null;
    if (aim) {
      this.aimLine.set(w.terrain, aim.pts, aim.spacing, cam.position, px * (isMap ? 2.2 : 1.5));
      if (aim.hoop) this.hoop.set(aim.hoop.x, ground(aim.hoop.x, aim.hoop.z), aim.hoop.z, cam.position, px * (isMap ? 1.4 : 1), shared.time.value);
    }
    this.puttLine.visible = this.putt !== null;
    if (this.putt) this.puttLine.set(w.terrain, this.putt, 0.3, cam.position, px * 2.2, true);

    // 影は主役のまわりだけ。ボールが遠くへ行ったらボールについていく
    const f = this.playing && !this.playing.putt && this.playing.t > 1.2 ? this.ball.pos : this.pug.root.position;
    this.sun.target.position.set(f.x + (f === this.pug.root.position ? 0.25 : 0), f.y + 0.3, f.z);
    this.tmp.set(...w.pal.sunDir).normalize().multiplyScalar(13);
    this.sun.position.copy(this.sun.target.position).add(this.tmp);

    // 遠景と霧。上から見る地図では消す
    this.fog.near = isMap ? 4000 : w.pal.fogNear;
    this.fog.far = isMap ? 9000 : w.pal.fogFar;
    w.sky.group.visible = !isMap;
    if (!isMap) w.sky.update(cam.position);
    this.scene.background = isMap ? null : this.scene.background;
    if (this.lodAt.distanceToSquared(cam.position) > 9) {
      this.lodAt.copy(cam.position);
      w.scenery.updateLod(cam.position, isMap ? 0 : this.quality === 'high' ? 62 : this.quality === 'mid' ? 42 : 24);
    }
    // 毛足は注目しているあたりに生やす
    const close = rig.view.k === 'flight' || isMap || rig.view.k === 'intro';
    if (!close) {
      rig.forward(this.tmp);
      const k = 4.5;
      w.tufts.update(cam.position.x + this.tmp.x * k, cam.position.z + this.tmp.z * k);
    } else if (!isMap && this.playing && this.playing.t > this.playing.land - 0.6) w.tufts.update(this.ball.pos.x, this.ball.pos.z);
    w.tufts.mesh.visible = !isMap;

    // カメラとの間にある木を透かす
    const at = rig.view.k === 'flight' || rig.view.k === 'address' ? this.ball.pos : this.pug.root.position;
    shared.focus.value.set(at.x, at.y + 0.3, at.z);
    shared.seeThrough.value = isMap || rig.view.k === 'intro' ? 0 : 1;

    this.renderer.render(this.scene, cam);
    if (this.old) {
      this.drop(this.old);
      this.old = null;
    }
    this.adapt(dt);
  }

  /** 重いときは解像度を少しずつ下げる。それでも重ければ、画質を1段おとす */
  private adapt(dt: number): void {
    if (!this.auto || dt > 0.5) return;
    this.frames++;
    this.slow += dt;
    if (this.frames < 50) return;
    const ms = (this.slow / this.frames) * 1000;
    this.frames = 0;
    this.slow = 0;
    const max = this.maxDpr();
    const min = Math.min(0.9, max);
    let next = this.dpr;
    this.heavy = ms > 27 && this.dpr <= min + 0.02 ? this.heavy + 1 : 0;
    if (this.heavy >= 3 && this.quality !== 'low') {
      this.heavy = 0;
      this.setQuality(this.quality === 'high' ? 'mid' : 'low');
      return;
    }
    if (ms > 24) next = Math.max(min, this.dpr * 0.85);
    else if (ms < 17.4 && this.dpr < max) next = Math.min(max, this.dpr * 1.06);
    if (Math.abs(next - this.dpr) > 0.02) {
      this.dpr = next;
      this.renderer.setPixelRatio(next);
      this.renderer.setSize(this.w, this.h, false);
    }
  }

  // --- 出来事ごとの飾り ---

  burst(e: ShotEvent): void {
    const w = this.world!;
    const at = new THREE.Vector3(e.x, e.y, e.z);
    const k = clamp(e.power / 14, 0.15, 1);
    const far = this.rig.cam.position.distanceTo(at);
    const big = clamp(far / 14, 1, 5);
    const floor = w.terrain.height(e.x, e.z) + 0.02;
    switch (e.type) {
      case 'bounce': {
        if (e.surface === 'bunker') {
          this.fx.spray({ kind: 'sand', n: 10 + Math.round(22 * k), at, spread: 0.1 * big, up: 2.6 * k + 1, out: 1.5 * k + 0.4, size: 0.055 * big, life: 0.9, g: 8, colors: [w.pal.sand, w.pal.sand2], floor });
          break;
        }
        const tint = e.surface === 'green' || e.surface === 'fringe' ? w.pal.green : e.surface === 'fairway' || e.surface === 'tee' ? w.pal.fairA : w.pal.rough2;
        this.fx.spray({ kind: 'cotton', n: 3 + Math.round(7 * k), at, spread: 0.06 * big, up: 0.9 * k + 0.3, out: 0.9 * k + 0.25, size: 0.13 * big * (0.6 + k * 0.7), grow: 1.7, life: 0.7, g: 1.2, drag: 2.4, colors: [0xffffff, tint, tint], spin: 1 });
        break;
      }
      case 'leaf':
        this.fx.spray({ kind: ['chip', 'cotton'], n: 12, at, spread: 0.5, up: 0.8, out: 1.5, size: 0.15 * big * 0.7, life: 1.8, g: 1.6, drag: 1.3, colors: [...w.pal.trees], spin: 4, flutter: true });
        break;
      case 'trunk':
        this.fx.spray({ kind: 'star', n: 6, at, up: 1.4, out: 2.2, size: 0.15 * big * 0.8, life: 0.7, g: 3, colors: [0xffe27a, 0xffffff], spin: 4 });
        this.fx.spray({ kind: 'ring', n: 1, at, size: 0.16 * big, grow: 4, life: 0.35, g: 0, colors: [0xffffff] });
        break;
      case 'pole':
        this.fx.spray({ kind: 'spark', n: 9, at, up: 1.2, out: 2.4, size: 0.17 * big * 0.7, life: 0.6, g: 2, colors: [0xffffff, 0xffe27a], spin: 5 });
        this.fx.spray({ kind: 'ring', n: 1, at, size: 0.18 * big, grow: 5, life: 0.4, g: 0, colors: [0xffffff] });
        break;
      case 'splash': {
        at.y = w.terrain.levelAt(e.x, e.z) + 0.05;
        this.fx.spray({ kind: 'bead', n: 34, at, spread: 0.3, up: 6.2, out: 1.7, size: 0.13 * big * 0.7, life: 1.3, g: 9.5, colors: [w.pal.waterShine, w.pal.water, 0xffffff], spin: 4, floor: at.y });
        this.fx.spray({ kind: 'ring', n: 3, at, spread: 0.2, size: 0.5 * big, grow: 5, life: 0.9, g: 0, colors: [0xffffff, w.pal.waterShine] });
        break;
      }
      case 'lip':
        this.fx.spray({ kind: 'sweat', n: 3, at: at.clone().add(new THREE.Vector3(0, 0.18, 0)), up: 1.3, out: 0.7, size: 0.1, life: 0.7, g: 4, colors: [0x9fdcf5] });
        break;
      case 'cup':
        at.y = floor;
        this.fx.spray({ kind: 'ring', n: 2, at, size: 0.3, grow: 4, life: 0.5, g: 0, colors: [0xffffff, 0xffe27a] });
        break;
      case 'roll':
        break;
    }
  }

  confetti(at: THREE.Vector3, strong: number): void {
    const colors = [0xff7d6b, 0xffd35c, 0x7fd0f0, 0xb58be0, 0xffffff, 0x8fdc8a];
    this.fx.spray({ kind: ['chip', 'chip', 'thread', 'star'], n: Math.round(70 * strong), at, spread: 0.35, up: 5.4, out: 1.9, size: 0.095, life: 2.6, g: 3.4, drag: 1.5, colors, spin: 5, flutter: true, floor: at.y - 0.02 });
    this.fx.spray({ kind: ['heart', 'paw'], n: Math.round(10 * strong), at, spread: 0.25, up: 2.4, out: 0.9, size: 0.15, grow: 1.3, life: 1.6, g: 0.4, drag: 1.1, colors: [0xff8fa3, 0xffb347, 0xffffff], spin: 0.5 });
  }

  /** インパクトの飾り */
  impact(perfect: boolean, power: number, putt: boolean): void {
    const at = this.ball.pos.clone();
    if (putt) {
      if (perfect) this.fx.spray({ kind: 'spark', n: 5, at, up: 0.5, out: 0.7, size: 0.09, life: 0.4, g: 0, colors: [0xffffff, 0xffe27a], spin: 3 });
      return;
    }
    const k = lerp(0.4, 1, power);
    this.fx.spray({ kind: 'cotton', n: Math.round(8 * k), at, up: 0.9 * k, out: 1.1 * k, size: 0.1, grow: 1.8, life: 0.55, g: 0.8, drag: 2.6, colors: [0xffffff], spin: 1 });
    if (perfect) {
      this.fx.spray({ kind: 'ring', n: 2, at, size: 0.35, grow: 6, life: 0.4, g: 0, colors: [0xffffff, 0xffd35c] });
      this.fx.spray({ kind: ['spark', 'paw', 'star'], n: 16, at, up: 1.6, out: 2.6, size: 0.15, life: 0.65, g: 1.6, drag: 1.8, colors: [0xffd35c, 0xff8f6b, 0xffffff], spin: 4 });
    }
  }

  /** 画面の上でパグの頭がどこに見えるか（ふきだし用） */
  headOnScreen(out: { x: number; y: number }): { x: number; y: number } {
    this.tmp.copy(this.pug.root.position);
    this.tmp.y += 1.02;
    this.tmp.project(this.rig.cam);
    out.x = (this.tmp.x * 0.5 + 0.5) * this.w;
    out.y = (-this.tmp.y * 0.5 + 0.5) * this.h;
    return out;
  }

  /** 画面の点から、地図上の地面の位置を求める（俯瞰で狙いを動かす用） */
  pick(x: number, y: number): { x: number; z: number } | null {
    const v = new THREE.Vector3((x / this.w) * 2 - 1, -(y / this.h) * 2 + 1, 0.5).unproject(this.rig.cam);
    const o = this.rig.cam.position;
    const d = v.sub(o).normalize();
    if (d.y > -0.02) return null;
    let k = (this.ball.pos.y - o.y) / d.y;
    for (let i = 0; i < 4; i++) k = (this.terrain.height(o.x + d.x * k, o.z + d.z * k) - o.y) / d.y;
    return { x: o.x + d.x * k, z: o.z + d.z * k };
  }
}

