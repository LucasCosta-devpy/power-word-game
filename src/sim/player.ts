/** Herói: movimento, voo e superforça. */
import type RAPIER from '@dimforge/rapier3d-compat';
import { FORMS, FormId, type Form } from '../shared/forms';
import { CEILING, PLAYER_FEET, PLAYER_HALF_HEIGHT, PLAYER_RADIUS } from '../shared/constants';
import { add, clamp, distance, length, lerp, normalize, scale, sub, yawQuat, lerpAngle, type Quat, type Vec3 } from '../shared/math';
import { Hint, PlayerMode, type InputState } from '../shared/protocol';
import type { Pedestrians } from './pedestrians';
import { GROUPS, queryBall, type SimContext } from './context';
import type { DebrisPool } from './debris';
import type { Props } from './props';
import type { Vehicles } from './vehicles';

export type HoldRef = { type: 'car' | 'debris' | 'prop' | 'ped'; i: number };

export interface PlayerHost {
  people: Pick<Pedestrians, 'grabbable' | 'grab' | 'carry' | 'drop'>;
  debris: DebrisPool;
  vehicles: Vehicles;
  props: Props;
  impact(center: Vec3, radius: number, power: number, dir: Vec3): void;
  shockwave(center: Vec3, radius: number, power: number): void;
  sweep(pos: Vec3, vel: Vec3, radius: number): number;
  /** Poder do avatar na tecla V; devolve o fim do raio, se houver um. */
  primary(form: FormId, from: Vec3, dir: Vec3, dt: number): Vec3 | null;
  secondary(form: FormId, from: Vec3, dir: Vec3): void;
  ultimate(form: FormId, from: Vec3, dir: Vec3): void;
  notifyPower(at: Vec3, radius: number): void;
  riderThrown(x: number, z: number): void;
}

const WALK = 7;
const RUN = 14;
const SUPER_WALK = 38;
const SUPER_RUN = 75;
const FLY = 24;
const BOOST = 60;
const SUPER_FLY = 100;
const SUPER_BOOST = 240;
/** Teto de velocidade: acima disso o mundo não carrega a tempo. */
const TOP_SPEED = 420;
/** A partir daqui o voo rompe a barreira do som. */
const SOUND = 90;
const GRAVITY = 28;

export class Player {
  pos: Vec3;
  vel: Vec3 = { x: 0, y: 0, z: 0 };
  yaw: number;
  mode = PlayerMode.Air;
  health = 100;
  energy = 100;
  holding: HoldRef | null = null;
  charge = 0;
  punchAnim = 0;
  hint = Hint.None;
  turbo = false;
  /** Fração da gravidade: menor na Lua. */
  gravity = 1;
  /** Segundos em que o embalo do estilingue manda mais que os pés. */
  private launched = 0;
  /** Nadando: anda devagar. */
  wading = false;
  beaming = false;
  beamEnd: Vec3 = { x: 0, y: 0, z: 0 };
  form: Form = FORMS[0]!;
  private transformWait = 0;
  private slamFrom = 0;
  private boomed = false;
  private dustWait = 0;
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  private controller: RAPIER.KinematicCharacterController;
  private charging = false;
  private cooldown = 0;
  private combo = 0;
  private comboTimer = 0;
  private holdTime = 0;
  private holdFrom: Vec3 = { x: 0, y: 0, z: 0 };
  private slamDelay = 0;
  private sinceHurt = 10;
  private thrown: { collider: RAPIER.Collider; time: number }[] = [];

