/**
 * Mundo procedural infinito e determinístico. Cada quarteirão é gerado só a
 * partir da seed e das suas coordenadas, na simulação e na tela.
 */
import {
  BLOCK, CELL, CITY_RADIUS, LEVEL, MACRO, PITCH, SIDEWALK, SLAB_T, blockCenter, blockKey, roadCoord,
} from './constants';
import { createRng } from './rng';
import { THEMES } from './themes';
import { CarType, PAINTS, TRAFFIC_MIX } from './vehicles';

export const enum ChunkKind { Wall = 0, Glass = 1, Slab = 2 }
export const enum PropType { Lamp, Tree, Palm, Sakura, Cypress, Bench, Cart, Hydrant, Stop }
export const enum AnimalKind { Dog, Cat, Pigeon, Cow, Horse, Camel }

export interface ChunkDef {
  id: number; // índice dentro do quarteirão
  building: number;
  kind: ChunkKind;
  x: number; y: number; z: number;
  hx: number; hy: number; hz: number;
  level: number;
  /** 0 = +z, 1 = -z, 2 = +x, 3 = -x, -1 = laje */
  face: number;
}

export type BuildingStyle = 'torre' | 'comercio' | 'casa' | 'hospital' | 'escola' | 'marco' | 'galpao' | 'obra' | 'ponte' | 'modulo';

/** Trecho vertical com a mesma planta: os recuos dos arranha-céus. */
export interface Tier { nx: number; nz: number; from: number; to: number }

export interface BuildingPlan {
  x: number; z: number;
  /** Planta da base, em células. */
  nx: number; nz: number;
  levels: number;
  style: BuildingStyle;
  color: number;
  tiers: Tier[];
  /** Largura de cada módulo de parede, em células. */
  span: 1 | 2;
}

export interface BuildingDef extends BuildingPlan {
  id: number; seed: number;
  first: number; count: number;
}

export type BlockKind = 'centro' | 'comercial' | 'residencial' | 'praca' | 'parque' | 'hospital' | 'escola' | 'fazenda' | 'mata' | 'campo'
  | 'monumento' | 'estadio' | 'shopping' | 'feira' | 'vila' | 'industria' | 'obra' | 'rio' | 'mar' | 'montanha' | 'lua' | 'base';

export interface PropDef { type: PropType; x: number; z: number; yaw: number }
export interface ParkedDef { type: CarType; color: number; x: number; z: number; yaw: number }
export interface AnimalDef { kind: AnimalKind; x: number; z: number }

export interface BlockDef {
  key: number; i: number; j: number;
  theme: number;
  kind: BlockKind;
  city: boolean;
  /** Ruas nas bordas: oeste, leste, norte (-z), sul (+z). */
  roads: [boolean, boolean, boolean, boolean];
  buildings: BuildingDef[];
  chunks: ChunkDef[];
  props: PropDef[];
  parked: ParkedDef[];
  animals: AnimalDef[];
  people: number;
}

/** Direções de tráfego: +x, +z, -x, -z */
export const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;
export const LANE = 2.6;
export const PARKING = 5.15;

const macroOf = (i: number) => Math.floor((i + MACRO / 2) / MACRO);
export const localOf = (i: number) => i - macroOf(i) * MACRO;
export const themeOf = (i: number, j: number) => (((macroOf(i) + 2 * macroOf(j)) % THEMES.length) + THEMES.length) % THEMES.length;
export const themeAt = (x: number, z: number) => themeOf(Math.floor(x / PITCH), Math.floor(z / PITCH));
/**
 * A cidade tem contorno irregular, diferente em cada país. O shader do chão
 * distante repete esta mesma conta.
 */
export function isCity(i: number, j: number) {
  if (terrainOf(i, j)) return false;
  const li = localOf(i);
  const lj = localOf(j);
  const [mi, mj] = [macroOf(i), macroOf(j)];
  const a = Math.atan2(lj, li);
  const r = Math.min(CITY_RADIUS, 10 + 1.8 * Math.sin(3 * a + mi * 1.7 + mj * 2.3) + 1.2 * Math.sin(5 * a + mi * 3.1 - mj * 1.3));
  return li * li + lj * lj <= r * r;
}

