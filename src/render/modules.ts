/**
 * Módulos de fachada, lajes e telhados. Cada um corresponde a um módulo físico
 * destrutível: relevo, janelas e sacadas quebram junto com a peça.
 * Espaço local: +z aponta para a rua, medidas em metros.
 */
import * as THREE from 'three';
import { LEVEL, SLAB_T } from '../shared/constants';
import { FIXED, K, Kit, type Shade, type Template } from './kit';

const H = LEVEL - SLAB_T;
const W = 3;
const WHITE = 0xffffff;
const TRIM = 0xe9e2d3;
const DARK = 0x2a2f38;
/** Escurece o topo (sob a laje) e a base: oclusão embutida na peça. */
const wallShade: Shade = (_x, y) => 1 - 0.2 * Math.max(0, (y - 0.9) / 0.45) - 0.12 * Math.max(0, (-y - 0.95) / 0.4);

function glassQuad(k: Kit, x: number, y: number, z: number, w: number, h: number) {
  const [a, b, c, d] = [x - w / 2, x + w / 2, y - h / 2, y + h / 2];
  // O construtor da cidade troca esta cor pela semente da sala.
  k.quad([[a, c, z], [b, c, z], [b, d, z], [a, d, z]], WHITE, K.glass + FIXED);
  k.quad([[b, c, z - 0.03], [a, c, z - 0.03], [a, d, z - 0.03], [b, d, z - 0.03]], WHITE, K.glass + FIXED);
}

/** Parede com vão real, janela recuada, moldura e peitoril. */
function windowWall(finish: number, o: { w: number; h: number; y: number; shutters?: number; balcony?: boolean; lintel?: boolean; planter?: boolean; ac?: boolean }) {
  const k = new Kit();
  const side = (W - o.w) / 2;
  const top = H / 2 - (o.y + o.h / 2);
  const bottom = H / 2 + (o.y - o.h / 2);
  k.box(-W / 2 + side / 2, 0, 0, side, H, 0.4, WHITE, finish, wallShade);
  k.box(W / 2 - side / 2, 0, 0, side, H, 0.4, WHITE, finish, wallShade);
  if (top > 0.01) k.box(0, H / 2 - top / 2, 0, o.w, top, 0.4, WHITE, finish, wallShade);
  if (bottom > 0.01) k.box(0, -H / 2 + bottom / 2, 0, o.w, bottom, 0.4, WHITE, finish, wallShade);
  glassQuad(k, 0, o.y, 0.02, o.w, o.h);
  const f = 0.07;
  const trim = (x: number, y: number, w: number, h: number) => k.box(x, y, 0.06, w, h, 0.09, TRIM, K.plain + FIXED);
  trim(-o.w / 2 + f / 2, o.y, f, o.h);
  trim(o.w / 2 - f / 2, o.y, f, o.h);
  trim(0, o.y + o.h / 2 - f / 2, o.w, f);
  trim(0, o.y - o.h / 2 + f / 2, o.w, f);
  trim(0, o.y, f * 0.7, o.h);
  if (!o.balcony) trim(0, o.y + o.h * 0.18, o.w, f * 0.6);
  if (!o.balcony) k.box(0, o.y - o.h / 2 - 0.05, 0.27, o.w + 0.24, 0.1, 0.22, TRIM, K.concrete + FIXED);
  if (o.lintel) k.box(0, o.y + o.h / 2 + 0.11, 0.23, o.w + 0.3, 0.2, 0.12, TRIM, K.concrete + FIXED);
  if (o.shutters !== undefined) {
    for (const s of [-1, 1]) {
      k.box(s * (o.w / 2 + 0.24), o.y, 0.24, 0.42, o.h, 0.07, o.shutters, K.plain + FIXED);
      for (let i = 0; i < 5; i++) k.box(s * (o.w / 2 + 0.24), o.y - o.h / 2 + (i + 0.5) * (o.h / 5), 0.285, 0.32, 0.05, 0.03, o.shutters, K.plain + FIXED, () => 0.7);
    }
  }
  if (o.planter) {
    k.box(0, o.y - o.h / 2 + 0.05, 0.42, o.w, 0.2, 0.22, 0x8a5a3c, K.plain + FIXED);
    for (let i = 0; i < 6; i++) {
      const g = new THREE.IcosahedronGeometry(0.13, 0).translate(-o.w / 2 + 0.15 + i * ((o.w - 0.3) / 5), o.y - o.h / 2 + 0.22, 0.44);
      k.add(g, [0x4f8a45, 0xd9587a, 0x5c9a4c, 0xf0c04a][i % 4]!, K.plain + FIXED);
    }
  }
  if (o.ac) {
    k.box(0.95, o.y - o.h / 2 - 0.35, 0.42, 0.8, 0.5, 0.42, 0xd8dadb, K.plain + FIXED);
    k.add(new THREE.CylinderGeometry(0.18, 0.18, 0.03, 12).rotateX(Math.PI / 2).translate(0.85, o.y - o.h / 2 - 0.35, 0.645), 0x5a6068, K.plain + FIXED);
  }
  if (o.balcony) {
    k.box(0, -H / 2 + 0.06, 0.75, 2.5, 0.14, 1.15, 0xcfc8ba, K.concrete + FIXED);
    k.box(0, -H / 2 + 1.05, 1.28, 2.5, 0.06, 0.06, DARK, K.metal + FIXED);
    for (const s of [-1, 1]) k.box(s * 1.22, -H / 2 + 1.05, 0.75, 0.06, 0.06, 1.1, DARK, K.metal + FIXED);
    for (let i = 0; i <= 8; i++) k.box(-1.22 + i * 0.305, -H / 2 + 0.57, 1.28, 0.035, 0.95, 0.035, DARK, K.metal + FIXED);
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) k.box(s * 1.22, -H / 2 + 0.57, 0.4 + i * 0.32, 0.035, 0.95, 0.035, DARK, K.metal + FIXED);
  }
  return k.template();
}

