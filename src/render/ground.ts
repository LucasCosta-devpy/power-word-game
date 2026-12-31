/** Chão de um quarteirão: ruas, calçadas, praças, jardins e campo. Só visual. */
import * as THREE from 'three';
import { BLOCK, PITCH, SIDEWALK } from '../shared/constants';
import { createRng } from '../shared/rng';
import { THEMES } from '../shared/themes';
import { segment, terrainHeight, terrainMesh, terrainOf, type BlockDef } from '../shared/worldgen';
import { FIXED, K, Kit } from './kit';

const OUT = PITCH / 2;
const IN = BLOCK / 2;
const ASPHALT = 0x494d57;
const LINE = 0xf2c94c;
const PAINT = 0xe6e8ec;
const WATER = 0x2a7fa8;

const hasCrossing = (ix: number, iz: number) => [0, 1, 2, 3].some((d) => segment(ix, iz, d));

/** Encosta com grama, rocha e neve, conforme a altura, e pinheiros no pé. */
function mountain(k: Kit, def: BlockDef, grass: number) {
  const steps = 12;
  const { position, index } = terrainMesh(def.i, def.j, steps);
  const cx = def.i * PITCH + PITCH / 2;
  const cz = def.j * PITCH + PITCH / 2;
  const at = (n: number): [number, number, number] => [position[n * 3]! - cx, position[n * 3 + 1]!, position[n * 3 + 2]! - cz];
  for (let n = 0; n < index.length; n += 6) {
    const [a, b, c, , , d] = [index[n]!, index[n + 1]!, index[n + 2]!, index[n + 3]!, index[n + 4]!, index[n + 5]!];
    const quad = [at(a), at(b), at(d), at(c)];
    const height = (quad[0]![1] + quad[1]![1] + quad[2]![1] + quad[3]![1]) / 4;
    const color = height > 50 + ((a * 7) % 9) - 4 ? 0xeef2f6 : height > 30 ? 0x8a857c : height > 17 ? 0x7d7a62 : grass;
    k.quad(quad, color, (height > 17 ? K.concrete : K.plaster) + FIXED);
  }
  const rng = createRng((def.key ^ 0x5151) >>> 0);
  for (let n = 0; n < 40; n++) {
    const [x, z] = [rng.range(-23, 23), rng.range(-23, 23)];
    const y = terrainHeight(cx + x, cz + z);
    if (y > 24) continue;
    const h = rng.range(2.4, 4.6);
    k.add(new THREE.ConeGeometry(h * 0.32, h, 6).translate(x, y + h * 0.5, z), rng.pick([0x2f6b3f, 0x3d7a3a, 0x285c38]), K.foliage + FIXED);
  }
}

/** Poeira cinza, crateras com borda clara e pedras soltas. */
function regolith(k: Kit, def: BlockDef) {
  const rng = createRng((def.key ^ 0x1a2b) >>> 0);
  const flat = (x: number, z: number, w: number, d: number, color: number, lift: number) =>
    k.quad([[x - w / 2, lift, z + d / 2], [x + w / 2, lift, z + d / 2], [x + w / 2, lift, z - d / 2], [x - w / 2, lift, z - d / 2]], color, K.concrete + FIXED);
  const half = PITCH / 2;
  flat(0, 0, PITCH, PITCH, 0x8d9096, 0);
  for (let n = 0; n < 6; n++) {
    const r = rng.range(1.2, 6);
    const [x, z] = [rng.range(-half + r, half - r), rng.range(-half + r, half - r)];
    k.add(new THREE.CircleGeometry(r, 18).rotateX(-Math.PI / 2).translate(x, 0.02 + n * 0.002, z), 0x6d7076, K.concrete + FIXED);
    k.add(new THREE.TorusGeometry(r, r * 0.09, 5, 22).rotateX(Math.PI / 2).translate(x, 0.02, z), 0xa9acb2, K.concrete + FIXED);
  }
  for (let n = 0; n < 16; n++) k.add(new THREE.IcosahedronGeometry(rng.range(0.15, 0.7), 0).translate(rng.range(-22, 22), 0.15, rng.range(-22, 22)), 0x77797f, K.concrete + FIXED);
  if (def.kind !== 'base') return;
  // Passarelas entre os módulos; no centro, a marca do campo de pouso.
  flat(0, 0, PITCH, 3, 0xc3c8d0, 0.05);
  flat(0, 0, 3, PITCH, 0xc3c8d0, 0.052);
  if (!def.buildings.length) {
    k.add(new THREE.CircleGeometry(12, 40).rotateX(-Math.PI / 2).translate(0, 0.07, 0), 0x4b505c, K.concrete + FIXED);
    k.add(new THREE.TorusGeometry(10, 0.25, 4, 48).rotateX(Math.PI / 2).translate(0, 0.09, 0), 0xf2c94c, K.paint + FIXED);
  } else {
    // Painéis solares.
    for (let n = 0; n < 4; n++) {
      k.box(10 + n * 3.2, 1.1, -12, 2.8, 0.1, 1.8, 0x1f3566, K.darkGlass + FIXED);
      k.box(10 + n * 3.2, 0.55, -12, 0.14, 1.1, 0.14, 0xb9bec4, K.metal + FIXED);
    }
  }
}