// ---------- Relevo: rio, mar, serra e a Lua ----------

/** Coluna do rio dentro de cada país. */
export const RIVER = 7;
/** Faixa de macrorregiões, muito longe ao sul, que é a superfície da Lua. */
export const MOON = 32;
export const isMoon = (j: number) => Math.abs(macroOf(j) - MOON) <= 2;

export type Terrain = 'rio' | 'mar' | 'montanha' | 'lua';

/** Centro da base lunar: um campo de pouso cercado de módulos. */
export const MOON_BASE = { x: blockCenter(0), z: blockCenter(MOON * MACRO) };
export const isBase = (i: number, j: number) => Math.abs(i) <= 1 && Math.abs(j - MOON * MACRO) <= 1;

/** Cada país tem mar ao sul, um rio de norte a sul e uma serra a oeste. */
export function terrainOf(i: number, j: number): Terrain | null {
  if (isMoon(j)) return 'lua';
  const li = localOf(i);
  const lj = localOf(j);
  if (lj >= 12) return 'mar';
  if (li === RIVER) return 'rio';
  // A rodovia atravessa a serra por um vale.
  return li <= -13 && lj !== 0 && lj !== -1 ? 'montanha' : null;
}

const within = (v: number) => {
  const b = v / PITCH + MACRO / 2;
  return ((b % MACRO) + MACRO) % MACRO - MACRO / 2;
};
const ramp = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Altura do terreno em metros; só a serra sai do plano. */
export function terrainHeight(x: number, z: number): number {
  const u = within(x);
  if (u <= -16 || u >= -12.25 || isMoon(Math.floor(z / PITCH))) return 0;
  const v = within(z);
  const envelope = Math.sin((Math.PI * (u + 16)) / 3.75) * ramp(1, 3, Math.abs(v)) * (1 - ramp(10, 12, v)) * ramp(-16, -14, v);
  return Math.max(0, envelope * (42 + 20 * Math.sin(x * 0.031) * Math.sin(z * 0.027) + 14 * Math.sin(x * 0.013 + z * 0.019) + 4 * Math.sin(x * 0.11) * Math.sin(z * 0.13)));
}

/** Malha do terreno de um quarteirão, igual na física e na tela. */
export function terrainMesh(i: number, j: number, steps = 12) {
  const position = new Float32Array((steps + 1) * (steps + 1) * 3);
  const index = new Uint32Array(steps * steps * 6);
  for (let b = 0; b <= steps; b++) {
    for (let a = 0; a <= steps; a++) {
      const x = (i + a / steps) * PITCH;
      const z = (j + b / steps) * PITCH;
      position.set([x, terrainHeight(x, z), z], (b * (steps + 1) + a) * 3);
    }
  }
  for (let b = 0, n = 0; b < steps; b++) {
    for (let a = 0; a < steps; a++, n += 6) {
      const v = b * (steps + 1) + a;
      index.set([v, v + steps + 1, v + 1, v + 1, v + steps + 1, v + steps + 2], n);
    }
  }
  return { position, index };
}

/** Há água funda neste ponto? Pontes e avenidas à beira-rio não contam. */
export function isWater(x: number, z: number): boolean {
  const i = Math.floor(x / PITCH);
  const j = Math.floor(z / PITCH);
  const terrain = terrainOf(i, j);
  if (terrain !== 'rio' && terrain !== 'mar') return false;
  const lx = x - i * PITCH;
  const lz = z - j * PITCH;
  const edge = (PITCH - BLOCK) / 2;
  return !((lx < edge && roadV(i, j)) || (lx > PITCH - edge && roadV(i + 1, j)) || (lz < edge && roadH(i, j)) || (lz > PITCH - edge && roadH(i, j + 1)));
}

/** Momento da lavoura de um sítio, de 0 a 1: um ciclo dura quatro minutos. */
export const cropStage = (key: number, hour: number) => ((hour * 60 + (key % 7) * 37) % 240) / 240;

