/**
 * Mundo visível, montado por quarteirão ao redor do jogador. Cada quarteirão tem
 * uma malha de chão e objetos, uma de prédios distantes e, só de perto, uma
 * detalhada. Quebrar um módulo zera o trecho de índices dele, sem refazer nada.
 */
import * as THREE from 'three';
import { BLOCK, CELL, LEVEL, PITCH, blockCenter, blockIndex, blockKey, keyCoords } from '../shared/constants';
import type { SaveData } from '../shared/protocol';
import { THEMES } from '../shared/themes';
import { ChunkKind, PropType, cropStage, generateBlock, type BlockDef, type BuildingDef, type ChunkDef } from '../shared/worldgen';
import { groundKit } from './ground';
import { FIXED, K, Kit, kitMaterial, packTone, type Template } from './kit';
import { propKit } from './models';
import { MODULES, slabModule, type Lod } from './modules';

const hash = (n: number) => { const s = Math.sin(n * 12.9898) * 43758.5453; return s - Math.floor(s); };
const FACE_YAW = [0, Math.PI, Math.PI / 2, -Math.PI / 2];
/** Andares com fachada detalhada; acima disso vale a versão simples. */
const DETAIL_FLOORS = 4;

interface Placement {
  t: Template;
  x: number; y: number; z: number;
  cos: number; sin: number;
  stretch: number;
  color: number;
  /** Semente das salas atrás do vidro. */
  seed: number;
}

/** [primeiro índice, quantidade] */
type Range = [number, number];

interface Block {
  def: BlockDef;
  center: THREE.Vector3;
  ground: THREE.Mesh;
  groundRanges: Range[];
  far: THREE.Mesh | null;
  farRanges: Range[];
  near: THREE.Mesh | null;
  nearRanges: Range[];
  bounds: THREE.Box3[];
  /** Plantas verdes e maduras de um sítio. */
  crops: [THREE.Mesh, THREE.Mesh] | null;
}

/** Plantas de um canteiro, com a base no chão para crescerem de baixo para cima. */
function cropGeometry(color: number) {
  const k = new Kit();
  for (let row = 0; row < 9; row++) {
    for (let x = -15; x < 1; x += 1.1) k.add(new THREE.ConeGeometry(0.34, 1, 5).translate(x, 0.5, 1 + row * 1.8), color, K.foliage + FIXED);
  }
  return k.build();
}

const packed = new WeakMap<Template, Uint8Array>();

function merge(list: Placement[], material: THREE.Material, center: THREE.Vector3) {
  let vertices = 0;
  let indices = 0;
  for (const p of list) {
    vertices += p.t.position.length / 3;
    indices += p.t.index.length;
  }
  const position = new Float32Array(vertices * 3);
  const normal = new Int8Array(vertices * 4);
  const uv = new Float32Array(vertices * 2);
  const tone = new Uint8Array(vertices * 4);
  const index = new Uint32Array(indices);
  const ranges: Range[] = [];
  let v = 0;
  let n = 0;
  for (const p of list) {
    const { t, cos, sin, stretch } = p;
    let bytes = packed.get(t);
    if (!bytes) packed.set(t, (bytes = packTone(t.tone)));
    const color = [((p.color >> 16) & 255) / 255, ((p.color >> 8) & 255) / 255, (p.color & 255) / 255];
    const seed = [hash(p.seed * 1.7) * 255, hash(p.seed * 2.3 + 5) * 255, hash(p.seed * 3.1 + 9) * 255];
    const count = t.position.length / 3;
    for (let i = 0; i < count; i++) {
      const x = t.position[i * 3]! * stretch;
      const z = t.position[i * 3 + 2]!;
      const o = v + i;
      position[o * 3] = p.x + x * cos + z * sin - center.x;
      position[o * 3 + 1] = p.y + t.position[i * 3 + 1]!;
      position[o * 3 + 2] = p.z - x * sin + z * cos - center.z;
      const nx = t.normal[i * 3]!;
      const nz = t.normal[i * 3 + 2]!;
      normal[o * 4] = Math.round((nx * cos + nz * sin) * 127);
      normal[o * 4 + 1] = Math.round(t.normal[i * 3 + 1]! * 127);
      normal[o * 4 + 2] = Math.round((-nx * sin + nz * cos) * 127);
      uv[o * 2] = t.uv[i * 2]!;
      uv[o * 2 + 1] = t.uv[i * 2 + 1]!;
      const kind = bytes[i * 4 + 3]!;
      const fixed = kind >= FIXED;
      const glass = kind === K.glass + FIXED;
      for (let c = 0; c < 3; c++) tone[o * 4 + c] = glass ? seed[c]! : bytes[i * 4 + c]! * (fixed ? 1 : color[c]!);
      tone[o * 4 + 3] = kind;
    }
    for (let i = 0; i < t.index.length; i++) index[n + i] = t.index[i]! + v;
    ranges.push([n, t.index.length]);
    v += count;
    n += t.index.length;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 4, true));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('tone', new THREE.BufferAttribute(tone, 4, true));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  g.computeBoundingSphere();
  const mesh = new THREE.Mesh(g, material);
  mesh.position.copy(center);
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  return { mesh, ranges };
}