function pier(finish: number) {
  const k = new Kit();
  k.box(0, 0, 0, W, H, 0.4, WHITE, finish, wallShade);
  // Frisos verticais rasos dão ritmo à fachada.
  for (const x of [-0.95, 0, 0.95]) k.box(x, 0, 0.22, 0.62, H - 0.34, 0.07, WHITE, finish, (_x, y) => 0.94 - 0.1 * Math.max(0, y));
  return k.template();
}

function curtainWall() {
  const k = new Kit();
  glassQuad(k, 0, 0.15, 0.05, W, H - 0.3);
  k.box(0, -H / 2 + 0.17, 0.02, W, 0.34, 0.2, WHITE, K.metal, () => 0.55);
  for (const x of [-W / 2 + 0.04, 0, W / 2 - 0.04]) k.box(x, 0, 0.1, 0.08, H, 0.16, 0x39434f, K.metal + FIXED);
  k.box(0, 0.62, 0.09, W, 0.06, 0.1, 0x39434f, K.metal + FIXED);
  return k.template();
}

function storefront(awning: number, sign: number) {
  const k = new Kit();
  glassQuad(k, 0, -0.18, 0.03, W - 0.2, 1.9);
  k.box(0, -H / 2 + 0.11, 0.05, W, 0.22, 0.3, 0x3c4149, K.concrete + FIXED);
  for (const x of [-W / 2 + 0.07, 0, W / 2 - 0.07]) k.box(x, -0.18, 0.06, 0.09, 1.95, 0.12, DARK, K.metal + FIXED);
  k.box(0, H / 2 - 0.29, 0.1, W, 0.58, 0.34, sign, K.plain + FIXED);
  // Letreiro abstrato: blocos claros sugerindo letras.
  for (let i = 0; i < 6; i++) k.box(-0.85 + i * 0.34, H / 2 - 0.29, 0.285, 0.2, i % 2 ? 0.2 : 0.27, 0.03, 0xfff3d6, K.glow + FIXED);
  // Toldo listrado.
  const n = 8;
  for (let i = 0; i < n; i++) {
    const x0 = -W / 2 + 0.05 + (i * (W - 0.1)) / n;
    const x1 = x0 + (W - 0.1) / n;
    const c = i % 2 ? 0xf4ecdc : awning;
    k.quad([[x0, 0.42, 1.25], [x1, 0.42, 1.25], [x1, 0.78, 0.25], [x0, 0.78, 0.25]], c, K.cloth + FIXED);
    k.quad([[x0, 0.76, 0.25], [x1, 0.76, 0.25], [x1, 0.4, 1.25], [x0, 0.4, 1.25]], c, K.cloth + FIXED, () => 0.6);
    k.quad([[x0, 0.22, 1.25], [x1, 0.22, 1.25], [x1, 0.42, 1.25], [x0, 0.42, 1.25]], c, K.cloth + FIXED);
  }
  return k.template();
}