/** Trecho de rua vertical (x = linha k) ao lado da fileira j de quarteirões. */
export const roadV = (k: number, j: number) => !isMoon(j) && (localOf(k) === 0 || isCity(k, j) || isCity(k - 1, j));
/** Trecho de rua horizontal (z = linha k) ao lado da coluna i. */
export function roadH(i: number, k: number): boolean {
  if (isMoon(k)) return false;
  const line = localOf(k);
  // Sobre o rio só há as pontes, a cada quatro quarteirões.
  if (localOf(i) === RIVER) return line % 4 === 0 && line > -12 && line < 12;
  return line === 0 || isCity(i, k) || isCity(i, k - 1);
}
/** Existe rua saindo do cruzamento (ix, iz) na direção dir? */
export function segment(ix: number, iz: number, dir: number): boolean {
  if (dir === 0) return roadH(ix, iz);
  if (dir === 2) return roadH(ix - 1, iz);
  if (dir === 1) return roadV(ix, iz);
  return roadV(ix, iz - 1);
}

/** Centro da cidade mais próxima de cada macrorregião vizinha. */
export function nearbyCities(x: number, z: number) {
  const mx = macroOf(Math.floor(x / PITCH));
  const mz = macroOf(Math.floor(z / PITCH));
  const out: { x: number; z: number; theme: number; distance: number }[] = [];
  for (let a = -1; a <= 1; a++) {
    for (let b = -1; b <= 1; b++) {
      const [i, j] = [(mx + a) * MACRO, (mz + b) * MACRO];
      const [cx, cz] = [blockCenter(i), blockCenter(j)];
      out.push({ x: cx, z: cz, theme: themeOf(i, j), distance: Math.hypot(cx - x, cz - z) });
    }
  }
  return out.sort((p, q) => p.distance - q.distance);
}

export const SPAWN = { x: blockCenter(0), y: 1.2, z: PITCH - 10, yaw: Math.PI };

/** Praça, parque, escola e hospital, em coordenadas locais da cidade. */
export const PLACES = { square: { i: 0, j: 0 }, park: { i: -2, j: 1 }, school: { i: -2, j: -2 }, hospital: { i: 2, j: -1 }, landmark: { i: 3, j: 3 }, stadium: { i: -5, j: -3 } };

const blockRng = (seed: number, i: number, j: number, salt: number) => createRng((seed ^ Math.imul(blockKey(i, j), salt)) >>> 0);

function districtOf(seed: number, i: number, j: number): BlockKind {
  const li = localOf(i);
  const lj = localOf(j);
  const rng = blockRng(seed, i, j, 0x2c1b3c6d);
  const terrain = terrainOf(i, j);
  if (terrain === 'lua' && isBase(i, j)) return 'base';
  if (terrain) return terrain;
  if (!isCity(i, j)) {
    const r = rng.next();
    return r < 0.3 ? 'fazenda' : r < 0.6 ? 'mata' : 'campo';
  }
  if (li === PLACES.square.i && lj === PLACES.square.j) return 'praca';
  if (li === PLACES.park.i && lj === PLACES.park.j) return 'parque';
  if (li === PLACES.hospital.i && lj === PLACES.hospital.j) return 'hospital';
  if (li === PLACES.school.i && lj === PLACES.school.j) return 'escola';
  if (li === PLACES.landmark.i && lj === PLACES.landmark.j) return 'monumento';
  if (li === PLACES.stadium.i && lj === PLACES.stadium.j) return 'estadio';
  const d = Math.hypot(li, lj);
  if (d <= 3.4) return 'centro';
  // Parques, feiras, obras e bairros diferentes quebram a repetição da malha.
  const roll = rng.next();
  if (roll < 0.07) return 'parque';
  if (d <= 7) return roll < 0.13 ? 'shopping' : roll < 0.19 ? 'feira' : roll < 0.25 ? 'obra' : 'comercial';
  if (d > 8.5 && roll < 0.2) return 'industria';
  return roll < 0.34 ? 'vila' : 'residencial';
}

const LOTS = [[-9, -9], [9, -9], [-9, 9], [9, 9]] as const;

/**
 * Só a volumetria dos prédios de um quarteirão. É barata o bastante para o
 * horizonte distante, e é dela que o quarteirão completo nasce.
 */
