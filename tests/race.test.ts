import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Race } from '../src/race.ts';
import { MAPS, MODES, type Mode } from '../src/maps.ts';
import { MAP, groundHeight, loadMap } from '../src/terrain.ts';
import { GATES, TRACK, TRACK_LENGTH, ZONES, at, headingOf, zoneWeights } from '../src/track.ts';
import { VEHICLES, fleet, upgraded, vehicle } from '../src/vehicles.ts';
import { applyResult, buyUpgrade, fresh, levelOf } from '../src/save.ts';
import { sea } from '../src/waves.ts';
import { Ski } from '../src/physics.ts';

const idle = { steer: 0, throttle: 0, brake: 0, drift: false, jump: false, turbo: false, item: false, up: 0 };
const only = process.env.MODE as Mode | undefined; // permet de répartir les simulations

for (const { id: mode } of MODES) if (!only || only === mode) for (const map of MAPS) test(`${map.name}, ${mode} : circuit navigable et course complète`, () => {
  loadMap(map, mode); sea.amp = map.amp;
  for (const p of TRACK) for (const lat of [-12, 0, 12]) {
    const q = at(p.s, lat), g = groundHeight(q.x, q.z);
    assert.ok(g < (mode === 'deep' ? p.y - 2 : -1.2), `relief en ${q.x.toFixed()},${q.z.toFixed()} : ${g.toFixed(1)} / ${p.y.toFixed(1)}`);
  }
  const cars = fleet(mode), race = new Race(cars[0].spec, cars.map((c) => c.spec), 1, 0, mode);
  race.player.human = false; race.player.brain.skill = 0.93;
  let t = 0, respawns = 0, booms = 0;
  const count = (k: 'respawn' | 'putBack') => { const o = (race as any)[k].bind(race); (race as any)[k] = (...a: unknown[]) => { respawns++; o(...a); }; };
  count('putBack');
  while (race.racers.some((r) => r.finish === null) && t < 300) { t += 1 / 60; race.update(1 / 60, t, idle); booms += race.events.filter((e) => e.type === 'boom').length; race.events.length = 0; }
  console.log(map.id, mode, Math.round(TRACK_LENGTH), race.order.map((r) => r.finish?.toFixed(0)).join(' '), 'replacements', respawns, 'fusées', booms);
  assert.ok(race.racers.every((r) => r.finish !== null), 'tous arrivent');
  assert.ok(respawns <= 6, `replacements ${respawns}`);
  assert.ok(booms > 0);
});