function hide(mesh: THREE.Mesh | null, range: Range | undefined) {
  if (!mesh || !range) return;
  const index = mesh.geometry.index!;
  (index.array as Uint32Array).fill(0, range[0], range[0] + range[1]);
  index.addUpdateRange(range[0], range[1]);
  index.needsUpdate = true;
}

/** Escolhe o módulo visual de cada peça física (ou de metade dela, se for larga). */
function moduleFor(def: BlockDef, b: BuildingDef, c: ChunkDef, part = 0): { lod: Lod; yaw: number; stretch: number } {
  const r = hash(b.seed + c.id * 1.31 + part * 0.77);
  const tier = b.tiers.find((t) => c.level >= t.from && c.level < t.to) ?? b.tiers[0]!;
  if (c.kind === ChunkKind.Slab) {
    const hw = (tier.nx * CELL) / 2;
    const hd = (tier.nz * CELL) / 2;
    const [ox, oz] = [c.x - b.x, c.z - b.z];
    // O topo de cada recuo também é cobertura, com mureta.
    const roof = c.level === tier.to - 1 && b.style !== 'ponte';
    const summit = c.level === b.levels - 1;
    // Na França os prédios médios também têm telhado inclinado, de ardósia.
    const country = THEMES[def.theme]!.country;
    // Os beirais do pagode usam o mesmo telhado inclinado.
    const eaves = b.style === 'marco' && country === 'Japão' && tier.nx === 6;
    const house = roof && (eaves || b.style === 'casa' || (b.style === 'comercio' && country === 'França'));
    return {
      yaw: 0, stretch: 1,
      lod: slabModule({
        w: c.hx * 2, d: c.hz * 2, type: roof ? (house ? 'house' : 'roof') : 'floor',
        edges: [ox + c.hx > hw - 0.01, ox - c.hx < 0.01 - hw, oz + c.hz > hd - 0.01, oz - c.hz < 0.01 - hd],
        ox: house ? ox : 0, oz: house ? oz : 0, half: hw,
        // Antena no alto dos arranha-céus, em uma só das lajes.
        gear: !roof ? 9 : house ? b.seed % 2 : !summit ? 3 : b.levels >= 14 && ox < 0 && oz < 0 ? 6 : Math.floor(r * 6),
        tile: house ? THEMES[def.theme]!.roof : 0,
      }),
    };
  }
  const pick = <T>(list: readonly T[], n = r) => list[Math.floor(n * list.length) % list.length]!;
  const country = THEMES[def.theme]!.country;
  const shutters = () => MODULES.home[Math.floor(hash(b.seed * 3) * 3) * 2 + (r > 0.7 ? 1 : 0)]!;
  let lod: Lod;
  if (b.style === 'ponte') lod = MODULES.solid[0]!;
  // Módulo lunar: paredes brancas com uma faixa de janelas.
  else if (b.style === 'modulo') lod = c.level === 0 ? MODULES.solid[0]! : MODULES.strip[0]!;
  else if (b.style === 'obra' || b.style === 'galpao') lod = b.style === 'galpao' && c.level > 0 && r > 0.6 ? MODULES.strip[0]! : MODULES.plaster[0]!;
  else if (b.style === 'marco') {
    // Vidro nas faixas de vidro; o resto conforme o país.
    lod = c.kind === ChunkKind.Glass ? pick(MODULES.curtain) : country === 'Japão' ? shutters() : country === 'França' || country === 'Estados Unidos' ? pick(MODULES.pier) : MODULES.plaster[0]!;
  } else if (b.span === 2 && b.style === 'torre') {
    // Cinco fachadas de arranha-céu: pele de vidro, vidro com pilares, janelas, faixas e tijolo.
    const look = b.seed % 5;
    const along = c.face < 2 ? c.x - b.x : c.z - b.z;
    const edge = (c.face < 2 ? tier.nx : tier.nz) * CELL / 2;
    const outer = Math.abs(along + (part ? 1 : -1) * CELL / 2) > edge - CELL;
    lod = look === 1 && outer ? pick(MODULES.pier) : look === 2 && c.kind === ChunkKind.Wall ? MODULES.plaster[0]!
      : look === 3 ? MODULES.strip[0]! : look === 4 && c.kind === ChunkKind.Wall ? MODULES.brick[b.seed % 2]! : pick(MODULES.curtain);
  } else if (country === 'Egito' && b.style !== 'hospital' && (b.style !== 'comercio' || c.level > 0)) {
    // Fachadas de reboco, com janelas pequenas, no lugar das cortinas de vidro.
    lod = c.kind === ChunkKind.Glass || r > 0.45 ? MODULES.desert[b.seed % 2 === 0 && c.level > 0 && r > 0.85 ? 1 : 0]! : MODULES.plaster[0]!;
  } else if (country === 'França' && b.style === 'comercio' && c.kind === ChunkKind.Wall) {
    lod = c.level > 0 && hash(b.seed + c.level) > 0.7 ? MODULES.plaster[2]! : shutters();
  } else if (country === 'Japão' && b.style === 'comercio' && c.kind === ChunkKind.Wall && c.level > 0 && r > 0.8) {
    lod = pick(MODULES.neon, hash(c.id * 3.7 + b.seed));
  } else if (c.kind === ChunkKind.Glass) lod = b.style === 'comercio' && c.level === 0 ? pick(MODULES.shop, hash(b.seed * 7)) : pick(MODULES.curtain);
  else if (b.style === 'torre') lod = pick(MODULES.pier);
  else if (b.style === 'casa') lod = shutters();
  else if (b.style === 'hospital') lod = pick(MODULES.strip);
  else if (b.style === 'escola') lod = pick(MODULES.schoolStrip);
  else {
    const set = country === 'Brasil' || country === 'Japão' || b.seed % 3 === 0 ? MODULES.plaster : MODULES.brick;
    // Sacadas formam colunas; o resto varia ao acaso. Nunca no térreo.
    const column = hash(b.seed * 31 + c.face * 7 + Math.round(c.x + c.z)) > 0.72;
    lod = c.level > 0 && column ? set[2]! : set[r > 0.78 ? 1 : 0]!;
  }
  const width = (c.face < 2 ? c.hx : c.hz) * 2;
  return { lod, yaw: FACE_YAW[c.face]!, stretch: width / b.span / CELL };
}