export function layoutBlock(seed: number, i: number, j: number): { kind: BlockKind; theme: number; buildings: BuildingPlan[] } {
  const theme = themeOf(i, j);
  const t = THEMES[theme]!;
  const kind = districtOf(seed, i, j);
  const rng = blockRng(seed, i, j, 0x85ebca6b);
  const cx = blockCenter(i);
  const cz = blockCenter(j);
  const buildings: BuildingPlan[] = [];
  const add = (ox: number, oz: number, nx: number, nz: number, levels: number, style: BuildingStyle, color: number, tiers?: Tier[], span: 1 | 2 = 1) =>
    buildings.push({ x: cx + ox, z: cz + oz, nx, nz, levels, style, color, tiers: tiers ?? [{ nx, nz, from: 0, to: levels }], span });
  const [low, high] = t.levels.high;
  // Cada prédio puxa a cor da paleta um pouco para o claro ou o escuro.
  const paint = (palette: number[]) => {
    const base = rng.pick(palette);
    const k = rng.range(0.82, 1.14);
    return [16, 8, 0].reduce((out, shift) => out | (Math.min(255, Math.round(((base >> shift) & 255) * k)) << shift), 0);
  };
  // Quanto mais perto do marco zero, mais alto.
  const core = 1 - Math.min(1, Math.hypot(localOf(i), localOf(j)) / 3.4);
  const height = (factor = 1) => Math.round((low + (high - low) * Math.min(1, rng.next() * 0.75 + core * 0.55)) * factor);
  const tower = (ox: number, oz: number, nx: number, nz: number, levels: number) => {
    const style: BuildingStyle = rng.chance(0.8) ? 'torre' : 'comercio';
    const tiers: Tier[] = [{ nx, nz, from: 0, to: levels }];
    // Coroamento recuado.
    if (levels >= 14 && nx >= 4 && nz >= 4 && rng.chance(0.55)) {
      const cut = Math.round(levels * rng.range(0.7, 0.86));
      tiers[0]!.to = cut;
      tiers.push({ nx: nx - 2, nz: nz - 2, from: cut, to: levels });
    }
    add(ox, oz, nx, nz, levels, style, paint(t.tower), tiers, 2);
  };

  if (kind === 'centro') {
    const roll = rng.next();
    if (roll < 0.3) {
      // Um gigante sobre um embasamento, afinando em direção ao topo.
      const levels = height(1.2);
      const [a, b] = [rng.int(3, 4), Math.round(levels * rng.range(0.62, 0.75))];
      add(0, 0, 8, 8, levels, 'torre', paint(t.tower), [{ nx: 8, nz: 8, from: 0, to: a }, { nx: 6, nz: 6, from: a, to: b }, { nx: 4, nz: 4, from: b, to: levels }], 2);
    } else if (roll < 0.52) {
      const along = rng.chance(0.5);
      for (const side of [-1, 1]) tower(along ? side * 9 : 0, along ? 0 : side * 9, along ? 4 : 8, along ? 8 : 4, height());
    } else for (const [ox, oz] of LOTS) tower(ox, oz, 4, 4, height(rng.range(0.55, 1)));
  } else if (kind === 'comercial') {
    for (const [ox, oz] of LOTS) {
      if (rng.chance(0.09)) tower(ox, oz, 4, 4, rng.int(low - 4, low + 4));
      else add(ox, oz, 4, 4, rng.int(...t.levels.mid), 'comercio', paint(t.mid));
    }
  } else if (kind === 'residencial') {
    for (const [ox, oz] of LOTS) {
      if (rng.chance(0.16)) add(ox, oz, 3, 3, rng.int(3, 5), 'comercio', paint(t.mid));
      else add(ox, oz, 3, 3, rng.int(1, 2), 'casa', paint(t.house));
    }
  } else if (kind === 'monumento') landmark(theme, add);
  else if (kind === 'estadio') {
    // Arquibancadas em volta do campo.
    for (const side of [-1, 1]) {
      add(0, side * 13.5, 10, 2, 4, 'galpao', 0xd7d9dc);
      add(side * 13.5, 0, 2, 6, 3, 'galpao', paint(t.mid));
    }
  } else if (kind === 'shopping') add(0, 0, 10, 8, rng.int(3, 4), 'comercio', paint(t.mid), undefined, 2);
  else if (kind === 'vila') {
    // Casinhas coloridas e apertadas.
    for (const ox of [-10.5, 0, 10.5]) for (const oz of [-10.5, 0, 10.5]) {
      if (rng.chance(0.88)) add(ox, oz, 2, 2, rng.int(1, 3), 'casa', paint(t.house));
    }
  } else if (kind === 'industria') {
    add(-3, -8, 8, 4, 3, 'galpao', paint([0x9a9288, 0x7f8b92, 0x9a6b52]));
    add(-3, 8, 8, 4, 3, 'galpao', paint([0x9a9288, 0x7f8b92, 0x9a6b52]));
    for (const oz of [-8, 8]) add(13, oz, 2, 2, rng.int(12, 18), 'galpao', 0x9b5a45);
  } else if (kind === 'obra') {
    // Esqueleto de concreto ainda sem paredes.
    add(-6, -4, 6, 6, rng.int(6, 14), 'obra', 0xb9b4aa);
  } else if (kind === 'hospital') add(0, 0, 8, 5, 5, 'hospital', 0xf1f4f5);
  else if (kind === 'escola') add(0, -6, 8, 4, 2, 'escola', 0xe0a057);
  else if (kind === 'base') {
    // O quarteirão do meio é o campo de pouso.
    if (i !== 0 || j !== MOON * MACRO) {
      add(-7, -6, 3, 3, 2, 'modulo', 0xf4f6f8);
      add(8, 7, 4, 2, rng.int(1, 3), 'modulo', 0xdbe4ee);
    }
  } else if (kind === 'fazenda') {
    add(-9, -9, 3, 3, rng.int(1, 2), 'casa', rng.pick(t.house));
    add(7.5, -9, 4, 3, 2, 'galpao', 0xb23b2e);
    add(15, -1, 1, 1, 4, 'galpao', 0xb9bec4);
  } else if (kind === 'rio') {
    // Pilares nas cabeceiras de cada ponte.
    for (const [line, side] of [[j, -1], [j + 1, 1]] as const) {
      if (roadH(i, line)) for (const ox of [-10.5, 10.5]) add(ox, side * 16.5, 1, 1, 4, 'ponte', 0xb8503a);
    }
  }
  return { kind, theme, buildings };
}

