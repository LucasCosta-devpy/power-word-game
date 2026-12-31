/**
 * Base visual do jogo: um construtor de geometria (caixas, lofts) e um material
 * único que decide o acabamento por vértice. Tudo sai em poucos draw calls.
 */
import * as THREE from 'three';
import { createRng } from '../shared/rng';

/** Acabamentos. Somar FIXED impede que a cor da instância tinja a peça. */
export const K = {
  plain: 0, plaster: 1, brick: 2, glass: 3, tile: 4, concrete: 5, glow: 6, paint: 7, darkGlass: 8, metal: 9, foliage: 10, cloth: 11, skin: 12, water: 13,
} as const;
export const FIXED = 32;

export type Shade = (x: number, y: number, z: number) => number;
const WHITE: Shade = () => 1;

export interface Ring { at: [number, number, number]; a: number; b: number; color?: number; kind?: number }

export interface Template {
  position: Float32Array; normal: Float32Array; uv: Float32Array;
  /** r, g, b (sRGB 0..1) e acabamento. */
  tone: Float32Array;
  index: Uint32Array;
}

export class Kit {
  private position: number[] = [];
  private normal: number[] = [];
  private uv: number[] = [];
  private tone: number[] = [];
  private index: number[] = [];

  get triangles() { return this.index.length / 3; }

  private vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, color: number, kind: number, shade: number) {
    this.position.push(x, y, z);
    this.normal.push(nx, ny, nz);
    this.uv.push(u, v);
    this.tone.push((((color >> 16) & 255) / 255) * shade, (((color >> 8) & 255) / 255) * shade, ((color & 255) / 255) * shade, kind);
    return this.position.length / 3 - 1;
  }

  /** Quadrilátero anti-horário; uv recebe x,y locais (usado pelo vidro). */
  quad(p: [number, number, number][], color: number, kind: number, shade: Shade = WHITE) {
    const [a, b, , d] = p as [[number, number, number], [number, number, number], [number, number, number], [number, number, number]];
    const u = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const v = new THREE.Vector3(d[0] - a[0], d[1] - a[1], d[2] - a[2]);
    const n = u.cross(v).normalize();
    const i = p.map((q) => this.vertex(q[0], q[1], q[2], n.x, n.y, n.z, q[0], q[1], color, kind, shade(q[0], q[1], q[2])));
    this.index.push(i[0]!, i[1]!, i[2]!, i[0]!, i[2]!, i[3]!);
    return this;
  }

  box(x: number, y: number, z: number, w: number, h: number, d: number, color: number, kind: number = K.plain, shade: Shade = WHITE) {
    const [x0, x1, y0, y1, z0, z1] = [x - w / 2, x + w / 2, y - h / 2, y + h / 2, z - d / 2, z + d / 2];
    this.quad([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], color, kind, shade);
    this.quad([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], color, kind, shade);
    this.quad([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], color, kind, shade);
    this.quad([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], color, kind, shade);
    this.quad([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], color, kind, shade);
    this.quad([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], color, kind, shade);
    return this;
  }

  /**
   * Superfície suave por anéis superelípticos. axis 'y': anéis no plano xz;
   * axis 'z': anéis no plano xy. power 2 = elipse, 5 = retângulo arredondado.
   */
  loft(axis: 'y' | 'z', rings: Ring[], color: number, kind: number, segments = 12, power = 2, shade: Shade = WHITE) {
    const g = new THREE.BufferGeometry();
    const pos: number[] = [];
    const idx: number[] = [];
    for (const r of rings) {
      for (let s = 0; s < segments; s++) {
        const t = (s / segments) * Math.PI * 2;
        const c = Math.cos(t);
        const n = Math.sin(t);
        const px = Math.sign(c) * Math.pow(Math.abs(c), 2 / power) * r.a;
        const pq = Math.sign(n) * Math.pow(Math.abs(n), 2 / power) * r.b;
        if (axis === 'y') pos.push(r.at[0] + px, r.at[1], r.at[2] - pq);
        else pos.push(r.at[0] + px, r.at[1] + pq, r.at[2]);
      }
    }
    for (let i = 0; i < rings.length - 1; i++) {
      for (let s = 0; s < segments; s++) {
        const a = i * segments + s;
        const b = i * segments + ((s + 1) % segments);
        idx.push(a, b, b + segments, a, b + segments, a + segments);
      }
    }
    const first = pos.length / 3;
    pos.push(...rings[0]!.at, ...rings[rings.length - 1]!.at);
    const top = (rings.length - 1) * segments;
    for (let s = 0; s < segments; s++) {
      const n = (s + 1) % segments;
      idx.push(first, n, s, first + 1, top + s, top + n);
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const base = this.position.length / 3;
    const normal = g.getAttribute('normal');
    for (let i = 0; i < pos.length / 3; i++) {
      const ring = rings[i >= first ? (i === first ? 0 : rings.length - 1) : Math.floor(i / segments)]!;
      const [x, y, z] = [pos[i * 3]!, pos[i * 3 + 1]!, pos[i * 3 + 2]!];
      this.vertex(x, y, z, normal.getX(i), normal.getY(i), normal.getZ(i), x, y, ring.color ?? color, ring.kind ?? kind, shade(x, y, z));
    }
    for (const i of idx) this.index.push(base + i);
    return this;
  }

  /** Incorpora uma geometria do Three.js. */
  add(g: THREE.BufferGeometry, color: number, kind: number, shade: Shade = WHITE) {
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    const base = this.position.length / 3;
    for (let i = 0; i < p.count; i++) {
      this.vertex(p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i), p.getX(i), p.getY(i), color, kind, shade(p.getX(i), p.getY(i), p.getZ(i)));
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) this.index.push(base + g.index.getX(i));
    else for (let i = 0; i < p.count; i++) this.index.push(base + i);
    g.dispose();
    return this;
  }

  template(): Template {
    return {
      position: new Float32Array(this.position), normal: new Float32Array(this.normal), uv: new Float32Array(this.uv),
      tone: new Float32Array(this.tone), index: new Uint32Array(this.index),
    };
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('tone', new THREE.BufferAttribute(packTone(this.tone), 4, true));
    g.setIndex(this.index);
    return g;
  }
}

