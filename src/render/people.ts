/** Pessoas: modelos por idade e aparência, caminhada, atividades e gestos. */
import * as THREE from 'three';
import { MAX_PEDS } from '../shared/constants';
import { clamp } from '../shared/math';
import { Gesture, H, PEDS_AT, PED_STRIDE, PedState, Role } from '../shared/protocol';
import { findPerson, lookOf, type Look } from '../shared/society';
import { FIXED, K, Kit, kitMaterial, type Ring } from './kit';
import { Batch, Rig, gait, walkCycle } from './rig';

const F = FIXED;
const WHITE = 0xffffff;
const ringY = (list: [number, number, number, number?][]): Ring[] => list.map(([y, a, b, z]) => ({ at: [0, y, z ?? 0], a, b }));
const ball = (k: Kit, x: number, y: number, z: number, r: number, color: number, kind: number, sx = 1, sy = 1, sz = 1) =>
  k.add(new THREE.SphereGeometry(r, 10, 8).scale(sx, sy, sz).translate(x, y, z), color, kind);

/** Peças com pivô: coxa no quadril, canela no joelho, braço no ombro. */
function kits() {
  const torso = new Kit().loft('y', ringY([[0.92, 0.16, 0.11], [1.1, 0.17, 0.118], [1.3, 0.24, 0.145], [1.43, 0.235, 0.13], [1.51, 0.14, 0.1], [1.54, 0.06, 0.06]]), WHITE, K.cloth, 14, 2.6);
  const torsoF = new Kit().loft('y', ringY([[0.92, 0.165, 0.11], [1.06, 0.13, 0.095], [1.25, 0.19, 0.14, 0.015], [1.34, 0.19, 0.135, 0.01], [1.45, 0.19, 0.11], [1.53, 0.06, 0.055]]), WHITE, K.cloth, 14, 2.4);
  const hips = new Kit().loft('y', ringY([[0.8, 0.14, 0.1], [0.87, 0.19, 0.125], [0.95, 0.175, 0.118]]), WHITE, K.cloth, 14, 2.6);
  const skirt = new Kit().loft('y', ringY([[0.56, 0.26, 0.2], [0.72, 0.225, 0.165], [0.9, 0.172, 0.12], [0.97, 0.145, 0.102]]), WHITE, K.cloth, 16, 2.2);

  const head = new Kit();
  head.add(new THREE.CylinderGeometry(0.058, 0.07, 0.12, 9).translate(0, 1.55, 0), WHITE, K.skin);
  head.loft('y', ringY([[1.57, 0.05, 0.055, 0.02], [1.61, 0.115, 0.115, 0.012], [1.69, 0.158, 0.152], [1.79, 0.162, 0.158], [1.87, 0.13, 0.132], [1.91, 0.06, 0.065]]), WHITE, K.skin, 18, 2.2);
  for (const s of [-1, 1]) {
    ball(head, s * 0.058, 1.738, 0.138, 0.033, 0xfdfbf7, K.plain + F, 1, 1.05, 0.55);
    ball(head, s * 0.056, 1.736, 0.158, 0.019, 0x2a1d16, K.plain + F, 1, 1.1, 0.5);
    ball(head, s * 0.05, 1.744, 0.168, 0.0055, 0xffffff, K.glow + F);
    head.box(s * 0.062, 1.79, 0.148, 0.062, 0.014, 0.016, 0x3a2a20, K.plain + F);
    ball(head, s * 0.16, 1.72, 0, 0.034, WHITE, K.skin, 0.6, 1.1, 1);
    ball(head, s * 0.09, 1.672, 0.135, 0.022, 0xe89088, K.plain + F, 1, 0.65, 0.3);
  }
  ball(head, 0, 1.698, 0.162, 0.022, WHITE, K.skin, 0.85, 1.1, 1);
  head.box(0, 1.645, 0.143, 0.05, 0.013, 0.012, 0x9c3f3f, K.plain + F);
  for (const s of [-1, 1]) head.box(s * 0.03, 1.652, 0.14, 0.014, 0.012, 0.012, 0x9c3f3f, K.plain + F);

  const cap = (rings: [number, number, number, number?][]) => new Kit().loft('y', ringY(rings), WHITE, K.plain, 18, 2.2);
  const short = cap([[1.775, 0.172, 0.168, -0.014], [1.85, 0.165, 0.168, -0.008], [1.915, 0.11, 0.12], [1.938, 0.03, 0.04, 0.01]]);
  short.box(0.02, 1.868, 0.125, 0.2, 0.04, 0.07, WHITE, K.plain);
  const long = cap([[1.44, 0.15, 0.055, -0.115], [1.6, 0.19, 0.095, -0.085], [1.75, 0.185, 0.16, -0.035], [1.86, 0.162, 0.168, -0.008], [1.92, 0.1, 0.11], [1.945, 0.02, 0.03]]);
  long.box(0, 1.865, 0.13, 0.25, 0.05, 0.05, WHITE, K.plain);
  const bun = cap([[1.775, 0.17, 0.165, -0.014], [1.86, 0.158, 0.162, -0.008], [1.925, 0.09, 0.1], [1.94, 0.02, 0.03]]);
  ball(bun, 0, 1.93, -0.09, 0.085, WHITE, K.plain);
  const afro = new Kit();
  ball(afro, 0, 1.87, -0.025, 0.21, WHITE, K.plain, 1.05, 0.9, 0.95);
  for (const s of [-1, 1]) ball(afro, s * 0.13, 1.79, -0.04, 0.11, WHITE, K.plain);
  const tail = cap([[1.775, 0.17, 0.165, -0.014], [1.86, 0.162, 0.166, -0.008], [1.925, 0.09, 0.1], [1.94, 0.02, 0.03]]);
  tail.loft('y', [[1.45, 0.025, 0.02, -0.23], [1.62, 0.062, 0.055, -0.225], [1.8, 0.05, 0.045, -0.175]].map(([y, a, b, z]) => ({ at: [0, y!, z!], a: a!, b: b! })), WHITE, K.plain, 10);

  const glasses = new Kit();
  for (const s of [-1, 1]) {
    glasses.add(new THREE.TorusGeometry(0.043, 0.007, 5, 14).translate(s * 0.059, 1.737, 0.176), 0x20232a, K.plain + F);
    glasses.box(s * 0.135, 1.742, 0.09, 0.008, 0.008, 0.17, 0x20232a, K.plain + F);
  }
  glasses.box(0, 1.742, 0.18, 0.035, 0.008, 0.008, 0x20232a, K.plain + F);
  const hat = new Kit().loft('y', ringY([[1.82, 0.178, 0.178, -0.008], [1.9, 0.16, 0.162, -0.006], [1.955, 0.06, 0.07]]), WHITE, K.cloth, 16);
  hat.box(0, 1.828, 0.2, 0.2, 0.022, 0.13, WHITE, K.cloth);
  const backpack = new Kit().loft('y', ringY([[1.02, 0.11, 0.05, -0.17], [1.16, 0.165, 0.095, -0.2], [1.4, 0.15, 0.085, -0.19], [1.47, 0.07, 0.04, -0.16]]), WHITE, K.cloth, 12, 3.4);
  for (const s of [-1, 1]) backpack.box(s * 0.11, 1.32, 0.135, 0.035, 0.34, 0.02, 0x2a2d36, K.cloth + F);
  const helmet = new Kit().add(new THREE.SphereGeometry(0.235, 16, 12).translate(0, 1.76, 0), 0xf4f6f8, K.paint + F);
  helmet.add(new THREE.SphereGeometry(0.19, 14, 10).scale(1, 0.8, 0.5).translate(0, 1.76, 0.165), 0x1c3350, K.darkGlass + F);
  const tank = new Kit().box(0, 1.27, -0.23, 0.34, 0.5, 0.2, 0xe8ebee, K.paint + F);
  const cane = new Kit().box(0, -0.98, 0.04, 0.032, 0.72, 0.032, 0x6b4a2a, K.plain + F).box(0, -0.62, 0.075, 0.035, 0.035, 0.11, 0x3a2a18, K.plain + F);

  const thigh = new Kit().loft('y', ringY([[-0.45, 0.064, 0.066], [-0.2, 0.086, 0.09], [0, 0.1, 0.108], [0.04, 0.05, 0.05]]), WHITE, K.cloth, 12);
  const shin = new Kit().loft('y', ringY([[-0.36, 0.05, 0.053], [-0.16, 0.07, 0.074], [0.02, 0.066, 0.068], [0.05, 0.035, 0.035]]), WHITE, K.cloth, 12);
  const shoe = new Kit().loft('z', [[-0.085, 0.05, 0.04], [-0.02, 0.078, 0.06], [0.08, 0.075, 0.05], [0.17, 0.052, 0.032]].map(([z, a, b]) => ({ at: [0, -0.4, z!], a: a!, b: b! })), WHITE, K.plain, 12, 2.8);
  shoe.box(0, -0.448, 0.04, 0.14, 0.022, 0.25, 0xe9e6df, K.plain + F);
  const sleeve = new Kit().loft('y', ringY([[-0.28, 0.05, 0.05], [-0.1, 0.066, 0.068], [0.02, 0.078, 0.078], [0.07, 0.035, 0.035]]), WHITE, K.cloth, 12);
  const forearm = new Kit().loft('y', ringY([[-0.53, 0.034, 0.03], [-0.34, 0.052, 0.05], [-0.26, 0.048, 0.048]]), WHITE, K.skin, 10);
  forearm.loft('y', ringY([[-0.66, 0.022, 0.016], [-0.62, 0.042, 0.028], [-0.56, 0.046, 0.03], [-0.53, 0.032, 0.026]]), WHITE, K.skin, 10);
  ball(forearm, 0, -0.575, 0.032, 0.018, WHITE, K.skin, 1, 1.6, 1);
  const phone = new Kit().box(0, -0.6, 0.06, 0.085, 0.155, 0.02, 0x1d232e, K.darkGlass + F).box(0, -0.6, 0.072, 0.068, 0.13, 0.004, 0x8fd2ff, K.glow + F);

  const belly = new Kit().add(new THREE.SphereGeometry(0.15, 14, 10).scale(1, 1.15, 0.95).translate(0, 1.11, 0.08), WHITE, K.cloth);
  const baby = new Kit().add(new THREE.SphereGeometry(0.1, 12, 9).scale(1.5, 0.9, 0.9).translate(-0.03, 1.19, 0.25), 0xbfe3f5, K.cloth + F);
  baby.add(new THREE.SphereGeometry(0.075, 12, 9).translate(0.13, 1.25, 0.26), 0xf0c8a8, K.skin + F);

  return { belly, baby, torso, torsoF, hips, skirt, head, short, long, bun, afro, tail, glasses, hat, helmet, tank, backpack, cane, thigh, shin, shoe, sleeve, forearm, phone };
}

