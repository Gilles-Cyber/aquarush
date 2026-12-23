import * as THREE from 'three';
import './style.css';
import { Sound } from './audio.ts';
import { Course } from './course.ts';
import { Spray } from './effects.ts';
import { Input, isTouch } from './input.ts';
import { Life } from './life.ts';
import { DEPTHS, mapOf } from './maps.ts';
import { createVehicleModel, type VehicleModel } from './models.ts';
import { Ski, type Controls } from './physics.ts';
import { Race } from './race.ts';
import { COLORS, applyResult, colorOf, current, load, slot, store, upgradesOf } from './save.ts';
import { MAP, groundHeight, loadMap } from './terrain.ts';
import { Showroom, accentFor } from './showroom.ts';
import { LAPS, TRACK, TRACK_LENGTH, ZONES, at, makePickups, zoneWeights } from './track.ts';
import { $, announce, calmHud, countdown, garage, home, hud, results, show, toast, type Screen } from './ui.ts';
import { fleet, upgraded, type Vehicle, type VehicleId } from './vehicles.ts';
import { Water, WakeMap } from './water.ts';
import { sampleWaves, sea } from './waves.ts';
import { CLOCK, HORIZON, SUN_DIR, createHeightTexture, createSky, createWorld, discard, setTheme } from './world.ts';

const QUALITIES = [
  { name: 'basse', half: 62, cell: 1.5, mirror: 0, shadows: false, spray: 600, maxScale: 1 },
  { name: 'moyenne', half: 84, cell: 1.2, mirror: 0, shadows: true, spray: 1000, maxScale: 1.25 },
  { name: 'haute', half: 112, cell: 0.9, mirror: 1024, shadows: true, spray: 1400, maxScale: 1.5 },
];
const NONE: Controls = { steer: 0, throttle: 0, brake: 0, drift: false, jump: false, turbo: false, item: false, up: 0 };

