// Menus et HUD en HTML. Aucune règle de jeu ici.
import type { Race } from './race.ts';
import { COLORS, COLOR_PRICE, DIFFICULTIES, buyUpgrade, colorOf, current, levelOf, ownsColor, pickColor, starsOf, targetTime, upgradePrice, upgradesOf, type Reward, type Save } from './save.ts';
import { GATES, LAPS, TRACK } from './track.ts';
import { MAPS, MODES } from './maps.ts';
import { picture } from './showroom.ts';
import { MAP } from './terrain.ts';
import { MAX_UPGRADE, UPGRADES, VEHICLES, fleet, type Vehicle } from './vehicles.ts';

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

const icon = (id: string) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), u = document.createElementNS('http://www.w3.org/2000/svg', 'use'); u.setAttribute('href', `#i-${id}`); s.setAttribute('aria-hidden', 'true'); s.append(u); return s; };
export function wallet(save: Save, to = ['level', 'xp', 'xp-text']) {
  const l = levelOf(save.xp);
  $(to[0]).textContent = `Niveau ${l.level}`;
  $(to[1]).style.transform = `scaleX(${l.into / l.need})`;
  $(to[2]).textContent = `${l.into} / ${l.need} XP`;
  $('coins').textContent = String(save.coins);
}

const starRow = (stars: boolean[]) => stars.map((on) => el('span', '★', on ? 'star on' : 'star'));
const tintOf = (save: Save, v: Vehicle) => COLORS[save.color[v.id] ?? v.tint];
/** Carte illustrée d'un véhicule ; cadenas et niveau requis s'il est verrouillé. */
function card(save: Save, v: Vehicle, on: boolean, named: boolean) {
  const locked = v.level > levelOf(save.xp).level, b = el('button', '', `card${locked ? ' locked' : ''}`);
  b.type = 'button'; b.setAttribute('aria-pressed', String(on)); b.setAttribute('aria-label', locked ? `${v.name}, niveau ${v.level} requis` : v.name);
  b.append(picture(v.id, tintOf(save, v)));
  if (locked) { const l = el('span', `Niv. ${v.level}`, 'lock'); l.prepend(icon('lock')); b.append(l); }
  if (named) b.append(el('b', v.name));
  return b;
}
/** Amène la carte choisie dans la vue, sans déplacer la page. */
function reveal(box: HTMLElement) { const on = box.querySelector<HTMLElement>('[aria-pressed=true]'); if (on) box.scrollTo({ left: on.offsetLeft - (box.clientWidth - on.clientWidth) / 2, behavior: 'smooth' }); }

export function home(save: Save, change: () => void) {
  wallet(save);
  document.body.dataset.mode = save.mode;
  const redo = () => { change(); home(save, change); };
  const chip = (name: string, on: boolean, pick: () => void) => { const b = el('button', name); b.type = 'button'; b.setAttribute('aria-pressed', String(on)); b.onclick = () => { pick(); redo(); }; return b; };
  $('modes').replaceChildren(...MODES.map((m) => chip(m.name, m.id === save.mode, () => { save.mode = m.id; })));
  const level = levelOf(save.xp).level, me = current(save);
  $('rides').replaceChildren(...fleet(save.mode).map((v) => { const b = card(save, v, v.id === me.id, true); b.disabled = v.level > level; b.onclick = () => { save.vehicles[save.mode] = v.id; redo(); }; return b; }));
  reveal($('rides'));
  $('maps').replaceChildren(...MAPS.map((m) => {
    const b = chip('', m.id === save.map, () => { save.map = m.id; }), key = `${m.id}-${save.mode}`, best = save.best[key], T = m.theme, css = (c: number[]) => `rgb(${c.map((v) => Math.round(Math.min(1, v ** 0.45) * 255)).join()})`;
    b.className = 'card'; b.style.background = `url(places/${key}.webp) center / cover, linear-gradient(${css(T.horizon)} 55%, ${css(T.mid)} 56%)`;
    const stars = el('span', '', 'stars'); stars.append(...starRow(starsOf(save, key)), document.createTextNode(best ? ` ${clock(best)}` : ''));
    b.title = `${m.text}, ${m.laps} tours`; b.append(stars, el('b', m.name));
    return b;
  }));
  $('difficulty').replaceChildren(...DIFFICULTIES.map((d, i) => chip(d, save.difficulty === i, () => { save.difficulty = i; })));
}