type Add = (ox: number, oz: number, nx: number, nz: number, levels: number, style: BuildingStyle, color: number, tiers?: Tier[], span?: 1 | 2) => void;

/** Recuos empilhados: cada item é [largura em células, andares]. */
const stack = (steps: [number, number][]): Tier[] => {
  let at = 0;
  return steps.map(([n, h]) => ({ nx: n, nz: n, from: at, to: (at += h) }));
};

/** O marco de cada país, visível de longe. */
function landmark(theme: number, add: Add) {
  const build = (color: number, steps: [number, number][], span: 1 | 2 = 2) => {
    const tiers = stack(steps);
    add(0, 0, steps[0]![0], steps[0]![0], tiers[tiers.length - 1]!.to, 'marco', color, tiers, span);
  };
  if (theme === 0) build(0xf1ede2, [[8, 2], [4, 3], [2, 14]]); // Mirante branco
  else if (theme === 1) build(0xb8332c, [[8, 2], [4, 2], [6, 1], [4, 2], [6, 1], [4, 2], [6, 1], [2, 4]], 1); // Pagode
  else if (theme === 2) build(0x6e5b48, [[10, 3], [8, 4], [6, 5], [4, 8], [2, 12]]); // Torre de ferro
  else if (theme === 3) build(0xd9b36c, [[12, 2], [10, 2], [8, 2], [6, 2], [4, 2], [2, 2]]); // Pirâmide em degraus
  else build(0x9fb8c9, [[8, 16], [6, 14], [4, 12], [2, 8]]); // Agulha
}