function start() {
  const renderer = new THREE.WebGLRenderer({ canvas: $<HTMLCanvasElement>('view'), antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true;
  renderer.info.autoReset = false;

  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(62, 1, 0.3, 4000), pmrem = new THREE.PMREMGenerator(renderer);
  scene.environmentIntensity = 0.75;
  const fog = (scene.fog = new THREE.Fog(HORIZON, 350, 2400));
  const sun = new THREE.DirectionalLight(0xfff0d8, 3.1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 1, far: 40 });
  sun.shadow.bias = -0.002;
  const hemi = new THREE.HemisphereLight(0xbfe2ff, 0x6f8f6a, 1.5);
  scene.add(sun, sun.target, hemi);

  const save = load(), sound = new Sound(save.muted), spray = new Spray();
  const water = new Water(), wake = new WakeMap(512);
  scene.add(water.mesh, spray.points);
  // Phares du mode sous-marin : ils prennent le relais quand la lumière du jour disparaît
  const lamp = new THREE.SpotLight(0xd5f6ff, 0, 75, 0.52, 0.6, 1.4), near = new THREE.PointLight(0x7fdcff, 0, 20, 1.6);
  const beam = new THREE.Mesh(new THREE.ConeGeometry(9, 30, 28, 1, true).rotateX(-Math.PI / 2).translate(0, 0, 16), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uK: { value: 0 } },
    vertexShader: 'varying float vZ; varying vec3 vN, vP; void main(){ vZ = position.z; vN = normalMatrix*normal; vec4 p = modelViewMatrix*vec4(position,1.); vP = p.xyz; gl_Position = projectionMatrix*p; }',
    fragmentShader: 'varying float vZ; varying vec3 vN, vP; uniform float uK; void main(){ gl_FragColor = vec4(vec3(.4,.8,.9)*uK*.2*pow(max(0.,1.-vZ/31.),1.8)*pow(abs(dot(normalize(vN),normalize(vP))),2.),1.); }',
  }));
  beam.renderOrder = 3; beam.visible = lamp.visible = near.visible = false;
  scene.add(lamp, lamp.target, near, beam);

  // --- Lieu et mode chargés
  let loaded = '', course!: Course, life!: Life, land: THREE.Group, sky: THREE.WebGLCubeRenderTarget, env: THREE.WebGLRenderTarget, idlePickups = makePickups();
  function loadWorld() {
    if (loaded === slot(save)) return;
    if (loaded) { for (const g of [course.group, life.group, land]) discard(g); sky.dispose(); env.dispose(); }
    loaded = slot(save);
    const map = mapOf(save.map), T = map.theme, deep = save.mode === 'deep';
    loadMap(map, save.mode); sea.amp = map.amp; sea.tide = 0;
    setTheme(T);
    sky = createSky(renderer, T, deep || isTouch ? 256 : 512);
    env = pmrem.fromCubemap(sky.texture); scene.environment = env.texture;
    scene.background = deep ? HORIZON : sky.texture;
    fog.color.copy(HORIZON); fog.near = deep ? 6 : map.kind === 'storm' ? 90 : 350; fog.far = deep ? 145 : map.kind === 'storm' ? 1000 : 2400;
    sun.color.setRGB(...T.sunColor); sun.intensity = T.sunPower * (deep ? 0.7 : 1);
    hemi.intensity = T.hemi * (deep ? 1.35 : 1); hemi.color.set(deep ? 0x9fe4ff : 0xbfe2ff).lerp(new THREE.Color(...T.horizon), deep ? 0 : 0.35);
    water.setMap(sky.texture, createHeightTexture(), T, [fog.near, fog.far], deep);
    spray.gravity = deep ? 2.5 : save.mode === 'air' ? -1 : -11;
    lamp.visible = near.visible = beam.visible = deep;
    course = new Course(); life = new Life(map, save.mode); land = createWorld(map, save.mode); idlePickups = makePickups();
    scene.add(course.group, life.group, land);
  }

  /** Ambiance sous-marine : couleur de l'eau, visibilité et lumière selon la zone traversée. Renvoie l'obscurité. */
  let dark = 0;
  const tint = new THREE.Color();
  function dive() {
    const T = MAP.theme;
    let best = 1e9, s = 0;
    for (const p of TRACK) { const d = (p.x - ski.x) ** 2 + (p.z - ski.z) ** 2; if (d < best) { best = d; s = p.s; } }
    const w = zoneWeights(s / TRACK_LENGTH), mix = (f: (d: (typeof DEPTHS)[number]) => number) => w.reduce((a, k, i) => a + k * f(DEPTHS[i]), 0);
    dark = mix((d) => d.dark);
    HORIZON.setRGB(mix((d) => d.color[0]), mix((d) => d.color[1]), mix((d) => d.color[2])).lerp(tint.setRGB(...T.mid), 0.22 * (1 - dark)).multiplyScalar(0.62 + T.light * 0.38);
    fog.color.copy(HORIZON); fog.far = mix((d) => d.far) * (0.8 + T.light * 0.2); water.uniforms.uFog.value.set(fog.near, fog.far);
    hemi.intensity = mix((d) => d.hemi); sun.intensity = mix((d) => d.sun) * (T.sunPower / 3.1); scene.environmentIntensity = 0.75 * (1 - dark * 0.8);
    const sn = Math.sin(ski.heading), cs = Math.cos(ski.heading), dy = Math.sin(ski.pitch);
    lamp.intensity = 240 * dark; near.intensity = 26 * dark; beam.visible = dark > 0.05; beam.material.uniforms.uK.value = dark;
    lamp.position.set(ski.x + sn, ski.y + 1.2, ski.z + cs); lamp.target.position.set(ski.x + sn * 20, ski.y - dy * 20 - 1, ski.z + cs * 20);
    near.position.set(ski.x - sn * 2, ski.y + 4, ski.z - cs * 2);
    beam.position.set(ski.x + sn * 1.5, ski.y + 0.4, ski.z + cs * 1.5); beam.rotation.set(ski.pitch, ski.heading, 0, 'YXZ');
  }

  // --- Qualité automatique
  let auto = true, level = isTouch ? 0 : 1, scale = 1, smooth = 0, ceiling = 2, warm = 0;
  let slow = 0, locked = false, probed = false, probe: { ms: number; level: number } | null = null;
  const resize = () => {
    renderer.setPixelRatio(Math.min(devicePixelRatio, QUALITIES[level].maxScale) * scale);
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    frameMenu();
  };
  /** À l'accueil, le véhicule passe au-dessus des cadres. */
  const frameMenu = () => {
    if (screen === 'home') camera.setViewOffset(innerWidth, innerHeight, -innerWidth * 0.04, innerHeight * 0.22, innerWidth, innerHeight);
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
  const go = (s: Screen) => { screen = s; show(s); frameMenu(); };
  const clearModels = () => { for (const m of models) m.model.dispose(); models = []; spray.forget(); };
  const addModel = (k: Ski, id: VehicleId, color: number, accent: number, shadow: boolean) => {
    const model = createVehicleModel(id, color, accent, shadow);
    scene.add(model.root); models.push({ ski: k, model });
  };
  const myColor = () => COLORS[colorOf(save)];
  const room = new Showroom(pmrem);
  const mySpec = () => upgraded(current(save).spec, upgradesOf(save));

  function menu(s: 'home' | 'garage') {
    race = null; endIn = -1; calmHud();
    if (s === 'garage') {
      clearModels(); room.show(current(save).id, myColor()); go(s);
      garage(save, (snd, seen) => { store(save); sound.play(snd); room.show(seen.id, seen === current(save) ? myColor() : tintFor(seen)); });
      return;
    }
    room.hide(); loadWorld(); sea.tide = 0;
    parade(); go(s); home(save, change);
  }
  const tintFor = (v: Vehicle) => COLORS[save.color[v.id] ?? v.tint];
  /** Reflète un achat ou un changement sans recharger l'écran. */
  function menuModel() {
    clearModels();
    ski.spec = mySpec();
    addModel(ski, current(save).id, myColor(), accentFor(myColor()), true);
  }
  /** Accueil : le véhicule pose de trois quarts devant le plus beau point de vue du lieu. */
  let viewHeading = 0;
  function parade() {
    const [fx, fz, d] = MAP.focus, deep = save.mode === 'deep', gap = (p: { x: number; z: number }) => Math.abs(Math.hypot(p.x - fx, p.z - fz) - d);
    const p = deep ? at(TRACK_LENGTH * 0.09, 3) : TRACK.reduce((a, b) => (gap(b) < gap(a) ? b : a)), q = deep ? at(TRACK_LENGTH * 0.09 + 45, 16) : { x: fx, z: fz };
    camHeading = viewHeading = Math.atan2(q.x - p.x, q.z - p.z);
    ski = new Ski(p.x, p.z, viewHeading + 2.35, mySpec());
    ski.mode = save.mode; ski.assist = save.mode === 'sea' ? NaN : p.y;
    ski.reset(time); camY = ski.y;
    menuModel();
  }
  /** Changement de lieu ou de mode depuis l'accueil : le décor se recharge sous un voile. */
  function change() {
    store(save);
    if (loaded === slot(save)) { menuModel(); return; }
    $('loading').hidden = false;
    setTimeout(() => { loadWorld(); parade(); $('loading').hidden = true; last = performance.now(); warm = 0; }, 60);
  }

  function begin(isFree: boolean) {
    free = isFree; endIn = -1; room.hide(); loadWorld(); calmHud();
    clearModels();
    // Les adversaires choisissent chacun un véhicule différent
    const rivals = fleet(save.mode).filter((v) => v.id !== current(save).id).sort(() => Math.random() - 0.5);
    race = new Race(mySpec(), rivals.map((v) => v.spec), save.difficulty, time, save.mode, free);
    ski = race.player.ski;
    const others = COLORS.filter((c) => c !== myColor());
    race.racers.forEach((r, i) => { const c = r.human ? myColor() : others[i % others.length]; addModel(r.ski, r.human ? current(save).id : rivals[i % rivals.length].id, c, accentFor(c), r.human); });
    const fly = save.mode !== 'sea';
    $('h-jump').textContent = fly ? 'Monter' : 'Sauter ; en l’air : figure'; $('h-drift').textContent = fly ? 'Descendre' : 'Déraper, puis boost'; $('h-drift-k').textContent = fly ? 'Maj' : 'Maj en virage';
    $('t-jump').textContent = fly ? 'Monter' : 'Saut'; $('t-drift').textContent = fly ? 'Plonger' : 'Dérape';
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
  // Au garage, on fait tourner le véhicule du doigt ou à la souris
  $('view').addEventListener('pointermove', (e) => { if (screen === 'garage' && e.buttons) room.spin = e.movementX * 0.006; });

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
        sound.play(place <= 3 ? 'win' : 'lose'); endIn = 3.4; life.celebrate(at(125), time);
        continue;
      }
      if (e.type === 'respawn') { camHeading = ski.heading; $('wrong').classList.remove('on'); toast('C’est reparti !'); continue; }
      if (e.type === 'zone') { announce(ZONES[e.n]); sound.play('zone'); continue; }
      if (e.type === 'bite') { sound.play('bite'); for (let i = 0; i < 7; i++) spray.emit(e.x, e.y, e.z, (Math.random() - 0.5) * 5 + ski.vx * 0.5, Math.random() * 3, (Math.random() - 0.5) * 5 + ski.vz * 0.5, 0.25 + Math.random() * 0.4, 0.5 + Math.random() * 0.4, 0.8); continue; }
      sound.play(e.type);
      if (e.type === 'feast') toast('Banc entier croqué ! +3 pièces', 1100);
      if (e.type === 'frenzy') { toast('FRÉNÉSIE ! Fonce dans le tas', 2200); shake = 0.4; }
      if (e.type === 'hunt') shake = 0.5;
      if (e.type === 'bitten') { toast('Croqué ! Il s’éloigne', 1800); shake = 0.9; }
      if (e.type === 'scared') toast('Il a peur de toi ! +10 pièces', 2000);
      if (e.type === 'escaped') toast('Tu lui as échappé ! +5 pièces', 2000);
      if (e.type === 'boom') { course.blast(e.x, e.y, e.z); for (let i = 0; i < 40; i++) spray.emit(e.x, e.y, e.z, (Math.random() - 0.5) * 18, Math.random() * 11, (Math.random() - 0.5) * 18, 0.6 + Math.random(), 0.5 + Math.random() * 0.6, 0.7); const d = Math.hypot(e.x - ski.x, e.z - ski.z); if (d < 9) shake = 0.6; }
      if (e.type === 'wrong') $('wrong').classList.add('on');
      if (e.type === 'warn') toast('Fusée derrière toi !', 1500);
      if (e.type === 'touch') toast('Touché !');
      if (e.type === 'jetpack') toast('Jetpack ! Espace pour monter, Maj pour descendre', 2600);
      if (e.type === 'lap') toast(r.lap(r.player) === LAPS ? 'Dernier tour !' : `Tour ${r.lap(r.player)}`);
      if (e.type === 'missed') toast('Chemin raté ! On te remet sur la piste', 2800);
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

    if (screen !== 'race') room.develop(renderer);
    if (screen === 'garage') { room.render(renderer, dt, time, innerWidth, innerHeight, calm); return; }

    const c = screen === 'race' ? input.read() : NONE;
    if (race && !paused) {
      race.update(dt, time, c);
      handleEvents(race);
      if (endIn > 0 && (endIn -= dt) <= 0) {
        const p = race.player, reward = applyResult(save, { place: race.place(p), time: p.finish!, coins: p.coins, tricks: p.tricks });
        store(save); calmHud(); results(race, reward, save); go('results');
        if (reward.unlocked.length) sound.play('win');
      }
    } else if (!race) ski.update(dt, time, NONE);
    if (race && race.player.wrong < 0.4) $('wrong').classList.remove('on');
    sound.drive(ski, c.throttle, screen === 'race', current(save).beast);
    CLOCK.value = time;
    for (const m of models) m.model.update(m.ski, dt, time);
    const racing = race && race.player.finish === null ? race : null;
    course.update(time, dt, race?.pickups ?? idlePickups, racing && racing.phase !== 'free' ? racing.nextGate(racing.player) : null, racing?.player ?? null, race?.missiles ?? []);
    for (const m of race?.missiles ?? []) if (dt) spray.emit(m.x, m.y, m.z, 0, 0.5, 0, 0.6, 0.5, 0.55);

    // --- Caméra
    const v = ski.speed, k = Math.min(v / 42, 1), chase = race !== null && screen !== 'results', long = Math.max(0, ((models.find((m) => m.ski === ski)?.model.size ?? 1.8) - 1.8) * 1.7), air = save.mode !== 'sea' || ski.fly > 0;
    const travel = v > 4 && ski.forwardSpeed > 0 ? Math.atan2(ski.vx, ski.vz) : ski.heading;
    if (chase) camHeading += wrap(ski.heading + wrap(travel - ski.heading) * 0.5 - camHeading) * (1 - Math.exp(-dt * 5));
    else if (race) camHeading += dt * 0.16; else camHeading = viewHeading + (calm ? 0 : Math.sin(time * 0.22) * 0.3);
    const dist = (chase ? 5.6 + k * 1.3 : race ? 6.6 : 8.4) + long;
    camPos.set(ski.x - Math.sin(camHeading) * dist, 0, ski.z - Math.cos(camHeading) * dist);
    camY += (ski.y - camY) * (1 - Math.exp(-dt * 6));
    if (air) camY = Math.max(ski.y - 2.5, Math.min(ski.y + 2.5, camY));
    camPos.y = save.mode === 'deep' ? Math.max(Math.min(camY + (chase ? 2.3 + long * 0.35 : 1.6), sea.tide - 1.1), groundHeight(camPos.x, camPos.z) + 0.7) : Math.max(camY + (chase ? 2.45 + long * 0.35 : race ? 1.9 : 1.15), sampleWaves(camPos.x, camPos.z, time, cw).h + 0.8);
    shake = Math.max(0, shake - dt * 1.2);
    const fast = ski.boost > 0 || ski.turboOn, j = calm || paused ? 0 : shake * 0.35 + (fast ? 0.03 : 0) + k * k * 0.01;
    camera.position.copy(camPos).add(look.set((Math.random() - 0.5) * j, (Math.random() - 0.5) * j, (Math.random() - 0.5) * j));
    const ahead = chase ? 5 : 0;
    camera.lookAt(look.set(ski.x + Math.sin(camHeading) * ahead, camY + (chase ? 1.15 : race ? 0.7 : 0.95), ski.z + Math.cos(camHeading) * ahead));
    if (!calm) camera.rotateZ(-ski.steer * 0.045 * k + (save.mode === 'deep' ? Math.sin(time * 0.6) * 0.012 : 0));
    camera.fov += ((chase ? 62 + k * 15 + (fast ? 8 : 0) : 52) - camera.fov) * (1 - Math.exp(-dt * 4));
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    sun.target.position.set(ski.x, ski.y, ski.z);
    sun.position.copy(sun.target.position).addScaledVector(SUN_DIR, 20);
    if (save.mode === 'deep') dive(); else { dark = 0; scene.environmentIntensity = 0.75; }
    const px = renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    life.update(time, dt, camera.position, calm, ski, race, dark, px);
    renderer.toneMappingExposure = 1.05 * (1 + life.flash * 0.7);

    // --- Effets et eau
    if (dt) {
      for (const m of models) {
        const far = Math.hypot(m.ski.x - ski.x, m.ski.z - ski.z);
        if (far < 95) spray.follow(m.ski, wake, dt, m.ski === ski ? 1 : 0.28);
      }
      spray.simulate(wake, dt, time);
      wake.update(renderer, ski.x, ski.z, dt);
    }
    spray.points.material.uniforms.uScale.value = px;
    water.update(time, ski.x, ski.z, wake);
    water.uniforms.uSki.value.set(ski.x - SUN_DIR.x * 0.6, ski.z - SUN_DIR.z * 0.6, Math.sin(ski.heading), Math.cos(ski.heading));
    water.uniforms.uSkiShade.value = save.mode === 'deep' ? 0 : Math.max(0, 1 - Math.max(0, ski.y - ski.water.h) * 0.3);
    water.renderReflection(renderer, scene, camera, [spray.points]);
    renderer.render(scene, camera);
    if (race && screen === 'race' && (trailing = (trailing + 1) % 2) === 0) hud(race, camHeading); // un HUD sur deux images suffit
  }

  setLevel(level);
  menu('home');
  if (import.meta.env.DEV) Object.assign(window, { game: { renderer, camera, scene, water, save, room, menu, get map() { return MAP; }, change, begin, get race() { return race; }, get ski() { return ski; }, get screen() { return screen; }, setLevel: (n: number) => { auto = false; setLevel(n); } } });
  requestAnimationFrame(frame);
}

try {
  start();
} catch (e) {
  console.error(e);
  $('error').hidden = false;
}