let chosen = 0; // statistique choisie pour « Améliorer »
/** `seen` : véhicule présenté sur le plateau ; un véhicule verrouillé peut être admiré, pas piloté. */
export function garage(save: Save, change: (sound: string, shown: Vehicle) => void, seen: Vehicle = current(save)) {
  wallet(save);
  const level = levelOf(save.xp).level, all = fleet(save.mode), v = seen, locked = v.level > level, ups = locked ? [0, 0, 0, 0] : upgradesOf(save), at = all.indexOf(v);
  const redo = (sound: string, note = '', to = v) => { change(sound, to); garage(save, change, to); $('g-note').textContent = note; };
  const look = (o: Vehicle) => { if (o.level <= level) save.vehicles[save.mode] = o.id; redo('tick', '', o); };
  $('vehicles').replaceChildren(...all.map((o) => { const b = card(save, o, o.id === v.id, false); b.onclick = () => look(o); return b; }));
  reveal($('vehicles'));
  $('prev').onclick = () => look(all[(at - 1 + all.length) % all.length]); $('next').onclick = () => look(all[(at + 1) % all.length]);
  $('v-name').textContent = v.name; $('v-text').textContent = v.text;
  if (ups[chosen] >= MAX_UPGRADE) chosen = Math.max(0, ups.findIndex((u) => u < MAX_UPGRADE));
  $('stats').replaceChildren(...UPGRADES.map((name, i) => {
    const b = el('button', '', 'stat'), bar = el('div', '', 'bar gold'), more = el('i', '', 'more'), fill = el('i'), size = (u: number) => `scaleX(${(v.bars[i] + u * 0.1) / 5.5})`;
    fill.style.transform = size(ups[i]); more.style.transform = size(Math.min(ups[i] + 1, MAX_UPGRADE));
    bar.append(more, fill); b.type = 'button'; b.disabled = locked; b.setAttribute('aria-pressed', String(!locked && i === chosen)); b.setAttribute('aria-label', `${name}, amélioration ${ups[i]} sur ${MAX_UPGRADE}`);
    b.onclick = () => { chosen = i; redo('tick'); };
    b.append(el('span', name), bar, el('small', `${ups[i]}/${MAX_UPGRADE}`));
    return b;
  }));
  const up = $<HTMLButtonElement>('upgrade'), full = ups[chosen] >= MAX_UPGRADE, price = upgradePrice(ups[chosen]);
  up.disabled = locked || full || save.coins < price;
  up.replaceChildren(locked ? `Niveau ${v.level} requis` : full ? 'Au maximum' : 'Améliorer', ...(locked || full ? [] : [el('i', '', 'coin'), String(price)]));
  up.onclick = () => { const ok = buyUpgrade(save, chosen); redo(ok ? 'buy' : 'no', ok ? `${UPGRADES[chosen]} améliorée` : ''); };
  $<HTMLButtonElement>('g-race').disabled = locked;
  $('colors').replaceChildren(...(locked ? [] : COLORS.map((c, i) => {
    const owned = ownsColor(save, i), b = el('button', '', owned ? '' : 'locked');
    b.type = 'button'; b.style.background = hex(c); b.setAttribute('aria-pressed', String(colorOf(save) === i));
    b.setAttribute('aria-label', owned ? `Couleur ${i + 1}` : `Couleur ${i + 1}, ${COLOR_PRICE} pièces`);
    b.title = owned ? '' : `${COLOR_PRICE} pièces`;
    b.onclick = () => { const ok = pickColor(save, i); redo(ok ? 'buy' : 'no', ok ? '' : `Cette couleur coûte ${COLOR_PRICE} pièces`); };
    return b;
  })));
  $('g-note').textContent = !locked && !full && save.coins < price ? `Il te manque ${price - save.coins} pièces` : '';
}