function addBuilding(block: BlockDef, seed: number, plan: BuildingPlan) {
  const b: BuildingDef = { ...plan, id: block.buildings.length, seed, first: block.chunks.length, count: 0 };
  const { x, z, style, span } = b;
  const wallH = LEVEL - SLAB_T;
  const hasDoor = style !== 'torre' || seed % 2 === 0;
  // A porta fica na face voltada para a rua mais próxima do quarteirão.
  const doorFace = z >= blockCenter(block.j) ? 0 : 1;
  const push = (c: Omit<ChunkDef, 'id' | 'building'>) => block.chunks.push({ id: block.chunks.length, building: b.id, ...c });

  for (const tier of b.tiers) {
    const { nx, nz } = tier;
    const w = nx * CELL;
    const d = nz * CELL;
    for (let level = tier.from; level < tier.to; level++) {
      const y = level * LEVEL + wallH / 2;
      for (let face = 0; face < 4; face++) {
        const alongX = face < 2;
        const n = (alongX ? nx : nz) / span;
        const width = CELL * span;
        for (let k = 0; k < n; k++) {
          if (hasDoor && level === 0 && face === doorFace && k === Math.floor(n / 2)) continue;
          const corner = k === 0 || k === n - 1;
          // A obra só tem os pilares dos cantos.
          if (style === 'obra' && !corner) continue;
          let kind = ChunkKind.Wall;
          if (style === 'torre') kind = corner || (level === 0 && k % 2 === 0) ? ChunkKind.Wall : ChunkKind.Glass;
          else if (style === 'comercio') kind = level === 0 && !corner ? ChunkKind.Glass : ChunkKind.Wall;
          else if (style === 'hospital') kind = !corner && k % 2 === 1 ? ChunkKind.Glass : ChunkKind.Wall;
          else if (style === 'marco') kind = !corner && level % 3 === 2 ? ChunkKind.Glass : ChunkKind.Wall;
          const thick = kind === ChunkKind.Glass ? 0.15 : 0.4;
          const offset = (k + 0.5) * width - (n * width) / 2;
          if (alongX) {
            const sz = face === 0 ? 1 : -1;
            push({ kind, level, face, x: x + offset, y, z: z + sz * (d / 2 - 0.2), hx: width / 2, hy: wallH / 2, hz: thick / 2 });
          } else {
            const sx = face === 2 ? 1 : -1;
            // Encurta os módulos das pontas para não sobrepor as faces frontais.
            const trimStart = k === 0 ? 0.4 : 0;
            const trimEnd = k === n - 1 ? 0.4 : 0;
            push({ kind, level, face, x: x + sx * (w / 2 - 0.2), y, z: z + offset + (trimStart - trimEnd) / 2, hx: thick / 2, hy: wallH / 2, hz: (width - trimStart - trimEnd) / 2 });
          }
        }
      }
      // Lajes em módulos de 2x2 células, ou 4x4 nos arranha-céus.
      const step = span * 2;
      for (let i = 0; i < nx; i += step) {
        for (let k = 0; k < nz; k += step) {
          const sw = Math.min(step, nx - i) * CELL;
          const sd = Math.min(step, nz - k) * CELL;
          push({ kind: ChunkKind.Slab, level, face: -1, x: x - w / 2 + i * CELL + sw / 2, y: level * LEVEL + wallH + SLAB_T / 2, z: z - d / 2 + k * CELL + sd / 2, hx: sw / 2, hy: SLAB_T / 2, hz: sd / 2 });
        }
      }
    }
  }
  b.count = block.chunks.length - b.first;
  block.buildings.push(b);
}

