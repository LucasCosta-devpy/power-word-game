/**
 * Mundo procedural infinito e determinístico. Cada quarteirão é gerado só a
 * partir da seed e das suas coordenadas, na simulação e na tela.
 */
import {
  BLOCK, CELL, CITY_RADIUS, LEVEL, MACRO, PITCH, SIDEWALK, SLAB_T, blockCenter, blockKey, roadCoord,
} from './constants';
import { createRng, type Rng } from './rng';
import { THEMES } from './themes';
import { CarType, PAINTS, TRAFFIC_MIX } from './vehicles';

export const enum ChunkKind { Wall = 0, Glass = 1, Slab = 2 }
export const enum PropType { Lamp, Tree, Palm, Sakura, Cypress, Bench, Cart, Hydrant }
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

export type BuildingStyle = 'torre' | 'comercio' | 'casa' | 'hospital' | 'escola';

export interface BuildingDef {
  id: number; seed: number;
  x: number; z: number;
  nx: number; nz: number;
  levels: number;
  style: BuildingStyle;
  color: number;
  first: number; count: number;
}

export type BlockKind = 'centro' | 'comercial' | 'residencial' | 'praca' | 'parque' | 'hospital' | 'escola' | 'fazenda' | 'mata' | 'campo';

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
export const isCity = (i: number, j: number) => Math.abs(localOf(i)) <= CITY_RADIUS && Math.abs(localOf(j)) <= CITY_RADIUS;

/** Trecho de rua vertical (x = linha k) ao lado da fileira j de quarteirões. */
export const roadV = (k: number, j: number) => localOf(k) === 0 || isCity(k, j) || isCity(k - 1, j);
/** Trecho de rua horizontal (z = linha k) ao lado da coluna i. */
export const roadH = (i: number, k: number) => localOf(k) === 0 || isCity(i, k) || isCity(i, k - 1);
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

function districtOf(i: number, j: number, rng: Rng): BlockKind {
  const li = localOf(i);
  const lj = localOf(j);
  if (!isCity(i, j)) {
    const r = rng.next();
    return r < 0.18 ? 'fazenda' : r < 0.55 ? 'mata' : 'campo';
  }
  if (li === 0 && lj === 0) return 'praca';
  if (li === -2 && lj === 1) return 'parque';
  if (li === 2 && lj === -1) return 'hospital';
  if (li === -2 && lj === -2) return 'escola';
  const ring = Math.max(Math.abs(li), Math.abs(lj));
  return ring <= 1 ? 'centro' : ring <= 3 ? 'comercial' : 'residencial';
}

function addBuilding(block: BlockDef, rng: Rng, x: number, z: number, nx: number, nz: number, levels: number, style: BuildingStyle, color: number) {
  const b: BuildingDef = {
    id: block.buildings.length, seed: rng.int(0, 1e6), x, z, nx, nz, levels, style, color, first: block.chunks.length, count: 0,
  };
  const w = nx * CELL;
  const d = nz * CELL;
  const wallH = LEVEL - SLAB_T;
  const hasDoor = style !== 'torre' || rng.chance(0.5);
  const doorCell = Math.floor(nx / 2);
  // A porta fica na face voltada para a rua mais próxima do quarteirão.
  const doorFace = z >= blockCenter(block.j) ? 0 : 1;
  const push = (c: Omit<ChunkDef, 'id' | 'building'>) => block.chunks.push({ id: block.chunks.length, building: b.id, ...c });

  for (let level = 0; level < levels; level++) {
    const y = level * LEVEL + wallH / 2;
    for (let face = 0; face < 4; face++) {
      const alongX = face < 2;
      const n = alongX ? nx : nz;
      for (let k = 0; k < n; k++) {
        if (hasDoor && level === 0 && face === doorFace && k === doorCell) continue;
        const corner = k === 0 || k === n - 1;
        let kind = ChunkKind.Wall;
        if (style === 'torre') kind = corner || (level === 0 && k % 2 === 0) ? ChunkKind.Wall : ChunkKind.Glass;
        else if (style === 'comercio') kind = level === 0 && !corner ? ChunkKind.Glass : ChunkKind.Wall;
        else if (style === 'hospital') kind = !corner && k % 2 === 1 ? ChunkKind.Glass : ChunkKind.Wall;
        const thick = kind === ChunkKind.Glass ? 0.15 : 0.4;
        const offset = (k + 0.5) * CELL - (n * CELL) / 2;
        if (alongX) {
          const sz = face === 0 ? 1 : -1;
          push({ kind, level, face, x: x + offset, y, z: z + sz * (d / 2 - 0.2), hx: CELL / 2, hy: wallH / 2, hz: thick / 2 });
        } else {
          const sx = face === 2 ? 1 : -1;
          // Encurta os módulos das pontas para não sobrepor as faces frontais.
          const trimStart = k === 0 ? 0.4 : 0;
          const trimEnd = k === n - 1 ? 0.4 : 0;
          push({ kind, level, face, x: x + sx * (w / 2 - 0.2), y, z: z + offset + (trimStart - trimEnd) / 2, hx: thick / 2, hy: wallH / 2, hz: (CELL - trimStart - trimEnd) / 2 });
        }
      }
    }
    // Lajes em módulos de 2x2 células.
    for (let i = 0; i < nx; i += 2) {
      for (let k = 0; k < nz; k += 2) {
        const sw = Math.min(2, nx - i) * CELL;
        const sd = Math.min(2, nz - k) * CELL;
        push({ kind: ChunkKind.Slab, level, face: -1, x: x - w / 2 + i * CELL + sw / 2, y: level * LEVEL + wallH + SLAB_T / 2, z: z - d / 2 + k * CELL + sd / 2, hx: sw / 2, hy: SLAB_T / 2, hz: sd / 2 });
      }
    }
  }
  b.count = block.chunks.length - b.first;
  block.buildings.push(b);
}

