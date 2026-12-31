/** Carros, pessoas, bichos, objetos derrubados e escombros, lidos do snapshot. */
import * as THREE from 'three';
import { DEBRIS_MAX, MAX_ANIMALS, MAX_CARS, MAX_FALLEN, MAX_PEDS } from '../shared/constants';
import {
  ANIMALS_AT, ANIMAL_STRIDE, AnimalState, CARS_AT, CAR_STRIDE, DEBRIS_AT, DEBRIS_STRIDE, FALLEN_AT, FALLEN_STRIDE,
  PEDS_AT, PED_STRIDE, PedState,
} from '../shared/protocol';
import { CarType } from '../shared/vehicles';
import { AnimalKind, PropType } from '../shared/worldgen';
import { K, Kit, kitMaterial } from './kit';
import { animalKits, carKit, personKits, propKit } from './models';

/** Metade da altura do colisor de cada objeto: o modelo tem origem no chão. */
const PROP_HALF: Record<PropType, number> = {
  [PropType.Lamp]: 2.5, [PropType.Tree]: 1.6, [PropType.Palm]: 2.4, [PropType.Sakura]: 1.4,
  [PropType.Cypress]: 2.2, [PropType.Bench]: 0.45, [PropType.Cart]: 0.7, [PropType.Hydrant]: 0.4,
};

const SHIRTS = [0xe8504a, 0x3f86d8, 0xf2b33d, 0x4fae74, 0x9c6bd0, 0xf2f0ea, 0x2f3a4c, 0xf08a5c, 0x35b3b0, 0xd9638f];
const PANTS = [0x2f3b55, 0x3d3d45, 0x6b5a45, 0x8a97a8, 0x26303a, 0x7a4f3a, 0xc9b896];
const SKINS = [0xf6d3b3, 0xe8b48e, 0xc98d62, 0xa56a44, 0x7c4a2d, 0x5a3420];
const HAIR = [0x1c1512, 0x3a2619, 0x6b4223, 0xb5853f, 0x8a8580, 0x9c3f22, 0x1f1f27];
const DOGS = [0xc98d4f, 0x6b4a30, 0xe8ddc8, 0x2c2a2a, 0xa9764a];
const CATS = [0xe09a4a, 0x8d8f94, 0x2a2a2e, 0xf0ede6, 0xb08a60];
const COWS = [0xf2efe8, 0xf2efe8, 0xa4673d];
const HORSES = [0x8a5430, 0x4a3226, 0xc9b08a, 0x2e2a28, 0xd8d3ca];
const COATS: Record<AnimalKind, number[]> = {
  [AnimalKind.Dog]: DOGS, [AnimalKind.Cat]: CATS, [AnimalKind.Pigeon]: [0xffffff, 0xd8d8e0, 0xbcae9e],
  [AnimalKind.Cow]: COWS, [AnimalKind.Horse]: HORSES, [AnimalKind.Camel]: [0xcba26b, 0xb8905c],
};

const pick = (list: number[], uid: number, salt: number) => list[Math.floor(Math.abs(Math.sin(uid * 12.9898 + salt * 78.233) * 43758.5453)) % list.length]!;

/** Matriz montada como uma cadeia de juntas. */
class Rig {
  readonly m = new THREE.Matrix4();
  private t = new THREE.Matrix4();
  private stack = Array.from({ length: 4 }, () => new THREE.Matrix4());
  private depth = 0;
  from(base: THREE.Matrix4) { this.m.copy(base); return this; }
  push() { this.stack[this.depth++]!.copy(this.m); return this; }
  pop() { this.m.copy(this.stack[--this.depth]!); return this; }
  move(x: number, y: number, z: number) { this.m.multiply(this.t.makeTranslation(x, y, z)); return this; }
  rx(a: number) { this.m.multiply(this.t.makeRotationX(a)); return this; }
  rz(a: number) { this.m.multiply(this.t.makeRotationZ(a)); return this; }
}