export function groundKit(def: BlockDef): Kit {
  const k = new Kit();
  const rng = createRng(def.key >>> 0);
  const theme = THEMES[def.theme]!;
  const grass = theme.ground;
  const dry = def.theme === 3;

  const flat = (x0: number, x1: number, z0: number, z1: number, color: number, kind: number = K.plaster, y = 0, shade = 1) =>
    k.quad([[x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]], color, kind + FIXED, () => shade);
  const decal = (x: number, z: number, w: number, d: number, color: number, kind: number = K.plain, y = 0.015) =>
    flat(x - w / 2, x + w / 2, z - d / 2, z + d / 2, color, kind, y);
  const disc = (x: number, z: number, r: number, color: number, kind: number, y: number) =>
    k.add(new THREE.CircleGeometry(r, 28).rotateX(-Math.PI / 2).translate(x, y, z), color, kind + FIXED);
  const bush = (x: number, z: number, r: number, color: number) =>
    k.add(new THREE.IcosahedronGeometry(r, 0).translate(x, r * 0.6, z), color, K.foliage + FIXED, (_x, y) => 0.75 + y * 0.5);
  const flowers = (x: number, z: number, n: number, spread: number) => {
    for (let i = 0; i < n; i++) {
      const px = x + rng.range(-spread, spread);
      const pz = z + rng.range(-spread, spread);
      bush(px, pz, rng.range(0.05, 0.11), rng.pick([0x4f8a45, 0xe8628a, 0xf4c94e, 0xf2f0ea, 0x8a6fd1]));
      bush(px + 0.12, pz + 0.07, 0.09, 0x4f8a45);
    }
  };
  const tufts = (n: number, r: number) => {
    for (let i = 0; i < n; i++) {
      const x = rng.range(-r, r);
      const z = rng.range(-r, r);
      const h = rng.range(0.15, 0.45);
      k.add(new THREE.ConeGeometry(h * 0.45, h, 5).translate(x, h / 2, z), dry ? 0xb9a25c : rng.pick([0x5e9a3f, 0x78ad49, 0x4f8638]), K.foliage + FIXED);
    }
  };

  // As nove células do quarteirão não se sobrepõem, para o chão nunca tremer.
  const [west, east, north, south] = def.roads;
  const wet = def.kind === 'rio' || def.kind === 'mar';
  const roadOrGrass = (road: boolean, x0: number, x1: number, z0: number, z1: number) => flat(x0, x1, z0, z1, road ? ASPHALT : wet ? WATER : grass, road ? K.concrete : wet ? K.water : K.plaster);
  if (def.kind === 'montanha') {
    mountain(k, def, grass);
    return k;
  }
  if (def.kind === 'lua' || def.kind === 'base') {
    regolith(k, def);
    return k;
  }
  roadOrGrass(west, -OUT, -IN, -IN, IN);
  roadOrGrass(east, IN, OUT, -IN, IN);
  roadOrGrass(north, -IN, IN, -OUT, -IN);
  roadOrGrass(south, -IN, IN, IN, OUT);
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
    const road = hasCrossing(def.i + (sx > 0 ? 1 : 0), def.j + (sz > 0 ? 1 : 0));
    roadOrGrass(road, Math.min(sx * IN, sx * OUT), Math.max(sx * IN, sx * OUT), Math.min(sz * IN, sz * OUT), Math.max(sz * IN, sz * OUT));
  }

  // Sinalização: cada quarteirão pinta a sua metade do eixo da rua.
  for (const [road, sx, sz] of [[west, -1, 0], [east, 1, 0], [north, 0, -1], [south, 0, 1]] as const) {
    if (!road) continue;
    const along = (t: number, off: number, len: number, wide: number, color: number) =>
      sx ? decal(sx * off, t, wide, len, color) : decal(t, sz * off, len, wide, color);
    for (let t = -IN + 2.5; t < IN - 2; t += 5) along(t, OUT - 0.07, 2.6, 0.14, LINE);
    along(0, IN + 0.35, IN * 2 - 7, 0.14, PAINT);
    if (def.city) for (const end of [-1, 1]) for (let off = IN + 0.9; off < OUT - 0.4; off += 1.15) along(end * (IN - 1.4), off, 2.2, 0.55, PAINT);
  }

  if (wet) {
    flat(-IN, IN, -IN, IN, WATER, K.water);
    // Guarda-corpo nas pontes e cais de pedra nas margens.
    for (const [road, sx, sz] of [[west, -1, 0], [east, 1, 0], [north, 0, -1], [south, 0, 1]] as const) {
      if (!road) continue;
      const [x, z, w, d] = [sx * (IN - 0.2), sz * (IN - 0.2), sx ? 0.25 : BLOCK, sz ? 0.25 : BLOCK];
      k.box(x, 0.2, z, sx ? 0.5 : BLOCK, 0.4, sz ? 0.5 : BLOCK, 0xbdb6a8, K.concrete + FIXED);
      k.box(x, 1.1, z, w, 0.14, d, 0x8a3f30, K.metal + FIXED);
      for (let t = -IN + 1; t < IN; t += 2.5) k.box(sx ? x : t, 0.75, sz ? z : t, 0.14, 0.7, 0.14, 0x8a3f30, K.metal + FIXED);
    }
    // Espumas soltas quebram a lisura do mar.
    for (let i = 0; i < 9; i++) decal(rng.range(-14, 14), rng.range(-14, 14), rng.range(1, 3.5), 0.12, 0xbfe2ee, K.plain, 0.02);
    return k;
  }

  if (!def.city) {
    flat(-IN, IN, -IN, IN, grass);
    if (terrainOf(def.i, def.j + 1) === 'mar') {
      // Praia: faixa de areia antes do mar.
      decal(0, 11, BLOCK, 14, 0xe4d29c, K.plaster, 0.02);
      for (let i = 0; i < 6; i++) decal(rng.range(-16, 16), rng.range(7, 16), 1.6, 0.9, rng.pick([0xd85a4a, 0x3f8fb0, 0xe0a23c]), K.plain, 0.04);
    }
    if (def.kind === 'fazenda') {
      // Canteiros arados; as plantas crescem à parte, com o ciclo da lavoura.
      for (let i = 0; i < 9; i++) decal(-7, 1 + i * 1.8, 17, 1.1, 0x7a5638, K.plaster);
      decal(-5, -3, 12, 3, 0xb89b72, K.plaster);
      for (let t = -2; t <= 16; t += 2) k.box(17, 0.55, t, 0.14, 1.1, 0.14, 0x8a6a44, K.plain + FIXED);
      k.box(17, 0.85, 7, 0.08, 0.1, 18, 0x8a6a44, K.plain + FIXED);
      k.box(8, 0.85, 16, 18, 0.1, 0.08, 0x8a6a44, K.plain + FIXED);
      for (let t = -1; t <= 17; t += 2) k.box(t, 0.55, 16, 0.14, 1.1, 0.14, 0x8a6a44, K.plain + FIXED);
    } else {
      // Manchas de tons diferentes quebram a uniformidade do campo.
      for (let i = 0; i < 6; i++) disc(rng.range(-13, 13), rng.range(-13, 13), rng.range(2, 5), grass, K.plaster, 0.008 + i * 0.001);
      for (let i = 0; i < 5; i++) {
        const r = rng.range(0.2, 0.7);
        k.add(new THREE.IcosahedronGeometry(r, 0).translate(rng.range(-17, 17), r * 0.35, rng.range(-17, 17)), dry ? 0xc7a574 : 0x8d8f8a, K.concrete + FIXED);
      }
      if (!dry) for (let i = 0; i < 4; i++) flowers(rng.range(-14, 14), rng.range(-14, 14), 6, 1.6);
    }
    tufts(dry ? 12 : def.kind === 'mata' ? 70 : 40, OUT - 7);
    return k;
  }

  // Calçada em anel, com meio-fio e juntas.
  const walk = 0xc6c1b6;
  const ring = IN - SIDEWALK;
  flat(-IN, IN, -IN, -ring, walk, K.concrete);
  flat(-IN, IN, ring, IN, walk, K.concrete);
  flat(-IN, -ring, -ring, ring, walk, K.concrete);
  flat(ring, IN, -ring, ring, walk, K.concrete);
  for (let t = -IN + 3; t < IN; t += 3) {
    for (const s of [-1, 1]) {
      decal(t, s * (IN - SIDEWALK / 2), 0.06, SIDEWALK, 0x9b968c);
      decal(s * (IN - SIDEWALK / 2), t, SIDEWALK, 0.06, 0x9b968c);
    }
  }
  for (const [road, sx, sz] of [[west, -1, 0], [east, 1, 0], [north, 0, -1], [south, 0, 1]] as const) {
    if (road) k.box(sx * (IN - 0.12), 0.05, sz * (IN - 0.12), sx ? 0.24 : BLOCK, 0.1, sz ? 0.24 : BLOCK, 0xdcd8cf, K.concrete + FIXED);
  }

  const inner = (color: number, kind: number = K.concrete) => flat(-ring, ring, -ring, ring, color, kind);
  // Mobiliário miúdo de calçada: tampas de bueiro, lixeiras e floreiras.
  for (let i = 0; i < 3; i++) disc(rng.pick([-1, 1]) * (OUT - 3), rng.range(-12, 12), 0.45, 0x35373d, K.metal, 0.02);
  for (let i = 0; i < 4; i++) {
    const [along, side] = [rng.range(-ring, ring), rng.pick([-1, 1]) * (IN - 0.7)];
    const [x, z] = rng.chance(0.5) ? [along, side] : [side, along];
    if (i % 2) {
      k.box(x, 0.45, z, 0.45, 0.9, 0.45, rng.pick([0x2f6b4f, 0x3a5f8a, 0x6a6e74]), K.metal + FIXED);
    } else {
      k.box(x, 0.2, z, 1.2, 0.4, 0.5, 0xb8b2a6, K.concrete + FIXED);
      flowers(x, z, 3, 0.35);
    }
  }
  if (def.kind === 'praca') {
    inner(0xd9cbab);
    disc(0, 0, 7.5, 0xc2a87f, K.concrete, 0.01);
    disc(0, 0, 6, 0xe6dcc2, K.concrete, 0.016);
    disc(0, 0, 3, 0x3f9fc4, K.darkGlass, 0.05);
    k.add(new THREE.TorusGeometry(3.1, 0.18, 6, 32).rotateX(Math.PI / 2).translate(0, 0.1, 0), 0xe9e4d6, K.concrete + FIXED);
    for (const [x, z] of [[-11, -11], [11, -11], [-11, 11], [11, 11], [-11, 0], [11, 0]] as const) {
      disc(x, z, 2, grass, K.plaster, 0.012);
      flowers(x, z, 9, 1.4);
    }
    for (let i = -14; i <= 14; i += 4) for (const s of [-1, 1]) decal(i, s * 13.6, 1.8, 1.8, 0xc9b48d, K.concrete);
  } else if (def.kind === 'parque') {
    inner(grass, K.plaster);
    decal(0, 0, 3.2, ring * 2, 0xd8c292, K.plaster);
    decal(0, 0, ring * 2, 3.2, 0xd8c292, K.plaster, 0.018);
    disc(8, -8, 4.6, 0xb7a988, K.concrete, 0.022);
    disc(8, -8, 4, 0x3f93b8, K.darkGlass, 0.03);
    for (let i = 0; i < 10; i++) flowers(rng.range(-13, 13), rng.range(3, 13), 5, 1.2);
    tufts(60, ring - 1);
  } else if (def.kind === 'residencial') {
    inner(grass, K.plaster);
    for (const x of [-9, 9]) {
      decal(x, -(ring + 9) / 2 - 2.4, 1.6, ring - 13, 0xcfc3a8, K.concrete);
      decal(x, (ring + 9) / 2 + 2.4, 1.6, ring - 13, 0xcfc3a8, K.concrete);
    }
    for (let i = 0; i < 16; i++) bush(rng.range(-2.6, 2.6), rng.range(-13, 13), rng.range(0.25, 0.55), dry ? 0x8a9a4a : rng.pick([0x4f8a45, 0x67a34e]));
    for (let i = 0; i < 6; i++) flowers(rng.range(-14, 14), rng.pick([-14, 14]), 5, 0.8);
    tufts(35, ring - 1);
  } else if (def.kind === 'estadio') {
    inner(0x4f9a45, K.plaster);
    for (let x = -9; x <= 9; x += 3) decal(x, 0, 1.5, 17, 0x45893c, K.plaster, 0.016);
    for (const z of [-8.5, 8.5]) decal(0, z, 19, 0.14, PAINT, K.plain, 0.022);
    for (const x of [-9.5, 0, 9.5]) decal(x, 0, 0.14, 17, PAINT, K.plain, 0.023);
    k.add(new THREE.RingGeometry(2.3, 2.45, 28).rotateX(-Math.PI / 2).translate(0, 0.025, 0), PAINT, K.plain + FIXED);
  } else if (def.kind === 'monumento') {
    inner(dry ? 0xd8bd83 : 0xcfc6b2);
    disc(0, 0, ring - 1, 0xbdb29a, K.concrete, 0.012);
    for (let i = -12; i <= 12; i += 6) for (const s of [-1, 1]) flowers(i, s * (ring - 1.2), 4, 0.7);
  } else if (def.kind === 'feira') {
    inner(0xbcae92);
    for (const x of [-10, 0, 10]) for (const z of [-8, 2, 11]) decal(x, z, 4.5, 3, rng.pick([0xd85a4a, 0x3f8fb0, 0xe0a23c, 0x6a9a4a]), K.plain, 0.016);
  } else if (def.kind === 'vila') {
    inner(0xab9a82);
    for (const t of [-5.25, 5.25]) {
      decal(t, 0, 1.8, ring * 2, 0x8f8272, K.concrete);
      decal(0, t, ring * 2, 1.8, 0x8f8272, K.concrete, 0.018);
    }
  } else if (def.kind === 'industria' || def.kind === 'obra') {
    inner(def.kind === 'obra' ? 0x9a7b56 : 0x77777a);
    for (let i = 0; i < 14; i++) {
      const [x, z] = [rng.range(6, ring - 1), rng.range(-ring + 2, ring - 2)];
      k.box(x, 0.35, z, rng.range(0.6, 1.6), 0.7, rng.range(0.6, 1.4), rng.pick([0xb5623c, 0x8a8f94, 0xc9a23a, 0x4f6f8a]), K.metal + FIXED);
    }
  } else if (def.kind === 'escola') {
    inner(0xc9a27c);
    decal(0, 8, 20, 11, 0xb8603f, K.concrete);
    for (const x of [-10, 0, 10]) decal(x, 8, 0.12, 11, PAINT, K.plain, 0.02);
    for (const z of [2.5, 13.5]) decal(0, z, 20, 0.12, PAINT, K.plain, 0.02);
    k.add(new THREE.RingGeometry(1.9, 2.05, 28).rotateX(-Math.PI / 2).translate(0, 0.022, 8), PAINT, K.plain + FIXED);
  } else if (def.kind === 'hospital') {
    inner(0xd5d7d8);
    disc(0, 11, 3.6, 0xf2f3f4, K.concrete, 0.012);
    decal(0, 11, 1.4, 5, 0xd8362f, K.plain, 0.02);
    decal(0, 11, 5, 1.4, 0xd8362f, K.plain, 0.022);
    for (let x = -12; x <= 12; x += 4) decal(x, -12, 0.12, 4.4, PAINT);
  } else {
    inner(def.kind === 'centro' ? 0x9d9a95 : def.kind === 'shopping' ? 0xcbc7bd : 0xb0a99b);
    for (let x = -ring + 2; x < ring; x += 4) {
      decal(x, 0, 2, 2, def.kind === 'centro' ? 0x8b8883 : 0xc4bba9, K.concrete);
      decal(0, x, 2, 2, def.kind === 'centro' ? 0x8b8883 : 0xc4bba9, K.concrete);
    }
  }
  return k;
}