/** Letreiro vertical luminoso sobre uma parede lisa. */
function neonWall(color: number) {
  const k = new Kit();
  k.box(0, 0, 0, W, H, 0.4, WHITE, K.plaster, wallShade);
  k.box(0.55, 0, 0.42, 0.62, H - 0.3, 0.3, color, K.paint + FIXED);
  for (let i = 0; i < 4; i++) k.box(0.55, 0.82 - i * 0.54, 0.585, i % 2 ? 0.3 : 0.4, 0.36, 0.03, 0xfff6e2, K.glow + FIXED);
  return k.template();
}

/** Versões distantes: uma caixa e um vidro. */
function simpleWall(finish: number, w: number, h: number, y: number) {
  const k = new Kit();
  k.quad([[-W / 2, -H / 2, 0.2], [W / 2, -H / 2, 0.2], [W / 2, H / 2, 0.2], [-W / 2, H / 2, 0.2]], WHITE, finish, wallShade);
  if (w) k.quad([[-w / 2, y - h / 2, 0.21], [w / 2, y - h / 2, 0.21], [w / 2, y + h / 2, 0.21], [-w / 2, y + h / 2, 0.21]], WHITE, K.glass + FIXED);
  return k.template();
}
function simpleGlass() {
  const k = new Kit();
  k.quad([[-W / 2, -H / 2, 0.05], [W / 2, -H / 2, 0.05], [W / 2, H / 2, 0.05], [-W / 2, H / 2, 0.05]], WHITE, K.glass + FIXED);
  k.quad([[-W / 2, -H / 2, 0.12], [W / 2, -H / 2, 0.12], [W / 2, -H / 2 + 0.34, 0.12], [-W / 2, -H / 2 + 0.34, 0.12]], WHITE, K.metal, () => 0.55);
  for (const x of [-W / 2, W / 2 - 0.09]) k.quad([[x, -H / 2, 0.13], [x + 0.09, -H / 2, 0.13], [x + 0.09, H / 2, 0.13], [x, H / 2, 0.13]], 0x39434f, K.metal + FIXED);
  return k.template();
}

export interface Lod { near: Template; far: Template }

const apartment = { w: 1.35, h: 1.55, y: 0.12 };
const homes = { w: 1.2, h: 1.25, y: 0.18 };
const strip = { w: 2.3, h: 1.35, y: 0.2 };

/** Pedra lisa, sem janela, para os pilares das pontes. */
function solid(): Template {
  const k = new Kit();
  k.box(0, 0, 0, W, H, 0.4, WHITE, K.concrete + FIXED, wallShade);
  return k.template();
}

export const MODULES = {
  solid: [{ near: solid(), far: solid() }],
  brick: [
    { near: windowWall(K.brick, { ...apartment, lintel: true }), far: simpleWall(K.brick, 1.35, 1.55, 0.12) },
    { near: windowWall(K.brick, { ...apartment, lintel: true, ac: true }), far: simpleWall(K.brick, 1.35, 1.55, 0.12) },
    { near: windowWall(K.brick, { w: 1.5, h: 2.2, y: -0.2, balcony: true }), far: simpleWall(K.brick, 1.5, 2.2, -0.2) },
  ],
  plaster: [
    { near: windowWall(K.plaster, { ...apartment, lintel: true }), far: simpleWall(K.plaster, 1.35, 1.55, 0.12) },
    { near: windowWall(K.plaster, { ...apartment, planter: true }), far: simpleWall(K.plaster, 1.35, 1.55, 0.12) },
    { near: windowWall(K.plaster, { w: 1.5, h: 2.2, y: -0.2, balcony: true }), far: simpleWall(K.plaster, 1.5, 2.2, -0.2) },
  ],
  home: [0x3f6b62, 0x7d4438, 0x3d5578].flatMap((c) => [
    { near: windowWall(K.plaster, { ...homes, shutters: c }), far: simpleWall(K.plaster, 1.2, 1.25, 0.18) },
    { near: windowWall(K.plaster, { ...homes, shutters: c, planter: true }), far: simpleWall(K.plaster, 1.2, 1.25, 0.18) },
  ]),
  strip: [{ near: windowWall(K.plaster, strip), far: simpleWall(K.plaster, 2.3, 1.35, 0.2) }],
  schoolStrip: [{ near: windowWall(K.brick, { ...strip, lintel: true }), far: simpleWall(K.brick, 2.3, 1.35, 0.2) }],
  desert: [
    { near: windowWall(K.plaster, { w: 0.85, h: 1.3, y: 0.15, lintel: true }), far: simpleWall(K.plaster, 0.85, 1.3, 0.15) },
    { near: windowWall(K.plaster, { w: 1.5, h: 2.2, y: -0.2, balcony: true }), far: simpleWall(K.plaster, 1.5, 2.2, -0.2) },
  ],
  neon: [0xd83a52, 0x2a7fd4, 0x22a06b].map((c) => ({ near: neonWall(c), far: simpleWall(K.plaster, 0, 0, 0) })),
  pier: [{ near: pier(K.concrete), far: simpleWall(K.concrete, 0, 0, 0) }],
  curtain: [{ near: curtainWall(), far: simpleGlass() }],
  shop: ([[0xb8433a, 0x2d3b45], [0x2f7a6d, 0x5a2f2a], [0xd08a2e, 0x27424a], [0x3e5f9a, 0x6b3a22]] as const).map(([a, s]) => ({ near: storefront(a, s), far: simpleGlass() })),
} satisfies Record<string, Lod[]>;