/** InstancedMesh preenchida do zero a cada quadro: só o que está visível é desenhado. */
class Batch {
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

interface CarView { mesh: THREE.Mesh; uid: number; key: string; burnt: boolean }
interface Gait { uid: number; x: number; z: number; phase: number; speed: number }

const gait = (n: number): Gait[] => Array.from({ length: n }, () => ({ uid: 0, x: 0, z: 0, phase: 0, speed: 0 }));

function walkCycle(g: Gait, uid: number, x: number, z: number, dt: number, cadence: number) {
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

export class Actors {
  private cars: CarView[] = [];
  private carGeometry = new Map<string, THREE.BufferGeometry>();
  private carMaterial = kitMaterial({ local: true });
  private dents: { car: number; lx: number; ly: number; lz: number; amount: number }[] = [];
  private people: Record<keyof ReturnType<typeof personKits>, Batch>;
  private animals: { body: Batch; leg: Batch; hips: [number, number, number] }[];
  private fallen: Batch[];
  private debris: Batch;
  private pedGait = gait(MAX_PEDS);
  private animalGait = gait(MAX_ANIMALS);
  private rig = new Rig();
  private base = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler(0, 0, 0, 'YXZ');
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();
  private one = new THREE.Vector3(1, 1, 1);

  constructor(scene: THREE.Scene) {
    const skinned = kitMaterial({ local: true, rim: 0.22 });
    const solid = kitMaterial({ local: true });
    const kits = personKits();
    const twice = new Set(['thigh', 'shin', 'sleeve', 'forearm']);
    this.people = Object.fromEntries(Object.entries(kits).map(([name, kit]) => [name, new Batch(scene, kit, MAX_PEDS * (twice.has(name) ? 2 : 1), skinned)])) as typeof this.people;
    const beasts = animalKits();
    this.animals = ([AnimalKind.Dog, AnimalKind.Cat, AnimalKind.Pigeon, AnimalKind.Cow, AnimalKind.Horse, AnimalKind.Camel] as const).map((kind) => ({
      body: new Batch(scene, beasts[kind].body, MAX_ANIMALS, skinned),
      leg: new Batch(scene, beasts[kind].leg, MAX_ANIMALS * 4, skinned),
      hips: beasts[kind].hips,
    }));
    this.fallen = Array.from({ length: PropType.Hydrant + 1 }, (_, type) => new Batch(scene, propKit(type as PropType), MAX_FALLEN, solid));

    const rock = new THREE.BoxGeometry(2, 2, 2, 2, 2, 2).toNonIndexed();
    const pos = rock.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      // Ruído ligado à posição mantém as faces unidas e o bloco irregular.
      const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i)];
      const n = 0.82 + 0.3 * Math.abs(Math.sin(x * 12.9 + y * 78.2 + z * 37.7));
      pos.setXYZ(i, x * n, y * n, z * n);
    }
    rock.computeVertexNormals();
    this.debris = new Batch(scene, new Kit().add(rock, 0xffffff, K.concrete), DEBRIS_MAX, solid);

