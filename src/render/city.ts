/**
 * Desenha os módulos dos prédios com instancing, um grupo por quarteirão para
 * o frustum culling descartar o que está fora da tela.
 */
import * as THREE from 'three';
import { blockCenter, GRID } from '../shared/constants';
import { ChunkKind, type ChunkDef, type WorldDef } from '../shared/worldgen';
import { concreteTexture, glassTexture, windowWallTexture } from './textures';

/** Caixa unitária cujas bordas usam uma área lisa da textura. */
function panelGeometry() {
  const g = new THREE.BoxGeometry(1, 1, 1);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  // Faces 0..3 (±x, ±y) são as bordas; 4 e 5 (±z) são as faces principais.
  for (let i = 0; i < 16; i++) uv.setXY(i, uv.getX(i) * 0.1 + 0.02, uv.getY(i) * 0.1 + 0.02);
  return g;
}

type Surface = 'window' | 'solid' | 'glass' | 'slab';

export class City {
  private meshOf: (THREE.InstancedMesh | null)[];
  private indexOf: Uint32Array;
  readonly alive: Uint8Array;
  readonly colors: THREE.Color[] = [];
  private bounds: THREE.Box3[] = [];
  private dirty = new Set<THREE.InstancedMesh>();

  private constructor(private def: WorldDef) {
    this.meshOf = new Array(def.chunks.length).fill(null);
    this.indexOf = new Uint32Array(def.chunks.length);
    this.alive = new Uint8Array(def.chunks.length).fill(1);
  }

  static async create(scene: THREE.Scene, def: WorldDef, onProgress: (v: number) => Promise<void>) {
    const city = new City(def);
    const geometry = panelGeometry();
    const materials: Record<Surface, THREE.Material> = {
      window: new THREE.MeshStandardMaterial({ map: windowWallTexture(), roughness: 0.85 }),
      solid: new THREE.MeshStandardMaterial({ map: concreteTexture(), roughness: 0.9 }),
      slab: new THREE.MeshStandardMaterial({ map: concreteTexture(), roughness: 1 }),
      glass: new THREE.MeshStandardMaterial({ map: glassTexture(), roughness: 0.08, metalness: 0.55, transparent: true, opacity: 0.72, envMapIntensity: 2.2 }),
    };
    const surfaceOf = (c: ChunkDef): Surface => {
      if (c.kind === ChunkKind.Glass) return 'glass';
      if (c.kind === ChunkKind.Slab) return 'slab';
      return def.buildings[c.building]!.style === 'torre' ? 'solid' : 'window';
    };
    for (const c of def.chunks) {
      const b = def.buildings[c.building]!;
      const color = new THREE.Color(b.color);
      if (c.kind === ChunkKind.Glass) color.set(0xffffff);
      else if (c.kind === ChunkKind.Slab) {
        color.set(c.level === b.levels - 1 ? (b.style === 'casa' ? 0xb5553f : 0x6d6f76) : 0x9a988f);
      }
      city.colors.push(color);
    }

    const blocks = new Map<number, ChunkDef[]>();
    for (const c of def.chunks) {
      const block = def.buildings[c.building]!.block;
      (blocks.get(block) ?? blocks.set(block, []).get(block)!).push(c);
    }
    let done = 0;
    const matrix = new THREE.Matrix4();
    const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
    const none = new THREE.Quaternion();
    for (const [block, chunks] of blocks) {
      for (const surface of ['window', 'solid', 'slab', 'glass'] as const) {
        const list = chunks.filter((c) => surfaceOf(c) === surface);
        if (!list.length) continue;
        const mesh = new THREE.InstancedMesh(geometry, materials[surface], list.length);
        list.forEach((c, i) => {
          // Gira os módulos laterais para a face principal apontar para fora.
          const side = c.face >= 2;
          matrix.compose(
            new THREE.Vector3(c.x, c.y, c.z),
            side ? turn : none,
            new THREE.Vector3((side ? c.hz : c.hx) * 2, c.hy * 2, (side ? c.hx : c.hz) * 2),
          );
          mesh.setMatrixAt(i, matrix);
          mesh.setColorAt(i, city.colors[c.id]!);
          city.meshOf[c.id] = mesh;
          city.indexOf[c.id] = i;
        });
        mesh.castShadow = surface !== 'glass';
        mesh.receiveShadow = true;
        const x = blockCenter(block % GRID);
        const z = blockCenter(Math.floor(block / GRID));
        mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(x, 18, z), 34);
        scene.add(mesh);
      }
      await onProgress(++done / blocks.size);
    }
    for (const b of def.buildings) {
      const box = new THREE.Box3();
      for (let id = b.first; id < b.first + b.count; id++) {
        const c = def.chunks[id]!;
        box.expandByPoint(new THREE.Vector3(c.x - c.hx, c.y - c.hy, c.z - c.hz));
        box.expandByPoint(new THREE.Vector3(c.x + c.hx, c.y + c.hy, c.z + c.hz));
      }
      city.bounds.push(box);
    }
    return city;
  }

  break(ids: number[]) {
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const id of ids) {
      const mesh = this.meshOf[id];
      if (!mesh || !this.alive[id]) continue;
      this.alive[id] = 0;
      mesh.setMatrixAt(this.indexOf[id]!, zero);
      this.dirty.add(mesh);
    }
  }

  flush() {
    for (const mesh of this.dirty) mesh.instanceMatrix.needsUpdate = true;
    this.dirty.clear();
  }

  /** Distância até o primeiro módulo de pé no raio (usado pela câmera). */
  raycast(ray: THREE.Ray, max: number): number {
    let best = max;
    const hit = new THREE.Vector3();
    const box = new THREE.Box3();
    this.def.buildings.forEach((b, i) => {
      const bounds = this.bounds[i]!;
      if (!bounds.containsPoint(ray.origin)) {
        if (!ray.intersectBox(bounds, hit) || hit.distanceTo(ray.origin) > best) return;
      }
      for (let id = b.first; id < b.first + b.count; id++) {
        if (!this.alive[id]) continue;
        const c = this.def.chunks[id]!;
        box.min.set(c.x - c.hx - 0.2, c.y - c.hy - 0.2, c.z - c.hz - 0.2);
        box.max.set(c.x + c.hx + 0.2, c.y + c.hy + 0.2, c.z + c.hz + 0.2);
        if (box.containsPoint(ray.origin) || !ray.intersectBox(box, hit)) continue;
        best = Math.min(best, hit.distanceTo(ray.origin));
      }
    });
    return best;
  }
}