type Part = keyof ReturnType<typeof kits>;
const PAIRED: Part[] = ['thigh', 'shin', 'shoe', 'sleeve', 'forearm'];
const HAIRS: Part[] = ['short', 'long', 'bun', 'afro', 'tail'];
const CAPS = [0xc0392b, 0x2e5c8a, 0x2c2f36, 0x2a9d62, 0xf2b33d];
/** Uniforme de cada ofício: camisa, calça e chapéu. */
const UNIFORMS: Record<number, [number, number, number]> = {
  [Role.Farmer]: [0x3f6f9f, 0x5a4630, 0xd9b35a],
  [Role.Builder]: [0xf2822a, 0x39404c, 0xf5c518],
  [Role.Astronaut]: [0xeef1f4, 0xdde1e6, 0xffffff],
};

export class People {
  private k: Record<Part, Batch>;
  private gaits = gait(MAX_PEDS);
  private rig = new Rig();
  private base = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler(0, 0, 0, 'YXZ');
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();
  private looks = new Map<number, Look>();
  /** Braços e pernas soltos, voando. */
  private limbs: { pos: THREE.Vector3; vel: THREE.Vector3; rot: THREE.Euler; spin: number; life: number; part: 'arm' | 'leg' | 'head'; color: number; skin: number }[] = [];
  private lost = new Map<number, number>();

