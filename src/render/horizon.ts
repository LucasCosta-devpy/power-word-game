/**
 * Cidade distante: tudo o que fica além dos quarteirões detalhados, desenhado
 * como volumes com janelas, telhados e copas. Sai da mesma volumetria usada
 * para construir os prédios, então nada muda de lugar quando se chega perto.
 */
import * as THREE from 'three';
import { BLOCK, CELL, LEVEL, PITCH, blockCenter, blockIndex, blockKey } from '../shared/constants';
import { THEMES } from '../shared/themes';
import { isCity, layoutBlock, terrainHeight, themeOf, type BuildingPlan } from '../shared/worldgen';
import type { City } from './city';

const MAX_BOXES = 24000;
const MAX_ROOFS = 8000;
const MAX_TREES = 9000;
const GLASS = new THREE.Color(0x66839c);

const hash = (n: number) => { const s = Math.sin(n * 91.345) * 43758.5453; return s - Math.floor(s); };

/** Janelas desenhadas no shader; de muito longe viram o tom médio, sem cintilar. */
function facadeMaterial() {
  const material = new THREE.MeshLambertMaterial();
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorld; varying vec3 vFace;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvWorld = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz; vFace = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorld; varying vec3 vFace;')
      .replace('#include <color_fragment>', `#include <color_fragment>
      if (abs(vFace.y) < 0.5) {
        float along = abs(vFace.x) > 0.5 ? vWorld.z : vWorld.x;
        vec2 cell = vec2(along / ${CELL.toFixed(1)}, vWorld.y / ${LEVEL.toFixed(1)});
        vec2 f = fract(cell);
        float pane = step(0.18, f.x) * step(f.x, 0.82) * step(0.25, f.y) * step(f.y, 0.82);
        float blur = clamp(max(fwidth(cell.x), fwidth(cell.y)) * 1.6 - 0.2, 0.0, 1.0);
        pane = mix(pane, 0.37, blur);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.34, 0.45, 0.6), pane);
        diffuseColor.rgb *= 0.86 + 0.14 * clamp(vWorld.y / 24.0, 0.0, 1.0);
      } else diffuseColor.rgb *= 0.82;`);
  };
  return material;
}

function instanced(scene: THREE.Scene, geometry: THREE.BufferGeometry, material: THREE.Material, max: number) {
  const mesh = new THREE.InstancedMesh(geometry, material, max);
  mesh.setColorAt(0, new THREE.Color());
  mesh.count = 0;
  mesh.frustumCulled = false;
  scene.add(mesh);
  return mesh;
}

export class Horizon {
  private boxes: THREE.InstancedMesh;
  private roofs: THREE.InstancedMesh;
  private trees: THREE.InstancedMesh;
  private peaks: THREE.InstancedMesh;
  private layouts = new Map<number, ReturnType<typeof layoutBlock>>();
  private matrix = new THREE.Matrix4();
  private color = new THREE.Color();
  private center = '';
  private version = -1;
  private wait = 0;
  /** Alcance em quarteirões. */
  radius = 28;

