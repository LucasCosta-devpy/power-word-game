/** Peças comuns aos atores: juntas, instâncias e ciclo de caminhada. */
import * as THREE from 'three';
import type { Kit } from './kit';

/** Matriz montada como uma cadeia de juntas. */
export class Rig {
  readonly m = new THREE.Matrix4();
  private t = new THREE.Matrix4();
  private stack = Array.from({ length: 4 }, () => new THREE.Matrix4());
  private depth = 0;
  from(base: THREE.Matrix4) { this.m.copy(base); return this; }
  push() { this.stack[this.depth++]!.copy(this.m); return this; }
  pop() { this.m.copy(this.stack[--this.depth]!); return this; }
  move(x: number, y: number, z: number) { this.m.multiply(this.t.makeTranslation(x, y, z)); return this; }
  scale(s: number) { this.m.multiply(this.t.makeScale(s, s, s)); return this; }
  rx(a: number) { this.m.multiply(this.t.makeRotationX(a)); return this; }
  ry(a: number) { this.m.multiply(this.t.makeRotationY(a)); return this; }
  rz(a: number) { this.m.multiply(this.t.makeRotationZ(a)); return this; }
}

/** InstancedMesh preenchida do zero a cada quadro: só o que está visível é desenhado. */
export class Batch {
  readonly mesh: THREE.InstancedMesh;
  private n = 0;
  private color = new THREE.Color();
  constructor(scene: THREE.Scene, kit: Kit, max: number, material: THREE.Material) {
    this.mesh = new THREE.InstancedMesh(kit.build(), material, max);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.setColorAt(0, this.color.set(0xffffff));
    this.mesh.count = 0;
    scene.add(this.mesh);
  }
  begin() { this.n = 0; }
  add(matrix: THREE.Matrix4, color = 0xffffff) {
    this.mesh.setMatrixAt(this.n, matrix);
    this.mesh.setColorAt(this.n, this.color.setHex(color));
    this.n++;
  }
  end() {
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
  }
}

export interface Gait { uid: number; x: number; z: number; phase: number; speed: number }

export const gait = (n: number): Gait[] => Array.from({ length: n }, () => ({ uid: 0, x: 0, z: 0, phase: 0, speed: 0 }));

export function walkCycle(g: Gait, uid: number, x: number, z: number, dt: number, cadence: number) {
  if (g.uid !== uid) Object.assign(g, { uid, x, z, phase: uid, speed: 0 });
  if (dt > 0) {
    const speed = Math.min(9, Math.hypot(x - g.x, z - g.z) / dt);
    g.speed += (speed - g.speed) * Math.min(1, dt * 10);
    g.x = x;
    g.z = z;
    g.phase += g.speed * dt * cadence;
  }
  return g;
}