  constructor(scene: THREE.Scene, private seed: number) {
    const material = kitMaterial({ local: true, rim: 0.22 });
    this.k = Object.fromEntries(Object.entries(kits()).map(([name, kit]) => [name, new Batch(scene, kit, MAX_PEDS * (PAIRED.includes(name as Part) ? 2 : 1), material)])) as Record<Part, Batch>;
  }

  private look(id: number): Look {
    let look = this.looks.get(id);
    if (!look) {
      const person = findPerson(this.seed, id);
      look = lookOf(person!);
      this.looks.set(id, look);
      if (this.looks.size > 600) this.looks.delete(this.looks.keys().next().value!);
    }
    return look;
  }

  /** Pose anterior de cada vaga, para passar de um gesto ao outro sem saltos. */
  private poses = Array.from({ length: MAX_PEDS }, () => ({ uid: 0, v: new Float32Array(14) }));

  private ease(slot: number, uid: number, target: number[], dt: number) {
    const pose = this.poses[slot]!;
    const k = pose.uid === uid ? 1 - Math.exp(-dt * 16) : 1;
    pose.uid = uid;
    for (let n = 0; n < target.length; n++) target[n] = pose.v[n] = pose.v[n]! + (target[n]! - pose.v[n]!) * k;
    return target;
  }