export function results(race: Race, r: Reward, save: Save) {
  const me = race.player, place = race.place(me), total = LAPS * TRACK[TRACK.length - 1].s;
  $('r-title').textContent = place === 1 ? 'Victoire !' : place <= 3 ? `Podium : ${place}e` : `${place}e place`;
  $('r-list').replaceChildren(...race.order.map((o, i) => {
    const li = el('li', '', o.human ? 'me' : '');
    // Temps estimé pour ceux qui n'ont pas encore franchi la ligne
    const t = o.finish ?? race.time * Math.max(1.004, total / Math.max(o.progress, 1)) + i * 0.2;
    li.append(el('b', String(i + 1)), el('span', o.name), el('span', clock(t)));
    return li;
  }));
  const names = ['Podium', `Moins de ${clock(targetTime())}`, race.mode === 'sea' ? '3 figures réussies' : '25 pièces ramassées'];
  $('r-stars').replaceChildren(...r.stars.map((on, i) => { const li = el('li', ` ${names[i]}`); li.prepend(el('span', '★', on ? 'star on' : 'star')); return li; }));
  wallet(save, ['r-level', 'r-xp', 'r-xp-text']);
  $('r-gain').textContent = `+${r.xp} XP, +${r.coins} pièces${r.record ? ', nouveau record' : ''}`;
  $('r-unlock').textContent = r.unlocked.length ? `Débloqué : ${r.unlocked.join(', ')} !` : 'Débloque de nouveaux véhicules !';
  const next = VEHICLES.filter((v) => (r.unlocked.length ? r.unlocked.includes(v.name) : v.level > r.levelAfter)).sort((a, b) => a.level - b.level).slice(0, 4);
  $('r-next').replaceChildren(...next.map((v) => { const c = card(save, v, false, false); c.disabled = true; return c; }));
  $('r-unlock').hidden = !next.length;
}

let toastTimer = 0;
export function toast(text: string, ms = 1300) {
  $('toast').textContent = text; $('toast').classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => $('toast').classList.remove('on'), ms);
}
/** Nom de la zone sous-marine où l'on entre. */
export function announce(text: string) { const z = $('zone'); z.textContent = text; z.classList.remove('pop'); void z.offsetWidth; z.classList.add('pop'); }
export function countdown(n: number) {
  const c = $('count'); c.textContent = n ? String(n) : 'GO !';
  c.classList.remove('pop'); void c.offsetWidth; c.classList.add('pop');
}

const last = new Map<string, string>();
const text = (id: string, v: string) => { if (last.get(id) !== v) { last.set(id, v); $(id).textContent = v; } };

const flag = (id: string, name: string, on: boolean) => { const k = `${id}.${name}`, v = on ? '1' : ''; if (last.get(k) !== v) { last.set(k, v); (id === 'body' ? document.body : $(id)).classList.toggle(name, on); } };
const ITEM = { rocket: 'Fusée', speed: 'Super vitesse', jetpack: 'Jetpack', shield: 'Bouclier' };