export interface SlabSpec {
  w: number; d: number;
  /** Lados na borda do prédio: [+x, -x, +z, -z]. */
  edges: [boolean, boolean, boolean, boolean];
  type: 'floor' | 'roof' | 'house';
  /** Centro da peça em relação ao centro do prédio (telhado em pirâmide). */
  ox: number; oz: number; half: number;
  gear: number;
  /** Cor das telhas, só nas casas. */
  tile: number;
}

const slabCache = new Map<string, Lod>();

export function slabModule(s: SlabSpec): Lod {
  const key = JSON.stringify(s);
  let lod = slabCache.get(key);
  if (!lod) slabCache.set(key, (lod = { near: buildSlab(s, true), far: buildSlab(s, false) }));
  return lod;
}

function buildSlab(s: SlabSpec, detail: boolean): Template {
  const k = new Kit();
  const [px, nx, pz, nz] = s.edges;
  const out = 0.14;
  const x0 = -s.w / 2 - (nx ? out : 0);
  const x1 = s.w / 2 + (px ? out : 0);
  const z0 = -s.d / 2 - (nz ? out : 0);
  const z1 = s.d / 2 + (pz ? out : 0);
  k.box((x0 + x1) / 2, 0, (z0 + z1) / 2, x1 - x0, SLAB_T, z1 - z0, s.type === 'floor' ? 0xc9c2b4 : 0xa9a69e, K.concrete + FIXED);
  if (s.type === 'roof') {
    const top = SLAB_T / 2;
    const wall = (x: number, z: number, w: number, d: number) => {
      k.box(x, top + 0.35, z, w, 0.7, d, WHITE, K.plaster, () => 0.9);
      if (detail) k.box(x, top + 0.74, z, w + 0.1, 0.09, d + 0.1, 0xd6cfc0, K.concrete + FIXED);
    };
    if (px) wall(x1 - 0.12, (z0 + z1) / 2, 0.24, z1 - z0);
    if (nx) wall(x0 + 0.12, (z0 + z1) / 2, 0.24, z1 - z0);
    if (pz) wall((x0 + x1) / 2, z1 - 0.12, x1 - x0, 0.24);
    if (nz) wall((x0 + x1) / 2, z0 + 0.12, x1 - x0, 0.24);
    if (detail && s.w > 5 && s.d > 5) roofGear(k, s.gear, top);
  } else if (s.type === 'house') houseRoof(k, s);
  return k.template();
}