  /** Altura da cabeça, para balões e etiquetas. */
  height(i: number, s: Float32Array) {
    const at = PEDS_AT + i * PED_STRIDE;
    return this.look(s[at + 6]!).scale * (s[at + 5] === PedState.Sit ? 1.75 : 2.1);
  }

  /** Membros arrancados caem, quicam e somem depois de um tempo. */
  private fly(dt: number) {
    const { k, rig } = this;
    this.limbs = this.limbs.filter((l) => (l.life -= dt) > 0).slice(-24);
    for (const l of this.limbs) {
      l.vel.y -= 18 * dt;
      l.pos.addScaledVector(l.vel, dt);
      if (l.pos.y < 0.12) {
        l.pos.y = 0.12;
        l.vel.set(l.vel.x * 0.6, Math.abs(l.vel.y) > 2 ? -l.vel.y * 0.25 : 0, l.vel.z * 0.6);
        l.spin *= 0.6;
        l.rot.x = -Math.PI / 2;
      } else l.rot.x += l.spin * dt;
      this.base.compose(l.pos, this.q.setFromEuler(l.rot), this.s.set(1, 1, 1));
      rig.from(this.base);
      if (l.part === 'head') {
        rig.move(0, -1.74, 0);
        k.head.add(rig.m, l.skin);
      } else if (l.part === 'arm') {
        k.sleeve.add(rig.m, l.color);
        k.forearm.add(rig.m, l.skin);
      } else {
        k.thigh.add(rig.m, l.color);
        rig.move(0, -0.42, 0);
        k.shin.add(rig.m, l.color);
      }
    }
  }