export function hud(race: Race, camHeading: number) {
  const me = race.player, k = me.ski, free = race.phase === 'free', place = free ? '' : `${race.place(me)}`;
  if (last.get('pos') !== place) { last.set('pos', place); $('pos').hidden = free; $('pos').replaceChildren('POS. ', el('em', place), `/${race.racers.length}`); }
  text('lap', free ? 'CONDUITE LIBRE' : `TOUR ${race.lap(me)}/${LAPS}`);
  text('clock', free ? '' : clock(me.finish ?? race.time));
  text('r-coins', String(me.coins));
  text('speed', String(Math.round(k.speed * 6.5))); // vitesse ressentie, comme sur un jeu d'arcade
  text('depth', race.mode === 'deep' ? `Profondeur ${Math.round(Math.max(0, -k.y))} m` : race.mode === 'air' ? `Altitude ${Math.round(k.y)} m` : '');
  $('turbo').style.transform = `scaleX(${k.turbo})`;
  $('drift').style.transform = `scaleX(${k.driftCharge})`;
  flag('surf', 'on', k.surf > 0.3); flag('draft', 'on', k.draft);
  text('boost', me.item ? ITEM[me.item] : k.fly > 0 ? `Vol ${Math.ceil(k.fly)} s` : k.boost > 0.25 ? 'Actif' : ''); flag('g-boost', 'on', !!me.item || k.fly > 0 || k.boost > 0.25);
  text('shield', k.shield > 0 ? `${Math.ceil(k.shield)} s` : ''); flag('g-shield', 'on', k.shield > 0);
  text('item', me.item ? `${ITEM[me.item]} : touche C` : ''); flag('item', 'on', me.item !== null);
  flag('body', 'fast', k.boost > 0 || k.turboOn);
  if (race.mode === 'deep') {
    const h = race.hunter, hunted = !!h && !h.leaving;
    $('frenzy').style.transform = `scaleX(${Math.min(1, race.hunger)})`;
    flag('g-frenzy', 'on', k.rage > 0); flag('body', 'rage', k.rage > 0); flag('danger', 'on', hunted); flag('body', 'hunted', hunted);
    if (hunted) { text('danger-text', `Accélère ! Il est à ${Math.max(1, Math.round(h.gap - 3))} m`); $('veil').style.setProperty('--near', String(Math.min(1, Math.max(0.15, 1.1 - h.gap / 34)))); }
  }
  const g = race.nextGate(me), a = Math.atan2(g.x - k.x, g.z - k.z) - camHeading, rel = Math.atan2(Math.sin(a), Math.cos(a));
  flag('arrow', 'on', !free && race.phase === 'race' && me.finish === null && (me.missed > 0 || Math.abs(rel) > 0.75));
  $('arrow').style.transform = `rotate(${-rel}rad)`;
  map(race);
}
/** Efface les alertes de course en revenant aux menus. */
export function calmHud() { for (const c of ['fast', 'rage', 'hunted']) flag('body', c, false); flag('danger', 'on', false); $('wrong').classList.remove('on'); }

function map(race: Race) {
  const c = $<HTMLCanvasElement>('map').getContext('2d')!, S = 300, xs = TRACK.map((p) => p.x), zs = TRACK.map((p) => p.z);
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)], k = (S - 78) / Math.max(x1 - x0, z1 - z0, Math.hypot(x1 - x0, z1 - z0) * 0.86);
  // +Z vers le haut ; la droite du joueur est alors du côté -X
  const X = (x: number) => S / 2 - (x - (x0 + x1) / 2) * k, Y = (z: number) => S / 2 - (z - (z0 + z1) / 2) * k;
  c.clearRect(0, 0, S, S);
  c.beginPath(); c.arc(S / 2, S / 2, S / 2 - 5, 0, 7); c.fillStyle = '#071a33a8'; c.fill(); c.strokeStyle = '#dff2ff'; c.lineWidth = 5; c.stroke();
  c.lineJoin = 'round';
  c.beginPath(); TRACK.forEach((p, i) => (i ? c.lineTo(X(p.x), Y(p.z)) : c.moveTo(X(p.x), Y(p.z)))); c.closePath();
  c.strokeStyle = '#071a33cc'; c.lineWidth = 20; c.stroke();
  c.strokeStyle = '#ffffff'; c.lineWidth = 6; c.stroke();
  const R = MAP.reef;
  if (R && race.mode === 'sea') { c.beginPath(); c.moveTo(X(R.x0), Y(R.z0)); c.lineTo(X(R.x1), Y(R.z1)); c.strokeStyle = race.racers.length > 1 && race.lap(race.player) > 1 ? '#3df09a' : '#ff5a4a'; c.lineWidth = 7; c.stroke(); }
  const g = GATES[0]; c.fillStyle = '#ffd23c'; c.fillRect(X(g.x) - 4, Y(g.z) - 14, 8, 28);
  for (const r of race.racers) {
    c.beginPath(); c.arc(X(r.ski.x), Y(r.ski.z), r.human ? 13 : 8, 0, 7);
    c.fillStyle = r.human ? '#ff8a1e' : '#35c9ff'; c.fill();
    c.strokeStyle = '#071a33'; c.lineWidth = 3; c.stroke();
  }
}