const LOTS = [[-9, -9], [9, -9], [-9, 9], [9, 9]] as const;

export function generateBlock(seed: number, i: number, j: number): BlockDef {
  const key = blockKey(i, j);
  const rng = createRng((seed ^ Math.imul(key, 0x9e3779b1)) >>> 0);
  const theme = themeOf(i, j);
  const t = THEMES[theme]!;
  const kind = districtOf(i, j, rng);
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

  if (kind === 'centro') {
    for (const [ox, oz] of LOTS) addBuilding(block, rng, cx + ox, cz + oz, 4, 4, rng.int(...t.levels.center), rng.chance(0.75) ? 'torre' : 'comercio', rng.pick(t.tower));
    block.people = 6;
  } else if (kind === 'comercial') {
    for (const [ox, oz] of LOTS) addBuilding(block, rng, cx + ox, cz + oz, 4, 4, rng.int(...t.levels.mid), 'comercio', rng.pick(t.mid));
    block.people = 5;
  } else if (kind === 'residencial') {
    for (const [ox, oz] of LOTS) addBuilding(block, rng, cx + ox, cz + oz, 3, 3, rng.int(1, 2), 'casa', rng.pick(t.house));
    for (const [x, z] of [[0, -9], [0, 9], [-9, 0], [9, 0]] as const) prop(tree(), x, z, rng.range(0, 6.28));
    block.people = 3;
    if (rng.chance(0.5)) animal(AnimalKind.Cat, rng.range(-3, 3), rng.range(-3, 3));
    animal(AnimalKind.Dog, rng.range(-4, 4), rng.range(-4, 4));
  } else if (kind === 'hospital') {
    addBuilding(block, rng, cx, cz, 8, 5, 5, 'hospital', 0xf1f4f5);
    block.people = 5;
  } else if (kind === 'escola') {
    addBuilding(block, rng, cx, cz - 6, 8, 4, 2, 'escola', 0xe0a057);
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
  } else if (kind === 'fazenda') {
    addBuilding(block, rng, cx - 8, cz - 8, 3, 3, rng.int(1, 2), 'casa', rng.pick(t.house));
    const beast = t.farm === 'cow' ? AnimalKind.Cow : t.farm === 'horse' ? AnimalKind.Horse : AnimalKind.Camel;
    for (let k = 0; k < 5; k++) animal(beast, rng.range(-2, 14), rng.range(-2, 14));
    animal(AnimalKind.Dog, -3, -3);
    spread(5, 17, tree);
    block.people = 2;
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
  return block;
}

/** Cantos do circuito de calçada de um quarteirão. */
export function sidewalkCorner(i: number, j: number, corner: number): { x: number; z: number } {
  const r = BLOCK / 2 - SIDEWALK / 2;
  const [ox, oz] = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const)[((corner % 4) + 4) % 4]!;
  return { x: blockCenter(i) + ox * r, z: blockCenter(j) + oz * r };
}
