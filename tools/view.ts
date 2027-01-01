// 開発用ビューア: /tools/view.html?mode=pug&coat=fawn&yaw=20  /  ?mode=hole&n=1&cam=tee
import * as THREE from 'three';
import { HOLES } from '../src/core/holes';
import { Terrain } from '../src/core/terrain';
import { PALETTES } from '../src/render/palette';
import { buildGround } from '../src/render/ground';
import { buildScenery } from '../src/render/scenery';
import { buildSky } from '../src/render/sky';
import { buildWater } from '../src/render/water';
import { shared } from '../src/render/felt';
import { Pug, type PugAnim } from '../src/render/pug/pug';
import { furQuality } from '../src/render/pug/fur';
import { Tufts } from '../src/render/tufts';
import { Stage } from '../src/render/stage';
import { simulate } from '../src/core/physics';
import { headingTo } from '../src/core/rules';
import { planShot } from '../src/core/bot';
import { clubCarry, PUTTER } from '../src/core/clubs';

const q = new URLSearchParams(location.search);
const num = (k: string, d: number): number => (q.has(k) ? Number(q.get(k)) : d);
if (q.get('mode') === 'stage') stageView();
else plainView();

function stageView(): void {
  const canvas = document.createElement('canvas');
  document.body.append(canvas);
  canvas.style.cssText = 'width:100vw;height:100vh;display:block';
  const st = new Stage(canvas, { coat: q.get('coat') ?? 'fawn', hat: q.get('hat') ?? 'visor', wear: q.get('wear') ?? 'argyle' }, (q.get('quality') ?? 'high') as 'high');
  st.auto = false;
  const def = HOLES[num('n', 1) - 1]!;
  const t = st.load(def, num('flip', 1) as 1 | -1, (q.get('mood') ?? def.mood) as 'noon', num('pin', 0));
  st.resize(innerWidth, innerHeight);
  st.wind = { yaw: 1, speed: num('wind', 4) };
  const v = q.get('v') ?? 'address';
  const pin = st.rig.pin;
  st.rig.bottom = num('bottom', 0.25);
  const from = { x: t.tee.x, z: t.tee.z };
  const near = num('near', -1);
  if (near >= 0) {
    const a = num('ang', 0.4) + headingTo(from, pin);
    from.x = pin.x - Math.sin(a) * near;
    from.z = pin.z + Math.cos(a) * near;
  }
  st.placeBall(from.x, from.z, near < 0);
  const surface = t.surface(from.x, from.z);
  const putt = surface === 'green' && !q.has('club');
  const dist = Math.hypot(pin.x - from.x, pin.z - from.z);
  const yaw = (near < 0 ? headingTo(from, t.aim) : headingTo(from, pin)) + num('dyaw', 0);
  st.stance(yaw);
  st.pug.setClub(putt ? 'putter' : 'wood');
  st.pug.play((q.get('anim') ?? 'address') as PugAnim);
  const club = num('club', putt ? PUTTER : near > 0 ? 7 : 0);
  if (putt) {
    st.world!.paws.show(1);
    st.putt = [from.x, from.z, from.x + Math.sin(yaw) * dist, from.z - Math.cos(yaw) * dist];
    st.world!.flag.pull(true, true);
  } else {
    const c = clubCarry(club);
    const r = simulate(t, from, { club, puttRange: 0, yaw, power: 1, timing: 0, spinX: 0, spinY: 0, treat: false, seed: 1 }, { wind: null, pin: null, carryOnly: true, noTrees: true });
    st.aim = { pts: [from.x, from.z, r.pos.x, r.pos.z], spacing: Math.max(1, c / 42), hoop: { x: r.pos.x, z: r.pos.z } };
  }
  const run = (sec: number): void => {
    for (let i = 0; i < sec * 30; i++) st.frame(1 / 30);
  };
  const quick = (sec: number): void => {
    // 描画はせずに時間だけ進める
    const ren = st.renderer.render;
    st.renderer.render = () => {};
    run(sec);
    st.renderer.render = ren;
  };
  switch (v) {
    case 'address':
      st.rig.go({ k: 'address', yaw, putt, dist }, true);
      quick(1);
      break;
    case 'map':
      st.rig.go({ k: 'map', yaw: headingTo(from, pin), target: pin }, true);
      quick(0.5);
      break;
    case 'title':
      st.aim = null;
      st.pug.play('sit');
      st.rig.go({ k: 'title', t: num('t', 0) }, true);
      quick(1);
      break;
    case 'cheer':
      st.aim = null;
      st.pug.play((q.get('anim') ?? 'joy') as PugAnim);
      st.rig.go({ k: 'cheer', yaw: st.pug.root.rotation.y + 0.3, t: 0 }, true);
      quick(0.6);
      st.confetti(st.pug.root.position.clone().setY(st.pug.root.position.y + 0.3), 1);
      quick(num('t', 0.6));
      break;
    case 'run': {
      st.aim = null;
      st.pug.play('run');
      st.pug.faceTravel(from.x - Math.sin(yaw) * 1.5, t.height(from.x - Math.sin(yaw) * 1.5, from.z + Math.cos(yaw) * 1.5), from.z + Math.cos(yaw) * 1.5, yaw);
      st.rig.go({ k: 'run', yaw }, true);
      quick(num('t', 0.5));
      break;
    }
    case 'intro':
      st.aim = null;
      st.rig.go({ k: 'intro', t: num('t', 0), total: 6 }, true);
      quick(0.1);
      break;
    case 'flight': {
      st.aim = null;
      st.putt = null;
      const plan = q.has('plan') ? planShot(t, from, pin, st.wind) : { club, puttRange: 3, yaw, power: num('power', 1), timing: num('timing', 0), spinX: 0, spinY: 0, treat: false, seed: 3 };
      const r = simulate(t, from, plan, { wind: st.wind, pin, noFlag: putt });
      st.rig.go({ k: 'address', yaw: plan.yaw, putt, dist }, true);
      quick(0.3);
      st.play(r, putt, 0xff6f5b, (e) => st.burst(e), () => {});
      st.follow(plan.yaw);
      st.impact(true, 1, putt);
      quick(num('t', 2));
      break;
    }
  }
  const ms: number[] = [];
  for (let i = 0; i < 3; i++) {
    const a = performance.now();
    st.frame(1 / 60);
    ms.push(performance.now() - a);
  }
  const info = st.renderer.info.render;
  (window as unknown as { __done: string }).__done = `tris=${info.triangles} calls=${info.calls}`;
  document.title = 'done';
}

