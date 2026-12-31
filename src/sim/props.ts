/** Postes, árvores, bancos, carrinhos: fixos até serem atingidos, depois corpos físicos. */
import type RAPIER from '@dimforge/rapier3d-compat';
import { MAX_FALLEN } from '../shared/constants';
import type { Vec3 } from '../shared/math';
import { PropType, type BlockDef, type PropDef } from '../shared/worldgen';
import { GROUPS, type SimContext } from './context';

/** Meias-medidas e densidade do colisor de cada tipo. */
export const PROP_BODY: Record<PropType, { x: number; y: number; z: number; density: number }> = {
  [PropType.Lamp]: { x: 0.15, y: 2.5, z: 0.15, density: 500 },
  [PropType.Tree]: { x: 0.3, y: 1.6, z: 0.3, density: 250 },
  [PropType.Palm]: { x: 0.25, y: 2.4, z: 0.25, density: 250 },
  [PropType.Sakura]: { x: 0.28, y: 1.4, z: 0.28, density: 250 },
  [PropType.Cypress]: { x: 0.45, y: 2.2, z: 0.45, density: 150 },
  [PropType.Bench]: { x: 1, y: 0.45, z: 0.35, density: 180 },
  [PropType.Cart]: { x: 0.9, y: 0.7, z: 0.55, density: 120 },
  [PropType.Hydrant]: { x: 0.2, y: 0.4, z: 0.2, density: 600 },
  [PropType.Stop]: { x: 1.4, y: 1.25, z: 0.3, density: 140 },
};

/** Id global de um objeto ainda fixo: quarteirão e índice. */
export const propId = (block: number, index: number) => block * 256 + index;

export interface Fallen {
  type: PropType;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  held: boolean;
}

export class Props {
  private fixed = new Map<number, { def: PropDef; collider: RAPIER.Collider }>();
  private blocks = new Map<number, BlockDef>();
  readonly fallen: (Fallen | null)[] = new Array(MAX_FALLEN).fill(null);
  readonly down = new Map<number, Set<number>>();
  private cursor = 0;

  constructor(private ctx: SimContext) {}

  load(def: BlockDef) {
    const { R, world, registry } = this.ctx;
    this.blocks.set(def.key, def);
    const down = this.down.get(def.key);
    def.props.forEach((p, index) => {
      if (down?.has(index)) return;
      const h = PROP_BODY[p.type];
      const id = propId(def.key, index);
      const collider = world.createCollider(
        R.ColliderDesc.cuboid(h.x, h.y, h.z).setTranslation(p.x, h.y, p.z)
          .setRotation({ x: 0, y: Math.sin(p.yaw / 2), z: 0, w: Math.cos(p.yaw / 2) }).setCollisionGroups(GROUPS.static),
      );
      registry.set(collider.handle, { type: 'prop', i: id });
      this.fixed.set(id, { def: p, collider });
    });
  }

  unload(key: number) {
    const def = this.blocks.get(key);
    if (!def) return;
    def.props.forEach((_, index) => {
      const entry = this.fixed.get(propId(key, index));
      if (!entry) return;
      this.ctx.registry.delete(entry.collider.handle);
      this.ctx.world.removeCollider(entry.collider, false);
      this.fixed.delete(propId(key, index));
    });
    this.blocks.delete(key);
  }

  /** Posição de um objeto, esteja fixo (id grande) ou caído (vaga). */
  position(id: number): Vec3 | null {
    if (id < MAX_FALLEN) return this.fallen[id]?.body.translation() ?? null;
    const p = this.fixed.get(id)?.def;
    return p ? { x: p.x, y: PROP_BODY[p.type].y, z: p.z } : null;
  }

  private free(slot: number) {
    const old = this.fallen[slot];
    if (!old) return;
    this.ctx.registry.delete(old.collider.handle);
    this.ctx.world.removeRigidBody(old.body);
    this.fallen[slot] = null;
  }

  /**
   * Converte um objeto fixo em corpo dinâmico e devolve o slot (ou o próprio
   * id, se já estava caído). Sem velocidade, apenas solta.
   */
  topple(id: number, velocity: Vec3 = { x: 0, y: 0, z: 0 }): number | null {
    if (id < MAX_FALLEN) return this.fallen[id] ? id : null;
    const entry = this.fixed.get(id);
    if (!entry) return null;
    const { registry, world, rng, events } = this.ctx;
    const block = Math.floor(id / 256);
    const index = id % 256;
    registry.delete(entry.collider.handle);
    world.removeCollider(entry.collider, true);
    this.fixed.delete(id);
    const set = this.down.get(block) ?? new Set<number>();
    this.down.set(block, set.add(index));
    events.push({ t: 'propDown', block, index });
    const { type, x, z, yaw } = entry.def;
    const slot = this.spawnFallen(type, { x, y: PROP_BODY[type].y + 0.05, z }, { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });
    const body = this.fallen[slot]!.body;
    body.setLinvel({ x: velocity.x * 0.4, y: velocity.y * 0.3, z: velocity.z * 0.4 }, true);
    // Tomba na direção do impacto.
    const s = Math.hypot(velocity.x, velocity.z) || 1;
    const spin = Math.min(4, s * 0.25);
    body.setAngvel({ x: (velocity.z / s) * spin, y: rng.range(-0.5, 0.5), z: (-velocity.x / s) * spin }, true);
    return slot;
  }

  private spawnFallen(type: PropType, pos: Vec3, rotation: { x: number; y: number; z: number; w: number }): number {
    const { R, world, registry } = this.ctx;
    let slot = this.cursor;
    for (let n = 0; n < MAX_FALLEN && this.fallen[slot]?.held; n++) slot = (slot + 1) % MAX_FALLEN;
    this.cursor = (slot + 1) % MAX_FALLEN;
    this.free(slot);
    const h = PROP_BODY[type];
    const body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(pos.x, pos.y, pos.z).setRotation(rotation).setAngularDamping(0.3));
    const collider = world.createCollider(R.ColliderDesc.cuboid(h.x, h.y, h.z).setDensity(h.density).setCollisionGroups(GROUPS.dynamic), body);
    if (type === PropType.Tree || type === PropType.Sakura) {
      world.createCollider(R.ColliderDesc.ball(1.3).setTranslation(0, h.y + 0.6, 0).setDensity(12).setCollisionGroups(GROUPS.dynamic), body);
    }
    registry.set(collider.handle, { type: 'prop', i: slot });
    this.fallen[slot] = { type, body, collider, held: false };
    return slot;
  }

  /** Congela o que está longe (física adaptativa). */
  updateAdaptive(focus: Vec3) {
    for (const f of this.fallen) {
      if (!f) continue;
      const p = f.body.translation();
      const near = Math.hypot(p.x - focus.x, p.z - focus.z) < 100;
      if (f.body.isEnabled() !== near) f.body.setEnabled(near);
    }
  }
}