function roofGear(k: Kit, gear: number, y: number) {
  const steel = 0xb9bec2;
  if (gear === 0) {
    for (const z of [-0.9, 0.9]) {
      k.box(0.2, y + 0.6, z, 1.7, 1, 1.2, steel, K.metal + FIXED, () => 0.9);
      k.add(new THREE.CylinderGeometry(0.42, 0.42, 0.1, 14).translate(0.2, y + 1.14, z), 0x3c4248, K.plain + FIXED);
    }
    k.box(-1.3, y + 0.25, 0, 0.3, 0.3, 3.4, steel, K.metal + FIXED);
  } else if (gear === 1) {
    // Caixa d'água de madeira sobre pés.
    for (const [x, z] of [[-0.7, -0.7], [0.7, -0.7], [-0.7, 0.7], [0.7, 0.7]] as const) k.box(x, y + 0.7, z, 0.12, 1.4, 0.12, DARK, K.metal + FIXED);
    k.add(new THREE.CylinderGeometry(1.1, 1.15, 1.7, 14).translate(0, y + 2.2, 0), 0x8b6242, K.plaster + FIXED);
    k.add(new THREE.ConeGeometry(1.25, 0.7, 14).translate(0, y + 3.4, 0), 0x4b4540, K.plain + FIXED);
    for (const h of [1.6, 2.2, 2.8]) k.add(new THREE.CylinderGeometry(1.17, 1.17, 0.06, 14).translate(0, y + h, 0), DARK, K.metal + FIXED);
  } else if (gear === 2) {
    // Casa de máquinas com porta e antena.
    k.box(0, y + 1.1, 0, 2.6, 2.2, 2.2, WHITE, K.plaster, () => 0.95);
    k.box(0, y + 2.26, 0, 2.9, 0.14, 2.5, 0xa9a69e, K.concrete + FIXED);
    k.box(0.5, y + 0.95, 1.12, 0.85, 1.8, 0.06, 0x54636b, K.metal + FIXED);
    k.box(-0.9, y + 3.6, -0.6, 0.06, 2.8, 0.06, DARK, K.metal + FIXED);
    k.box(-0.9, y + 4.4, -0.6, 0.9, 0.05, 0.05, DARK, K.metal + FIXED);
  } else if (gear === 6) {
    // Mastro com luz de aviso.
    k.add(new THREE.CylinderGeometry(0.5, 0.9, 1.6, 8).translate(0, y + 0.8, 0), steel, K.metal + FIXED);
    k.add(new THREE.CylinderGeometry(0.08, 0.28, 14, 6).translate(0, y + 8.6, 0), 0x9aa2aa, K.metal + FIXED);
    k.add(new THREE.SphereGeometry(0.28, 8, 6).translate(0, y + 15.7, 0), 0xff4a3a, K.glow + FIXED);
  } else if (gear === 3) {
    // Jardim de cobertura.
    k.box(0, y + 0.2, 0, 3.6, 0.4, 2.4, 0x7b5138, K.plain + FIXED);
    for (let i = 0; i < 9; i++) k.add(new THREE.IcosahedronGeometry(0.5, 1).translate(-1.4 + (i % 5) * 0.7, y + 0.6, i < 5 ? -0.5 : 0.5), i % 2 ? 0x4c8a47 : 0x6aa552, K.plain + FIXED);
  }
}

/** Fatia de um telhado de quatro águas cobrindo a peça. */
function houseRoof(k: Kit, s: SlabSpec) {
  const eave = 0.5;
  const outer = s.half + eave;
  const height = (x: number, z: number) => SLAB_T / 2 + 0.02 + 0.62 * Math.max(0, outer - Math.max(Math.abs(x), Math.abs(z)));
  const [px, nx, pz, nz] = s.edges;
  const lines = (lo: number, hi: number, a: boolean, b: boolean) => {
    const out: number[] = [];
    for (let v = lo; v <= hi + 1e-6; v += 0.75) out.push(v);
    if (a) out.unshift(lo - eave);
    if (b) out.push(hi + eave);
    return out;
  };
  const xs = lines(s.ox - s.w / 2, s.ox + s.w / 2, nx, px);
  const zs = lines(s.oz - s.d / 2, s.oz + s.d / 2, nz, pz);
  const p = (x: number, z: number): [number, number, number] => [x - s.ox, height(x, z), z - s.oz];
  const tri = (a: [number, number, number], b: [number, number, number], c: [number, number, number]) => k.quad([a, b, c, c], s.tile, K.tile + FIXED);
  for (let i = 0; i < xs.length - 1; i++) {
    for (let j = 0; j < zs.length - 1; j++) {
      const [x0, x1, z0, z1] = [xs[i]!, xs[i + 1]!, zs[j]!, zs[j + 1]!];
      const [a, b, c, d] = [p(x0, z1), p(x1, z1), p(x1, z0), p(x0, z0)];
      // A diagonal acompanha a cumeeira de cada quadrante.
      if ((x0 + x1) * (z0 + z1) > 0) { tri(a, b, d); tri(b, c, d); } else { tri(a, b, c); tri(a, c, d); }
    }
  }
  const fascia = (x: number, z: number, w: number, d: number) => k.box(x, 0.08, z, w, 0.22, d, 0xf1e9da, K.plain + FIXED);
  if (px) fascia(s.w / 2 + eave, 0, 0.08, s.d + eave * 2);
  if (nx) fascia(-s.w / 2 - eave, 0, 0.08, s.d + eave * 2);
  if (pz) fascia(0, s.d / 2 + eave, s.w + eave * 2, 0.08);
  if (nz) fascia(0, -s.d / 2 - eave, s.w + eave * 2, 0.08);
  if (s.gear === 0 && px && nz) k.box(0.2, 1.9, 0, 0.7, 2.2, 0.7, 0x9a5a45, K.brick + FIXED);
}
