import type RAPIER from '@dimforge/rapier3d-compat';
import { DEBRIS_MAX } from '../shared/constants';
import { distance, type Quat, type Vec3 } from '../shared/math';
import { GROUPS, type SimContext } from './context';

export interface DebrisSlot {
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  chunk: number; // -1 = livre
  hx: number; hy: number; hz: number;
  held: boolean;
  /** Arremessado pelo jogador: quebra o que atingir. Escombro comum não. */
  projectile: boolean;
}

/** Acima desta distância o escombro é congelado (física adaptativa). */
const FREEZE_DISTANCE = 100;

/**
 * Pool fixo de corpos: nada é alocado durante o jogo. Quando lota,
 * o escombro mais antigo é reciclado.
 */
export class DebrisPool {
  readonly slots: DebrisSlot[] = [];
  private cursor = 0;

  constructor(private ctx: SimContext) {
    const { R, world, registry } = ctx;
    for (let i = 0; i < DEBRIS_MAX; i++) {
      const body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(0, -50, 0).setLinearDamping(0.05).setAngularDamping(0.2));
      const collider = world.createCollider(R.ColliderDesc.cuboid(0.5, 0.5, 0.5).setDensity(110).setFriction(0.8).setCollisionGroups(GROUPS.dynamic), body);
      body.setEnabled(false);
      registry.set(collider.handle, { type: 'debris', i });
      this.slots.push({ body, collider, chunk: -1, hx: 0.5, hy: 0.5, hz: 0.5, held: false, projectile: false });
    }
  }

  spawn(chunk: number, pos: Vec3, half: Vec3, linvel: Vec3, rotation?: Quat): number {
    let i = this.cursor;
    for (let n = 0; n < DEBRIS_MAX && this.slots[i]!.held; n++) i = (i + 1) % DEBRIS_MAX;
    this.cursor = (i + 1) % DEBRIS_MAX;
    const s = this.slots[i]!;
    const { rng } = this.ctx;
    s.chunk = chunk;
    s.projectile = false;
    s.hx = half.x; s.hy = half.y; s.hz = half.z;
    s.body.setEnabled(true);
    // Folga de 8% para o escombro não nascer interpenetrando os vizinhos.
    s.collider.setHalfExtents({ x: half.x * 0.92, y: half.y * 0.92, z: half.z * 0.92 });
    s.collider.setCollisionGroups(GROUPS.dynamic);
    s.body.recomputeMassPropertiesFromColliders();
    s.body.setTranslation(pos, true);
    s.body.setRotation(rotation ?? { x: 0, y: 0, z: 0, w: 1 }, true);
    s.body.setLinvel(linvel, true);
    s.body.setAngvel({ x: rng.range(-3, 3), y: rng.range(-3, 3), z: rng.range(-3, 3) }, true);
    return i;
  }

  get active(): number {
    let n = 0;
    for (const s of this.slots) if (s.chunk >= 0) n++;
    return n;
  }

  updateAdaptive(focus: Vec3) {
    for (const s of this.slots) {
      if (s.chunk < 0 || s.held) continue;
      const near = distance(s.body.translation(), focus) < FREEZE_DISTANCE;
      if (s.body.isEnabled() !== near) s.body.setEnabled(near);
    }
  }
}