export function packTone(tone: ArrayLike<number>): Uint8Array {
  const out = new Uint8Array(tone.length);
  for (let i = 0; i < tone.length; i++) out[i] = i % 4 === 3 ? tone[i]! : Math.max(0, Math.min(255, Math.round(tone[i]! * 255)));
  return out;
}

/** R = reboco, G = tijolo, B = telha. Um azulejo contínuo cobre 2 m. */
function detailTexture() {
  const S = 512;
  const data = new Uint8Array(S * S * 4);
  const rng = createRng(77);
  const layer = (cells: number) => {
    const grid = Array.from({ length: cells * cells }, () => rng.next());
    return (x: number, y: number) => {
      const fx = (x / S) * cells;
      const fy = (y / S) * cells;
      const [ix, iy] = [Math.floor(fx), Math.floor(fy)];
      const s = (t: number) => t * t * (3 - 2 * t);
      const [tx, ty] = [s(fx - ix), s(fy - iy)];
      const at = (a: number, b: number) => grid[(b % cells) * cells + (a % cells)]!;
      return (at(ix, iy) * (1 - tx) + at(ix + 1, iy) * tx) * (1 - ty) + (at(ix, iy + 1) * (1 - tx) + at(ix + 1, iy + 1) * tx) * ty;
    };
  };
  const [n1, n2, n3] = [layer(5), layer(24), layer(128)];
  const rows = 24;
  const cols = 8;
  const bricks = Array.from({ length: rows * cols }, () => rng.next());
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = (y * S + x) * 4;
      const noise = n1(x, y) * 0.45 + n2(x, y) * 0.3 + n3(x, y) * 0.25;
      data[i] = 255 * (0.72 + noise * 0.28);
      const row = Math.floor((y / S) * rows);
      const bx = (x / S) * cols + (row % 2) * 0.5;
      const mortar = (y / S) * rows - row < 0.14 || bx - Math.floor(bx) < 0.05;
      data[i + 1] = 255 * (mortar ? 0.98 : 0.6 + bricks[row * cols + (Math.floor(bx) % cols)]! * 0.24 + noise * 0.1);
      const tileRow = ((y / S) * 8) % 1;
      const wave = Math.abs(Math.sin((x / S) * Math.PI * 12));
      data[i + 2] = 255 * ((0.55 + 0.35 * wave) * (0.7 + 0.3 * tileRow) + noise * 0.1);
      data[i + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(data, S, S);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

export const shared = { time: { value: 0 }, detail: { value: null as THREE.Texture | null } };

export interface KitOptions {
  /** Textura presa ao objeto em vez de ao mundo (para o que se move). */
  local?: boolean;
  /** Contraluz suave nas silhuetas de personagens. */
  rim?: number;
  side?: THREE.Side;
}

export function kitMaterial({ local = false, rim = 0, side = THREE.FrontSide }: KitOptions = {}) {
  shared.detail.value ??= detailTexture();
  const m = new THREE.MeshStandardMaterial({ roughness: 0.85, side });
  m.customProgramCacheKey = () => `kit-${local}-${rim}`;
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = shared.time;
    s.uniforms.uDetail = shared.detail;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 tone; varying vec3 vTone; varying float vKind; varying float vFixed;
        varying vec3 vP; varying vec3 vWP; varying vec3 vWN; varying vec2 vLocal; uniform float uTime;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vTone = pow(tone.rgb, vec3(2.2)); vLocal = uv;
        float code = floor(tone.a * 255.0 + 0.5);
        vFixed = step(31.5, code); vKind = code - vFixed * 32.0;
        mat4 toWorld = modelMatrix;
        #ifdef USE_INSTANCING
          toWorld = modelMatrix * instanceMatrix;
        #endif
        if (vKind > 9.5 && vKind < 10.5) {
          vec3 o = toWorld[3].xyz;
          transformed.x += sin(uTime * 1.7 + o.x + position.y * 1.3) * 0.05 * max(0.0, position.y);
          transformed.z += cos(uTime * 1.3 + o.z + position.x) * 0.04 * max(0.0, position.y);
        }
        vec4 wp = toWorld * vec4(transformed, 1.0);
        vWP = wp.xyz;
        ${local
          ? 'vec3 sc = vec3(length(toWorld[0].xyz), length(toWorld[1].xyz), length(toWorld[2].xyz)); vP = position * sc; vWN = objectNormal;'
          : 'vP = wp.xyz; vWN = normalize(mat3(toWorld) * objectNormal);'}`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vTone; varying float vKind; varying float vFixed;
        varying vec3 vP; varying vec3 vWP; varying vec3 vWN; varying vec2 vLocal;
        uniform sampler2D uDetail; uniform float uTime;
        float kitGlow; float kitRough; float kitMetal;
        float h1(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        // Sala simulada atrás do vidro: traça o raio contra uma caixa.
        vec3 room(vec3 seed, out float lit){
          vec3 V = normalize(vWP - cameraPosition);
          vec3 N = normalize(vWN);
          vec3 T = vec3(N.z, 0.0, -N.x);
          vec3 d = vec3(dot(V, T), V.y, -dot(V, N));
          lit = 0.0;
          if (d.z <= 0.02) return vec3(0.55, 0.72, 0.85);
          vec3 p = vec3(vLocal, 0.0);
          vec3 lim = vec3(d.x > 0.0 ? 1.5 : -1.5, d.y > 0.0 ? 1.35 : -1.35, 3.2);
          vec3 t = (lim - p) / (d + vec3(1e-5));
          float m = min(t.x, min(t.y, t.z));
          vec3 h = p + d * m;
          vec3 wall = mix(vec3(0.55, 0.47, 0.38), vec3(0.38, 0.46, 0.52), seed.x);
          vec3 c;
          if (m == t.y) c = d.y > 0.0 ? vec3(0.62) : vec3(0.27, 0.18, 0.12);
          else if (m == t.z) {
            c = wall;
            vec2 q = h.xy - vec2(seed.y * 1.4 - 0.7, 0.15);
            if (abs(q.x) < 0.45 && abs(q.y) < 0.32) c = vec3(0.2 + seed.z * 0.4, 0.25, 0.3 + seed.x * 0.3);
            if (h.y < -0.55 && abs(h.x + 0.5 - seed.z) < 0.85) c = mix(vec3(0.16, 0.12, 0.1), vec3(0.3, 0.16, 0.14), seed.y);
          } else c = wall * 0.82;
          lit = step(0.72, seed.z);
          c *= mix(0.42, 1.0, lit) * (1.0 - h.z * 0.14);
          // Morador dentro de casa: uma silhueta que anda pela sala.
          if (fract(seed.x * 7.13 + seed.z * 3.7) > 0.68) {
            vec2 s = p.xy + d.xy * (1.6 / d.z);
            float sx = s.x - sin(uTime * (0.15 + seed.y * 0.3) + seed.x * 20.0) * 0.8;
            float head = step(length(vec2(sx, s.y + 0.02)), 0.17);
            float body = step(abs(sx), 0.3 - max(0.0, s.y + 0.5) * 0.5) * step(s.y, -0.16);
            if (max(head, body) > 0.5) c = vec3(0.09, 0.07, 0.08) + seed.z * 0.08;
          }
          float open = 0.35 + seed.y * 1.4;
          if (seed.x > 0.35 && abs(vLocal.x) > open) c = mix(vec3(0.62, 0.58, 0.5), vec3(0.4, 0.28, 0.26), seed.z) * (0.75 + 0.25 * sin(vLocal.x * 42.0));
          return c;
        }`)
      .replace('#include <color_fragment>', `
        kitGlow = 0.0; kitRough = 0.85; kitMetal = 0.0;
        vec3 tint = vec3(1.0);
        #if defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR )
          tint = mix(vColor.rgb, vec3(1.0), vFixed);
        #endif
        vec3 base = vTone * tint;
        vec3 an = abs(vWN);
        vec2 duv = an.y > 0.6 ? vP.xz : (an.x > an.z ? vP.zy : vP.xy);
        int k = int(vKind + 0.5);
        if (k == 1 || k == 5) {
          vec3 big = texture2D(uDetail, duv * 0.09).rgb;
          base *= mix(1.0, texture2D(uDetail, duv * 0.5).r * 1.16, 0.85) * (0.86 + big.r * 0.18);
          kitRough = 0.92;
        } else if (k == 2) {
          float b = an.y > 0.6 ? 0.8 : texture2D(uDetail, duv * 0.5).g;
          base = mix(base * b * 1.25, vec3(0.42, 0.38, 0.34), smoothstep(0.9, 0.97, b) * 0.7);
          base *= 0.86 + texture2D(uDetail, duv * 0.07).r * 0.18;
          kitRough = 0.93;
        } else if (k == 3) {
          float lit; base = room(vTone, lit); kitGlow = 0.12 + lit * 0.55; kitRough = 0.06;
        } else if (k == 4) {
          base *= 0.45 + texture2D(uDetail, (an.x > an.z ? vP.zx : vP.xz) * 0.5).b * 0.85; kitRough = 0.8;
        } else if (k == 6) { kitGlow = 2.2; }
        else if (k == 7) { kitRough = 0.28; kitMetal = 0.15; }
        else if (k == 8) { kitRough = 0.05; kitMetal = 0.3; }
        else if (k == 9) { kitRough = 0.35; kitMetal = 0.75; }
        else if (k == 10) { kitRough = 1.0; }
        else if (k == 11) { base *= 0.93 + 0.07 * texture2D(uDetail, duv * 3.0).r; kitRough = 0.78; }
        else if (k == 12) { kitRough = 0.6; }
        else if (k == 13) {
          // Ondas cruzadas correndo sobre a água.
          float a = sin(vWP.x * 0.55 + uTime * 1.3) * sin(vWP.z * 0.47 - uTime) + 0.5 * sin((vWP.x + vWP.z) * 1.6 + uTime * 2.1);
          base *= 0.92 + a * 0.13; kitRough = 0.09; kitMetal = 0.25; kitGlow = 0.05 + smoothstep(1.05, 1.45, a) * 0.3;
        }
        diffuseColor.rgb = base;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = kitRough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = kitMetal;')
      .replace('#include <emissivemap_fragment>', `totalEmissiveRadiance += diffuseColor.rgb * kitGlow;
        if (vKind > 9.5 && vKind < 10.5) totalEmissiveRadiance += diffuseColor.rgb * 0.12;
        ${rim ? `{ float f = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0); totalEmissiveRadiance += vec3(1.0, 0.86, 0.68) * f * ${rim.toFixed(2)} * (0.35 + 0.65 * diffuseColor.rgb); }` : ''}`);
  };
  return m;
}