function plainView(): void {
const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
r.setPixelRatio(num('dpr', 1));
r.setSize(innerWidth, innerHeight);
r.shadowMap.enabled = true;
r.shadowMap.type = THREE.PCFShadowMap;
document.body.append(r.domElement);
const scene = new THREE.Scene();
const cam = new THREE.PerspectiveCamera(num('fov', 50), innerWidth / innerHeight, 0.05, 3000);
const pal = PALETTES[(q.get('mood') ?? 'morning') as keyof typeof PALETTES];
const sun = new THREE.DirectionalLight(pal.sunLight, pal.sunPower);
const hemi = new THREE.HemisphereLight(pal.hemiSky, pal.hemiGround, pal.hemiPower);
scene.add(sun, sun.target, hemi);
furQuality.shells = num('shells', 9);

if ((q.get('mode') ?? 'pug') === 'pug') {
  scene.background = new THREE.Color(0xbfe3ee);
  const pug = new Pug({ coat: q.get('coat') ?? 'fawn', hat: q.get('hat') ?? 'visor', wear: q.get('wear') ?? 'argyle' });
  scene.add(pug.root);
  pug.setClub((q.get('club') ?? 'wood') as 'wood');
  pug.play((q.get('anim') ?? 'idle') as PugAnim);
  pug.swing = num('swing', 0);
  pug.swinging = q.has('swing');
  for (let i = 0; i < num('at', 1) * 60; i++) pug.update(1 / 60);
  const bm = new THREE.Mesh(new THREE.SphereGeometry(0.05, 20, 14), new THREE.MeshLambertMaterial({ color: 0xffffff }));
  bm.position.set(0, 0.05, 0.66);
  scene.add(bm);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(3, 40), new THREE.MeshLambertMaterial({ color: 0x9fcf74 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  sun.position.set(-2.2, 3.4, 2.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -1.5, right: 1.5, top: 1.5, bottom: -1.5, near: 0.5, far: 9 });
  const a = (num('yaw', 20) * Math.PI) / 180;
  const d = num('dist', 2.3);
  cam.position.set(Math.sin(a) * d, num('h', 0.85), Math.cos(a) * d);
  cam.lookAt(0, num('ty', 0.58), 0);
} else {
  const def = HOLES[num('n', 1) - 1]!;
  const t = new Terrain(def, num('flip', 1) as 1 | -1);
  const mood = PALETTES[(q.get('mood') ?? def.mood) as keyof typeof PALETTES];
  sun.color.set(mood.sunLight);
  sun.intensity = mood.sunPower;
  hemi.color.set(mood.hemiSky);
  hemi.groundColor.set(mood.hemiGround);
  hemi.intensity = mood.hemiPower;
  sun.position.set(...mood.sunDir).multiplyScalar(100);
  scene.fog = new THREE.Fog(mood.fog, mood.fogNear, mood.fogFar);
  const g = buildGround(t, mood);
  scene.add(g.group);
  g.uniforms.uCup.value.set(t.pins[0]!.x, t.pins[0]!.z, 0.115);
  g.uniforms.uRead.value = num('read', 0);
  const w = buildWater(t, mood);
  if (w) scene.add(w);
  const sc = buildScenery(t, mood, g.farHeight);
  scene.add(sc.group);
  const sky = buildSky(mood, def.no, t.greenCenter);
  scene.add(sky.group);
  const view = q.get('cam') ?? 'tee';
  const c = t.greenCenter;
  if (view === 'tee') {
    const y = t.height(t.tee.x, t.tee.z);
    cam.position.set(t.tee.x, y + num('h', 2.2), t.tee.z + 5);
    cam.lookAt(t.aim.x, t.height(t.aim.x, t.aim.z) + 6, t.aim.z);
  } else if (view === 'green') {
    const dx = t.tee.x - c.x;
    const dz = t.tee.z - c.z;
    const l = Math.hypot(dx, dz);
    const back = num('back', 34);
    const x = c.x + (dx / l) * back + num('side', 0);
    const z = c.z + (dz / l) * back;
    cam.position.set(x, t.height(x, z) + num('h', 7), z);
    cam.lookAt(c.x, t.height(c.x, c.z), c.z);
  } else if (view === 'top') {
    const mx = t.x0 + ((t.nx - 1) * 0.5) / 2;
    const mz = t.z0 + ((t.nz - 1) * 0.5) / 2;
    cam.position.set(mx, num('h', 520), mz + 1);
    cam.lookAt(mx, 0, mz);
  } else {
    const p = view.split(',').map(Number);
    cam.position.set(p[0]!, p[1]!, p[2]!);
    cam.lookAt(p[3]!, p[4]!, p[5]!);
  }
  sc.updateLod(cam.position, num('lod', 90));
  sky.update(cam.position);
  const tufts = new Tufts(t, mood, 3000, 11);
  scene.add(tufts.mesh);
  const fw = cam.getWorldDirection(new THREE.Vector3());
  tufts.update(cam.position.x + fw.x * 7, cam.position.z + fw.z * 7);
}
shared.time.value = num('t', 3);
cam.updateProjectionMatrix();
r.render(scene, cam);
const info = r.info.render;
(window as unknown as { __done: string }).__done = `tris=${info.triangles} calls=${info.calls}`;
document.title = 'done';

}
