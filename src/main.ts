import * as THREE from 'three';
import './style.css';
import { Sound } from './audio.ts';
import { Course } from './course.ts';
import { Spray } from './effects.ts';
import { Input, isTouch } from './input.ts';
import { createVehicleModel, type VehicleModel } from './models.ts';
import { Ski, type Controls } from './physics.ts';
import { Race } from './race.ts';
import { COLORS, applyResult, load, store } from './save.ts';
import { makePickups } from './track.ts';
import { $, countdown, garage, home, hud, results, show, toast, type Screen } from './ui.ts';
import { upgraded, vehicle } from './vehicles.ts';
import { Water, WakeMap } from './water.ts';
import { sampleWaves, sea } from './waves.ts';
import { HORIZON, SUN_DIR, createHeightTexture, createSky, createWorld } from './world.ts';

const QUALITIES = [
  { name: 'basse', half: 62, cell: 1.5, mirror: 0, shadows: false, spray: 600, maxScale: 1 },
  { name: 'moyenne', half: 84, cell: 1.2, mirror: 0, shadows: true, spray: 1000, maxScale: 1.25 },
  { name: 'haute', half: 112, cell: 0.9, mirror: 1024, shadows: true, spray: 1400, maxScale: 1.5 },
];
const NONE: Controls = { steer: 0, throttle: 0, brake: 0, drift: false, jump: false, turbo: false, item: false };
const MENU_SPOT = { x: 72, z: -118, h: 1.9 };