export function generateBlock(seed: number, i: number, j: number): BlockDef {
  const key = blockKey(i, j);
  const rng = createRng((seed ^ Math.imul(key, 0x9e3779b1)) >>> 0);
  const { kind, theme, buildings } = layoutBlock(seed, i, j);
  const t = THEMES[theme]!;
  const block: BlockDef = {
    key, i, j, theme, kind, city: isCity(i, j),
    roads: [roadV(i, j), roadV(i + 1, j), roadH(i, j), roadH(i, j + 1)],
    buildings: [], chunks: [], props: [], parked: [], animals: [], people: 0,
  };
  const cx = blockCenter(i);
  const cz = blockCenter(j);
  const prop = (type: PropType, x: number, z: number, yaw = 0) => block.props.push({ type, x: cx + x, z: cz + z, yaw });
  const animal = (k: AnimalKind, x: number, z: number) => block.animals.push({ kind: k, x: cx + x, z: cz + z });
  const tree = () => rng.pick(t.trees) as PropType;
  const spread = (n: number, r: number, type: () => PropType) => {
    for (let k = 0; k < n; k++) prop(type(), rng.range(-r, r), rng.range(-r, r), rng.range(0, 6.28));
  };

  for (const plan of buildings) addBuilding(block, rng.int(0, 1e6), plan);

  if (kind === 'centro') block.people = 8;
  else if (kind === 'comercial') block.people = 5;
  else if (kind === 'residencial') {
    for (const [x, z] of [[0, -9], [0, 9], [-9, 0], [9, 0]] as const) prop(tree(), x, z, rng.range(0, 6.28));
    block.people = 3;
    if (rng.chance(0.5)) animal(AnimalKind.Cat, rng.range(-3, 3), rng.range(-3, 3));
    animal(AnimalKind.Dog, rng.range(-4, 4), rng.range(-4, 4));
  } else if (kind === 'hospital') block.people = 5;
  else if (kind === 'escola') {
    for (let k = 0; k < 6; k++) prop(tree(), -12 + k * 4.8, 10);
    prop(PropType.Bench, -6, 6, Math.PI);
    prop(PropType.Bench, 6, 6, Math.PI);
    block.people = 8;
  } else if (kind === 'praca') {
    for (const [x, z] of [[-11, -11], [11, -11], [-11, 11], [11, 11], [-11, 0], [11, 0]] as const) prop(tree(), x, z, rng.range(0, 6.28));
    for (const [x, z, yaw] of [[-5, -7, 0], [5, -7, 0], [-5, 7, Math.PI], [5, 7, Math.PI], [-8, -3, Math.PI / 2], [8, 3, -Math.PI / 2]] as const) prop(PropType.Bench, x, z, yaw);
    prop(PropType.Cart, -10, 5, Math.PI / 2);
    prop(PropType.Cart, 10, -5, -Math.PI / 2);
    for (let k = 0; k < 9; k++) animal(AnimalKind.Pigeon, rng.range(-3, 3), rng.range(2, 8));
    animal(AnimalKind.Dog, -3, 4);
    block.people = 16;
  } else if (kind === 'parque') {
    spread(26, 14, tree);
    for (const [x, z, yaw] of [[-3, -6, Math.PI / 2], [3, 6, -Math.PI / 2], [-7, 3, 0]] as const) prop(PropType.Bench, x, z, yaw);
    for (let k = 0; k < 5; k++) animal(AnimalKind.Pigeon, rng.range(-4, 4), rng.range(-4, 4));
    animal(AnimalKind.Dog, 5, 5);
    animal(AnimalKind.Cat, -8, -8);
    block.people = 8;
  } else if (kind === 'monumento') {
    for (const [x, z] of [[-15, -15], [15, -15], [-15, 15], [15, 15]] as const) prop(tree(), x, z);
    for (const x of [-9, 9]) prop(PropType.Bench, x, 15.5, Math.PI);
    block.people = 10;
  } else if (kind === 'estadio') {
    for (const [x, z] of [[-15, -15], [15, -15], [-15, 15], [15, 15]] as const) prop(PropType.Lamp, x, z, Math.atan2(-x, -z));
    block.people = 8;
  } else if (kind === 'shopping') {
    for (let x = -12; x <= 12; x += 8) prop(tree(), x, 15.5);
    block.people = 10;
  } else if (kind === 'feira') {
    for (const x of [-10, 0, 10]) for (const z of [-8, 2, 11]) prop(PropType.Cart, x + rng.range(-1, 1), z, rng.range(-0.3, 0.3));
    for (const x of [-5, 5]) prop(PropType.Bench, x, -13);
    animal(AnimalKind.Dog, 3, -3);
    block.people = 18;
  } else if (kind === 'vila') {
    animal(AnimalKind.Dog, 5, 5);
    animal(AnimalKind.Cat, -5, -5);
    block.people = 6;
  } else if (kind === 'industria') block.people = 3;
  else if (kind === 'obra') {
    for (let k = 0; k < 3; k++) prop(PropType.Hydrant, 8 + rng.range(-3, 3), 8 + rng.range(-5, 5));
    block.people = 4;
  } else if (kind === 'base') {
    block.people = 4;
  } else if (kind === 'rio' || kind === 'mar' || kind === 'montanha' || kind === 'lua') {
    // Água, rocha e poeira lunar: nada plantado.
  } else if (kind === 'fazenda') {
    const beast = t.farm === 'cow' ? AnimalKind.Cow : t.farm === 'horse' ? AnimalKind.Horse : AnimalKind.Camel;
    for (let k = 0; k < 5; k++) animal(beast, rng.range(-2, 14), rng.range(-2, 14));
    animal(AnimalKind.Dog, -3, -3);
    for (const z of [-15, -3]) prop(tree(), -16.5, z);
    block.people = 3;
  } else if (kind === 'mata') {
    spread(theme === 3 ? 7 : 22, 17, tree);
    if (rng.chance(0.2)) animal(theme === 3 ? AnimalKind.Camel : AnimalKind.Horse, 0, 0);
  } else spread(theme === 3 ? 1 : 4, 17, tree);

  if (block.city) {
    const edge = BLOCK / 2 - 0.8;
    prop(PropType.Lamp, -edge, -8, Math.PI / 2);
    prop(PropType.Lamp, edge, 8, -Math.PI / 2);
    prop(PropType.Lamp, 8, -edge, 0);
    prop(PropType.Lamp, -8, edge, Math.PI);
    if (rng.chance(0.6)) prop(PropType.Hydrant, -edge, 6);
    if (kind === 'comercial' || kind === 'centro') {
      prop(tree(), edge - 0.2, -12);
      prop(tree(), -edge + 0.2, 12);
    }
    // Carros estacionados na rua a oeste do quarteirão.
    if (block.roads[0]) {
      for (const z of [-9, 3]) {
        if (!rng.chance(0.38)) continue;
        let type = rng.pick(TRAFFIC_MIX);
        if (type === CarType.Bus) type = CarType.Hatch;
        block.parked.push({ type, color: type === CarType.Taxi ? t.taxi : rng.pick(PAINTS), x: roadCoord(i) + PARKING, z: cz + z, yaw: Math.PI });
      }
    }
    // Dois carros garantidos ao lado da praça inicial, para experimentar a força.
    if (kind === 'praca' && i === 0 && j === 0) {
      block.parked.length = 0;
      block.parked.push({ type: CarType.Hatch, color: PAINTS[0]!, x: PARKING, z: cz + 12, yaw: Math.PI });
      block.parked.push({ type: CarType.Pickup, color: PAINTS[1]!, x: PARKING, z: cz + 2, yaw: Math.PI });
    }
  } else if (rng.chance(0.06) && block.roads[0]) {
    block.parked.push({ type: CarType.Pickup, color: rng.pick(PAINTS), x: roadCoord(i) + PARKING + 1, z: cz, yaw: Math.PI });
  }
  // No fim da lista, para os índices dos outros objetos não mudarem.
  if (hasStop(i, j)) prop(PropType.Stop, -17.2, 0, -Math.PI / 2);
  return block;
}