if (!only || only === 'sea') {
  for (const v of fleet('sea')) test(`${v.name} boucle un tour seul`, () => {
    loadMap(MAPS[0], 'sea'); sea.amp = 1;
    const race = new Race(v.spec, [v.spec], 1, 0, 'sea', true);
    race.phase = 'race'; race.player.human = false;
    let t = 0;
    while (race.player.passed <= GATES.length && t < 90) { t += 1 / 60; race.update(1 / 60, t, idle); race.events.length = 0; }
    console.log('tour', v.id, t.toFixed(1));
    assert.ok(t < 62, `${t}`);
  });

  test('contresens : prévient puis remet dans le bon sens', () => {
    loadMap(MAPS[0], 'sea');
    const race = new Race(VEHICLES[0].spec, [VEHICLES[0].spec], 0, 0);
    let t = 0; const step = (s: number, c: object) => { const seen: string[] = []; for (let i = 0; i < s * 60; i++) { t += 1 / 60; race.update(1 / 60, t, { ...idle, ...c }); seen.push(...race.events.map((e) => e.type)); race.events.length = 0; } return seen; };
    step(6, { throttle: 1 });
    const k = race.player.ski; k.heading += Math.PI; k.vx *= -1; k.vz *= -1;
    const seen = step(3.2, { throttle: 1 });
    assert.ok(seen.includes('wrong') && seen.includes('respawn'));
    const near = TRACK.reduce((b, p) => (Math.hypot(p.x - k.x, p.z - k.z) < Math.hypot(b.x - k.x, b.z - k.z) ? p : b));
    assert.ok(Math.cos(k.heading - headingOf(near)) > 0.7);
  });

  test('jetpack : on décolle, puis on revient sur l’eau', () => {
    loadMap(MAPS[0], 'sea');
    const race = new Race(VEHICLES[0].spec, [VEHICLES[0].spec], 0, 0); let t = 0, top = 0;
    const step = (s: number, c: object) => { for (let i = 0; i < s * 60; i++) { t += 1 / 60; race.update(1 / 60, t, { ...idle, ...c }); top = Math.max(top, race.player.ski.y); } };
    step(5, { throttle: 1 }); race.player.item = 'jetpack'; step(0.1, { throttle: 1, item: true }); step(9, { throttle: 1 });
    assert.ok(top > 6, `${top}`);
    assert.ok(race.player.ski.y < 3);
  });

  test('le récif bloque à marée basse et s’ouvre à marée haute', () => {
    loadMap(MAPS[0], 'sea'); const R = MAP.reef!;
    const cross = (tide: number) => {
      sea.tide = tide;
      const k = new Ski((R.x0 + R.x1) / 2, R.z0 + 60, Math.PI); k.reset(0);
      for (let i = 1; i < 360; i++) k.update(1 / 60, i / 60, { ...idle, throttle: 1 });
      sea.tide = 0; return k.z < R.z0 - 15;
    };
    assert.equal(cross(0), false); assert.equal(cross(1.25), true);
  });

  test('progression et améliorations', () => {
    const s = fresh(); let n = 0;
    while (levelOf(s.xp).level < 3) { applyResult(s, { place: 3, time: 170, coins: 15, tricks: 2 }); n++; }
    assert.ok(n >= 2 && n <= 4);
    assert.ok(buyUpgrade(s, 0) && s.upgrades.jetski![0] === 1 && s.best['bay-sea'] === 170);
    assert.ok(upgraded(vehicle('jetski').spec, s.upgrades.jetski!).maxSpeed > vehicle('jetski').spec.maxSpeed);
  });
}

if (!only || only === 'deep') test('sous-marin : quatre zones, frénésie et requin géant', () => {
  for (let f = 0; f <= 1; f += 0.01) assert.ok(Math.abs(zoneWeights(f).reduce((a, b) => a + b) - 1) < 1e-9);
  loadMap(MAPS[0], 'deep'); sea.amp = 1;
  const v = vehicle('shark'), race = new Race(v.spec, [v.spec], 0, 0, 'deep'), seen = new Map<string, number>(), zones = new Set<number>();
  race.player.human = false;
  let t = 0, rage = 0;
  const run = (until: () => boolean) => { while (!until() && t < 260) { t += 1 / 60; race.update(1 / 60, t, idle); rage = Math.max(rage, race.player.ski.rage); for (const e of race.events) { seen.set(e.type, (seen.get(e.type) ?? 0) + 1); if (e.type === 'zone') zones.add(e.n); } race.events.length = 0; } };
  run(() => race.player.finish !== null);
  console.log('zones', [...zones].map((n) => ZONES[n]).join(', '), Object.fromEntries(seen), 'frénésie', rage.toFixed(1));
  assert.equal(zones.size, 4);
  assert.ok(seen.get('hunt')! >= 2 && (seen.get('escaped') ?? 0) + (seen.get('bitten') ?? 0) + (seen.get('scared') ?? 0) >= 2);
  // La jauge pleine déclenche la frénésie, qui rend invincible
  const k = race.player.ski; race.player.finish = null; race.hunger = 0.99; k.rage = 0;
  const p = race.prey[0]; p.off = 0; k.x = p.hx; k.y = p.hy; k.z = p.hz; race.update(1 / 60, t += 1 / 60, idle);
  assert.ok(k.rage > 5); const before = k.speed; k.hit(0.1, 5); assert.equal(k.speed, before);
});
