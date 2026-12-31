import type RAPIER from '@dimforge/rapier3d-compat';
import type { SimEvent } from '../shared/protocol';
import type { Rng } from '../shared/rng';
import type { WorldDef } from '../shared/worldgen';

export type Rapier = typeof RAPIER;

/** Grupos de colisão: 16 bits altos = pertence a, 16 bits baixos = colide com. */
const STATIC = 1;
const DYNAMIC = 2;
const PLAYER = 4;
const HELD = 8;
const groups = (member: number, filter: number) => (member << 16) | filter;
export const GROUPS = {
  static: groups(STATIC, 0xffff),
  dynamic: groups(DYNAMIC, STATIC | DYNAMIC | PLAYER),
  player: groups(PLAYER, STATIC | DYNAMIC),
  /** Recém-arremessado: ignora o próprio herói por um instante. */
  thrown: groups(DYNAMIC, STATIC | DYNAMIC),
  held: groups(HELD, 0),
  staticOnly: groups(0xffff, STATIC),
};

export type EntityType = 'ground' | 'chunk' | 'car' | 'debris' | 'prop';
export interface Entity { type: EntityType; i: number }

export interface SimContext {
  R: Rapier;
  world: RAPIER.World;
  def: WorldDef;
  rng: Rng;
  registry: Map<number, Entity>;
  events: SimEvent[];
}

type Point = { x: number; y: number; z: number };

function query(ctx: SimContext, center: Point, rotation: { x: number; y: number; z: number; w: number }, shape: RAPIER.Shape): Entity[] {
  const out: Entity[] = [];
  ctx.world.intersectionsWithShape(center, rotation, shape, (collider) => {
    const e = ctx.registry.get(collider.handle);
    if (e && e.type !== 'ground') out.push(e);
    return true;
  });
  return out;
}

/** Entidades cujos colisores tocam uma esfera. */
export const queryBall = (ctx: SimContext, center: Point, radius: number) =>
  query(ctx, center, { x: 0, y: 0, z: 0, w: 1 }, new ctx.R.Ball(radius));

/** Entidades dentro de uma caixa girada em torno do eixo vertical. */
export const queryBox = (ctx: SimContext, center: Point, half: Point, yaw: number) =>
  query(ctx, center, { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, new ctx.R.Cuboid(half.x, half.y, half.z));