function start() {
  const renderer = new THREE.WebGLRenderer({ canvas: $<HTMLCanvasElement>('view'), antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true;
  renderer.info.autoReset = false;

  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(62, 1, 0.3, 4000), sky = createSky(renderer);
  scene.background = sky.texture;
  scene.environment = new THREE.PMREMGenerator(renderer).fromCubemap(sky.texture).texture;
  scene.environmentIntensity = 0.75;
  scene.fog = new THREE.Fog(HORIZON, 350, 2400);
  const sun = new THREE.DirectionalLight(0xfff0d8, 3.1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 1, far: 40 });
  sun.shadow.bias = -0.002;
  scene.add(sun, sun.target, new THREE.HemisphereLight(0xbfe2ff, 0x6f8f6a, 1.5));

  const save = load(), sound = new Sound(save.muted), course = new Course(), spray = new Spray();
  const water = new Water(sky.texture, createHeightTexture()), wake = new WakeMap(512);
  scene.add(createWorld(), course.group, water.mesh, spray.points);

  // --- Qualité automatique
  let auto = true, level = isTouch ? 0 : 1, scale = 1, smooth = 0, ceiling = 2, warm = 0;
  let slow = 0, locked = false, probed = false, probe: { ms: number; level: number } | null = null;
  const resize = () => {
    renderer.setPixelRatio(Math.min(devicePixelRatio, QUALITIES[level].maxScale) * scale);
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    frameMenu();
  };
  /** Au garage, le véhicule est décalé à droite du panneau. */
  const frameMenu = () => {
    if (screen === 'garage') camera.setViewOffset(innerWidth, innerHeight, -innerWidth * 0.22, 0, innerWidth, innerHeight);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
  };
  const setLevel = (n: number, s = 1) => {
    level = n; scale = s;
    const q = QUALITIES[n];
    water.setQuality(q.half, q.cell, q.mirror);
    sun.castShadow = q.shadows;
    spray.limit = q.spray;
    resize();
    if (!probe) $('quality').textContent = auto ? 'Qualité auto' : `Qualité ${q.name}`;
  };
  function adapt(raw: number) {
    $('fps').textContent = `${Math.round(1000 / raw)} i/s, ${QUALITIES[level].name} ×${scale.toFixed(2)}, ${renderer.info.render.calls} appels, ${(renderer.info.render.triangles / 1000).toFixed(0)}k tri`;
    // Secours : très lent plusieurs secondes de suite (batterie faible, machine chargée)
    slow = raw > 45 ? slow + 1 : 0;
    if (auto && locked && slow >= 4 && !(level === 0 && scale < 0.7)) { slow = 0; setLevel(0, 0.6); }
    if (!auto || locked || (warm += 1) < 3) return; // laisse passer la compilation des shaders
    if (probe) {
      // Si alléger au maximum ne change rien, la limite vient de l'écran ou de la batterie
      const p = probe; probe = null; warm = 1;
      if (raw < 21) setLevel(p.level, 0.76);
      else { locked = true; if (raw > p.ms * 0.8) setLevel(p.level); else setLevel(0, 0.75); }
      return;
    }
    smooth = raw < 17.5 ? smooth + 1 : 0;
    if (smooth >= 5 && scale === 1 && level < ceiling) { smooth = warm = 0; setLevel(level + 1); return; }
    if (raw <= 20) return;
    if (!probed) { probed = true; probe = { ms: raw, level }; warm = 1; setLevel(0, 0.6); }
    else if (scale > 0.72) { scale -= 0.12; resize(); }
    else if (level > 0) { warm = 0; ceiling = level - 1; setLevel(ceiling); }
  }
  $('quality').onclick = () => {
    const next = auto ? 0 : level + 1;
    auto = next > 2; locked = probed = false; probe = null; smooth = warm = 0; ceiling = 2;
    setLevel(auto ? 1 : next);
    $('quality').blur();
  };

  // --- État du jeu
  let screen: Screen = 'home', race: Race | null = null, free = false, time = 40, endIn = -1;
  let ski = new Ski(), models: { ski: Ski; model: VehicleModel }[] = [];
  let camHeading = 0, camY = 3, shake = 0, trailing = 0;
  const idlePickups = makePickups();

  const go = (s: Screen) => { screen = s; show(s); frameMenu(); };
  const clearModels = () => { for (const m of models) m.model.dispose(); models = []; spray.forget(); };
  const addModel = (k: Ski, color: number, accent: number, shadow: boolean) => {
    const model = createVehicleModel(save.vehicle, color, accent, shadow);
    scene.add(model.root); models.push({ ski: k, model });
  };
  const myColor = () => COLORS[save.color[save.vehicle]];
  const accentFor = (c: number) => (c === 0xff5a00 || c === 0xe0182d ? 0x1f8fe0 : 0xff5a00);
  const mySpec = () => upgraded(vehicle(save.vehicle).spec, save.upgrades[save.vehicle]);

  function menu(s: 'home' | 'garage') {
    race = null; sea.tide = 0; endIn = -1;
    clearModels();
    ski = new Ski(MENU_SPOT.x, MENU_SPOT.z, MENU_SPOT.h, mySpec());
    ski.reset(time);
    addModel(ski, myColor(), accentFor(myColor()), true);
    go(s);
    if (s === 'home') home(save, () => store(save));
    else garage(save, (snd) => { store(save); sound.play(snd); menuModel(); });
  }
  /** Reflète un achat ou un changement sans recharger l'écran. */
  function menuModel() {
    clearModels();
    ski.spec = mySpec();
    addModel(ski, myColor(), accentFor(myColor()), true);
  }

  function begin(isFree: boolean) {
    free = isFree; endIn = -1;
    clearModels();
    race = new Race(mySpec(), vehicle(save.vehicle).spec, save.difficulty, time, free);
    ski = race.player.ski;
    const others = COLORS.filter((c) => c !== myColor());
    race.racers.forEach((r, i) => { const c = r.human ? myColor() : others[i % others.length]; addModel(r.ski, c, accentFor(c), r.human); });
    camHeading = ski.heading; camY = ski.y;
    $('help').classList.remove('gone');
    setTimeout(() => $('help').classList.add('gone'), save.races ? 5000 : 13000);
    if (isTouch) document.body.classList.add('touch');
    go('race');
  }

  const actions: Record<string, () => void> = {
    race: () => begin(false), free: () => begin(true), again: () => begin(free),
    garage: () => menu('garage'), home: () => menu('home'),
    pause: () => { if (screen === 'race') go('pause'); }, resume: () => go('race'),
  };
  document.addEventListener('click', (e) => {
    sound.unlock();
    const a = (e.target as HTMLElement).closest<HTMLElement>('[data-do]')?.dataset.do;
    if (a) { sound.play('tick'); actions[a](); }
  });
  const label = () => { $('sound').textContent = save.muted ? 'Son coupé' : 'Son activé'; };
  $('sound').onclick = () => { save.muted = !save.muted; sound.setMuted(save.muted); store(save); label(); $('sound').blur(); };
  label();
  addEventListener('blur', () => actions.pause());
  addEventListener('resize', resize);

  const input = new Input((code) => {
    if (code === 'KeyF') $('fps').hidden = !$('fps').hidden;
    if (code === 'Escape') { if (screen === 'race') actions.pause(); else if (screen === 'pause') actions.resume(); }
    if (code === 'KeyR' && screen === 'race' && race && race.player.finish === null) {
      if (race.phase === 'race') race.respawn(race.player, time); else if (free) ski.reset(time);
      camHeading = ski.heading;
    }
  });

  function handleEvents(r: Race) {
    for (const e of r.events) {
      if (e.type === 'count') { countdown(e.n); sound.play(e.n ? 'count' : 'go'); continue; }
      if (e.type === 'finish') {
        const place = r.place(r.player);
        toast(place === 1 ? 'Victoire !' : `Arrivée : ${place}e`, 2500);
        sound.play(place <= 3 ? 'win' : 'lose'); endIn = 2.6;
        continue;
      }
      if (e.type === 'respawn') { camHeading = ski.heading; continue; }
      sound.play(e.type);
      if (e.type === 'lap') toast(r.lap(r.player) === 3 ? 'Dernier tour !' : `Tour ${r.lap(r.player)}`);
      if (e.type === 'missed') toast('Checkpoint manqué, suis la flèche', 2500);
      if (e.type === 'tide') toast('La marée monte : le raccourci du récif s’ouvre', 3800);
      if (e.type === 'mine') shake = 0.5;
    }
    r.events.length = 0;
    if (ski.tricked) { toast(ski.tricked > 1 ? `${ski.tricked} figures !` : 'Belle figure !'); sound.play('trick'); }
    if (ski.crashed) { shake = 0.5; sound.play('crash'); }
    if (ski.boosted) sound.play('boost');
    if (ski.landed > 3) { sound.splash(ski.landed); shake = Math.max(shake, Math.min(0.45, ski.landed * 0.025)); }
    if (ski.bumped > 5) { sound.splash(ski.bumped * 0.6); shake = Math.max(shake, 0.3); }
  }

  const camPos = new THREE.Vector3(), look = new THREE.Vector3(), cw = { h: 0, gx: 0, gz: 0, dt: 0 };
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
  let last = performance.now(), frames = 0, busy = 0;

  function frame(now: number) {
    requestAnimationFrame(frame);
    const raw = now - last;
    last = now;
    if (raw < 500) { frames++; busy += raw; }
    if (busy > 1000) { adapt(busy / frames); frames = busy = 0; }
    renderer.info.reset();
    const paused = screen === 'pause', dt = paused ? 0 : Math.min(raw / 1000, 0.1);
    time += dt;

    const c = screen === 'race' ? input.read() : NONE;
    if (race && !paused) {
      race.update(dt, time, c);
      handleEvents(race);
      if (endIn > 0 && (endIn -= dt) <= 0) {
        const p = race.player, reward = applyResult(save, { place: race.place(p), time: p.finish!, coins: p.coins, tricks: p.tricks });
        store(save); results(race, reward); go('results');
        if (reward.unlocked.length) sound.play('win');
      }
    } else if (!race) ski.update(dt, time, NONE);
    sound.drive(ski, c.throttle, screen === 'race');
    for (const m of models) m.model.update(m.ski, dt, time);
    course.update(time, race?.pickups ?? idlePickups, race && race.phase !== 'free' && race.player.finish === null ? race.nextGate(race.player) : null);

    // --- Caméra
    const v = ski.speed, k = Math.min(v / 42, 1), chase = race !== null && screen !== 'results', long = save.vehicle === 'boat' ? 1.7 : 0;
    const travel = v > 4 && ski.forwardSpeed > 0 ? Math.atan2(ski.vx, ski.vz) : ski.heading;
    if (chase) camHeading += wrap(ski.heading + wrap(travel - ski.heading) * 0.5 - camHeading) * (1 - Math.exp(-dt * 5));
    else camHeading += dt * 0.16;
    const dist = (chase ? 5.6 + k * 1.3 : 5.8) + long;
    camPos.set(ski.x - Math.sin(camHeading) * dist, 0, ski.z - Math.cos(camHeading) * dist);
    camY += (ski.y - camY) * (1 - Math.exp(-dt * 6));
    camPos.y = Math.max(camY + (chase ? 2.45 + long * 0.35 : 1.9), sampleWaves(camPos.x, camPos.z, time, cw).h + 0.9);
    shake = Math.max(0, shake - dt * 1.2);
    const fast = ski.boost > 0 || ski.turboOn, j = calm || paused ? 0 : shake * 0.35 + (fast ? 0.03 : 0) + k * k * 0.01;
    camera.position.copy(camPos).add(look.set((Math.random() - 0.5) * j, (Math.random() - 0.5) * j, (Math.random() - 0.5) * j));
    const ahead = chase ? 5 : 0;
    camera.lookAt(look.set(ski.x + Math.sin(camHeading) * ahead, camY + (chase ? 1.15 : 0.7), ski.z + Math.cos(camHeading) * ahead));
    if (!calm) camera.rotateZ(-ski.steer * 0.045 * k);
    camera.fov += ((chase ? 62 + k * 15 + (fast ? 8 : 0) : 52) - camera.fov) * (1 - Math.exp(-dt * 4));
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    sun.target.position.set(ski.x, ski.y, ski.z);
    sun.position.copy(sun.target.position).addScaledVector(SUN_DIR, 20);

    // --- Effets et eau
    if (dt) {
      for (const m of models) {
        const far = Math.hypot(m.ski.x - ski.x, m.ski.z - ski.z);
        if (far < 95) spray.follow(m.ski, wake, dt, m.ski === ski ? 1 : 0.28);
      }
      spray.simulate(wake, dt, time);
      wake.update(renderer, ski.x, ski.z, dt);
    }
    spray.points.material.uniforms.uScale.value = renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    water.update(time, ski.x, ski.z, wake);
    water.uniforms.uSki.value.set(ski.x - SUN_DIR.x * 0.6, ski.z - SUN_DIR.z * 0.6, Math.sin(ski.heading), Math.cos(ski.heading));
    water.uniforms.uSkiShade.value = Math.max(0, 1 - Math.max(0, ski.y - ski.water.h) * 0.3);
    water.renderReflection(renderer, scene, camera, [spray.points]);
    renderer.render(scene, camera);
    if (race && screen === 'race' && (trailing = (trailing + 1) % 2) === 0) hud(race, camHeading); // un HUD sur deux images suffit
  }

  setLevel(level);
  menu('home');
  camHeading = 2.4;
  if (import.meta.env.DEV) Object.assign(window, { game: { renderer, camera, scene, water, save, get race() { return race; }, get ski() { return ski; }, get screen() { return screen; }, setLevel: (n: number) => { auto = false; setLevel(n); } } });
  requestAnimationFrame(frame);
}

try {
  start();
} catch (e) {
  console.error(e);
  $('error').hidden = false;
}
