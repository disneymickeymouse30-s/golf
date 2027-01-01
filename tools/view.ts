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

const q = new URLSearchParams(location.search);
const num = (k: string, d: number): number => (q.has(k) ? Number(q.get(k)) : d);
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
}
shared.time.value = num('t', 3);
cam.updateProjectionMatrix();
r.render(scene, cam);
const info = r.info.render;
(window as unknown as { __done: string }).__done = `tris=${info.triangles} calls=${info.calls}`;
document.title = 'done';
