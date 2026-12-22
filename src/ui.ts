// Menus et HUD en HTML. Aucune règle de jeu ici.
import type { Race } from './race.ts';
import { COLORS, COLOR_PRICE, DIFFICULTIES, TARGET_TIME, buyUpgrade, levelOf, pickColor, upgradePrice, type Reward, type Save } from './save.ts';
import { GATES, LAPS, TRACK } from './track.ts';
import { REEF } from './terrain.ts';
import { MAX_UPGRADE, UPGRADES, VEHICLES, vehicle } from './vehicles.ts';

export type Screen = 'home' | 'garage' | 'race' | 'pause' | 'results';
export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', cls = '') => { const e = document.createElement(tag); e.textContent = text; e.className = cls; return e; };
export const clock = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

export function show(s: Screen) {
  document.body.dataset.screen = s;
  if (s === 'race') (document.activeElement as HTMLElement | null)?.blur();
  else document.querySelector<HTMLElement>(`#${s} .go`)?.focus({ preventScroll: true });
}

export function wallet(save: Save) {
  const l = levelOf(save.xp);
  $('level').textContent = `Niveau ${l.level}`;
  $('xp').style.transform = `scaleX(${l.into / l.need})`;
  $('xp-text').textContent = `${l.into} / ${l.need} XP`;
  $('coins').textContent = String(save.coins);
}

const starRow = (stars: boolean[]) => stars.map((on) => el('span', '★', on ? 'star on' : 'star'));

export function home(save: Save, change: () => void) {
  wallet(save);
  $('circuit').replaceChildren(el('b', 'Baie du Phare'), ...starRow(save.stars), document.createTextNode(`  ${LAPS} tours${save.best ? `, record ${clock(save.best)}` : ''}`));
  $('difficulty').replaceChildren(...DIFFICULTIES.map((d, i) => {
    const b = el('button', d); b.type = 'button'; b.setAttribute('aria-pressed', String(save.difficulty === i));
    b.onclick = () => { save.difficulty = i; change(); home(save, change); };
    return b;
  }));
}

export function garage(save: Save, change: (sound: string) => void) {
  wallet(save);
  const level = levelOf(save.xp).level, v = vehicle(save.vehicle), ups = save.upgrades[v.id];
  const redo = (sound: string, note = '') => { change(sound); garage(save, change); $('g-note').textContent = note; };
  $('vehicles').replaceChildren(...VEHICLES.map((o) => {
    const locked = o.level > level, b = el('button', locked ? `${o.name} (niv. ${o.level})` : o.name);
    b.type = 'button'; b.disabled = locked; b.setAttribute('aria-pressed', String(o.id === v.id));
    b.onclick = () => { save.vehicle = o.id; redo('tick'); };
    return b;
  }));
  $('v-name').textContent = v.name;
  $('v-text').textContent = v.text;
  $('stats').replaceChildren(...UPGRADES.map((name, i) => {
    const row = el('div', '', 'stat'), bar = el('div', '', 'bar'), fill = el('i'), b = el('button'), full = ups[i] >= MAX_UPGRADE, price = upgradePrice(ups[i]);
    fill.style.transform = `scaleX(${(v.bars[i] + ups[i] * 0.1) / 5})`;
    bar.append(fill);
    b.type = 'button'; b.disabled = full || save.coins < price;
    if (full) b.textContent = 'Maximum'; else b.append(el('i', '', 'coin'), document.createTextNode(`${price}`));
    b.setAttribute('aria-label', full ? `${name} au maximum` : `Améliorer ${name}, ${price} pièces`);
    b.onclick = () => { const ok = buyUpgrade(save, i); redo(ok ? 'buy' : 'no', ok ? `${name} amélioré (${ups[i]}/${MAX_UPGRADE})` : ''); };
    row.append(el('span', name), bar, b);
    return row;
  }));
  $('colors').replaceChildren(...COLORS.map((c, i) => {
    const owned = save.colors.includes(i), b = el('button', '', owned ? '' : 'locked');
    b.type = 'button'; b.style.background = hex(c); b.setAttribute('aria-pressed', String(save.color[v.id] === i));
    b.setAttribute('aria-label', owned ? `Couleur ${i + 1}` : `Couleur ${i + 1}, ${COLOR_PRICE} pièces`);
    b.title = owned ? '' : `${COLOR_PRICE} pièces`;
    b.onclick = () => { const ok = pickColor(save, i); redo(ok ? 'buy' : 'no', ok ? '' : `Cette couleur coûte ${COLOR_PRICE} pièces`); };
    return b;
  }));
  $('g-note').textContent = '';
}

