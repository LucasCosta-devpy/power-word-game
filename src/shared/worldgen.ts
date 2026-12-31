/**
 * Cidade procedural determinística. A simulação (worker) e a renderização
 * geram o mesmo mundo a partir da mesma seed, então a geometria não trafega.
 */
import {
  BLOCK, BUSES, CELL, CITY_HALF, GRID, LEVEL, PARKED_CARS, PED_COUNT, SIDEWALK, SLAB_T,
  TRAFFIC_CARS, blockCenter, roadCoord,
} from './constants';
import { createRng, type Rng } from './rng';

export const enum ChunkKind { Wall = 0, Glass = 1, Slab = 2 }

export interface ChunkDef {
  id: number;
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
  id: number;
  block: number;
  x: number; z: number;
  nx: number; nz: number;
  levels: number;
  style: BuildingStyle;
  color: number;
  first: number;
  count: number;
}

export interface PropDef { id: number; type: 'lamp' | 'tree'; x: number; z: number }
export interface CarSpawn { type: 'sedan' | 'bus'; color: number; traffic: boolean; x: number; z: number; yaw: number; ix: number; iz: number; dir: number }
export interface PedSpawn { block: number; corner: number; t: number; dir: 1 | -1; shirt: number; pants: number; skin: number; bravery: number; curiosity: number }

export interface WorldDef {
  seed: number;
  chunks: ChunkDef[];
  buildings: BuildingDef[];
  props: PropDef[];
  cars: CarSpawn[];
  peds: PedSpawn[];
  parkBlock: number;
  spawn: { x: number; y: number; z: number; yaw: number };
}

/** Direções de tráfego: +x, +z, -x, -z */
export const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;
export const LANE = 2.6;
/** Distância do eixo da rua até o centro de um carro estacionado. */
export const PARKING = 5.15;

const PALETTES: Record<BuildingStyle, number[]> = {
  torre: [0x8fa9bf, 0xb7c4cc, 0x6f8598, 0xc9b79c, 0x9a9fb8],
  comercio: [0xd9825b, 0xe2b36a, 0x86b29a, 0xc96f6f, 0x7ea0c4],
  casa: [0xe8c9a0, 0xc7dbb0, 0xf0b7a4, 0xb9cbe0, 0xf2e2b0],
  hospital: [0xeef2f2],
  escola: [0xd99a4e],
};
const CAR_COLORS = [0xd8453b, 0x2f7fd1, 0xf1c232, 0x2e9e6b, 0xe9e9e9, 0x333844, 0x8c5bd1, 0xff7f32];

export function blockKind(i: number, j: number): 'centro' | 'comercial' | 'residencial' | 'parque' | 'hospital' | 'escola' {
  if (i === 1 && j === 3) return 'parque';
  if (i === 4 && j === 2) return 'hospital';
  if (i === 1 && j === 1) return 'escola';
  if ((i === 2 || i === 3) && (j === 2 || j === 3)) return 'centro';
  if (i >= 1 && i <= 4 && j >= 1 && j <= 4) return 'comercial';
  return 'residencial';
}

function addBuilding(world: WorldDef, rng: Rng, block: number, x: number, z: number, nx: number, nz: number, levels: number, style: BuildingStyle) {
  const b: BuildingDef = {
    id: world.buildings.length, block, x, z, nx, nz, levels, style,
    color: rng.pick(PALETTES[style]), first: world.chunks.length, count: 0,
  };
  const w = nx * CELL;
  const d = nz * CELL;
  const wallH = LEVEL - SLAB_T;
  const hasDoor = style !== 'torre' || rng.chance(0.5);
  const doorCell = Math.floor(nx / 2);
  // A porta fica na face voltada para a rua mais próxima do quarteirão.
  const doorFace = z >= blockCenter(Math.floor(block / GRID)) ? 0 : 1;
  const push = (c: Omit<ChunkDef, 'id' | 'building'>) => world.chunks.push({ id: world.chunks.length, building: b.id, ...c });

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
  b.count = world.chunks.length - b.first;
  world.buildings.push(b);
}