  update(s: Float32Array, camera: THREE.Vector3, time: number, dt: number, forward: THREE.Vector3) {
    const k = this.k;
    for (const batch of Object.values(k)) batch.begin();
    const rig = this.rig;
    const [hx, hy, hz] = [s[H.px]!, s[H.py]!, s[H.pz]!];
    for (let i = 0; i < MAX_PEDS; i++) {
      const at = PEDS_AT + i * PED_STRIDE;
      const uid = s[at]!;
      if (!uid) continue;
      const x = s[at + 1]!;
      const z = s[at + 3]!;
      const g = walkCycle(this.gaits[i]!, uid, x, z, dt, 2.9);
      // Longe demais ou atrás da câmera: não desenha.
      const [dx, dz] = [x - camera.x, z - camera.z];
      const d2 = dx * dx + dz * dz;
      if (d2 > 90 ** 2 || (d2 > 144 && dx * forward.x + dz * forward.z < -0.25 * Math.sqrt(d2))) continue;
      const look = this.look(s[at + 6]!);
      const yaw = s[at + 4]!;
      const state = s[at + 5]! as PedState;
      const gesture = s[at + 7]! as Gesture;
      const t = time + uid;
      // Passos mais curtos e rápidos para quem é pequeno.
      const phase = g.phase / Math.max(0.6, look.scale);
      const amp = Math.min(1, g.speed / 2.2);
      const swing = Math.sin(phase) * amp * (state === PedState.Flee ? 0.85 : 0.52);
      const bend = (offset: number) => Math.max(0, Math.sin(phase + offset)) * amp * 1.1;

      let y = Math.abs(Math.cos(phase)) * amp * 0.035 + Math.sin(t * 1.7) * 0.006;
      let lean = look.cane ? 0.14 : 0;
      let nod = 0;
      let turn = 0;
      const arm = [-swing * 0.9, swing * 0.9];
      const elbow = [-0.2 - amp * 0.25, -0.2 - amp * 0.25];
      const flare = [0, 0];
      const spread = [0.09, 0.09];
      const thigh = [swing, -swing];
      const shin = [bend(1.6), bend(1.6 + Math.PI)];
      let phone = state === PedState.Phone;
      const role = s[at + 8]!;
      const uniform = UNIFORMS[role];

      if (state === PedState.Flee) {
        lean = 0.22;
        arm[0] = -2.5 + Math.sin(t * 13) * 0.5;
        arm[1] = -2.5 + Math.cos(t * 11) * 0.5;
        spread[0] = spread[1] = 0.35;
      } else if (state === PedState.Jog) {
        lean = 0.14;
        elbow[0] = elbow[1] = -1.5;
      } else if (state === PedState.Cower) {
        y = -0.4;
        lean = 0.6;
        arm[0] = arm[1] = -2.6;
        elbow[0] = elbow[1] = -1.6;
        thigh[0] = thigh[1] = -1.25;
        shin[0] = shin[1] = 1.9;
        spread[0] = spread[1] = -0.2;
      } else if (state === PedState.Sit) {
        y = -0.33;
        thigh[0] = thigh[1] = -1.5;
        shin[0] = shin[1] = 1.45;
        arm[0] = arm[1] = -0.3;
        elbow[0] = elbow[1] = -1;
        nod = Math.sin(t * 0.7) * 0.12;
      } else if (state === PedState.Chat) {
        arm[1] = -0.35 + Math.sin(t * 3.1) * 0.25;
        elbow[1] = -1.3 + Math.sin(t * 4.3) * 0.5;
        arm[0] = Math.max(0, Math.sin(t * 1.3)) * -0.3;
        nod = Math.sin(t * 2.6) * 0.09;
      } else if (state === PedState.Phone) {
        arm[1] = -0.35;
        elbow[1] = -1.9;
        nod = 0.28;
      } else if (state === PedState.Fight) {
        // Arma o braço para trás e arremessa; o outro protege o rosto.
        const cock = (t * 0.45) % 1;
        lean = cock < 0.7 ? -0.08 : 0.25;
        arm[1] = cock < 0.7 ? -2.9 + cock * 0.4 : -1.1;
        elbow[1] = cock < 0.7 ? -0.9 : -0.1;
        arm[0] = -1.3;
        elbow[0] = -1.5;
        spread[0] = spread[1] = 0.2;
        if (amp < 0.2) { thigh[0] = -0.35; thigh[1] = 0.35; shin[0] = shin[1] = 0.3; }
      } else if (state === PedState.Work && amp < 0.25) {
        // Curvado, trabalhando com as mãos.
        const hit = Math.max(0, Math.sin(t * 4));
        lean = 0.45 + hit * 0.18;
        arm[0] = -0.9 - hit * 0.6;
        arm[1] = -0.9 - (1 - hit) * 0.6;
        elbow[0] = elbow[1] = -0.5;
        y -= 0.1;
      } else if (state === PedState.Held || state === PedState.Falling) {
        // Debatendo braços e pernas no ar.
        const k2 = t * 11;
        arm[0] = -2.2 + Math.sin(k2) * 0.9;
        arm[1] = -2.2 + Math.sin(k2 + 2) * 0.9;
        flare[0] = flare[1] = 0.45;
        elbow[0] = elbow[1] = -0.6;
        thigh[0] = -0.4 + Math.sin(k2 * 0.8) * 0.6;
        thigh[1] = -0.4 - Math.sin(k2 * 0.8) * 0.6;
        shin[0] = shin[1] = 0.8;
      } else if (state === PedState.Dead) {
        flare[0] = 0.9;
        flare[1] = 0.6;
      } else if (state === PedState.Vendor) {
        arm[0] = -0.3;
        elbow[0] = -1.1;
        arm[1] = -1.3 + Math.sin(t * 2.2) * 0.9;
        elbow[1] = -0.9;
      }

      // Quem percebeu o herói vira a cabeça para ele e gesticula.
      if (gesture !== Gesture.None && state !== PedState.Down && state !== PedState.Flee && state !== PedState.Cower && state !== PedState.Fight) {
        const flat = Math.hypot(hx - x, hz - z);
        let delta = Math.atan2(hx - x, hz - z) - yaw;
        delta = Math.atan2(Math.sin(delta), Math.cos(delta));
        turn = clamp(delta, -1.25, 1.25);
        const up = Math.atan2(hy - 1.6 * look.scale, flat);
        nod = -clamp(up, -0.4, 0.95);
        phone = false;
        if (gesture === Gesture.Wave) {
          spread[1] = 2.35;
          arm[1] = -0.25;
          flare[1] = 0.35 + Math.sin(t * 9) * 0.55;
          elbow[1] = 0;
        } else if (gesture === Gesture.Point) {
          arm[1] = -Math.PI / 2 - clamp(up, -0.3, 1.3);
          elbow[1] = 0;
          spread[1] = 0;
        } else if (gesture === Gesture.Photo) {
          arm[0] = arm[1] = -1.25 - clamp(up, 0, 1);
          elbow[0] = elbow[1] = -1.1;
          spread[0] = spread[1] = -0.12;
          phone = true;
        } else if (gesture === Gesture.Cheer) {
          y += Math.abs(Math.sin(t * 7)) * 0.16;
          spread[0] = spread[1] = 2.5 + Math.sin(t * 7) * 0.25;
          arm[0] = arm[1] = -0.2;
          elbow[0] = elbow[1] = 0;
        } else if (gesture === Gesture.Fear) {
          lean = -0.16;
          arm[0] = arm[1] = -1.9 + Math.sin(t * 16) * 0.08;
          elbow[0] = elbow[1] = -1.5;
          spread[0] = spread[1] = 0.35;
        }
      }

      const family = s[at + 10]!;
      // Bebê no colo: os dois braços o seguram, mesmo fugindo.
      if (family === 2 && state !== PedState.Down) {
        arm[0] = arm[1] = -0.5;
        elbow[0] = elbow[1] = -1.6;
        spread[0] = spread[1] = -0.08;
        flare[0] = flare[1] = 0;
        phone = false;
      }

      const p = this.ease(i, uid, [y, lean, nod, turn, ...arm, ...elbow, ...flare, ...spread, ...thigh, ...shin].slice(0, 14), dt);
      [y, lean, nod, turn] = p as [number, number, number, number];
      for (const side of [0, 1]) {
        arm[side] = p[4 + side]!;
        elbow[side] = p[6 + side]!;
        flare[side] = p[8 + side]!;
        spread[side] = p[10 + side]!;
        thigh[side] = p[12 + side]!;
      }

      const down = state === PedState.Down || state === PedState.Dead;
      const lost = s[at + 9]!;
      this.q.setFromEuler(this.e.set(down ? -Math.PI / 2 : lean, yaw, 0));
      this.base.compose(this.p.set(x, s[at + 2]! + (down ? 0.17 : y * look.scale), z), this.q, this.s.set(look.scale * look.width, look.scale, look.scale * look.width));
      const shirt = uniform ? uniform[0] : look.shirt;
      const pants = uniform ? uniform[1] : look.pants;
      const skirted = look.skirt && !uniform;
      const skin = role === Role.Astronaut ? 0xd4d8de : look.skin;
      k.hips.add(this.base, pants);
      if (skirted) k.skirt.add(this.base, pants);
      const female = findPerson(this.seed, s[at + 6]!)?.gender === 0;
      (female ? k.torsoF : k.torso).add(this.base, shirt);
      if (look.backpack && !uniform) k.backpack.add(this.base, CAPS[uid % CAPS.length]!);
      if (role === Role.Astronaut) k.tank.add(this.base);

      if (family === 1) k.belly.add(this.base, shirt);
      if (family === 2) k.baby.add(this.base);

      rig.from(this.base).move(0, 1.57, 0).ry(turn).rx(nod).scale(look.head).move(0, -1.57, 0);
      if (!(lost & 16)) {
        k.head.add(rig.m, look.skin);
        if (role === Role.Astronaut) k.helmet.add(rig.m);
        else {
          if (look.style < 5) k[HAIRS[look.style]!].add(rig.m, look.hair);
          if (look.glasses) k.glasses.add(rig.m);
          if (uniform) k.hat.add(rig.m, uniform[2]);
          else if (look.cap) k.hat.add(rig.m, CAPS[(uid * 3) % CAPS.length]!);
        }
      }

      const fresh = lost & ~(this.lost.get(uid) ?? 0);
      if (fresh) {
        this.lost.set(uid, lost);
        for (let bit = 0; bit < 5; bit++) {
          if (!(fresh & (1 << bit))) continue;
          const part = bit === 4 ? 'head' : bit < 2 ? 'arm' : 'leg';
          this.limbs.push({
            pos: new THREE.Vector3(x, s[at + 2]! + (part === 'head' ? 1.7 : part === 'arm' ? 1.3 : 0.7) * look.scale, z), rot: new THREE.Euler(Math.random() * 6, Math.random() * 6, 0), spin: 4 + Math.random() * 6,
            vel: new THREE.Vector3((Math.random() - 0.5) * 7, 3 + Math.random() * 4, (Math.random() - 0.5) * 7), life: 20, part, color: part === 'arm' ? shirt : pants, skin,
          });
        }
      }

      for (const side of [0, 1]) {
        const sx = side ? 1 : -1;
        if (!(lost & (4 << side))) {
          rig.from(this.base).move(sx * 0.098, 0.87, 0).rx(thigh[side]!);
          k.thigh.add(rig.m, skirted ? look.skin : pants);
          rig.move(0, -0.42, 0).rx(shin[side]!);
          k.shin.add(rig.m, skirted ? look.skin : pants);
          k.shoe.add(rig.m, look.shoes);
        }
        if (lost & (1 << side)) continue;
        rig.from(this.base).move(sx * (female ? 0.23 : 0.27), 1.43, 0).rz(sx * spread[side]!).rx(arm[side]!);
        k.sleeve.add(rig.m, shirt);
        rig.move(0, -0.27, 0).rz(sx * flare[side]!).rx(elbow[side]!).move(0, 0.27, 0);
        k.forearm.add(rig.m, skin);
        if (side === 1 && phone) k.phone.add(rig.m);
        if (side === 0 && look.cane && state === PedState.Walk) k.cane.add(rig.m);
      }
    }
    this.fly(dt);
    for (const batch of Object.values(k)) batch.end();
  }
}
