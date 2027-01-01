import * as THREE from 'three';
import { clamp, hash2, smoothstep } from '../core/math';
import { BALL_R, CUP_R, PIN_H } from '../core/physics';
import type { Terrain } from '../core/terrain';
import type { ShotResult } from '../core/types';
import { build, type Part } from './geo';
import { feltMaterial, shared } from './felt';
import type { Palette } from './palette';
import { drawPaw, drawTexture } from './textures';

/** 見た目のボールの半径。実物大だと小さすぎるので大きく描く */
export const BALL_VIS = 0.052;

/** 肉球マークのついた白いフェルトボール */
export class Ball {
  readonly group = new THREE.Group();
  private readonly mesh: THREE.Mesh;
  private readonly shadow: THREE.Mesh;
  private readonly last = new THREE.Vector3();
  private readonly axis = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  /** 中心の位置（物理の座標） */
  readonly pos = new THREE.Vector3();
  /** 表示倍率（遠いほど大きく描いて見失わないようにする） */
  scale = 1;

  constructor(accent = '#e5745f') {
    const map = drawTexture(512, 256, (g, w, h) => {
      g.fillStyle = '#fffdf6';
      g.fillRect(0, 0, w, h);
      for (const [x, c] of [
        [0.25, accent],
        [0.75, accent],
      ] as const) {
        drawPaw(g, x * w, h * 0.5, 36, c);
      }
      // 合わせ目のステッチ
      g.strokeStyle = '#d9cfba';
      g.lineWidth = 3;
      g.setLineDash([12, 9]);
      g.beginPath();
      for (let x = 0; x <= w; x += 4) g.lineTo(x, h / 2 + Math.cos((x / w) * Math.PI * 4) * 62);
      g.stroke();
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(BALL_VIS, 32, 22), feltMaterial({ map, grain: 0.08, rim: 0.6, scale: 5 }));
    this.mesh.castShadow = true;
    const blob = drawTexture(64, 64, (g) => {
      const r = g.createRadialGradient(32, 32, 2, 32, 32, 31);
      r.addColorStop(0, 'rgba(20,32,24,0.62)');
      r.addColorStop(0.55, 'rgba(20,32,24,0.36)');
      r.addColorStop(1, 'rgba(20,32,24,0)');
      g.fillStyle = r;
      g.fillRect(0, 0, 64, 64);
    });
    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: blob, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
    );
    this.shadow.renderOrder = 3;
    this.group.add(this.mesh, this.shadow);
  }

  setAccent(color: string): void {
    const m = this.mesh.material as THREE.MeshLambertMaterial;
    const old = m.map;
    m.map = drawTexture(512, 256, (g, w, h) => {
      g.fillStyle = '#fffdf6';
      g.fillRect(0, 0, w, h);
      for (const x of [0.25, 0.75]) drawPaw(g, x * w, h * 0.5, 36, color);
      g.strokeStyle = '#d9cfba';
      g.lineWidth = 3;
      g.setLineDash([12, 9]);
      g.beginPath();
      for (let x = 0; x <= w; x += 4) g.lineTo(x, h / 2 + Math.cos((x / w) * Math.PI * 4) * 62);
      g.stroke();
    });
    old?.dispose();
  }

  /** 瞬間移動（回転させない） */
  place(x: number, y: number, z: number): void {
    this.pos.set(x, y, z);
    this.last.copy(this.pos);
  }

  /** 1フレーム動かす。動いた分だけ転がして見せる */
  update(ground: (x: number, z: number) => number, cam: THREE.Vector3, minPx: number, inCup: boolean): void {
    const d = this.axis.subVectors(this.pos, this.last);
    const l = d.length();
    if (l > 1e-5 && l < 20) {
      const ax = new THREE.Vector3(d.z, 0, -d.x);
      const al = ax.length();
      if (al > 1e-6) {
        ax.multiplyScalar(1 / al);
        this.q.setFromAxisAngle(ax, Math.min(l / BALL_VIS, 1.1));
        this.mesh.quaternion.premultiply(this.q);
      }
    }
    this.last.copy(this.pos);
    const dist = cam.distanceTo(this.pos);
    this.scale = inCup ? 1 : Math.max(1, (dist * minPx) / BALL_VIS);
    const r = BALL_VIS * this.scale;
    this.mesh.scale.setScalar(this.scale);
    this.mesh.position.set(this.pos.x, this.pos.y - BALL_R + r, this.pos.z);
    const gy = ground(this.pos.x, this.pos.z);
    const h = Math.max(0, this.pos.y - BALL_R - gy);
    this.shadow.visible = !inCup && h < 60;
    const s = r * (2.7 + h * 0.05);
    this.shadow.position.set(this.pos.x, gy + 0.012, this.pos.z);
    this.shadow.scale.set(s, 1, s);
    (this.shadow.material as THREE.MeshBasicMaterial).opacity = 0.9 / (1 + h * 0.06);
  }
}

