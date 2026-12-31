/** Carros, pedestres, postes, árvores e escombros. */
import * as THREE from 'three';
import { DEBRIS_MAX } from '../shared/constants';
import { CAR_STRIDE, DEBRIS_STRIDE, PED_STRIDE, PROP_STRIDE, PedState, snapshotLayout } from '../shared/protocol';
import { createRng } from '../shared/rng';
import type { WorldDef } from '../shared/worldgen';
import { concreteTexture } from './textures';

const material = (color: number, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.7, flatShading: true, ...extra });

interface CarView { group: THREE.Group; shells: THREE.Mesh[]; paint: THREE.MeshStandardMaterial }

function buildCar(type: 'sedan' | 'bus', color: number): CarView {
  const group = new THREE.Group();
  const paint = material(color, { roughness: 0.35, metalness: 0.35 });
  const dark = material(0x1d2733, { roughness: 0.15, metalness: 0.6 });
  const rubber = material(0x17181c, { roughness: 0.95 });
  const add = (geometry: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    group.add(mesh);
    return mesh;
  };
  const shells: THREE.Mesh[] = [];
  const bus = type === 'bus';
  if (bus) {
    shells.push(add(new THREE.BoxGeometry(2.6, 2.3, 8.8, 6, 5, 18), paint, 0, 0.2, 0));
    shells.push(add(new THREE.BoxGeometry(2.66, 0.8, 7.8, 6, 2, 16), dark, 0, 0.55, -0.2));
    shells.push(add(new THREE.BoxGeometry(2.3, 1.1, 0.1, 6, 3, 1), dark, 0, 0.5, 4.41));
  } else {
    shells.push(add(new THREE.BoxGeometry(2, 0.62, 4.2, 6, 2, 10), paint, 0, -0.1, 0));
    shells.push(add(new THREE.BoxGeometry(1.75, 0.55, 2.1, 5, 2, 6), dark, 0, 0.46, -0.25));
    shells.push(add(new THREE.BoxGeometry(1.8, 0.12, 1.7, 5, 1, 5), paint, 0, 0.76, -0.3));
    add(new THREE.BoxGeometry(1.7, 0.16, 0.08), material(0xfff4c2, { emissive: 0x6b5a20 }), 0, -0.02, 2.11);
    add(new THREE.BoxGeometry(1.7, 0.14, 0.08), material(0xe0352f, { emissive: 0x4a0b08 }), 0, -0.02, -2.11);
  }
  const radius = bus ? 0.55 : 0.38;
  const wheel = new THREE.CylinderGeometry(radius, radius, 0.32, 10).rotateZ(Math.PI / 2);
  const hx = bus ? 1.2 : 0.92;
  const hz = bus ? 3.1 : 1.4;
  const y = (bus ? -1.45 : -0.7) + radius;
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) add(wheel, rubber, sx * hx, y, sz * hz);
  return { group, shells, paint };
}

class PartMesh {
  readonly mesh: THREE.InstancedMesh;
  constructor(scene: THREE.Scene, geometry: THREE.BufferGeometry, count: number, mat = material(0xffffff)) {
    this.mesh = new THREE.InstancedMesh(geometry, mat, count);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }
}

export class Actors {
  private cars: CarView[] = [];
  private pedParts: PartMesh[] = [];
  private pedPhase: Float32Array;
  private pedLast: Float32Array;
  private trunk: PartMesh;
  private foliage: PartMesh;
  private pole: PartMesh;
  private lamp: PartMesh;
  private debris: PartMesh;
  private debrisChunk = new Int32Array(DEBRIS_MAX).fill(-1);
  private layout;
  private base = new THREE.Matrix4();
  private local = new THREE.Matrix4();
  private out = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();
  private e = new THREE.Euler();
  private propIndex: number[] = [];
  private propDirty = true;
  private propFallen: Uint8Array;