  constructor(scene: THREE.Scene, private seed: number, private city: City) {
    this.boxes = instanced(scene, new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), facadeMaterial(), MAX_BOXES);
    this.roofs = instanced(scene, new THREE.ConeGeometry(Math.SQRT1_2, 1, 4).rotateY(Math.PI / 4).translate(0, 0.5, 0), new THREE.MeshLambertMaterial({ flatShading: true }), MAX_ROOFS);
    this.trees = instanced(scene, new THREE.IcosahedronGeometry(1, 0), new THREE.MeshLambertMaterial({ flatShading: true }), MAX_TREES);
    this.peaks = instanced(scene, new THREE.ConeGeometry(1, 1, 6).translate(0, 0.5, 0), new THREE.MeshLambertMaterial({ flatShading: true }), 2400);
  }

  refresh() {
    this.center = '';
  }

  private layout(i: number, j: number) {
    const key = blockKey(i, j);
    let layout = this.layouts.get(key);
    if (!layout) {
      if (this.layouts.size > 12000) this.layouts.clear();
      this.layouts.set(key, (layout = layoutBlock(this.seed, i, j)));
    }
    return layout;
  }

  private put(mesh: THREE.InstancedMesh, x: number, y: number, z: number, w: number, h: number, d: number, color: THREE.Color) {
    if (mesh.count >= mesh.instanceMatrix.count) return;
    this.matrix.makeScale(w, h, d).setPosition(x, y, z);
    mesh.setMatrixAt(mesh.count, this.matrix);
    mesh.setColorAt(mesh.count, color);
    mesh.count++;
  }

  private building(b: BuildingPlan, theme: number, standing: number) {
    this.color.setHex(b.color);
    if (b.style === 'torre') this.color.lerp(GLASS, 0.4);
    // Prédio danificado aparece mais baixo; desabado, some.
    const top = b.levels * standing;
    for (const tier of b.tiers) {
      const to = Math.min(tier.to, top);
      if (to <= tier.from) break;
      this.put(this.boxes, b.x, tier.from * LEVEL, b.z, tier.nx * CELL, (to - tier.from) * LEVEL, tier.nz * CELL, this.color);
    }
    if (b.style === 'casa' && standing > 0.9) {
      this.put(this.roofs, b.x, b.levels * LEVEL, b.z, b.nx * CELL + 1, 2.6, b.nz * CELL + 1, this.color.setHex(THEMES[theme]!.roof));
    }
  }

  private rebuild(pi: number, pj: number) {
    this.boxes.count = this.roofs.count = this.trees.count = this.peaks.count = 0;
    const r = this.radius;
    // Em anéis: se faltar espaço, quem some é o mais distante.
    for (let ring = 0; ring <= r; ring++) {
      for (let a = -ring; a <= ring; a++) {
        for (let b = -ring; b <= ring; b++) {
          if (Math.max(Math.abs(a), Math.abs(b)) !== ring || a * a + b * b > r * r) continue;
          const i = pi + a;
          const j = pj + b;
          if (this.city.has(blockKey(i, j))) continue;
          const layout = this.layout(i, j);
          if (layout.kind === 'montanha') {
            // De longe, cada quarteirão de serra é um pico.
            const h = terrainHeight(blockCenter(i), blockCenter(j));
            if (h > 4) this.put(this.peaks, blockCenter(i), -1, blockCenter(j), PITCH * 0.85, h * 1.15, PITCH * 0.85, this.color.setHex(h > 30 ? 0x8a857c : 0x5f7f4a));
            if (h > 44) this.put(this.peaks, blockCenter(i), h * 0.8, blockCenter(j), PITCH * 0.28, h * 0.37, PITCH * 0.28, this.color.setHex(0xeef2f6));
            continue;
          }
          if (layout.kind === 'rio' || layout.kind === 'mar' || layout.kind === 'lua' || layout.kind === 'base') {
            layout.buildings.forEach((plan, n) => this.building(plan, layout.theme, this.city.standing(blockKey(i, j), n)));
            continue;
          }
          const key = blockKey(i, j);
          layout.buildings.forEach((plan, n) => this.building(plan, layout.theme, this.city.standing(key, n)));
          const trees = layout.kind === 'parque' ? 9 : layout.kind === 'mata' ? 8 : layout.kind === 'residencial' ? 3 : layout.kind === 'praca' ? 4 : isCity(i, j) ? 0 : 2;
          if (!trees || ring > r * 0.75) continue;
          const dry = themeOf(i, j) === 3;
          for (let t = 0; t < trees; t++) {
            const h = key * 13 + t * 7;
            const size = 1.4 + hash(h + 2) * 1.8;
            this.color.setHex(dry ? 0x8c9a52 : [0x4c8a3f, 0x5f9c45, 0x3f7a3a, 0x6aa84a][t % 4]!);
            this.put(this.trees, blockCenter(i) + (hash(h) - 0.5) * BLOCK, size * 1.1, blockCenter(j) + (hash(h + 1) - 0.5) * BLOCK, size, size * 1.25, size, this.color);
          }
        }
      }
    }
    for (const mesh of [this.boxes, this.roofs, this.trees, this.peaks]) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
    }
  }

  update(focus: THREE.Vector3, dt: number) {
    this.wait -= dt;
    // Recalcula ao andar alguns metros ou quando quarteirões detalhados mudam.
    const center = `${blockIndex(focus.x + PITCH / 4)},${blockIndex(focus.z + PITCH / 4)}`;
    if (center === this.center && (this.version === this.city.version || this.wait > 0)) return;
    this.center = center;
    this.version = this.city.version;
    this.wait = 0.2;
    this.rebuild(blockIndex(focus.x), blockIndex(focus.z));
  }
}