/** まち針の旗ざおと、ホール番号を縫いつけた三角旗、カップ */
export class Flag {
  readonly group = new THREE.Group();
  private readonly pole: THREE.Mesh;
  private readonly cloth: THREE.Mesh;
  private readonly base: THREE.Group = new THREE.Group();
  private readonly uWave = { value: 0 };
  private lift = 0;
  private wantLift = 0;
  private yaw = 0;
  /** 旗を隠す（むずかしいモードで遠くの目印を消すとき） */
  far = true;

  constructor(no: number, pal: Palette) {
    const L = PIN_H;
    this.pole = new THREE.Mesh(
      build([
        { g: new THREE.CylinderGeometry(0.021, 0.021, L, 10), c: 0xdfe5ec, at: [0, L / 2, 0] },
        { g: new THREE.SphereGeometry(0.085, 20, 14), c: 0xf25f5c, at: [0, L + 0.03, 0] },
      ]),
      feltMaterial({ vertexColors: true, grain: 0.03, rim: 0.7, seeThrough: false }),
    );
    this.pole.castShadow = true;
    const map = drawTexture(256, 192, (g, w, h) => {
      g.clearRect(0, 0, w, h);
      g.beginPath();
      g.moveTo(0, 4);
      g.quadraticCurveTo(w * 0.55, h * 0.2, w - 6, h / 2);
      g.quadraticCurveTo(w * 0.55, h * 0.8, 0, h - 4);
      g.closePath();
      g.fillStyle = '#ee5d50';
      g.fill();
      g.save();
      g.clip();
      g.globalAlpha = 0.1;
      g.strokeStyle = '#000';
      for (let i = -h; i < w; i += 7) {
        g.beginPath();
        g.moveTo(i, 0);
        g.lineTo(i + h, h);
        g.stroke();
      }
      g.restore();
      g.strokeStyle = '#fff6e4';
      g.lineWidth = 5;
      g.setLineDash([13, 9]);
      g.beginPath();
      g.moveTo(10, 18);
      g.quadraticCurveTo(w * 0.52, h * 0.26, w - 30, h / 2);
      g.quadraticCurveTo(w * 0.52, h * 0.74, 10, h - 18);
      g.stroke();
      g.setLineDash([]);
      g.fillStyle = '#fff6e4';
      g.font = '900 96px "Zen Maru Gothic", "Hiragino Maru Gothic ProN", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(String(no), w * 0.32, h * 0.53);
    });
    const W = 0.92;
    const H = 0.66;
    const cg = new THREE.PlaneGeometry(W, H, 14, 1);
    cg.translate(W / 2 + 0.02, L - H / 2 - 0.06, 0);
    const cm = new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide, alphaTest: 0.5 });
    cm.onBeforeCompile = (s) => {
      s.uniforms.uTime = shared.time;
      s.uniforms.uWave = this.uWave;
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime, uWave;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          {
            float u = position.x;
            float w = uWave;
            transformed.z += sin(u * 7.5 - uTime * (4.0 + w * 9.0)) * (0.03 + 0.07 * w) * u;
            // 風が弱いときは垂れ下がる
            float droop = 1.0 - w;
            transformed.y -= u * u * 0.55 * droop + u * 0.18 * droop;
            transformed.x *= 1.0 - 0.28 * droop;
          }`,
        );
    };
    this.cloth = new THREE.Mesh(cg, cm);
    this.cloth.castShadow = true;
    this.base.add(this.pole, this.cloth);
    this.group.add(this.base);

    // カップ: 内側の筒と、ふちのハトメ
    const inner = new THREE.Mesh(
      new THREE.CylinderGeometry(CUP_R, CUP_R, 0.24, 36, 4, true),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        vertexShader: 'varying float vY; void main() { vY = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: 'varying float vY; void main() { float k = smoothstep(-0.12, 0.12, vY); gl_FragColor = vec4(mix(vec3(0.05, 0.05, 0.06), vec3(0.62, 0.58, 0.5), k * k), 1.0);\n#include <colorspace_fragment>\n}',
      }),
    );
    inner.position.y = -0.122;
    const bottom = new THREE.Mesh(new THREE.CircleGeometry(CUP_R, 30).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x17181b }));
    bottom.position.y = -0.24;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(CUP_R + 0.008, 0.011, 8, 44).rotateX(Math.PI / 2), feltMaterial({ color: pal.stitch, grain: 0.05, rim: 0.4, scale: 4 }));
    ring.position.y = 0.002;
    ring.receiveShadow = true;
    this.group.add(inner, bottom, ring);
  }

  /** ピンを抜く・戻す */
  pull(out: boolean, now = false): void {
    this.wantLift = out ? 1 : 0;
    if (now) this.lift = this.wantLift;
  }

  update(dt: number, cam: THREE.Vector3, windYaw: number, windSpeed: number): void {
    this.lift += (this.wantLift - this.lift) * (1 - Math.exp(-dt * 7));
    const d = Math.hypot(cam.x - this.group.position.x, cam.z - this.group.position.z);
    // 遠くからでも見えるように、離れるほど大きくする
    const k = this.far ? Math.max(1, Math.min(7, d / 42)) : 1;
    this.base.scale.setScalar(k);
    this.base.visible = this.lift < 0.97;
    this.base.position.y = this.lift * 3;
    this.uWave.value += (clamp(windSpeed / 7, 0.12, 1) - this.uWave.value) * (1 - Math.exp(-dt * 2));
    // 旗は風下へなびく
    const want = Math.PI / 2 - windYaw;
    let dy = want - this.yaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    this.yaw += dy * (1 - Math.exp(-dt * 1.6));
    this.cloth.rotation.y = this.yaw + Math.sin(shared.time.value * 0.9) * 0.08;
  }
}

/** ボールが引く糸。1打ぶんの軌跡を先に作っておき、時刻に合わせて見せていく */
export class Trail {
  readonly mesh: THREE.Mesh;
  private readonly u = {
    uHead: { value: 0 },
    uColor: { value: new THREE.Color(0xff6f5b) },
    uFade: { value: 1 },
    uPx: { value: 0.002 },
  };

  constructor() {
    const m = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: this.u,
      vertexShader: `
        attribute vec3 aDir; attribute vec3 aInfo; varying vec3 vI; uniform float uPx;
        void main() {
          vec4 w = modelMatrix * vec4(position, 1.0);
          vec3 v = cameraPosition - w.xyz;
          float d = length(v);
          vec3 s = normalize(cross(aDir, v / d) + vec3(1e-5, 0.0, 0.0));
          float r = max(0.028, d * uPx);
          w.xyz += s * aInfo.x * r;
          vI = aInfo;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: `
        varying vec3 vI; uniform float uHead, uFade; uniform vec3 uColor;
        void main() {
          if (vI.y > uHead) discard;
          // 並縫いの糸: 表に出ている所だけ見える
          float seg = fract(vI.z);
          float a = smoothstep(0.0, 0.06, seg) * smoothstep(0.72, 0.66, seg);
          a *= 1.0 - smoothstep(0.72, 1.0, abs(vI.x));
          float age = uHead - vI.y;
          a *= mix(1.0, 0.45, smoothstep(0.4, 3.5, age));
          vec3 c = mix(uColor, vec3(1.0), 0.45 * (1.0 - abs(vI.x)) + 0.12 * sin(vI.z * 60.0));
          gl_FragColor = vec4(c, a * uFade);
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    this.mesh.visible = false;
  }

  /** 1打の記録から糸を作る。upTo 秒より先は作らない（転がりの部分は糸を引かない） */
  set(r: ShotResult, color: number, upTo: number): void {
    const pos: number[] = [];
    const dir: number[] = [];
    const info: number[] = [];
    const idx: number[] = [];
    const s = r.samples;
    let len = 0;
    let n = 0;
    let lx = 0;
    let ly = 0;
    let lz = 0;
    let last = -1;
    for (let i = 0; i < r.count; i++) {
      const t = s[i * 4]!;
      if (t > upTo) break;
      const x = s[i * 4 + 1]!;
      const y = s[i * 4 + 2]! + 0.02;
      const z = s[i * 4 + 3]!;
      if (last >= 0) {
        const d = Math.hypot(x - lx, y - ly, z - lz);
        if (d < 0.25) continue;
        len += d;
      }
      const j = Math.min(r.count - 1, i + 1);
      const k = Math.max(0, i - 1);
      let dx = s[j * 4 + 1]! - s[k * 4 + 1]!;
      let dy = s[j * 4 + 2]! - s[k * 4 + 2]!;
      let dz = s[j * 4 + 3]! - s[k * 4 + 3]!;
      const l = Math.hypot(dx, dy, dz) || 1;
      dx /= l;
      dy /= l;
      dz /= l;
      for (const side of [-1, 1]) {
        pos.push(x, y, z);
        dir.push(dx, dy, dz);
        info.push(side, t, 0);
      }
      info[info.length - 4] = len;
      info[info.length - 1] = len;
      if (n > 0) idx.push(n * 2 - 2, n * 2 - 1, n * 2, n * 2 - 1, n * 2 + 1, n * 2);
      n++;
      lx = x;
      ly = y;
      lz = z;
      last = i;
    }
    // 1針の長さは飛んだ距離に合わせる
    const stitch = clamp(len / 26, 0.9, 7);
    for (let i = 2; i < info.length; i += 3) info[i] = info[i]! / stitch;
    this.mesh.geometry.dispose();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aDir', new THREE.Float32BufferAttribute(dir, 3));
    g.setAttribute('aInfo', new THREE.Float32BufferAttribute(info, 3));
    g.setIndex(idx);
    this.mesh.geometry = g;
    this.mesh.visible = n > 1;
    this.u.uColor.value.set(color);
    this.u.uHead.value = 0;
    this.u.uFade.value = 1;
  }

  head(t: number, px: number): void {
    this.u.uHead.value = t;
    this.u.uPx.value = px;
  }
  fade(v: number): void {
    this.u.uFade.value = v;
    if (v <= 0.01) this.mesh.visible = false;
  }
  hide(): void {
    this.mesh.visible = false;
  }
}

/** 地面にぬいつけた点線。狙いの線とパットのガイドに使う */
export class GroundLine {
  readonly mesh: THREE.InstancedMesh;
  private readonly m = new THREE.Matrix4();
  private readonly p = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private readonly x = new THREE.Vector3();
  private readonly y = new THREE.Vector3();
  private readonly z = new THREE.Vector3();
  private readonly max: number;

  constructor(color: number, max = 90) {
    this.max = max;
    const g = new THREE.CapsuleGeometry(0.5, 1, 2, 8).rotateX(Math.PI / 2);
    this.mesh = new THREE.InstancedMesh(
      g,
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
      max,
    );
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.renderOrder = 4;
  }

  /** 点列 [x,z,x,z,…] に沿って並縫い。遠くほど針目を長く太くして、見え方をそろえる */
  set(t: Terrain, pts: readonly number[], spacing: number, cam: THREE.Vector3, px: number, taper = false): void {
    let n = 0;
    let want = spacing * 0.5;
    let done = 0;
    let total = 0;
    for (let i = 2; i < pts.length; i += 2) total += Math.hypot(pts[i]! - pts[i - 2]!, pts[i + 1]! - pts[i - 1]!);
    for (let i = 2; i < pts.length && n < this.max; i += 2) {
      const ax = pts[i - 2]!;
      const az = pts[i - 1]!;
      const bx = pts[i]!;
      const bz = pts[i + 1]!;
      const l = Math.hypot(bx - ax, bz - az);
      if (l < 1e-6) continue;
      const tx = (bx - ax) / l;
      const tz = (bz - az) / l;
      while (want <= done + l && n < this.max) {
        const u = (want - done) / l;
        const x = ax + (bx - ax) * u;
        const z = az + (bz - az) * u;
        const g = t.sample(x, z);
        this.z.set(tx, g.gx * tx + g.gz * tz, tz).normalize();
        this.y.set(-g.gx, 1, -g.gz).normalize();
        this.x.crossVectors(this.y, this.z).normalize();
        this.y.crossVectors(this.z, this.x);
        this.m.makeBasis(this.x, this.y, this.z);
        this.q.setFromRotationMatrix(this.m);
        const h = Math.max(t.height(x, z), t.levelAt(x, z) > -900 && t.distWater(x, z) < 0 ? t.levelAt(x, z) : -999);
        this.p.set(x, h + 0.02, z);
        const d = cam.distanceTo(this.p);
        const w = Math.max(0.022, d * px) * (taper ? 1 - 0.6 * (want / total) : 1);
        const step = Math.max(spacing, d * 0.062);
        this.s.set(w, w * 0.4, step * 0.29);
        this.mesh.setMatrixAt(n++, this.m.compose(this.p, this.q, this.s));
        want += step;
      }
      done += l;
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  set visible(v: boolean) {
    this.mesh.visible = v;
  }
  set opacity(v: number) {
    (this.mesh.material as THREE.MeshBasicMaterial).opacity = v;
  }
  color(c: number): void {
    (this.mesh.material as THREE.MeshBasicMaterial).color.set(c);
  }
}

/** 落下点の目印: 刺しゅう枠の輪と、上にのびる糸 */
export class Hoop {
  readonly group = new THREE.Group();
  private readonly ring: THREE.Mesh;
  private readonly beam: THREE.Mesh;
  private readonly bob: THREE.Mesh;
  private readonly ax = new THREE.Vector3();

  constructor() {
    const parts: Part[] = [
      { g: new THREE.TorusGeometry(1, 0.055, 8, 56).rotateX(Math.PI / 2), c: 0xf3c987 },
      { g: new THREE.TorusGeometry(0.86, 0.03, 6, 56).rotateX(Math.PI / 2), c: 0xfff6e4 },
      { g: new THREE.BoxGeometry(0.16, 0.13, 0.26), c: 0xe3ac63, at: [0, 0, 1.07] },
      { g: new THREE.CylinderGeometry(0.05, 0.05, 0.34, 10), c: 0xd9dee6, at: [0, 0, 1.12], rot: [0, 0, Math.PI / 2] },
    ];
    this.ring = new THREE.Mesh(build(parts), new THREE.MeshBasicMaterial({ vertexColors: true }));
    this.beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.5, 0.5, 1, 8, 1, true).translate(0, 0.5, 0),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        vertexShader: 'varying float vY; void main() { vY = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: 'varying float vY; void main() { float a = step(0.4, fract(vY * 11.0)); gl_FragColor = vec4(1.0, 0.93, 0.74, a * (1.0 - vY) * 0.95);\n#include <colorspace_fragment>\n}',
      }),
    );
    this.beam.renderOrder = 7;
    this.bob = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1, 4).rotateX(Math.PI), new THREE.MeshBasicMaterial({ color: 0xff6f5b }));
    this.group.add(this.ring, this.beam, this.bob);
  }

  set(x: number, y: number, z: number, cam: THREE.Vector3, px: number, time: number): void {
    this.group.position.set(x, y, z);
    const d = cam.distanceTo(this.group.position);
    const s = Math.max(1.2, d * px * 17);
    this.ring.position.y = 0.1;
    this.ring.scale.set(s, Math.min(s, 3), s);
    // 遠いと輪が線に見えてしまうので、手前へ少し傾ける
    const tilt = 0.3 * smoothstep(40, 160, d) * (Math.abs(cam.y - y) < d * 0.6 ? 1 : 0);
    this.ring.quaternion.setFromAxisAngle(this.ax.set(cam.z - z, 0, -(cam.x - x)).normalize(), tilt);
    const h = Math.max(4, d * 0.085);
    const w = Math.max(0.05, d * px * 1.5);
    this.beam.scale.set(w, h, w);
    const b = Math.max(0.35, d * px * 6.5);
    this.bob.scale.setScalar(b);
    this.bob.position.y = h + b * (0.7 + 0.25 * Math.sin(time * 4));
    this.bob.rotation.y = time * 1.6;
  }
}

/** グリーンの傾きを見せる足あと。見えないパグが、下り坂を歩いていく */
export class SlopePaws {
  readonly mesh: THREE.Mesh;
  private readonly u = { uTime: shared.time, uShow: { value: 0 }, uTex: { value: null as THREE.Texture | null }, uPx: { value: 0.002 } };
  private want = 0;

  constructor(t: Terrain) {
    this.u.uTex.value = drawTexture(128, 128, (g) => {
      g.clearRect(0, 0, 128, 128);
      drawPaw(g, 64, 70, 44, '#fff');
    });
    const at: number[] = [];
    const info: number[] = [];
    const col: number[] = [];
    const c = t.greenCenter;
    const step = 1.5;
    const cool = new THREE.Color(0x7fd6ff);
    const mild = new THREE.Color(0xffe27a);
    const hot = new THREE.Color(0xff7a66);
    const k = new THREE.Color();
    for (let j = -24; j <= 24; j++) {
      for (let i = -24; i <= 24; i++) {
        const x0 = c.x + (i + (j & 1) * 0.5) * step;
        const z0 = c.z + j * step * 0.87;
        if (t.distGreen(x0, z0) > -0.35) continue;
        const g = t.sample(x0, z0);
        const sl = Math.hypot(g.gx, g.gz);
        if (sl < 0.004) continue;
        const dx = -g.gx / sl;
        const dz = -g.gz / sl;
        k.copy(cool).lerp(mild, smoothstep(0.012, 0.032, sl)).lerp(hot, smoothstep(0.032, 0.062, sl));
        // 急なほど歩幅が大きく、足が速い
        const pace = 0.16 + Math.min(sl, 0.09) * 2.3;
        const period = clamp(2.6 - sl * 24, 0.85, 2.6);
        const ph = hash2(i + 50, j + 50, 9);
        for (let n = 0; n < 4; n++) {
          const o = (n - 1.5) * pace;
          const side = (n & 1 ? 1 : -1) * 0.055;
          const x = x0 + dx * o - dz * side;
          const z = z0 + dz * o + dx * side;
          if (t.distGreen(x, z) > -0.1) continue;
          at.push(x, t.sample(x, z).h + 0.014, z);
          info.push(dx, dz, ph - n * 0.17, period);
          col.push(k.r, k.g, k.b);
        }
      }
    }
    const g = new THREE.InstancedBufferGeometry();
    const q = new THREE.PlaneGeometry(1, 1);
    g.index = q.index;
    g.setAttribute('position', q.attributes.position!);
    g.setAttribute('uv', q.attributes.uv!);
    g.setAttribute('aAt', new THREE.InstancedBufferAttribute(new Float32Array(at), 3));
    g.setAttribute('aInfo', new THREE.InstancedBufferAttribute(new Float32Array(info), 4));
    g.setAttribute('aCol', new THREE.InstancedBufferAttribute(new Float32Array(col), 3));
    g.instanceCount = at.length / 3;
    this.mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -5,
        polygonOffsetUnits: -5,
        side: THREE.DoubleSide,
        uniforms: this.u,
        vertexShader: `
          attribute vec3 aAt; attribute vec4 aInfo; attribute vec3 aCol;
          varying vec2 vUv; varying vec3 vC; varying float vA; uniform float uTime, uShow, uPx;
          void main() {
            vUv = uv; vC = aCol;
            float f = fract(uTime / aInfo.w + aInfo.z);
            vA = smoothstep(0.0, 0.06, f) * smoothstep(0.86, 0.5, f) * uShow;
            float d = distance(cameraPosition, aAt);
            float s = max(0.14, d * uPx * 11.0) * (1.0 + 0.25 * smoothstep(0.1, 0.0, f));
            vec2 dir = aInfo.xy;
            vec3 p = aAt + vec3(-dir.y, 0.0, dir.x) * position.x * s + vec3(dir.x, 0.0, dir.y) * position.y * s;
            gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
          }`,
        fragmentShader: `
          varying vec2 vUv; varying vec3 vC; varying float vA; uniform sampler2D uTex;
          void main() {
            float a = texture2D(uTex, vUv).a * vA;
            if (a < 0.01) discard;
            gl_FragColor = vec4(vC, a * 0.95);
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.mesh.visible = false;
  }

  show(v: number): void {
    this.want = v;
  }
  update(dt: number, px: number): void {
    this.u.uPx.value = px;
    this.u.uShow.value += (this.want - this.u.uShow.value) * (1 - Math.exp(-dt * 5));
    this.mesh.visible = this.u.uShow.value > 0.02;
  }
}