export class City {
  private blocks = new Map<number, Block>();
  private destroyed = new Map<number, Set<number>>();
  private down = new Map<number, Set<number>>();
  private material = kitMaterial();
  private props = new Map<PropType, Template>();
  /** Raio visível em quarteirões e distância do detalhe completo em metros. */
  radius = 5;
  detail = 75;
  /** Muda quando um quarteirão entra, sai ou é danificado. */
  version = 0;
  private remains = new Map<number, number[]>();
  /** Relógio do jogo, para o crescimento das lavouras. */
  hour = 9;
  private greens: THREE.BufferGeometry | null = null;
  private ripe: THREE.BufferGeometry | null = null;
  /** Quarteirões que ganharam peças e precisam ser remontados. */
  private repaired = new Set<number>();
  private repairWait = 0;

  has(key: number) {
    return this.blocks.has(key);
  }

  /** Fração ainda de pé de um prédio, para o horizonte distante. */
  standing(key: number, building: number) {
    const gone = this.destroyed.get(key);
    if (!gone?.size) return 1;
    let list = this.remains.get(key);
    if (!list) {
      const { i, j } = keyCoords(key);
      list = generateBlock(this.seed, i, j).buildings.map((b) => {
        let alive = 0;
        for (let id = b.first; id < b.first + b.count; id++) if (!gone.has(id)) alive++;
        return alive / b.count;
      });
      this.remains.set(key, list);
    }
    return list[building] ?? 1;
  }