/** Cantos do circuito de calçada de um quarteirão. */
/** Calçada em frente à porta de um prédio, se ele tiver porta. */
export function doorOf(def: BlockDef, b: BuildingDef): { x: number; z: number } | null {
  if (b.style === 'ponte' || b.style === 'obra' || (b.style === 'torre' && b.seed % 2 !== 0)) return null;
  const { nx, nz } = b.tiers[0]!;
  const n = nx / b.span;
  const width = CELL * b.span;
  const x = b.x + (Math.floor(n / 2) + 0.5) * width - (n * width) / 2;
  return { x, z: b.z + (b.z >= blockCenter(def.j) ? 1 : -1) * ((nz * CELL) / 2 + 0.6) };
}

/** Quarteirões com ponto de ônibus, sempre na calçada oeste. */
export const hasStop = (i: number, j: number) => isCity(i, j) && (((i * 7 + j * 3) % 4) + 4) % 4 === 0 && localOf(i) !== 0;

export function sidewalkCorner(i: number, j: number, corner: number): { x: number; z: number } {
  const r = BLOCK / 2 - SIDEWALK / 2;
  const [ox, oz] = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const)[((corner % 4) + 4) % 4]!;
  return { x: blockCenter(i) + ox * r, z: blockCenter(j) + oz * r };
}