export function results(race: Race, r: Reward) {
  const me = race.player, place = race.place(me), total = LAPS * TRACK[TRACK.length - 1].s;
  $('r-title').textContent = place === 1 ? 'Victoire !' : place <= 3 ? `Podium : ${place}e` : `${place}e place`;
  $('r-list').replaceChildren(...race.order.map((o, i) => {
    const li = el('li', '', o.human ? 'me' : '');
    // Temps estimé pour ceux qui n'ont pas encore franchi la ligne
    const t = o.finish ?? race.time * Math.max(1.004, total / Math.max(o.progress, 1)) + i * 0.2;
    li.append(el('b', String(i + 1)), el('span', o.name), el('span', clock(t)));
    return li;
  }));
  const names = ['Podium', `Moins de ${clock(TARGET_TIME)}`, '3 figures réussies'];
  $('r-stars').replaceChildren(...r.stars.map((on, i) => { const li = el('li', ` ${names[i]}`); li.prepend(el('span', '★', on ? 'star on' : 'star')); return li; }));
  $('r-gain').textContent = `+${r.xp} XP, +${r.coins} pièces${r.record ? ', nouveau record' : ''}`;
  $('r-unlock').textContent = [r.levelAfter > r.levelBefore ? `Niveau ${r.levelAfter} atteint.` : '', r.unlocked.length ? `Débloqué : ${r.unlocked.join(', ')} !` : ''].join(' ').trim();
}

let toastTimer = 0;
export function toast(text: string, ms = 1300) {
  $('toast').textContent = text; $('toast').classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => $('toast').classList.remove('on'), ms);
}
export function countdown(n: number) {
  const c = $('count'); c.textContent = n ? String(n) : 'GO !';
  c.classList.remove('pop'); void c.offsetWidth; c.classList.add('pop');
}

const last = new Map<string, string>();
const text = (id: string, v: string) => { if (last.get(id) !== v) { last.set(id, v); $(id).textContent = v; } };

export function hud(race: Race, camHeading: number) {
  const me = race.player, k = me.ski, free = race.phase === 'free';
  const place = free ? '' : `${race.place(me)}`;
  if (last.get('pos') !== place) { last.set('pos', place); $('pos').textContent = place; if (place) $('pos').append(el('small', `/${race.racers.length}`)); }
  text('lap', free ? 'Conduite libre' : `Tour ${race.lap(me)}/${LAPS}`);
  text('clock', free ? '' : clock(me.finish ?? race.time));
  text('r-coins', String(me.coins));
  text('speed', String(Math.round(k.speed * 3.6)));
  $('turbo').style.transform = `scaleX(${k.turbo})`;
  $('drift').style.transform = `scaleX(${k.driftCharge})`;
  $('surf').classList.toggle('on', k.surf > 0.3);
  $('draft').classList.toggle('on', k.draft);
  text('item', me.item === 'shield' ? 'Bouclier' : me.item === 'super' ? 'Super turbo' : k.shield > 0 ? 'Protégé' : 'Aucun bonus');
  $('item').classList.toggle('on', me.item !== null);
  document.body.classList.toggle('fast', k.boost > 0 || k.turboOn);
  const g = race.nextGate(me), a = Math.atan2(g.x - k.x, g.z - k.z) - camHeading, rel = Math.atan2(Math.sin(a), Math.cos(a));
  $('arrow').classList.toggle('on', !free && race.phase === 'race' && me.finish === null && (me.missed > 0 || Math.abs(rel) > 0.75));
  $('arrow').style.transform = `rotate(${-rel}rad)`;
  map(race);
}

function map(race: Race) {
  const c = $<HTMLCanvasElement>('map').getContext('2d')!, S = 300, k = 0.6;
  // +Z vers le haut ; la droite du joueur est alors du côté -X
  const X = (x: number) => S / 2 - (x + 18) * k, Y = (z: number) => S / 2 - (z + 10) * k;
  c.clearRect(0, 0, S, S);
  c.lineJoin = 'round';
  c.beginPath(); TRACK.forEach((p, i) => (i ? c.lineTo(X(p.x), Y(p.z)) : c.moveTo(X(p.x), Y(p.z)))); c.closePath();
  c.strokeStyle = '#071a33cc'; c.lineWidth = 20; c.stroke();
  c.strokeStyle = '#ffffff'; c.lineWidth = 6; c.stroke();
  c.beginPath(); c.moveTo(X(REEF.x0), Y(REEF.z0)); c.lineTo(X(REEF.x1), Y(REEF.z1)); c.strokeStyle = race.racers.length > 1 && race.lap(race.player) > 1 ? '#3df09a' : '#ff5a4a'; c.lineWidth = 7; c.stroke();
  const g = GATES[0]; c.fillStyle = '#ffd23c'; c.fillRect(X(g.x) - 4, Y(g.z) - 14, 8, 28);
  for (const r of race.racers) {
    c.beginPath(); c.arc(X(r.ski.x), Y(r.ski.z), r.human ? 13 : 8, 0, 7);
    c.fillStyle = r.human ? '#ff8a1e' : '#35c9ff'; c.fill();
    c.strokeStyle = '#071a33'; c.lineWidth = 3; c.stroke();
  }
}
