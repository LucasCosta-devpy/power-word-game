/** Postes e árvores: fixos até serem atingidos, depois corpos físicos. */
import type RAPIER from '@dimforge/rapier3d-compat';
import type { Vec3 } from '../shared/math';
import type { PropDef } from '../shared/worldgen';
import { GROUPS, type SimContext } from './context';

export interface Prop {
  def: PropDef;
  fixed: RAPIER.Collider | null;
  body: RAPIER.RigidBody | null;
  collider: RAPIER.Collider | null;
}

/** Altura do centro do tronco/poste quando em pé. */
export const PROP_CENTER = { lamp: 2.5, tree: 1.5 } as const;

export class Props {
  readonly list: Prop[] = [];

  constructor(private ctx: SimContext) {
    const { R, world, registry, def } = ctx;
    for (const p of def.props) {
      const h = PROP_CENTER[p.type];
      const r = p.type === 'lamp' ? 0.15 : 0.3;
      const fixed = world.createCollider(R.ColliderDesc.cuboid(r, h, r).setTranslation(p.x, h, p.z).setCollisionGroups(GROUPS.static));
      registry.set(fixed.handle, { type: 'prop', i: p.id });
      this.list.push({ def: p, fixed, body: null, collider: null });
    }
  }

  /** Converte um objeto fixo em corpo dinâmico. Sem velocidade, apenas solta. */
  topple(i: number, velocity: Vec3 = { x: 0, y: 0, z: 0 }): Prop {
    const prop = this.list[i]!;
    if (!prop.fixed) return prop;
    const { R, world, registry, rng } = this.ctx;
    const { type, x, z } = prop.def;
    const h = PROP_CENTER[type];
    const r = type === 'lamp' ? 0.15 : 0.3;
    registry.delete(prop.fixed.handle);
    world.removeCollider(prop.fixed, true);
    prop.fixed = null;
    const body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(x, h + 0.05, z).setAngularDamping(0.3));
    const collider = world.createCollider(R.ColliderDesc.cuboid(r, h, r).setDensity(type === 'lamp' ? 500 : 250).setCollisionGroups(GROUPS.dynamic), body);
    if (type === 'tree') {
      world.createCollider(R.ColliderDesc.ball(1.3).setTranslation(0, 2.2, 0).setDensity(12).setCollisionGroups(GROUPS.dynamic), body);
    }
    registry.set(collider.handle, { type: 'prop', i });
    body.setLinvel({ x: velocity.x * 0.4, y: velocity.y * 0.3, z: velocity.z * 0.4 }, true);
    // Tomba na direção do impacto.
    const s = Math.hypot(velocity.x, velocity.z) || 1;
    const spin = Math.min(4, s * 0.25);
    body.setAngvel({ x: (velocity.z / s) * spin, y: rng.range(-0.5, 0.5), z: (-velocity.x / s) * spin }, true);
    prop.body = body;
    prop.collider = collider;
    return prop;
  }
}