  constructor(scene: THREE.Scene, private def: WorldDef, private chunkColors: THREE.Color[]) {
    this.layout = snapshotLayout(def.cars.length, def.peds.length, def.props.length);
    for (const spawn of def.cars) {
      const view = buildCar(spawn.type, spawn.color);
      scene.add(view.group);
      this.cars.push(view);
    }

    const n = def.peds.length;
    // Ordem: tronco, cabeça, perna esq., perna dir., braço esq., braço dir.
    const limb = (w: number, h: number) => new THREE.BoxGeometry(w, h, w * 1.1).translate(0, -h / 2, 0);
    const geometries = [new THREE.BoxGeometry(0.46, 0.62, 0.26), new THREE.IcosahedronGeometry(0.19, 1), limb(0.17, 0.78), limb(0.17, 0.78), limb(0.12, 0.62), limb(0.12, 0.62)];
    this.pedParts = geometries.map((g) => new PartMesh(scene, g, n));
    def.peds.forEach((ped, i) => {
      const colors = [ped.shirt, ped.skin, ped.pants, ped.pants, ped.shirt, ped.shirt];
      colors.forEach((c, part) => this.pedParts[part]!.mesh.setColorAt(i, new THREE.Color(c)));
    });
    this.pedPhase = new Float32Array(n);
    this.pedLast = new Float32Array(n * 2);

    const trees = def.props.filter((p) => p.type === 'tree').length;
    const lamps = def.props.length - trees;
    this.trunk = new PartMesh(scene, new THREE.CylinderGeometry(0.22, 0.34, 3, 7), trees, material(0x7a5536));
    this.foliage = new PartMesh(scene, new THREE.IcosahedronGeometry(1.8, 0), trees);
    this.pole = new PartMesh(scene, new THREE.CylinderGeometry(0.09, 0.14, 5, 6), lamps, material(0x4b525c, { metalness: 0.5 }));
    this.lamp = new PartMesh(scene, new THREE.BoxGeometry(0.55, 0.22, 0.55).translate(0, 2.55, 0), lamps, material(0xfff2c0, { emissive: 0x8a7430 }));
    const rng = createRng(5);
    let t = 0;
    let l = 0;
    this.propIndex = def.props.map((p) => (p.type === 'tree' ? t++ : l++));
    def.props.forEach((p, i) => {
      if (p.type === 'tree') this.foliage.mesh.setColorAt(this.propIndex[i]!, new THREE.Color().setHSL(rng.range(0.24, 0.34), 0.45, rng.range(0.3, 0.42)));
    });
    this.propFallen = new Uint8Array(def.props.length);

    this.debris = new PartMesh(scene, new THREE.BoxGeometry(2, 2, 2), DEBRIS_MAX, new THREE.MeshStandardMaterial({ map: concreteTexture(), roughness: 0.95 }));
    this.debris.mesh.receiveShadow = true;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < DEBRIS_MAX; i++) {
      this.debris.mesh.setMatrixAt(i, zero);
      this.debris.mesh.setColorAt(i, new THREE.Color(0xffffff));
    }
  }

  dent(car: number, lx: number, ly: number, lz: number, amount: number) {
    const view = this.cars[car];
    if (!view) return;
    const point = new THREE.Vector3(lx, ly, lz);
    const push = point.clone().negate().normalize();
    const radius = 1.7;
    const v = new THREE.Vector3();
    for (const shell of view.shells) {
      const pos = shell.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).add(shell.position);
        const d = v.distanceTo(point);
        if (d >= radius) continue;
        // Ruído ligado à posição mantém as arestas vizinhas unidas.
        const jitter = 0.55 + 0.45 * Math.sin(v.x * 7.1 + v.y * 11.3 + v.z * 5.7);
        v.addScaledVector(push, amount * (1 - d / radius) * jitter).sub(shell.position);
        pos.setXYZ(i, v.x, v.y, v.z);
      }
      pos.needsUpdate = true;
      shell.geometry.computeBoundingSphere();
    }
  }

  burn(car: number) {
    const view = this.cars[car];
    if (!view) return;
    view.group.traverse((o) => {
      if (o instanceof THREE.Mesh) o.material = o.material === view.paint ? view.paint : material(0x141312, { roughness: 1 });
    });
    view.paint.color.set(0x221c19);
    view.paint.roughness = 1;
    view.paint.metalness = 0;
    view.paint.needsUpdate = true;
  }

  private updateCars(s: Float32Array) {
    this.cars.forEach((view, i) => {
      const at = this.layout.carsAt + i * CAR_STRIDE;
      view.group.position.set(s[at]!, s[at + 1]!, s[at + 2]!);
      view.group.quaternion.set(s[at + 3]!, s[at + 4]!, s[at + 5]!, s[at + 6]!).normalize();
    });
  }

  private setPart(part: number, i: number, x: number, y: number, z: number, rx: number, rz: number) {
    this.local.makeRotationFromEuler(this.e.set(rx, 0, rz)).setPosition(x, y, z);
    this.out.multiplyMatrices(this.base, this.local);
    this.pedParts[part]!.mesh.setMatrixAt(i, this.out);
  }

  private updatePeds(s: Float32Array, time: number, dt: number) {
    for (let i = 0; i < this.def.peds.length; i++) {
      const at = this.layout.pedsAt + i * PED_STRIDE;
      const x = s[at]!;
      const z = s[at + 2]!;
      const yaw = s[at + 3]!;
      const state = s[at + 4]! as PedState;
      const speed = dt > 0 ? Math.min(8, Math.hypot(x - this.pedLast[i * 2]!, z - this.pedLast[i * 2 + 1]!) / dt) : 0;
      this.pedLast[i * 2] = x;
      this.pedLast[i * 2 + 1] = z;
      this.pedPhase[i]! += speed * dt * 3.2;
      const swing = Math.sin(this.pedPhase[i]!) * Math.min(1, speed / 2) * (state === PedState.Flee ? 1 : 0.55);

      let y = 0;
      let lean = 0;
      let armL = -swing;
      let armR = swing;
      let armOut = 0.08;
      let legL = swing;
      let legR = -swing;
      if (state === PedState.Flee) {
        lean = 0.22;
        armL = -2.6 + Math.sin(time * 13 + i) * 0.5;
        armR = -2.6 + Math.cos(time * 11 + i) * 0.5;
        armOut = 0.35;
      } else if (state === PedState.Cower) {
        y = -0.38;
        lean = 0.55;
        armL = armR = -2.7;
        armOut = -0.25;
        legL = -1.1;
        legR = -1.1;
      } else if (state === PedState.Watch) {
        armR = -2.1 + Math.sin(time * 6 + i) * 0.25;
      } else if (state === PedState.Chat) {
        armR = -0.5 + Math.sin(time * 4 + i) * 0.35;
      }

      this.q.setFromEuler(this.e.set(state === PedState.Down ? -Math.PI / 2 : lean, yaw, 0, 'YXZ'));
      this.base.compose(this.p.set(x, state === PedState.Down ? 0.16 : y, z), this.q, this.s.set(1, 1, 1));
      this.e.order = 'XYZ';
      this.setPart(0, i, 0, 1.09, 0, 0, 0);
      this.setPart(1, i, 0, 1.6, 0, 0, 0);
      this.setPart(2, i, -0.12, 0.8, 0, legL, 0);
      this.setPart(3, i, 0.12, 0.8, 0, legR, 0);
      this.setPart(4, i, -0.3, 1.36, 0, armL, -armOut);
      this.setPart(5, i, 0.3, 1.36, 0, armR, armOut);
    }
    for (const part of this.pedParts) part.mesh.instanceMatrix.needsUpdate = true;
  }

  private updateProps(s: Float32Array) {
    const mat = (part: PartMesh, i: number, offsetY: number) => {
      this.local.makeTranslation(0, offsetY, 0);
      this.out.multiplyMatrices(this.base, this.local);
      part.mesh.setMatrixAt(i, this.out);
    };
    let changed = false;
    this.def.props.forEach((prop, i) => {
      const at = this.layout.propsAt + i * PROP_STRIDE;
      const fallen = s[at] === 1;
      // Objetos em pé só precisam ser escritos uma vez.
      if (!fallen && !this.propDirty && !this.propFallen[i]) return;
      this.propFallen[i] = fallen ? 1 : 0;
      changed = true;
      const h = prop.type === 'tree' ? 1.5 : 2.5;
      if (fallen) {
        this.q.set(s[at + 4]!, s[at + 5]!, s[at + 6]!, s[at + 7]!).normalize();
        this.base.compose(this.p.set(s[at + 1]!, s[at + 2]!, s[at + 3]!), this.q, this.s.set(1, 1, 1));
      } else this.base.makeTranslation(prop.x, h, prop.z);
      const n = this.propIndex[i]!;
      if (prop.type === 'tree') {
        mat(this.trunk, n, 0);
        mat(this.foliage, n, 2.3);
      } else {
        mat(this.pole, n, 0);
        mat(this.lamp, n, 0);
      }
    });
    this.propDirty = false;
    if (changed) for (const part of [this.trunk, this.foliage, this.pole, this.lamp]) part.mesh.instanceMatrix.needsUpdate = true;
  }

  private updateDebris(s: Float32Array) {
    const mesh = this.debris.mesh;
    let colorDirty = false;
    let top = 0;
    for (let i = 0; i < DEBRIS_MAX; i++) {
      const at = this.layout.debrisAt + i * DEBRIS_STRIDE;
      const chunk = s[at]!;
      if (chunk < 0) continue;
      top = i + 1;
      if (this.debrisChunk[i] !== chunk) {
        this.debrisChunk[i] = chunk;
        mesh.setColorAt(i, this.chunkColors[chunk]!);
        colorDirty = true;
      }
      this.q.set(s[at + 4]!, s[at + 5]!, s[at + 6]!, s[at + 7]!).normalize();
      this.out.compose(this.p.set(s[at + 1]!, s[at + 2]!, s[at + 3]!), this.q, this.s.set(s[at + 8]!, s[at + 9]!, s[at + 10]!));
      mesh.setMatrixAt(i, this.out);
    }
    mesh.count = top;
    mesh.instanceMatrix.needsUpdate = true;
    if (colorDirty) mesh.instanceColor!.needsUpdate = true;
  }

  pedPosition(i: number, s: Float32Array, out: THREE.Vector3) {
    const at = this.layout.pedsAt + i * PED_STRIDE;
    return out.set(s[at]!, 2.15, s[at + 2]!);
  }

  update(snapshot: Float32Array, time: number, dt: number) {
    this.updateCars(snapshot);
    this.updatePeds(snapshot, time, dt);
    this.updateProps(snapshot);
    this.updateDebris(snapshot);
  }
}