  constructor(private scene: THREE.Scene, private seed: number, save: SaveData | null) {
    for (const [key, ids] of save?.broken ?? []) this.destroyed.set(key, new Set(ids));
    for (const [key, ids] of save?.props ?? []) this.down.set(key, new Set(ids));
  }

  private propTemplate(type: PropType) {
    let t = this.props.get(type);
    if (!t) this.props.set(type, (t = propKit(type).template()));
    return t;
  }

  /** Peças visuais do quarteirão e quantas cabem a cada módulo físico. */
  private placements(def: BlockDef, level: 'near' | 'far') {
    const list: Placement[] = [];
    const parts: number[] = [];
    for (const c of def.chunks) {
      const b = def.buildings[c.building]!;
      const count = c.kind === ChunkKind.Slab ? 1 : b.span;
      parts.push(count);
      for (let part = 0; part < count; part++) {
        const m = moduleFor(def, b, c, part);
        const shift = count === 1 ? 0 : (part - 0.5) * ((c.face < 2 ? c.hx : c.hz) * 2 / count);
        list.push({
          t: m.lod[c.level > DETAIL_FLOORS && c.kind !== ChunkKind.Slab ? 'far' : level], x: c.x + (c.face >= 0 && c.face < 2 ? shift : 0), y: c.y, z: c.z + (c.face >= 2 ? shift : 0),
          cos: Math.round(Math.cos(m.yaw)), sin: Math.round(Math.sin(m.yaw)),
          stretch: m.stretch, color: b.color, seed: b.seed + c.id * 7.7 + part,
        });
      }
    }
    return { list, parts };
  }

  private buildings(block: Block, level: 'near' | 'far') {
    if (!block.def.chunks.length) return null;
    const { list, parts } = this.placements(block.def, level);
    const merged = merge(list, this.material, block.center);
    const mesh = merged.mesh;
    let at = 0;
    const ranges: Range[] = parts.map((count) => {
      const first = merged.ranges[at]!;
      const last = merged.ranges[at + count - 1]!;
      at += count;
      return [first[0], last[0] + last[1] - first[0]];
    });
    for (const id of this.destroyed.get(block.def.key) ?? []) hide(mesh, ranges[id]);
    mesh.castShadow = level === 'near';
    this.scene.add(mesh);
    if (level === 'near') { block.near = mesh; block.nearRanges = ranges; }
    else { block.far = mesh; block.farRanges = ranges; }
    return mesh;
  }