    for (let i = 0; i < MAX_CARS; i++) {
      const mesh = new THREE.Mesh<THREE.BufferGeometry>(new THREE.BufferGeometry(), this.carMaterial);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.visible = false;
      scene.add(mesh);
      this.cars.push({ mesh, uid: 0, key: '', burnt: false });
    }
  }

  dent(car: number, lx: number, ly: number, lz: number, amount: number) {
    this.dents.push({ car, lx, ly, lz, amount });
  }

  private template(type: CarType, color: number, rider: boolean) {
    const key = `${type}|${color}|${rider}`;
    let g = this.carGeometry.get(key);
    if (!g) this.carGeometry.set(key, (g = carKit(type, color, rider).build()));
    return { key, g };
  }

  /** Cópia própria da geometria, para amassar ou queimar só este carro. */
  private own(view: CarView) {
    if (view.mesh.userData.own) return view.mesh.geometry;
    view.mesh.geometry = view.mesh.geometry.clone();
    view.mesh.userData.own = true;
    return view.mesh.geometry;
  }

  private setGeometry(view: CarView, g: THREE.BufferGeometry) {
    if (view.mesh.userData.own) view.mesh.geometry.dispose();
    view.mesh.geometry = g;
    view.mesh.userData.own = false;
  }

  private applyDent(view: CarView, d: { lx: number; ly: number; lz: number; amount: number }) {
    const g = this.own(view);
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    const point = this.p.set(d.lx, d.ly, d.lz);
    const push = this.s.copy(point).negate().normalize();
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      const distance = v.distanceTo(point);
      if (distance >= 1.7) continue;
      const jitter = 0.55 + 0.45 * Math.sin(v.x * 7.1 + v.y * 11.3 + v.z * 5.7);
      v.addScaledVector(push, d.amount * (1 - distance / 1.7) * jitter);
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    pos.needsUpdate = true;
    g.computeBoundingSphere();
  }

  private burn(view: CarView) {
    const tone = this.own(view).getAttribute('tone') as THREE.BufferAttribute;
    const data = tone.array as Uint8Array;
    for (let i = 0; i < data.length; i += 4) {
      const soot = 18 + ((i * 7) % 17);
      data[i] = soot;
      data[i + 1] = soot * 0.85;
      data[i + 2] = soot * 0.75;
      data[i + 3] = 32; // liso, sem brilho nem tinta
    }
    tone.needsUpdate = true;
    view.burnt = true;
  }

  private updateCars(s: Float32Array) {
    this.cars.forEach((view, i) => {
      const at = CARS_AT + i * CAR_STRIDE;
      const uid = s[at]!;
      view.mesh.visible = uid !== 0;
      if (!uid) { view.uid = 0; return; }
      const type = s[at + 1]! as CarType;
      const rider = s[at + 13] === 1;
      const key = `${type}|${s[at + 2]}|${rider}`;
      if (view.uid !== uid || view.key !== key) {
        this.setGeometry(view, this.template(type, s[at + 2]!, rider).g);
        view.uid = uid;
        view.key = key;
        view.burnt = false;
      }
      view.mesh.position.set(s[at + 3]!, s[at + 4]!, s[at + 5]!);
      view.mesh.quaternion.set(s[at + 6]!, s[at + 7]!, s[at + 8]!, s[at + 9]!).normalize();
      if (s[at + 11] === 1 && !view.burnt) this.burn(view);
    });
    for (const d of this.dents) {
      const view = this.cars[d.car];
      if (view?.uid) this.applyDent(view, d);
    }
    this.dents.length = 0;
  }

  private updatePeds(s: Float32Array, camera: THREE.Vector3, time: number, dt: number) {
    const k = this.people;
    for (const batch of Object.values(k)) batch.begin();
    const rig = this.rig;
    for (let i = 0; i < MAX_PEDS; i++) {
      const at = PEDS_AT + i * PED_STRIDE;
      const uid = s[at]!;
      if (!uid) continue;
      const x = s[at + 1]!;
      const z = s[at + 3]!;
      const g = walkCycle(this.pedGait[i]!, uid, x, z, dt, 2.9);
      if ((x - camera.x) ** 2 + (z - camera.z) ** 2 > 130 ** 2) continue;
      const yaw = s[at + 4]!;
      const state = s[at + 5]! as PedState;
      const t = time + uid;
      const amp = Math.min(1, g.speed / 2.2);
      const swing = Math.sin(g.phase) * amp * (state === PedState.Flee ? 0.85 : 0.5);
      const bend = (offset: number) => Math.max(0, Math.sin(g.phase + offset)) * amp * 1.1;

      let y = Math.abs(Math.cos(g.phase)) * amp * 0.035 + Math.sin(t * 1.7) * 0.006;
      let lean = 0;
      let nod = 0;
      const arm = [-swing * 0.9, swing * 0.9];
      const elbow = [-0.2 - amp * 0.25, -0.2 - amp * 0.25];
      const thigh = [swing, -swing];
      const shin = [bend(1.6), bend(1.6 + Math.PI)];
      let out = 0.07;

      if (state === PedState.Flee) {
        lean = 0.22;
        arm[0] = -2.5 + Math.sin(t * 13) * 0.5;
        arm[1] = -2.5 + Math.cos(t * 11) * 0.5;
        out = 0.35;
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
        out = -0.2;
      } else if (state === PedState.Sit) {
        y = -0.33;
        thigh[0] = thigh[1] = -1.5;
        shin[0] = shin[1] = 1.45;
        arm[0] = arm[1] = -0.3;
        elbow[0] = elbow[1] = -1;
        nod = Math.sin(t * 0.7) * 0.12;
      } else if (state === PedState.Watch) {
        arm[1] = -1.9 + Math.sin(t * 6) * 0.2;
        elbow[1] = -0.3;
        nod = -0.15;
      } else if (state === PedState.Chat) {
        arm[1] = -0.35 + Math.sin(t * 3.1) * 0.25;
        elbow[1] = -1.3 + Math.sin(t * 4.3) * 0.5;
        arm[0] = Math.max(0, Math.sin(t * 1.3)) * -0.3;
        nod = Math.sin(t * 2.6) * 0.09;
      } else if (state === PedState.Phone) {
        arm[1] = -0.35;
        elbow[1] = -1.9;
        nod = 0.28;
      } else if (state === PedState.Vendor) {
        arm[0] = -0.3;
        elbow[0] = -1.1;
        arm[1] = -1.3 + Math.sin(t * 2.2) * 0.9;
        elbow[1] = -0.9;
      }

      const down = state === PedState.Down;
      const size = 0.92 + ((uid * 31) % 17) / 100;
      this.q.setFromEuler(this.e.set(down ? -Math.PI / 2 : lean, yaw, 0));
      this.base.compose(this.p.set(x, down ? 0.17 : y, z), this.q, this.s.setScalar(size));
      const shirt = pick(SHIRTS, uid, 1);
      const pants = pick(PANTS, uid, 2);
      const skin = pick(SKINS, uid, 3);
      k.torso.add(this.base, shirt);
      k.hips.add(this.base, pants);
      rig.from(this.base).move(0, 1.53, 0).rx(nod).move(0, -1.53, 0);
      k.head.add(rig.m, skin);
      [k.hair0, k.hair1, k.hair2][uid % 3]!.add(rig.m, pick(HAIR, uid, 4));
      for (const side of [0, 1]) {
        const sx = side ? 1 : -1;
        rig.from(this.base).move(sx * 0.093, 0.87, 0).rx(thigh[side]!);
        k.thigh.add(rig.m, pants);
        rig.move(0, -0.42, 0).rx(shin[side]!);
        k.shin.add(rig.m, pants);
        rig.from(this.base).move(sx * 0.255, 1.42, 0).rz(sx * out).rx(arm[side]!);
        k.sleeve.add(rig.m, shirt);
        rig.move(0, -0.27, 0).rx(elbow[side]!).move(0, 0.27, 0);
        k.forearm.add(rig.m, skin);
        if (side === 1 && state === PedState.Phone) k.phone.add(rig.m);
      }
    }
    for (const batch of Object.values(k)) batch.end();
  }

  private updateAnimals(s: Float32Array, camera: THREE.Vector3, time: number, dt: number) {
    for (const a of this.animals) { a.body.begin(); a.leg.begin(); }
    const rig = this.rig;
    for (let i = 0; i < MAX_ANIMALS; i++) {
      const at = ANIMALS_AT + i * ANIMAL_STRIDE;
      const uid = s[at]!;
      if (!uid) continue;
      const kind = s[at + 1]! as AnimalKind;
      const [x, y, z, yaw] = [s[at + 2]!, s[at + 3]!, s[at + 4]!, s[at + 5]!];
      const state = s[at + 6]! as AnimalState;
      const small = kind === AnimalKind.Dog || kind === AnimalKind.Cat || kind === AnimalKind.Pigeon;
      const g = walkCycle(this.animalGait[i]!, uid, x, z, dt, small ? 7 : 2.6);
      if ((x - camera.x) ** 2 + (z - camera.z) ** 2 > (small ? 80 : 180) ** 2) continue;
      const a = this.animals[kind]!;
      const color = pick(COATS[kind], uid, 5);
      const amp = Math.min(1, g.speed / 1.2);
      const t = time * 1.3 + uid;
      const flying = state === AnimalState.Fly;
      // Pombos ciscam quando parados.
      const peck = kind === AnimalKind.Pigeon && !flying ? Math.max(0, Math.sin(t * 3.5)) * 0.45 : 0;
      this.q.setFromEuler(this.e.set(peck, yaw, 0));
      this.base.compose(this.p.set(x, y + Math.abs(Math.sin(g.phase)) * amp * 0.03, z), this.q, this.one);
      a.body.add(this.base, color);
      const [hx, hy, hz] = a.hips;
      if (kind === AnimalKind.Pigeon) {
        const flap = flying ? Math.sin(time * 26 + uid) * 0.9 : -1.35;
        for (const sx of [-1, 1]) {
          rig.from(this.base).move(sx * hx, hy, 0).rz(sx * flap);
          if (sx < 0) rig.m.multiply(this.mirror);
          a.leg.add(rig.m, color);
        }
        continue;
      }
      for (let n = 0; n < 4; n++) {
        const sx = n % 2 ? 1 : -1;
        const front = n < 2 ? 1 : -1;
        rig.from(this.base).move(sx * hx, hy, front * hz).rx(Math.sin(g.phase + (n === 0 || n === 3 ? 0 : Math.PI)) * amp * 0.6);
        a.leg.add(rig.m, color);
      }
    }
    for (const a of this.animals) { a.body.end(); a.leg.end(); }
  }

  private mirror = new THREE.Matrix4().makeRotationY(Math.PI);

  private updateFallen(s: Float32Array) {
    for (const b of this.fallen) b.begin();
    for (let i = 0; i < MAX_FALLEN; i++) {
      const at = FALLEN_AT + i * FALLEN_STRIDE;
      const type = s[at]!;
      if (type < 0) continue;
      this.q.set(s[at + 4]!, s[at + 5]!, s[at + 6]!, s[at + 7]!).normalize();
      this.base.compose(this.p.set(s[at + 1]!, s[at + 2]!, s[at + 3]!), this.q, this.one);
      this.fallen[type]!.add(this.rig.from(this.base).move(0, -PROP_HALF[type as PropType], 0).m);
    }
    for (const b of this.fallen) b.end();
  }

  private updateDebris(s: Float32Array) {
    this.debris.begin();
    for (let i = 0; i < DEBRIS_MAX; i++) {
      const at = DEBRIS_AT + i * DEBRIS_STRIDE;
      const color = s[at]!;
      if (color < 0) continue;
      this.q.set(s[at + 4]!, s[at + 5]!, s[at + 6]!, s[at + 7]!).normalize();
      this.base.compose(this.p.set(s[at + 1]!, s[at + 2]!, s[at + 3]!), this.q, this.s.set(s[at + 8]!, s[at + 9]!, s[at + 10]!));
      this.debris.add(this.base, color);
    }
    this.debris.end();
  }

  pedPosition(i: number, s: Float32Array, out: THREE.Vector3) {
    const at = PEDS_AT + i * PED_STRIDE;
    return out.set(s[at + 1]!, s[at + 5] === PedState.Sit ? 1.85 : 2.15, s[at + 3]!);
  }

  update(snapshot: Float32Array, camera: THREE.Vector3, time: number, dt: number) {
    this.updateCars(snapshot);
    this.updatePeds(snapshot, camera, time, dt);
    this.updateAnimals(snapshot, camera, time, dt);
    this.updateFallen(snapshot);
    this.updateDebris(snapshot);
  }
}