  constructor(private ctx: SimContext, private host: PlayerHost, start: { x: number; y: number; z: number; yaw: number }) {
    const { R, world } = ctx;
    this.pos = { x: start.x, y: start.y, z: start.z };
    this.yaw = start.yaw;
    this.body = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(start.x, start.y, start.z));
    this.collider = world.createCollider(R.ColliderDesc.capsule(PLAYER_HALF_HEIGHT, PLAYER_RADIUS).setCollisionGroups(GROUPS.player), this.body);
    this.controller = world.createCharacterController(0.04);
    this.controller.enableAutostep(0.6, 0.2, true);
    this.controller.enableSnapToGround(0.3);
    this.controller.setApplyImpulsesToDynamicBodies(true);
    this.controller.setCharacterMass(220);
  }

  /** Troca de avatar pelo Núcleo Prisma. */
  transform(id: number) {
    const form = FORMS[id];
    if (!form || form === this.form || this.transformWait > 0 || this.mode === PlayerMode.Slam) return;
    this.transformWait = 0.8;
    this.form = form;
    if (!form.flies && this.mode === PlayerMode.Flying) this.mode = PlayerMode.Air;
    if (form.id === FormId.Faisca) this.turbo = false;
    this.ctx.events.push({ t: 'fx', kind: 'portal', x: this.pos.x, y: this.pos.y, z: this.pos.z, s: form.size });
    this.ctx.events.push({ t: 'toast', text: `${form.name}: ${form.title}` });
    this.host.notifyPower(this.pos, 26);
  }

  /** Arremessa o próprio herói (estilingue). */
  launch(velocity: Vec3) {
    this.vel = { ...velocity };
    this.mode = PlayerMode.Air;
    this.launched = 1;
  }

  hurt(amount: number) {
    this.health = Math.max(0, this.health - amount * this.form.armor);
    this.sinceHurt = 0;
  }

  teleport(p: Vec3) {
    this.pos = { ...p };
    this.vel = { x: 0, y: 0, z: 0 };
    this.body.setTranslation(p, true);
    this.body.setNextKinematicTranslation(p);
  }

  private heldBody(ref: HoldRef): { body: RAPIER.RigidBody; collider: RAPIER.Collider; half: number } {
    if (ref.type === 'car') {
      const c = this.host.vehicles.slots[ref.i]!;
      return { body: c.body, collider: c.collider, half: c.half.y };
    }
    if (ref.type === 'debris') {
      const d = this.host.debris.slots[ref.i]!;
      return { body: d.body, collider: d.collider, half: d.hy };
    }
    const p = this.host.props.fallen[ref.i]!;
    return { body: p.body, collider: p.collider, half: 0.4 };
  }

  /** Objeto mais próximo que pode ser levantado; carros têm prioridade. */
  findGrabbable(yaw = this.yaw): HoldRef | null {
    const forward = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
    const center = add(this.pos, scale(forward, 1.5));
    let best: HoldRef | null = null;
    let bestScore = Infinity;
    for (const e of queryBall(this.ctx, center, 3.6)) {
      if (e.type === 'chunk' || e.type === 'ground') continue;
      let at: Vec3;
      let bias = 0;
      if (e.type === 'car') {
        const car = this.host.vehicles.slots[e.i];
        if (!car) continue;
        at = car.body.translation();
      } else if (e.type === 'debris') {
        at = this.host.debris.slots[e.i]!.body.translation();
        bias = 2;
      } else {
        const p = this.host.props.position(e.i);
        if (!p) continue;
        at = p;
        bias = 2.5;
      }
      const score = distance(at, this.pos) + bias;
      if (score < bestScore) { bestScore = score; best = { type: e.type, i: e.i }; }
    }
    const person = this.host.people.grabbable(add(this.pos, scale(forward, 0.8)));
    if (person && person.distance - 0.8 < bestScore) return { type: 'ped', i: person.slot };
    return best;
  }

  private grab(ref: HoldRef) {
    const { R } = this.ctx;
    if (ref.type === 'ped') {
      if (!this.host.people.grab(ref.i)) return;
      this.holding = ref;
      this.host.notifyPower(this.pos, 14);
      return;
    }
    if (ref.type === 'car') {
      const car = this.host.vehicles.slots[ref.i]!;
      if (car.rider) this.host.riderThrown(car.body.translation().x + 1, car.body.translation().z);
      car.rider = false;
      this.host.vehicles.wake(ref.i);
      car.held = true;
    } else if (ref.type === 'prop') {
      const slot = this.host.props.topple(ref.i);
      if (slot === null) return;
      ref = { type: 'prop', i: slot };
      this.host.props.fallen[slot]!.held = true;
    } else {
      const d = this.host.debris.slots[ref.i]!;
      d.held = true;
      d.body.setEnabled(true);
    }
    const h = this.heldBody(ref);
    this.holdFrom = { ...h.body.translation() };
    this.holdTime = 0;
    h.body.setBodyType(R.RigidBodyType.KinematicPositionBased, true);
    for (let i = 0; i < h.body.numColliders(); i++) h.body.collider(i).setCollisionGroups(GROUPS.held);
    this.holding = ref;
    this.host.notifyPower(this.pos, ref.type === 'car' ? 24 : 10);
  }

  private release(linvel: Vec3, spin: number) {
    const ref = this.holding;
    if (!ref) return;
    if (ref.type === 'ped') {
      this.host.people.drop(ref.i, linvel);
      this.holding = null;
      this.charging = false;
      this.charge = 0;
      return;
    }
    const { R, rng } = this.ctx;
    const h = this.heldBody(ref);
    h.body.setBodyType(R.RigidBodyType.Dynamic, true);
    for (let i = 0; i < h.body.numColliders(); i++) {
      const c = h.body.collider(i);
      c.setCollisionGroups(GROUPS.thrown);
      this.thrown.push({ collider: c, time: 0.5 });
    }
    h.body.enableCcd(true);
    h.body.setLinvel(linvel, true);
    h.body.setAngvel({ x: rng.range(-spin, spin), y: rng.range(-spin, spin), z: rng.range(-spin, spin) }, true);
    if (ref.type === 'car') {
      const car = this.host.vehicles.slots[ref.i]!;
      car.held = false;
      car.prevVel = { ...linvel };
      car.missile = length(linvel) > 14;
    } else if (ref.type === 'prop') this.host.props.fallen[ref.i]!.held = false;
    else {
      const d = this.host.debris.slots[ref.i]!;
      d.held = false;
      d.projectile = length(linvel) > 17;
    }
    this.holding = null;
    this.charging = false;
    this.charge = 0;
  }

  private throwHeld(input: InputState) {
    const from = this.holding!.type === 'ped' ? this.pos : this.heldBody(this.holding!).body.translation();
    // Mira: raio da câmera, começando à frente do herói.
    const d = normalize(input.aimDir);
    const skip = Math.max(0, (this.pos.x - input.aimOrigin.x) * d.x + (this.pos.y - input.aimOrigin.y) * d.y + (this.pos.z - input.aimOrigin.z) * d.z) + 1;
    const origin = add(input.aimOrigin, scale(d, skip));
    const hit = this.ctx.world.castRay(new this.ctx.R.Ray(origin, d), 160, true, undefined, undefined, this.collider);
    const target = add(origin, scale(d, hit ? hit.timeOfImpact : 90));
    const speed = 24 + 34 * this.charge;
    const to = sub(target, from);
    const velocity = scale(normalize(to), speed);
    // Compensa a queda da gravidade até o alvo.
    velocity.y += Math.min(14, 10 * (length(to) / speed));
    this.energy = Math.max(0, this.energy - 6 - 8 * this.charge);
    this.release(velocity, 2.5);
    this.punchAnim = 1;
  }

  private punch(input: InputState) {
    this.cooldown = 0.32;
    this.combo = this.comboTimer > 0 ? this.combo + 1 : 1;
    this.comboTimer = 0.9;
    const finisher = this.combo >= 3;
    if (finisher) this.combo = 0;
    this.punchAnim = 1;
    this.energy = Math.max(0, this.energy - (finisher ? 8 : 3));
    const aim = normalize(input.aimDir);
    // Golpe na direção da mira, com a inclinação limitada.
    const dir = normalize({ x: aim.x, y: clamp(aim.y, -0.7, 0.8), z: aim.z });
    this.yaw = Math.atan2(dir.x, dir.z);
    const center = add(this.pos, add(scale(dir, 1.5), { x: 0, y: 0.3, z: 0 }));
    const { reach, force, size } = this.form;
    // O gigante golpeia mais longe e mais alto.
    center.x += dir.x * (size - 1) * 1.2;
    center.z += dir.z * (size - 1) * 1.2;
    center.y += (size - 1) * 0.8;
    this.host.impact(center, (finisher ? 2.6 : 1.7) * reach, (finisher ? 16 : 8) * force, dir);
    if (finisher) this.host.shockwave(add(center, scale(dir, 1)), 3.5 * reach, 5 * force);
  }

  private special(input: InputState, dt: number) {
    if (input.speedPressed && this.form.id !== FormId.Faisca) {
      this.turbo = !this.turbo;
      this.ctx.events.push({ t: 'toast', text: this.turbo ? 'Supervelocidade ligada' : 'Supervelocidade desligada' });
      if (this.turbo) this.ctx.events.push({ t: 'fx', kind: 'spark', x: this.pos.x, y: this.pos.y, z: this.pos.z, s: 1 });
    }
    const aim = normalize(input.aimDir);
    // Os dois poderes partem da cabeça e miram onde a câmera aponta.
    const eyes = { x: this.pos.x, y: this.pos.y - PLAYER_FEET + 1.85 * this.form.size, z: this.pos.z };
    const skip = Math.max(0, (eyes.x - input.aimOrigin.x) * aim.x + (eyes.y - input.aimOrigin.y) * aim.y + (eyes.z - input.aimOrigin.z) * aim.z) + 1;
    const target = add(input.aimOrigin, scale(aim, skip + 60));
    const dir = normalize(sub(target, eyes));

    this.beaming = false;
    if (input.beamHeld && !this.holding) {
      this.yaw = lerpAngle(this.yaw, Math.atan2(aim.x, aim.z), 0.4);
      const end = this.host.primary(this.form.id, eyes, dir, dt);
      if (end) {
        this.beaming = true;
        this.beamEnd = end;
      }
    }
    if (input.breathPressed) {
      this.yaw = Math.atan2(aim.x, aim.z);
      this.host.secondary(this.form.id, eyes, dir);
    }
    if (input.ultimatePressed) {
      this.yaw = Math.atan2(aim.x, aim.z);
      this.host.ultimate(this.form.id, eyes, dir);
    }
  }

  private powers(input: InputState, dt: number) {
    this.cooldown -= dt;
    this.comboTimer -= dt;
    this.punchAnim = Math.max(0, this.punchAnim - dt * 4);

    if (input.grabPressed) {
      if (this.holding) this.release(this.vel, 0.5);
      else {
        const yaw = Math.atan2(input.aimDir.x, input.aimDir.z);
        const ref = this.findGrabbable(yaw);
        if (ref) {
          this.yaw = yaw;
          this.grab(ref);
        }
      }
    }
    if (this.holding) {
      if (input.attackPressed) this.charging = true;
      if (this.charging) this.charge = Math.min(1, this.charge + dt / 1.1);
      if (this.charging && input.attackReleased) this.throwHeld(input);
    } else if ((input.attackPressed || input.attackHeld) && this.cooldown <= 0 && this.energy >= 3 && this.mode !== PlayerMode.Slam) {
      // Segurar não repete logo após um arremesso: exige novo clique.
      if (input.attackPressed || this.combo > 0) this.punch(input);
    }
    if (input.slamPressed && this.mode !== PlayerMode.Slam && this.energy >= 20 && !this.holding) {
      this.energy -= 20;
      const grounded = this.mode === PlayerMode.Ground;
      this.mode = PlayerMode.Slam;
      this.slamFrom = this.pos.y;
      this.slamDelay = grounded ? 0.3 : 0.08;
      this.vel = { x: 0, y: grounded ? 15 : 3, z: 0 };
    }
  }

  private move(input: InputState, dt: number) {
    const aim = normalize(input.aimDir);
    const camYaw = Math.atan2(aim.x, aim.z);
    const fwd = { x: Math.sin(camYaw), z: Math.cos(camYaw) };
    const right = { x: -fwd.z, z: fwd.x };
    let wx = fwd.x * input.moveZ + right.x * input.moveX;
    let wz = fwd.z * input.moveZ + right.z * input.moveX;
    const wl = Math.hypot(wx, wz);
    if (wl > 1) { wx /= wl; wz /= wl; }

    if (input.flyPressed && !this.form.flies) this.ctx.events.push({ t: 'toast', text: `${this.form.name} não voa. Aperte T para trocar de avatar.` });
    if (input.flyPressed && this.form.flies && this.mode !== PlayerMode.Slam) {
      if (this.mode === PlayerMode.Flying) this.mode = PlayerMode.Air;
      else {
        if (this.mode === PlayerMode.Ground) {
          this.vel.y = 11;
          this.ctx.events.push({ t: 'fx', kind: 'shockwave', x: this.pos.x, y: this.pos.y - PLAYER_FEET + 0.1, z: this.pos.z, s: 1 });
          this.host.notifyPower(this.pos, 22);
        }
        this.mode = PlayerMode.Flying;
      }
    }

    if (this.mode === PlayerMode.Flying) {
      const boosting = input.sprint && this.energy > 1 && (wl > 0 || input.up || input.down);
      if (boosting) this.energy = Math.max(0, this.energy - 7 * dt);
      const speed = Math.min(TOP_SPEED, (this.turbo ? (boosting ? SUPER_BOOST : SUPER_FLY) : boosting ? BOOST : FLY) * this.form.fly * input.boost);
      // Longe do chão a subida acelera, para alcançar o espaço em poucos segundos.
      const climb = 1 + clamp((this.pos.y - 40) / 80, 0, 2.5);
      // Para frente, voa para onde a câmera olha.
      const flat = Math.hypot(aim.x, aim.z);
      const target = {
        x: (input.moveZ > 0 ? aim.x * input.moveZ : fwd.x * input.moveZ) + right.x * input.moveX,
        y: (input.moveZ > 0 ? aim.y * input.moveZ : 0) + (input.up ? 1 : 0) - (input.down ? 1 : 0),
        z: (input.moveZ > 0 ? aim.z * input.moveZ : fwd.z * input.moveZ) + right.z * input.moveX,
      };
      const tl = Math.max(1, length(target));
      const k = 1 - Math.exp(-4 * dt);
      this.vel.x = lerp(this.vel.x, (target.x / tl) * speed, k);
      this.vel.y = lerp(this.vel.y, (target.y / tl) * Math.min(TOP_SPEED, speed * climb), k);
      this.vel.z = lerp(this.vel.z, (target.z / tl) * speed, k);
      if (flat > 0.01 && (wl > 0 || length(this.vel) > 6)) this.yaw = lerpAngle(this.yaw, camYaw, 0.2);
    } else if (this.mode === PlayerMode.Slam) {
      const before = this.slamDelay;
      this.slamDelay -= dt;
      if (this.slamDelay > 0) this.vel.y -= GRAVITY * this.gravity * dt;
      else if (before > 0) this.vel = { x: fwd.x * 4, y: -58 - Math.min(110, this.pos.y * 0.6), z: fwd.z * 4 };
    } else {
      const grounded = this.mode === PlayerMode.Ground;
      // Andando devagar a marcha não muda nada: só a corrida e a supervelocidade.
      const gear = Math.min(input.boost, 2.5);
      const speed = (this.turbo ? (input.sprint ? SUPER_RUN : SUPER_WALK) * gear : (input.sprint ? RUN * gear : WALK) * this.form.speed) * (this.wading ? 0.45 : 1);
      if (this.turbo && wl > 0.1) this.energy = Math.max(0, this.energy - (input.sprint ? 14 : 11) * dt);
      this.launched = grounded && this.vel.y <= 0 ? 0 : this.launched - dt;
      const k = this.launched > 0 ? 0 : 1 - Math.exp(-(grounded ? (this.turbo ? 7 : 14) : 2.5) * dt);
      this.vel.x = lerp(this.vel.x, wx * speed, k);
      this.vel.z = lerp(this.vel.z, wz * speed, k);
      this.vel.y = Math.max(-60, this.vel.y - GRAVITY * this.gravity * dt);
      if (grounded && input.jumpPressed) { this.vel.y = 13 * this.form.jump; this.mode = PlayerMode.Air; }
      if (wl > 0.1) this.yaw = lerpAngle(this.yaw, Math.atan2(wx, wz), 0.25);
    }
  }

  private collide(dt: number) {
    const speed = length(this.vel);
    if (speed > 22) {
      // Atravessa paredes em alta velocidade, perdendo um pouco de embalo.
      const broken = this.host.sweep(this.pos, this.vel, (this.holding ? 2.2 : 1.1) * this.form.reach);
      if (broken > 0) this.vel = scale(this.vel, Math.max(0.6, Math.pow(0.95, broken)));
    }
    const fast = length(this.vel);
    if (fast > SOUND && !this.boomed) {
      this.boomed = true;
      this.ctx.events.push({ t: 'fx', kind: 'boom', x: this.pos.x, y: this.pos.y, z: this.pos.z, s: 1 });
      this.host.notifyPower(this.pos, 60);
    } else if (fast < SOUND * 0.7) this.boomed = false;
    this.dustWait -= dt;
    if (this.mode === PlayerMode.Ground && fast > 22 && this.dustWait <= 0) {
      this.dustWait = 0.08;
      this.ctx.events.push({ t: 'fx', kind: 'dust', x: this.pos.x, y: this.pos.y - PLAYER_FEET + 0.3, z: this.pos.z, s: 0.4 });
    }
    const desired = scale(this.vel, dt);
    this.controller.computeColliderMovement(this.collider, desired, undefined, GROUPS.player);
    const m = this.controller.computedMovement();
    const grounded = this.controller.computedGrounded();
    const fallSpeed = -this.vel.y;
    const next = {
      x: this.pos.x + m.x,
      y: clamp(this.pos.y + m.y, PLAYER_FEET, CEILING),
      z: this.pos.z + m.z,
    };
    const onGround = grounded || next.y <= PLAYER_FEET + 0.01;
    // Anula a velocidade nos eixos bloqueados.
    if (Math.abs(m.x) < Math.abs(desired.x) * 0.4) this.vel.x *= 0.5;
    if (Math.abs(m.z) < Math.abs(desired.z) * 0.4) this.vel.z *= 0.5;
    if (this.vel.y > 0 && m.y < desired.y * 0.4) this.vel.y = 0;
    this.pos = next;
    this.body.setNextKinematicTranslation(next);

    const feet = { x: next.x, y: next.y - PLAYER_FEET + 0.2, z: next.z };
    if (this.mode === PlayerMode.Slam) {
      if (onGround && this.slamDelay <= 0) {
        // Quanto mais alto o mergulho, maior a cratera.
        const drop = Math.max(0, this.slamFrom - feet.y);
        this.host.shockwave(feet, 9 + Math.min(11, drop / 14), 16 + Math.min(10, drop / 25));
        this.mode = PlayerMode.Ground;
        this.vel = { x: 0, y: 0, z: 0 };
      }
      return;
    }
    if (onGround && this.vel.y <= 0.5) {
      if (this.mode !== PlayerMode.Ground && fallSpeed > 23) {
        this.host.shockwave(feet, Math.min(16, 3 + (fallSpeed - 23) * 0.14), Math.min(24, 6 + fallSpeed * 0.18));
      } else if (this.mode === PlayerMode.Air && fallSpeed > 12) {
        this.ctx.events.push({ t: 'fx', kind: 'dust', x: feet.x, y: feet.y, z: feet.z, s: 1.5 });
      }
      if (this.mode !== PlayerMode.Flying || fallSpeed > 4) {
        this.mode = PlayerMode.Ground;
        this.vel.y = -1;
      } else this.vel.y = 0;
    } else if (this.mode === PlayerMode.Ground) {
      this.mode = PlayerMode.Air;
    }
  }

  private carry(dt: number) {
    if (!this.holding) return;
    if (this.holding.type === 'ped') {
      this.host.people.carry(this.holding.i, this.pos.x + Math.sin(this.yaw) * 0.6, this.pos.y - PLAYER_FEET + 0.35, this.pos.z + Math.cos(this.yaw) * 0.6, this.yaw + Math.PI);
      return;
    }
    const h = this.heldBody(this.holding);
    this.holdTime = Math.min(1, this.holdTime + dt * 3);
    const t = this.holdTime * this.holdTime * (3 - 2 * this.holdTime);
    const above = { x: this.pos.x, y: this.pos.y + 1.2 + h.half, z: this.pos.z };
    h.body.setNextKinematicTranslation({
      x: lerp(this.holdFrom.x, above.x, t), y: lerp(this.holdFrom.y, above.y, t), z: lerp(this.holdFrom.z, above.z, t),
    });
    let rotation: Quat = yawQuat(this.yaw);
    if (this.holding.type === 'prop') {
      // Postes e árvores são carregados deitados.
      const s = Math.SQRT1_2;
      const half = this.yaw / 2;
      rotation = { x: s * Math.cos(half), y: s * Math.sin(half), z: -s * Math.sin(half), w: s * Math.cos(half) };
    }
    h.body.setNextKinematicRotation(rotation);
  }

  update(input: InputState, dt: number) {
    this.sinceHurt += dt;
    this.transformWait -= dt;
    if (this.health <= 0) {
      this.release({ x: 0, y: 0, z: 0 }, 0);
      this.health = 100;
      this.ctx.events.push({ t: 'toast', text: 'Você foi nocauteado, mas a regeneração trouxe você de volta.' });
    }
    if (this.sinceHurt > 4) this.health = Math.min(100, this.health + 4 * dt);
    this.energy = Math.min(100, this.energy + 11 * dt);

    for (let i = this.thrown.length - 1; i >= 0; i--) {
      const t = this.thrown[i]!;
      if ((t.time -= dt) <= 0) {
        if (t.collider.isValid() && t.collider.collisionGroups() === GROUPS.thrown) t.collider.setCollisionGroups(GROUPS.dynamic);
        this.thrown.splice(i, 1);
      }
    }

    this.powers(input, dt);
    this.special(input, dt);
    this.move(input, dt);
    this.collide(dt);
    this.carry(dt);
    this.hint = this.holding ? Hint.Throw : this.findGrabbable(Math.atan2(input.aimDir.x, input.aimDir.z)) ? Hint.Grab : Hint.None;
  }
}
