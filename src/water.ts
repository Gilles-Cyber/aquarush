// Surface de l'eau : vagues, couleur selon la profondeur, reflets, écume et sillages persistants.
import * as THREE from 'three';
import type { Theme } from './maps.ts';
import { MAP_RES, MAP_SIZE } from './terrain.ts';
import { HORIZON, SUN_DIR } from './world.ts';
import { WAVES_GLSL, sea } from './waves.ts';

const WAKE_SIZE = 240; // mètres couverts par la texture d'écume, qui se répète autour du joueur
const MAX_STAMPS = 1100;

/** Texture d'écume : R = mousse, G = relief du sillage. Elle s'estompe à chaque image. */
export class WakeMap {
  private a: THREE.WebGLRenderTarget;
  private b: THREE.WebGLRenderTarget;
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private fade: THREE.ShaderMaterial;
  private geo = new THREE.BufferGeometry();
  private pos = new Float32Array(MAX_STAMPS * 3);
  private val = new Float32Array(MAX_STAMPS * 3); // rayon, mousse, relief
  private count = 0;
  readonly center = new THREE.Vector2();

  constructor(size: number) {
    const opts = {
      type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false,
      wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
    } as const;
    this.a = new THREE.WebGLRenderTarget(size, size, opts);
    this.b = new THREE.WebGLRenderTarget(size, size, opts);
    this.fade = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false,
      uniforms: { uPrev: { value: null }, uC0: { value: new THREE.Vector2() }, uC1: { value: this.center }, uK: { value: new THREE.Vector2() }, uPx: { value: 1 / size } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy,0.,1.); }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv; uniform sampler2D uPrev; uniform vec2 uC0, uC1, uK; uniform float uPx;
        void main(){
          vec2 p = vUv * ${WAKE_SIZE}.0;
          // Un texel qui représente désormais un autre endroit du monde repart à zéro
          vec2 w0 = floor((uC0 - p)/${WAKE_SIZE}.0 + 0.5), w1 = floor((uC1 - p)/${WAKE_SIZE}.0 + 0.5);
          vec2 c = texture2D(uPrev, vUv).rg;
          vec2 n = (texture2D(uPrev, vUv+vec2(uPx,0)).rg + texture2D(uPrev, vUv-vec2(uPx,0)).rg
                  + texture2D(uPrev, vUv+vec2(0,uPx)).rg + texture2D(uPrev, vUv-vec2(0,uPx)).rg) * 0.25;
          c = max(mix(c, n, 0.035) * uK - 0.0004, 0.0) * step(distance(w0,w1), 0.5);
          gl_FragColor = vec4(c, 0.0, 1.0);
        }`,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.fade);
    quad.frustumCulled = false;
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('val', new THREE.BufferAttribute(this.val, 3).setUsage(THREE.DynamicDrawUsage));
    const points = new THREE.Points(this.geo, new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, transparent: true,
      blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      vertexShader: `attribute vec3 val; varying vec2 vV; void main(){ vV = val.yz;
        gl_Position = vec4(fract(position.xz/${WAKE_SIZE}.0)*2.-1., 0., 1.);
        gl_PointSize = max(2.0, val.x*2.0*${(size / WAKE_SIZE).toFixed(4)}); }`,
      fragmentShader: `varying vec2 vV; void main(){ float d = length(gl_PointCoord-.5)*2.; float k = 1.-smoothstep(.25,1.,d); gl_FragColor = vec4(vV*k,0.,1.); }`,
    }));
    points.frustumCulled = false;
    points.renderOrder = 1;
    this.scene.add(quad, points);
  }

  get texture() { return this.a.texture; }

  stamp(x: number, z: number, radius: number, foam: number, height: number) {
    if (this.count >= MAX_STAMPS) return;
    const i = this.count++ * 3;
    this.pos[i] = x; this.pos[i + 2] = z;
    this.val[i] = radius; this.val[i + 1] = foam; this.val[i + 2] = height;
  }

  update(renderer: THREE.WebGLRenderer, x: number, z: number, dt: number) {
    this.fade.uniforms.uC0.value.copy(this.center);
    this.center.set(x, z);
    this.fade.uniforms.uPrev.value = this.a.texture;
    this.fade.uniforms.uK.value.set(Math.exp(-dt / 2.0), Math.exp(-dt / 1.5));
    this.geo.setDrawRange(0, this.count);
    this.geo.attributes.position.needsUpdate = this.geo.attributes.val.needsUpdate = true;
    renderer.setRenderTarget(this.b);
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(null);
    [this.a, this.b] = [this.b, this.a];
    this.count = 0;
  }
}

/** Grille fine près du joueur, de plus en plus large vers l'horizon. */
function waterGrid(half: number, cell: number): THREE.BufferGeometry {
  const line: number[] = [0], inner = Math.floor(half * 0.5);
  let step = cell;
  const growth = (3200 / (inner * cell)) ** (1 / (half - inner)) * 1.035;
  for (let i = 1; i <= half; i++) { if (i > inner) step *= growth; line.push(line[i - 1] + step); }
  const axis = [...line.slice(1).reverse().map((v) => -v), ...line], n = axis.length;
  const pos = new Float32Array(n * n * 3), index = new Uint32Array((n - 1) * (n - 1) * 6);
  let q = 0;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i;
    pos[k * 3] = axis[i]; pos[k * 3 + 2] = axis[j];
    if (i < n - 1 && j < n - 1) { index.set([k, k + n, k + 1, k + 1, k + n, k + n + 1], q); q += 6; }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  return g;
}

/** Texture répétable : RG = pente des vaguelettes, B = motif d'écume. */
function detailTexture(): THREE.DataTexture {
  const N = 256, data = new Uint8Array(N * N * 4);
  let s = 77;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const waves = Array.from({ length: 34 }, () => {
    const fx = Math.round((rnd() - 0.5) * 26), fy = Math.round((rnd() - 0.5) * 26), l = Math.hypot(fx, fy) || 1;
    return { fx, fy, a: 1 / l ** 0.9, p: rnd() * 6.283 };
  });
  const cells = Array.from({ length: 90 }, () => [rnd(), rnd()]);
  const small = Array.from({ length: 420 }, () => [rnd(), rnd()]);
  const edge = (pts: number[][], u: number, v: number) => { // distance aux bords de cellules, répétable
    let a = 9, b = 9;
    for (const [x, y] of pts) {
      let dx = Math.abs(u - x), dy = Math.abs(v - y);
      if (dx > 0.5) dx = 1 - dx;
      if (dy > 0.5) dy = 1 - dy;
      const d = dx * dx + dy * dy;
      if (d < a) { b = a; a = d; } else if (d < b) b = d;
    }
    return (Math.sqrt(b) - Math.sqrt(a)) * Math.sqrt(pts.length);
  };
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const u = i / N, v = j / N, k = (j * N + i) * 4;
    let gx = 0, gy = 0;
    for (const w of waves) {
      const c = Math.cos((w.fx * u + w.fy * v) * 6.2832 + w.p) * w.a;
      gx += c * w.fx; gy += c * w.fy;
    }
    const lace = 1 - Math.min(1, Math.min(edge(cells, u, v) * 1.5, edge(small, u, v) * 1.9));
    data[k] = 128 + Math.max(-127, Math.min(127, gx * 9));
    data[k + 1] = 128 + Math.max(-127, Math.min(127, gy * 9));
    data[k + 2] = lace * 255;
    data[k + 3] = 255;
  }
  const t = new THREE.DataTexture(data, N, N);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

export class Water {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  readonly uniforms;
  private reflection: THREE.WebGLRenderTarget | null = null;
  private mirror = new THREE.PerspectiveCamera();
  private clip = [new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.4)];
  private cell = 1;
  private target = new THREE.Vector3();

  /** Change d'île : ciel, relief, couleurs ; `under` : la surface est vue par-dessous. */
  setMap(sky: THREE.CubeTexture, heightMap: THREE.Texture, T: Theme, fog: [number, number], under: boolean) {
    const u = this.uniforms;
    u.uGround.value?.dispose();
    u.uSky.value = sky; u.uGround.value = heightMap; u.uLight.value = T.light; u.uFog.value.set(...fog); u.uAmp.value = sea.amp; u.uUnder.value = under ? 1 : 0;
    u.uShallow.value.setRGB(...T.shallow); u.uMid.value.setRGB(...T.mid); u.uDeep.value.setRGB(...T.deep);
    u.uGlint.value.setRGB(...T.sunColor).multiplyScalar(T.sunPower / 3.1);
    this.under = under; this.mesh.material.side = under ? THREE.DoubleSide : THREE.FrontSide;
  }
  private under = false;

  constructor() {
    this.uniforms = {
      uTime: { value: 0 }, uTide: { value: 0 }, uSky: { value: null as THREE.CubeTexture | null }, uGround: { value: null as THREE.Texture | null }, uDetail: { value: detailTexture() },
      uWake: { value: null as THREE.Texture | null }, uWakeCenter: { value: new THREE.Vector2() },
      uSun: { value: SUN_DIR }, uHorizon: { value: HORIZON },
      uShallow: { value: new THREE.Color() }, uMid: { value: new THREE.Color() }, uDeep: { value: new THREE.Color() }, uGlint: { value: new THREE.Color() },
      uLight: { value: 1 }, uFog: { value: new THREE.Vector2(350, 2400) }, uAmp: { value: 1 }, uUnder: { value: 0 },
      uSki: { value: new THREE.Vector4() }, uSkiShade: { value: 1 },
      uMirror: { value: null as THREE.Texture | null }, uMirrorMat: { value: new THREE.Matrix4() }, uMirrorOn: { value: 0 },
    };
    const common = /* glsl */ `
      uniform float uTime, uTide, uAmp; uniform sampler2D uGround, uWake; uniform vec2 uWakeCenter;
      ${WAVES_GLSL}
      float depthAt(vec2 p){ return uTide - texture2D(uGround, ((p + ${MAP_SIZE / 2}.0) * ${((MAP_RES - 1) / MAP_SIZE).toFixed(8)} + 0.5) / ${MAP_RES}.0).r; }
      vec2 wakeAt(vec2 p){ vec2 d = abs(p - uWakeCenter); float m = 1.0 - smoothstep(${(WAKE_SIZE * 0.4).toFixed(1)}, ${(WAKE_SIZE * 0.49).toFixed(1)}, max(d.x,d.y));
        return m > 0.0 ? texture2D(uWake, p / ${WAKE_SIZE}.0).rg * m : vec2(0.0); }`;
    const material = new THREE.ShaderMaterial({
      transparent: true, uniforms: this.uniforms,
      vertexShader: common + /* glsl */ `
        varying vec3 vW;
        void main(){
          vec3 w = (modelMatrix * vec4(position,1.0)).xyz;
          float far = 1.0 - smoothstep(260.0, 900.0, distance(w.xz, cameraPosition.xz));
          w.y = waves(w.xz, uTime).x * shoreFactor(depthAt(w.xz)) * uAmp * far + wakeAt(w.xz).g * 0.42 + uTide;
          vW = w;
          gl_Position = projectionMatrix * viewMatrix * vec4(w,1.0);
        }`,
      fragmentShader: common + /* glsl */ `
        varying vec3 vW;
        uniform samplerCube uSky; uniform sampler2D uDetail, uMirror; uniform mat4 uMirrorMat;
        uniform float uMirrorOn, uSkiShade, uLight, uUnder; uniform vec2 uFog; uniform vec3 uSun, uHorizon, uShallow, uMid, uDeep, uGlint; uniform vec4 uSki;
        void main(){
          vec2 p = vW.xz; vec3 toCam = cameraPosition - vW; float dist = length(toCam); vec3 V = toCam / dist;
          float depth = depthAt(p), shore = shoreFactor(depth) * uAmp;
          vec3 wv = waves(p, uTime) * shore;
          vec2 wake = wakeAt(p);

          // Pente : houle + vaguelettes + relief du sillage
          vec2 rip = (texture2D(uDetail, p*0.085 + vec2(0.021,0.034)*uTime).rg - 0.502)
                   + (texture2D(uDetail, p.yx*0.031 - vec2(0.012,0.017)*uTime).rg - 0.502) * 1.1
                   + (texture2D(uDetail, p*0.27 + vec2(-0.05,0.04)*uTime).rg - 0.502) * 0.5 / (1.0 + dist*0.05);
          vec2 slope = wv.yz / (1.0 + dist*0.0025) + rip * 0.34 / (1.0 + dist*0.011);
          if (dist < 90.0) {
            float e = 0.55;
            slope += vec2(wakeAt(p+vec2(e,0)).g - wakeAt(p-vec2(e,0)).g, wakeAt(p+vec2(0,e)).g - wakeAt(p-vec2(0,e)).g) * 0.42;
          }
          vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));
          if (uUnder > 0.5) { // surface vue du dessous : fenêtre de lumière au zénith, miroir sombre ailleurs
            vec3 L = normalize(vec3(-V.x + slope.x*1.6, max(-V.y, 0.02), -V.z + slope.y*1.6));
            float win = smoothstep(0.42, 0.8, L.y), g = pow(max(dot(L, uSun),0.0), 24.0);
            float web = texture2D(uDetail, p*0.05 + rip*0.12).b;
            vec3 c = mix(uMid*1.3, uShallow*1.25 + uGlint*0.25, win) + uGlint*(g*1.4 + pow(web,3.0)*0.35*(0.3+win));
            c = mix(c, uHorizon, smoothstep(uFog.x, uFog.y, dist));
            gl_FragColor = vec4(c, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
            return;
          }
          float NV = max(dot(N,V), 0.02);
          float fres = 0.02 + 0.98 * pow(1.0 - NV, 5.0);
          fres *= mix(1.0, 0.62, smoothstep(60.0, 700.0, dist)); // la rugosité au loin adoucit le miroir

          vec3 R = reflect(-V, N); R.y = abs(R.y) + 0.015;
          vec3 refl = textureLod(uSky, R, 1.0 + min(dist*0.012, 3.0)).rgb;
          refl = min(refl, vec3(2.5));
          if (uMirrorOn > 0.5) {
            vec4 m = uMirrorMat * vec4(vW.x, uTide, vW.z, 1.0);
            vec4 s = texture2D(uMirror, m.xy/m.w + slope * vec2(0.09, 0.14));
            refl = mix(refl, s.rgb, s.a);
          }

          // Couleur propre de l'eau
          vec3 body = mix(uShallow, uMid, 1.0 - exp(-max(depth,0.0)*0.34));
          body = mix(body, uDeep, 1.0 - exp(-max(depth-3.0,0.0)*0.17));
          float back = pow(max(dot(V, -normalize(vec3(uSun.x,0.0,uSun.z))), 0.0), 2.0);
          float crest = smoothstep(-0.1, 1.5 * max(uAmp, 1.0), wv.x);
          body += uShallow * vec3(0.0,0.48,0.46) * crest * (0.28 + back*0.9);       // lumière à travers les crêtes
          body *= 0.8 + 0.4 * max(dot(N, uSun), 0.0);

          // Ombre du jet-ski
          vec2 q = p - uSki.xy; vec2 fw = uSki.zw;
          vec2 l = vec2(dot(q, vec2(fw.y,-fw.x)) / 1.0, dot(q, fw) / 2.0);
          float shade = 1.0 - uSkiShade * 0.55 * (1.0 - smoothstep(0.35, 1.15, length(l)));

          vec3 col = mix(body * shade, refl, fres);

          // Scintillement du soleil
          float rs = max(dot(R, uSun), 0.0);
          col += uGlint*vec3(1.0,0.91,0.73) * (pow(rs, 700.0) * 9.0 + pow(rs, 70.0) * 0.32) * shade;

          // Écume : crêtes, rivages, sillage
          float lace = texture2D(uDetail, p*0.11 + rip*0.03).b * 0.62 + texture2D(uDetail, p.yx*0.31 + 0.3).b * 0.38;
          float swash = sin(depth*3.2 + uTime*1.5 + texture2D(uDetail, p*0.012).b*4.0)*0.5+0.5;
          float A = 0.25 + 0.75 * max(uAmp, 1.0);                                       // tempête : seules les vraies crêtes moussent
          float amount = smoothstep(0.75*A, 1.75*A, wv.x + length(wv.yz)*1.4) * 0.5
                       + (1.0 - smoothstep(0.0, 1.9, depth)) * (0.35 + 0.45*swash)
                       + wake.r;
          float foam = smoothstep(1.02 - amount, 1.42 - amount, lace + 0.12) * min(1.0, amount*2.0);
          foam = clamp(foam + smoothstep(0.72, 1.1, wake.r)*0.75, 0.0, 1.0) / (1.0 + dist*0.0016);
          col = mix(col, uLight * vec3(0.80,0.90,0.96) * (0.60 + 0.30*max(dot(N,uSun),0.0)) * mix(shade,1.0,0.4), foam);

          float fog = smoothstep(uFog.x, uFog.y, dist);
          col = mix(col, uHorizon, fog);
          float alpha = max(1.0 - exp(-max(depth,0.0)*0.62), max(fres, foam));
          alpha = max(alpha, 0.16) * smoothstep(-0.55, 0.12, depth);
          gl_FragColor = vec4(col, alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  setQuality(half: number, cell: number, mirror: number) {
    this.mesh.geometry.dispose();
    this.mesh.geometry = waterGrid(half, cell);
    this.cell = cell;
    this.reflection?.dispose();
    this.reflection = mirror ? new THREE.WebGLRenderTarget(mirror, mirror / 2, { type: THREE.HalfFloatType }) : null;
    this.uniforms.uMirrorOn.value = mirror ? 1 : 0;
    this.uniforms.uMirror.value = this.reflection?.texture ?? null;
  }

  update(t: number, x: number, z: number, wake: WakeMap) {
    this.uniforms.uTime.value = t;
    this.uniforms.uTide.value = sea.tide;
    this.uniforms.uWake.value = wake.texture;
    this.uniforms.uWakeCenter.value.copy(wake.center);
    // Aligné sur la grille : les sommets proches ne glissent pas sur les vagues
    this.mesh.position.set(Math.round(x / this.cell) * this.cell, 0, Math.round(z / this.cell) * this.cell);
  }

  /** Reflet du décor : la scène vue depuis sous la surface, sans l'eau. */
  renderReflection(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, hide: THREE.Object3D[]) {
    if (!this.reflection || this.under) return;
    const m = this.mirror;
    camera.getWorldDirection(this.target).add(camera.position);
    m.position.copy(camera.position).setY(2 * sea.tide - camera.position.y);
    m.up.set(0, 1, 0).applyQuaternion(camera.quaternion).multiply(new THREE.Vector3(1, -1, 1)).negate();
    m.up.y = Math.abs(m.up.y);
    m.lookAt(this.target.x, 2 * sea.tide - this.target.y, this.target.z);
    m.projectionMatrix.copy(camera.projectionMatrix);
    m.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    m.updateMatrixWorld();
    this.uniforms.uMirrorMat.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(m.projectionMatrix).multiply(m.matrixWorldInverse);

    const bg = scene.background, shadows = renderer.shadowMap.autoUpdate, vis = hide.map((o) => o.visible);
    scene.background = null;
    renderer.shadowMap.autoUpdate = false;
    this.mesh.visible = false;
    hide.forEach((o) => { o.visible = false; });
    this.clip[0].constant = 0.4 - sea.tide;
    renderer.clippingPlanes = this.clip;
    renderer.setRenderTarget(this.reflection);
    renderer.clear();
    renderer.render(scene, m);
    renderer.setRenderTarget(null);
    renderer.clippingPlanes = [];
    hide.forEach((o, i) => { o.visible = vis[i]; });
    this.mesh.visible = true;
    renderer.shadowMap.autoUpdate = shadows;
    scene.background = bg;
  }
}