  private load(i: number, j: number) {
    const def = generateBlock(this.seed, i, j);
    const center = new THREE.Vector3(blockCenter(i), 0, blockCenter(j));
    const list: Placement[] = [{ t: groundKit(def).template(), x: center.x, y: 0, z: center.z, cos: 1, sin: 0, stretch: 1, color: 0xffffff, seed: 0 }];
    for (const p of def.props) list.push({ t: this.propTemplate(p.type), x: p.x, y: 0, z: p.z, cos: Math.cos(p.yaw), sin: Math.sin(p.yaw), stretch: 1, color: 0xffffff, seed: 0 });
    const ground = merge(list, this.material, center);
    for (const index of this.down.get(def.key) ?? []) hide(ground.mesh, ground.ranges[index + 1]);
    this.scene.add(ground.mesh);
    const block: Block = {
      def, center, ground: ground.mesh, groundRanges: ground.ranges, far: null, farRanges: [], near: null, nearRanges: [], crops: null,
      bounds: def.buildings.map((b) => {
        const box = new THREE.Box3();
        box.min.set(b.x - (b.nx * CELL) / 2 - 0.3, 0, b.z - (b.nz * CELL) / 2 - 0.3);
        box.max.set(b.x + (b.nx * CELL) / 2 + 0.3, b.levels * LEVEL + 4.5, b.z + (b.nz * CELL) / 2 + 0.3);
        return box;
      }),
    };
    this.buildings(block, 'far');
    if (def.kind === 'fazenda') {
      this.greens ??= cropGeometry(0x5f9f3a);
      this.ripe ??= cropGeometry(0xd9b23f);
      block.crops = [new THREE.Mesh(this.greens, this.material), new THREE.Mesh(this.ripe, this.material)];
      for (const mesh of block.crops) {
        mesh.position.copy(center);
        this.scene.add(mesh);
      }
    }
    this.blocks.set(def.key, block);
    this.version++;
  }

  private drop(mesh: THREE.Mesh | null) {
    if (!mesh) return;
    this.scene.remove(mesh);
    mesh.geometry.dispose();
  }

  private distanceTo(block: Block, focus: THREE.Vector3) {
    return Math.max(Math.abs(focus.x - block.center.x), Math.abs(focus.z - block.center.z), focus.y - 25) - PITCH / 2;
  }

  /** Carrega o que falta (poucos por quadro), descarta o distante e ajusta o nível de detalhe. */
  update(focus: THREE.Vector3, budget = 1) {
    const pi = blockIndex(focus.x);
    const pj = blockIndex(focus.z);
    for (const [key, b] of this.blocks) {
      if (Math.max(Math.abs(b.def.i - pi), Math.abs(b.def.j - pj)) <= this.radius + 1) continue;
      this.drop(b.ground);
      this.drop(b.near);
      this.drop(b.far);
      for (const mesh of b.crops ?? []) this.scene.remove(mesh);
      this.blocks.delete(key);
      this.version++;
    }
    let pending = budget;
    // Em anéis, para o que está perto aparecer primeiro.
    for (let r = 0; r <= this.radius && pending > 0; r++) {
      for (let a = -r; a <= r && pending > 0; a++) {
        for (let b = -r; b <= r && pending > 0; b++) {
          if (Math.max(Math.abs(a), Math.abs(b)) !== r || this.blocks.has(blockKey(pi + a, pj + b))) continue;
          this.load(pi + a, pj + b);
          pending--;
        }
      }
    }
    // Obras: remonta no máximo um quarteirão por vez.
    if (--this.repairWait <= 0 && this.repaired.size) {
      this.repairWait = 30;
      const key = this.repaired.values().next().value!;
      this.repaired.delete(key);
      const block = this.blocks.get(key);
      if (block) {
        this.drop(block.far);
        this.drop(block.near);
        block.near = block.far = null;
        this.buildings(block, 'far');
        this.version++;
      }
    }
    let wanted: Block | null = null;
    let closest = this.detail;
    for (const b of this.blocks.values()) {
      if (b.crops) {
        const t = cropStage(b.def.key, this.hour);
        const height = t < 0.15 ? 0.12 : t < 0.65 ? 0.12 + (t - 0.15) * 2 : t < 0.9 ? 1.12 : 0.05;
        b.crops.forEach((mesh, ripe) => {
          mesh.visible = ripe === Number(t >= 0.6 && t < 0.9);
          mesh.scale.y = height;
        });
      }
      const d = this.distanceTo(b, focus);
      if (b.near && d > this.detail + 30) {
        this.drop(b.near);
        b.near = null;
      }
      if (!b.near && b.def.chunks.length && d < closest) {
        closest = d;
        wanted = b;
      }
      const near = b.near !== null && d < this.detail + 15;
      if (b.near) b.near.visible = near;
      if (b.far) b.far.visible = !near;
      // Só o que está perto entra no mapa de sombras.
      b.ground.castShadow = d < 24;
      if (b.near) b.near.castShadow = d < 28;
    }
    if (wanted && budget > 0) this.buildings(wanted, 'near');
  }

