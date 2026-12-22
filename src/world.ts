// Ciel, îles, végétation, phare et arche.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { ARCH, LIGHTHOUSE, MAP_RES, MAP_SIZE, fbm, groundHeight, heights, noise } from './terrain.ts';

export const SUN_DIR = new THREE.Vector3(-0.45, 0.42, 0.79).normalize();
export const HORIZON = new THREE.Color(0.42, 0.68, 0.92);

/** Le ciel est calculé une seule fois dans une cubemap : fond, reflets de l'eau et du jet-ski. */
export function createSky(renderer: THREE.WebGLRenderer): THREE.WebGLCubeRenderTarget {
  const target = new THREE.WebGLCubeRenderTarget(1024, {
    type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter,
  });
  const dome = new THREE.Mesh(
    new THREE.BoxGeometry(10, 10, 10),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      uniforms: { uSun: { value: SUN_DIR }, uHorizon: { value: HORIZON } },
      vertexShader: `varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: /* glsl */ `
        varying vec3 vD; uniform vec3 uSun, uHorizon;
        float h(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
        float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
          return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
        float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<6;i++){ s+=a*n(p); p=mat2(1.6,1.2,-1.2,1.6)*p; a*=.5; } return s; }
        void main(){
          vec3 d = normalize(vD); float y = max(d.y, 0.0), s = max(dot(d,uSun),0.0);
          vec3 c = mix(uHorizon, vec3(0.012,0.13,0.50), pow(y,0.42));
          c += vec3(1.0,0.72,0.4) * (pow(s,10.0)*0.09 + pow(s,120.0)*0.45);
          vec2 p = d.xz/(y+0.16)*1.15;
          float dens = smoothstep(0.5,0.78,fbm(p+3.7)) * smoothstep(0.015,0.16,y);
          float lit = clamp((fbm(p+3.7)-fbm(p+3.7+uSun.xz*0.12))*4.0+0.6,0.0,1.0);
          c = mix(c, mix(vec3(0.55,0.66,0.8),vec3(1.12,1.07,1.0),lit), dens*0.88);
          c += vec3(1.0,0.9,0.7) * smoothstep(0.99972,0.99988,s) * 16.0 * (1.0-dens*0.8);
          gl_FragColor = vec4(c,1.0);
        }`,
    }),
  );
  const scene = new THREE.Scene();
  scene.add(dome);
  new THREE.CubeCamera(0.1, 20, target).update(renderer, scene);
  dome.geometry.dispose();
  dome.material.dispose();
  return target;
}

/** Hauteurs du terrain pour le shader d'eau (profondeur, rivages). */
export function createHeightTexture(): THREE.DataTexture {
  const data = new Uint16Array(heights.length);
  for (let i = 0; i < data.length; i++) data[i] = THREE.DataUtils.toHalfFloat(heights[i]);
  const tex = new THREE.DataTexture(data, MAP_RES, MAP_RES, THREE.RedFormat, THREE.HalfFloatType);
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export function paint(g: THREE.BufferGeometry, color: THREE.ColorRepresentation, vary = 0): THREE.BufferGeometry {
  const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const k = 1 + (Math.random() - 0.5) * vary;
    a[i * 3] = c.r * k; a[i * 3 + 1] = c.g * k; a[i * 3 + 2] = c.b * k;
  }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  g.deleteAttribute('uv');
  return g;
}

/** Le monde est découpé en SECTORS x SECTORS morceaux : ceux hors champ ne sont pas dessinés. */
const SECTORS = 6;
const sectorOf = (x: number, z: number) => {
  const f = (v: number) => Math.min(SECTORS - 1, Math.max(0, Math.floor((v / MAP_SIZE + 0.5) * SECTORS)));
  return f(z) * SECTORS + f(x);
};

function createTerrain(): THREE.Group {
  const cell = MAP_SIZE / (MAP_RES - 1), n = heights.length;
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
  const index: number[][] = Array.from({ length: SECTORS ** 2 }, () => []);
  const dry = new THREE.Color(0xf0d9a0), wet = new THREE.Color(0xc2a873), grass = new THREE.Color(0x5f9e34);
  const jungle = new THREE.Color(0x2c6a2a), rock = new THREE.Color(0x877a6b), c = new THREE.Color();
  for (let j = 0; j < MAP_RES; j++) for (let i = 0; i < MAP_RES; i++) {
    const k = j * MAP_RES + i, x = i * cell - MAP_SIZE / 2, z = j * cell - MAP_SIZE / 2, h = heights[k];
    pos.set([x, h, z], k * 3);
    const slope = Math.hypot(groundHeight(x + 2, z) - groundHeight(x - 2, z), groundHeight(x, z + 2) - groundHeight(x, z - 2)) / 4;
    const v = noise(x * 0.09, z * 0.09), s = THREE.MathUtils.smoothstep;
    c.copy(wet).lerp(dry, s(h, 0.1, 1));
    c.lerp(grass, s(h + v * 1.6, 2.8, 4.2)).lerp(jungle, s(h + v * 12, 10, 22));
    if (h > 1.5) c.lerp(rock, s(slope + v * 0.25, 0.75, 1.1));
    c.multiplyScalar(0.86 + 0.28 * noise(x * 0.4, z * 0.4));
    col.set([c.r, c.g, c.b], k * 3);
    // Affiché à demi-résolution ; la physique garde la grille complète
    if (i % 2 === 0 && j % 2 === 0 && i < MAP_RES - 1 && j < MAP_RES - 1) {
      const a = k, b = k + 2, d = k + MAP_RES * 2, e = d + 2;
      // Le fond profond est invisible : on ne le dessine pas
      if (Math.max(heights[a], heights[b], heights[d], heights[e]) > -6) index[sectorOf(x, z)].push(a, d, b, b, d, e);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(index.flat());
  g.computeVertexNormals();
  const material = new THREE.MeshLambertMaterial({ vertexColors: true }), group = new THREE.Group();
  for (const list of index) {
    if (!list.length) continue;
    // Ne garde que les sommets utilisés par le secteur
    const map = new Map<number, number>(), part = new THREE.BufferGeometry();
    const local = list.map((k) => { if (!map.has(k)) map.set(k, map.size); return map.get(k)!; });
    for (const name of ['position', 'normal', 'color']) {
      const src = g.attributes[name].array, out = new Float32Array(map.size * 3);
      for (const [k, i] of map) for (let c = 0; c < 3; c++) out[i * 3 + c] = src[k * 3 + c];
      part.setAttribute(name, new THREE.BufferAttribute(out, 3));
    }
    part.setIndex(local);
    group.add(new THREE.Mesh(part, material));
  }
  return group;
}

function palmGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [], H = 8.5;
  const bend = (y: number) => 1.7 * (y / H) ** 2;
  const trunk = new THREE.CylinderGeometry(0.17, 0.34, H, 6, 6).translate(0, H / 2, 0);
  const p = trunk.attributes.position;
  for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) + bend(p.getY(i)));
  parts.push(paint(trunk, 0x8a6a45, 0.25));
  for (let l = 0; l < 10; l++) {
    const leaf = new THREE.PlaneGeometry(1.15, 4.4, 2, 5).rotateX(-Math.PI / 2).translate(0, 0, 2.2);
    const q = leaf.attributes.position;
    for (let i = 0; i < q.count; i++) {
      const z = q.getZ(i), t = z / 4.4, x = q.getX(i) * Math.sin(Math.PI * Math.min(t * 0.86 + 0.12, 1));
      q.setXYZ(i, x, 0.9 * t - 3.2 * t * t - Math.abs(x) * 0.55, z * (1 - 0.18 * t));
    }
    leaf.rotateY((l / 10) * Math.PI * 2 + (l % 2) * 0.2).rotateX((l % 3) * 0.05).translate(bend(H), H, 0);
    parts.push(paint(leaf, l % 2 ? 0x3f8f2f : 0x63ad3a, 0.2));
  }
  const g = mergeGeometries(parts)!;
  g.computeVertexNormals();
  return g;
}

function rockGeometry(detail: number): THREE.BufferGeometry {
  const ico = new THREE.IcosahedronGeometry(1, detail);
  ico.deleteAttribute('uv'); ico.deleteAttribute('normal');
  const g = mergeVertices(ico), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 0.72 + 0.56 * fbm(x * 1.7 + 9 + y, z * 1.7 + 9 - y);
    p.setXYZ(i, x * k, y * k, z * k);
  }
  g.computeVertexNormals();
  return g;
}

function scatter(
  geo: THREE.BufferGeometry, mat: THREE.Material, count: number,
  accept: (h: number, slope: number, density: number) => boolean,
  place: (o: THREE.Object3D, h: number) => void, seed: number,
): THREE.Group {
  const cells: { m: THREE.Matrix4; c: THREE.Color }[][] = Array.from({ length: SECTORS ** 2 }, () => []);
  const group = new THREE.Group(), o = new THREE.Object3D();
  let s = seed, n = 0;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let tries = 0; tries < count * 80 && n < count; tries++) {
    const x = (rnd() - 0.5) * MAP_SIZE * 0.96, z = (rnd() - 0.5) * MAP_SIZE * 0.96, h = groundHeight(x, z);
    const slope = Math.hypot(groundHeight(x + 2, z) - h, groundHeight(x, z + 2) - h) / 2;
    if (!accept(h, slope, noise(x * 0.03 + seed, z * 0.03))) continue;
    if (Math.hypot(x - LIGHTHOUSE.x, z - LIGHTHOUSE.z) < 11) continue;
    o.position.set(x, h, z);
    o.rotation.set(0, rnd() * Math.PI * 2, 0);
    o.scale.setScalar(0.75 + rnd() * 0.6);
    place(o, h);
    o.updateMatrix();
    cells[sectorOf(x, z)].push({ m: o.matrix.clone(), c: new THREE.Color().setScalar(0.8 + rnd() * 0.4) });
    n++;
  }
  for (const cell of cells) {
    if (!cell.length) continue;
    const mesh = new THREE.InstancedMesh(geo, mat, cell.length);
    cell.forEach(({ m, c }, i) => { mesh.setMatrixAt(i, m); mesh.setColorAt(i, c); });
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
  return group;
}

function createLighthouse(): THREE.Mesh {
  const parts: THREE.BufferGeometry[] = [paint(new THREE.CylinderGeometry(4.6, 5.4, 3, 20).translate(0, 0.5, 0), 0x9a938a)];
  for (let i = 0; i < 6; i++) {
    const r0 = 3.1 - i * 0.24;
    parts.push(paint(new THREE.CylinderGeometry(r0 - 0.24, r0, 3.6, 20).translate(0, 3.8 + i * 3.6, 0), i % 2 ? 0xf5f1e8 : 0xd8342b));
  }
  parts.push(
    paint(new THREE.CylinderGeometry(2.6, 2.3, 0.5, 20).translate(0, 23.8, 0), 0x2a3140),
    paint(new THREE.CylinderGeometry(1.25, 1.25, 2.4, 12).translate(0, 25.2, 0), 0xffe9a0),
    paint(new THREE.ConeGeometry(1.9, 1.8, 16).translate(0, 27.3, 0), 0xd8342b),
    paint(new THREE.SphereGeometry(0.28, 8, 6).translate(0, 28.4, 0), 0x2a3140),
  );
  const m = new THREE.Mesh(mergeGeometries(parts)!, new THREE.MeshLambertMaterial({ vertexColors: true }));
  m.position.set(LIGHTHOUSE.x, groundHeight(LIGHTHOUSE.x, LIGHTHOUSE.z), LIGHTHOUSE.z);
  return m;
}

function createArch(): THREE.Mesh {
  const g = new THREE.TorusGeometry(ARCH.radius, ARCH.tube, 12, 34, Math.PI * 1.36).rotateZ(-Math.PI * 0.18);
  const p = g.attributes.position, col = new Float32Array(p.count * 3), c = new THREE.Color();
  const stone = new THREE.Color(0x9c8a72), moss = new THREE.Color(0x4f8a35);
  // Position de base arrondie : les sommets dupliqués de la couture bougent ensemble
  for (let i = 0; i < p.count; i++) {
    const x = Math.round(p.getX(i) * 100) / 100, y = Math.round(p.getY(i) * 100) / 100, z = Math.round(p.getZ(i) * 100) / 100;
    const k = (fbm(x * 0.17 + 20, y * 0.17 + z * 0.23 + 20) - 0.5) * 4.5, l = Math.hypot(x, y) || 1;
    p.setXYZ(i, x + (x / l) * k, y + (y / l) * k + (y > 14 ? k * 0.5 : 0), z * (1 + k * 0.08));
    c.copy(stone).lerp(moss, THREE.MathUtils.smoothstep(y + k, 19, 24)).multiplyScalar(0.75 + 0.5 * noise(x * 0.6 + 30, y * 0.6 + z + 30));
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  m.position.set(ARCH.x, 0, ARCH.z);
  m.rotation.y = ARCH.angle;
  return m;
}

/** Silhouettes montagneuses au-delà de la zone jouable. */
function createFarIslands(): THREE.InstancedMesh {
  const m = new THREE.InstancedMesh(rockGeometry(3), new THREE.MeshLambertMaterial({ color: 0x4d7f7a }), 11), o = new THREE.Object3D();
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * Math.PI * 2 + noise(i, 3) * 0.5, r = 1050 + noise(i, 9) * 500;
    o.position.set(Math.sin(a) * r, -12, Math.cos(a) * r);
    o.rotation.y = i * 2.3;
    o.scale.set(110 + 130 * noise(i, 20), 65 + 130 * noise(i, 30), 110 + 100 * noise(i, 40));
    o.updateMatrix();
    m.setMatrixAt(i, o.matrix);
  }
  m.computeBoundingSphere();
  return m;
}

export function createWorld(): THREE.Group {
  const group = new THREE.Group();
  const veg = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  group.add(
    createTerrain(), createLighthouse(), createArch(), createFarIslands(),
    scatter(palmGeometry(), veg, 420, (h, s, d) => h > 1.3 && h < 13 && s < 0.6 && d > 0.38, (o) => { o.rotation.z = (o.scale.x - 1) * 0.2; }, 11),
    scatter(paint(rockGeometry(1), 0x3c7f2d, 0.35), veg, 1500, (h, s) => h > 3.4 && s < 1.3, (o, h) => { o.scale.multiplyScalar(h > 12 ? 3.4 : 1.7); o.scale.y *= 0.75; }, 23),
    scatter(rockGeometry(1), new THREE.MeshLambertMaterial({ color: 0x8b8074, flatShading: true }), 170, (h, _s, d) => h > -1 && h < 2.4 && d > 0.55, (o) => o.scale.multiplyScalar(1.7), 37),
  );

  return group;
}