export function generateWorld(seed: number): WorldDef {
  const rng = createRng(seed);
  const world: WorldDef = {
    seed, chunks: [], buildings: [], props: [], cars: [], peds: [], parkBlock: 0,
    spawn: { x: roadCoord(3), y: 1.2, z: roadCoord(3) + 14, yaw: Math.PI },
  };
  const addProp = (type: 'lamp' | 'tree', x: number, z: number) => world.props.push({ id: world.props.length, type, x, z });

  for (let j = 0; j < GRID; j++) {
    for (let i = 0; i < GRID; i++) {
      const block = j * GRID + i;
      const cx = blockCenter(i);
      const cz = blockCenter(j);
      const kind = blockKind(i, j);
      if (kind === 'parque') {
        world.parkBlock = block;
        for (let t = 0; t < 26; t++) addProp('tree', cx + rng.range(-14, 14), cz + rng.range(-14, 14));
      } else if (kind === 'hospital') {
        addBuilding(world, rng, block, cx, cz, 8, 5, 5, 'hospital');
      } else if (kind === 'escola') {
        addBuilding(world, rng, block, cx, cz - 6, 8, 4, 2, 'escola');
        for (let t = 0; t < 6; t++) addProp('tree', cx - 12 + t * 4.8, cz + 10);
      } else {
        for (const [ox, oz] of [[-9, -9], [9, -9], [-9, 9], [9, 9]] as const) {
          if (kind === 'centro') addBuilding(world, rng, block, cx + ox, cz + oz, 4, 4, rng.int(6, 12), 'torre');
          else if (kind === 'comercial') addBuilding(world, rng, block, cx + ox, cz + oz, 4, 4, rng.int(2, 4), rng.chance(0.2) ? 'torre' : 'comercio');
          else addBuilding(world, rng, block, cx + ox, cz + oz, 3, 3, rng.int(1, 2), 'casa');
        }
        if (kind === 'residencial') { addProp('tree', cx, cz - 9); addProp('tree', cx, cz + 9); addProp('tree', cx - 9, cz); addProp('tree', cx + 9, cz); }
      }
      // Postes nas calçadas.
      const edge = BLOCK / 2 - 0.8;
      addProp('lamp', cx - edge, cz - 8);
      addProp('lamp', cx + edge, cz + 8);
      addProp('lamp', cx + 8, cz - edge);
      addProp('lamp', cx - 8, cz + edge);
    }
  }

  // Carros em trânsito: espalhados por trechos distintos das ruas internas.
  const used = new Set<string>();
  const freeSegment = () => {
    for (;;) {
      const dir = rng.int(0, 3);
      const [dx, dz] = DIRS[dir]!;
      const ix = dx !== 0 ? rng.int(0, GRID - 1) : rng.int(0, GRID);
      const iz = dz !== 0 ? rng.int(0, GRID - 1) : rng.int(0, GRID);
      // (ix, iz) é o cruzamento de origem; anda no sentido dir.
      const sx = dx < 0 ? ix + 1 : ix;
      const sz = dz < 0 ? iz + 1 : iz;
      const key = `${sx},${sz},${dir}`;
      if (used.has(key)) continue;
      used.add(key);
      const t = rng.range(0.3, 0.7);
      return {
        ix: sx + dx, iz: sz + dz, dir,
        x: roadCoord(sx) + dx * 48 * t - dz * LANE,
        z: roadCoord(sz) + dz * 48 * t + dx * LANE,
        yaw: Math.atan2(dx, dz),
      };
    }
  };
  for (let n = 0; n < TRAFFIC_CARS + BUSES; n++) {
    const bus = n >= TRAFFIC_CARS;
    world.cars.push({ type: bus ? 'bus' : 'sedan', color: bus ? 0xf0a328 : rng.pick(CAR_COLORS), traffic: true, ...freeSegment() });
  }
  // Dois carros ao lado do ponto de partida, para experimentar a superforça.
  const sx = roadCoord(3);
  const sz = roadCoord(3);
  world.cars.push({ type: 'sedan', color: 0xd8453b, traffic: false, x: sx + PARKING, z: sz + 12, yaw: 0, ix: 0, iz: 0, dir: 0 });
  world.cars.push({ type: 'sedan', color: 0x2f7fd1, traffic: false, x: sx - PARKING, z: sz + 20, yaw: 0, ix: 0, iz: 0, dir: 0 });
  for (let n = 2; n < PARKED_CARS; n++) {
    const i = rng.int(1, GRID - 1);
    const j = rng.int(0, GRID - 1);
    const side = rng.chance(0.5) ? 1 : -1;
    const z = blockCenter(j) + rng.range(-10, 10);
    const x = roadCoord(i) + side * PARKING;
    if (world.cars.some((c) => Math.hypot(c.x - x, c.z - z) < 7)) continue;
    world.cars.push({ type: 'sedan', color: rng.pick(CAR_COLORS), traffic: false, x, z, yaw: side > 0 ? 0 : Math.PI, ix: 0, iz: 0, dir: 0 });
  }

  const startBlocks = [14, 15, 20, 21]; // quarteirões ao redor do ponto de partida
  for (let n = 0; n < PED_COUNT; n++) {
    world.peds.push({
      block: n < 24 ? rng.pick(startBlocks) : rng.int(0, GRID * GRID - 1),
      corner: rng.int(0, 3), t: rng.next(), dir: rng.chance(0.5) ? 1 : -1,
      shirt: rng.pick([0xe4572e, 0x17bebb, 0xffc914, 0x76b041, 0x9b5de5, 0xf15bb5, 0xeeeeee, 0x3a86ff]),
      pants: rng.pick([0x2b2d42, 0x3d405b, 0x5f4b32, 0x1d3557, 0x555b6e]),
      skin: rng.pick([0xffdbac, 0xf1c27d, 0xc68642, 0x8d5524, 0xe0ac69]),
      bravery: rng.next(), curiosity: rng.next(),
    });
  }
  return world;
}

/** Cantos do circuito de calçada de um quarteirão. */
export function sidewalkCorner(block: number, corner: number): { x: number; z: number } {
  const i = block % GRID;
  const j = Math.floor(block / GRID);
  const r = BLOCK / 2 - SIDEWALK / 2;
  const [ox, oz] = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const)[((corner % 4) + 4) % 4]!;
  return { x: blockCenter(i) + ox * r, z: blockCenter(j) + oz * r };
}

export const WORLD_LIMIT = CITY_HALF + 40;