  /** Monta tudo de uma vez, na tela de carregamento. */
  async prime(focus: THREE.Vector3, onProgress: (v: number) => Promise<void>) {
    const total = (this.radius * 2 + 1) ** 2;
    let done = this.blocks.size;
    while (done < total) {
      this.update(focus, 6);
      done = this.blocks.size;
      await onProgress(Math.min(1, done / total));
    }
    for (let i = 0; i < 12; i++) this.update(focus, 1);
  }

  /** Peça de um quarteirão carregado, para os efeitos de quebra. */
  piece(key: number, id: number) {
    const def = this.blocks.get(key)?.def;
    const c = def?.chunks[id];
    return c ? { c, color: def!.buildings[c.building]!.color } : null;
  }

  /** Onde o prédio fica no chão. */
  footprint(key: number, building: number) {
    const b = this.blocks.get(key)?.def.buildings[building];
    return b ? { x: b.x, z: b.z, w: b.nx * CELL, d: b.nz * CELL, levels: b.levels, color: b.color } : null;
  }

  /** Há uma peça de pé deste prédio no ponto? */
  solidAt(key: number, building: number, x: number, y: number, z: number) {
    const def = this.blocks.get(key)?.def;
    const b = def?.buildings[building];
    if (!b) return false;
    const gone = this.destroyed.get(key);
    for (let id = b.first; id < b.first + b.count; id++) {
      const c = def!.chunks[id]!;
      if (Math.abs(x - c.x) <= c.hx && Math.abs(y - c.y) <= c.hy && Math.abs(z - c.z) <= c.hz && !gone?.has(id)) return true;
    }
    return false;
  }

  /** Esconde as peças quebradas; devolve as que ainda estavam de pé. */
  break(key: number, ids: number[]) {
    let set = this.destroyed.get(key);
    if (!set) this.destroyed.set(key, (set = new Set()));
    const block = this.blocks.get(key);
    this.remains.delete(key);
    this.version++;
    const fresh = ids.filter((id) => !set.has(id));
    for (const id of ids) {
      set.add(id);
      hide(block?.near ?? null, block?.nearRanges[id]);
      hide(block?.far ?? null, block?.farRanges[id]);
    }
    return fresh;
  }

  /** Pedreiros repuseram peças. */
  restore(key: number, ids: number[]) {
    const set = this.destroyed.get(key);
    for (const id of ids) set?.delete(id);
    this.remains.delete(key);
    this.repaired.add(key);
  }

  propDown(key: number, index: number) {
    let set = this.down.get(key);
    if (!set) this.down.set(key, (set = new Set()));
    set.add(index);
    const block = this.blocks.get(key);
    if (block) hide(block.ground, block.groundRanges[index + 1]);
  }

  /** Distância até o primeiro módulo de pé no raio (usado pela câmera). */
  raycast(ray: THREE.Ray, max: number): number {
    let best = max;
    const hit = new THREE.Vector3();
    const box = new THREE.Box3();
    const reach = max + BLOCK;
    for (const block of this.blocks.values()) {
      if (Math.abs(block.center.x - ray.origin.x) > reach || Math.abs(block.center.z - ray.origin.z) > reach) continue;
      const gone = this.destroyed.get(block.def.key);
      block.def.buildings.forEach((b, n) => {
        const bounds = block.bounds[n]!;
        if (!bounds.containsPoint(ray.origin) && (!ray.intersectBox(bounds, hit) || hit.distanceTo(ray.origin) > best)) return;
        for (let id = b.first; id < b.first + b.count; id++) {
          if (gone?.has(id)) continue;
          const c = block.def.chunks[id]!;
          box.min.set(c.x - c.hx - 0.2, c.y - c.hy - 0.2, c.z - c.hz - 0.2);
          box.max.set(c.x + c.hx + 0.2, c.y + c.hy + 0.2, c.z + c.hz + 0.2);
          if (box.containsPoint(ray.origin) || !ray.intersectBox(box, hit)) continue;
          best = Math.min(best, hit.distanceTo(ray.origin));
        }
      });
    }
    return best;
  }
}
