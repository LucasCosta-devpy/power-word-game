/** Vilões, monstros, alienígenas, polícia, furgão, fogo e marcador de missão. */
import * as THREE from 'three';
import { MAX_THREATS, PLAYER_FEET } from '../shared/constants';
import { FORMS, FormId, type Form } from '../shared/forms';
import { H, PlayerMode, THREATS_AT, THREAT_STRIDE } from '../shared/protocol';
import { ThreatKind, ThreatState } from '../shared/threats';
import { CarType } from '../shared/vehicles';
import { Hero } from './hero';
import { FIXED, K, Kit, kitMaterial, type Ring } from './kit';
import { carKit } from './models';

const F = FIXED;

const style = (base: FormId, size: number, look: Partial<Form['look']>): Form => ({ ...FORMS[base]!, size, look: { ...FORMS[base]!.look, ...look } });

/** Quem tem forma humana reaproveita o corpo do herói com outras roupas. */
const HUMANS: Partial<Record<ThreatKind, Form>> = {
  [ThreatKind.Piro]: style(FormId.Brasa, 1.15, { suit: 0x23111a, accent: 0xff2d55 }),
  [ThreatKind.Golias]: style(FormId.Colosso, 2.4, { suit: 0x5a2f7a, dark: 0x351a49, accent: 0xff5a5a, skin: 0xb98a9e }),
  [ThreatKind.Vendaval]: style(FormId.Vortice, 1.15, { suit: 0x2b3148, dark: 0x171b2b, accent: 0x7aa8ff, cape: 0x1c2240 }),
  [ThreatKind.Guardian]: style(FormId.Aurora, 1.15, { suit: 0xf4f1e6, dark: 0xb89a3a, accent: 0xffc83d, cape: 0xffd860, hair: 0xf7e3a1 }),
  [ThreatKind.Alien]: style(FormId.Aurora, 1, { suit: 0x39424e, dark: 0x1e242c, accent: 0x7dff6a, skin: 0x8fd18a, hair: 0x8fd18a, cape: null, bulk: 0.85, extra: 'alien' }),
  [ThreatKind.Police]: style(FormId.Aurora, 1, { suit: 0x1f3a68, dark: 0x14264a, accent: 0x223355, hair: 0x14264a, cape: null, extra: 'police' }),
  [ThreatKind.GangRed]: style(FormId.Aurora, 1, { suit: 0xb3262b, dark: 0x2a1a1c, accent: 0x1a1a1a, hair: 0x1a1212, cape: null, extra: 'none' }),
  [ThreatKind.GangBlue]: style(FormId.Aurora, 1.04, { suit: 0x2456b8, dark: 0x161d2e, accent: 0x1a1a1a, hair: 0xd9c38a, cape: null, extra: 'none' }),
  [ThreatKind.Demolisher]: style(FormId.Basalto, 2, { suit: 0xd99a1c, dark: 0x3a3a40, accent: 0xff3b1f, skin: 0x6c7078, hair: 0x3a3a40, bulk: 1.5 }),
  [ThreatKind.Specter]: style(FormId.Umbra, 1.2, { suit: 0x0f2a2e, dark: 0x061417, accent: 0x41ffd0, skin: 0x7fb8b0, cape: 0x0a1f24 }),
  [ThreatKind.Swat]: style(FormId.Aurora, 1.08, { suit: 0x14171d, dark: 0x0b0d11, accent: 0x3a404c, hair: 0x0b0d11, cape: null, bulk: 1.25, extra: 'police' }),
  [ThreatKind.Soldier]: style(FormId.Aurora, 1.04, { suit: 0x56603a, dark: 0x363d25, accent: 0x2c3120, hair: 0x39402a, cape: null, bulk: 1.15, extra: 'police' }),
  [ThreatKind.SuperSoldier]: style(FormId.Basalto, 1.3, { suit: 0x8b95a5, dark: 0x2b313c, accent: 0x38d6ff, skin: 0xc8d0dc, hair: 0x2b313c, bulk: 1.3 }),
  [ThreatKind.Robber]: style(FormId.Aurora, 1, { suit: 0x1b1b1f, dark: 0x101013, accent: 0x1b1b1f, hair: 0x101013, cape: null, extra: 'none' }),
  [ThreatKind.Victim]: style(FormId.Aurora, 0.95, { suit: 0xd9638f, dark: 0x2f3b55, accent: 0x2f3b55, cape: null, extra: 'none' }),
};

const ringY = (list: [number, number, number, number?][]): Ring[] => list.map(([y, a, b, z]) => ({ at: [0, y, z ?? 0], a, b }));

interface Beast { root: THREE.Group; arms: THREE.Group[]; legs: THREE.Group[]; tail: THREE.Object3D | null }

function mesh(parent: THREE.Object3D, kit: Kit, material: THREE.Material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(kit.build(), material);
  m.castShadow = true;
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

const rock = (k: Kit, x: number, y: number, z: number, r: number, color: number, sy = 1) =>
  k.add(new THREE.IcosahedronGeometry(r, 0).rotateX(x + y).rotateY(z * 3 + y).scale(1, sy, 1).translate(x, y, z), color, K.concrete + F);

function golem(material: THREE.Material): Beast {
  const root = new THREE.Group();
  const body = new Kit();
  rock(body, 0, 12.5, 0, 4.4, 0x7d7468, 1.15);
  rock(body, -2.4, 14.6, -0.4, 2.6, 0x6b6359);
  rock(body, 2.6, 14.2, 0.2, 2.8, 0x8a8072);
  rock(body, 0, 9, 0, 3, 0x5f584f);
  rock(body, 0, 18.4, 0.8, 2.3, 0x857b6e);
  rock(body, 0, 20.2, 0.3, 1.3, 0x5f584f);
  for (const s of [-1, 1]) body.box(s * 0.8, 18.8, 2.85, 0.75, 0.42, 0.3, 0xff8a1f, K.glow + F);
  body.add(new THREE.IcosahedronGeometry(1.15, 1).translate(0, 12.6, 4.1), 0xff6a14, K.glow + F);
  for (const [x, y, t] of [[-1.6, 13.6, 0.8], [1.7, 11.4, 0.7], [0.3, 10, -0.3]] as const) body.add(new THREE.BoxGeometry(0.22, 2.4, 0.3).rotateZ(t).translate(x, y, 4.25), 0xff8a1f, K.glow + F);
  mesh(root, body, material);
  const arms: THREE.Group[] = [];
  const legs: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(s * 5.4, 15, 0);
    const a = new Kit();
    rock(a, s * 0.4, -1.4, 0, 1.9, 0x6b6359, 1.4);
    rock(a, s * 0.9, -5.2, 0.4, 1.6, 0x857b6e, 1.6);
    rock(a, s * 1.1, -8.8, 0.8, 2.6, 0x5f584f);
    mesh(arm, a, material);
    root.add(arm);
    arms.push(arm);
    const leg = new THREE.Group();
    leg.position.set(s * 2.4, 8, 0);
    const l = new Kit();
    rock(l, s * 0.2, -2, 0, 2, 0x6b6359, 1.45);
    rock(l, s * 0.3, -5.6, 0, 1.8, 0x857b6e, 1.4);
    rock(l, s * 0.3, -7.6, 0.8, 2.1, 0x5f584f, 0.55);
    mesh(leg, l, material);
    root.add(leg);
    legs.push(leg);
  }
  return { root, arms, legs, tail: null };
}

function leviathan(material: THREE.Material): Beast {
  const root = new THREE.Group();
  const [hide, belly, spine] = [0x2f6a55, 0xc9c08a, 0x55e0c0];
  const body = new Kit();
  body.loft('y', ringY([[6, 2.4, 2.6, -0.6], [9, 4, 4.2, -0.4], [13, 4, 3.8, 0], [16.5, 2.8, 2.6, 0.8], [19, 1.7, 1.8, 2]]), hide, K.cloth + F, 14);
  body.loft('y', ringY([[7, 1.4, 1, 1.6], [10, 2.6, 1.4, 2.8], [13.5, 2.4, 1.2, 2.9], [17, 1.2, 0.8, 2.6]]), belly, K.cloth + F, 12);
  body.loft('z', [[0.6, 1.6, 1.5], [2.8, 2.3, 1.9], [5.6, 1.5, 1.05], [7.4, 0.8, 0.6]].map(([z, a, b]) => ({ at: [0, 20.6, z!], a: a!, b: b! })), hide, K.cloth + F, 14, 2.4);
  body.loft('z', [[1.6, 1.4, 0.55], [4.4, 1.3, 0.5], [6.8, 0.6, 0.3]].map(([z, a, b]) => ({ at: [0, 18.7, z!], a: a!, b: b! })), belly, K.cloth + F, 12, 2.4);
  for (const s of [-1, 1]) {
    body.add(new THREE.SphereGeometry(0.42, 8, 6).translate(s * 1.5, 21.6, 3.9), 0xffd23c, K.glow + F);
    body.add(new THREE.ConeGeometry(0.55, 2.8, 6).rotateX(-0.8).rotateZ(-s * 0.35).translate(s * 1.3, 22.9, 1.2), 0xe9e2c8, K.plain + F);
    for (let i = 0; i < 4; i++) body.add(new THREE.ConeGeometry(0.17, 0.75, 5).rotateX(Math.PI).translate(s * (1 - i * 0.12), 19.55, 3.4 + i * 0.9), 0xf6f1de, K.plain + F);
  }
  for (let i = 0; i < 7; i++) body.add(new THREE.ConeGeometry(0.75 - Math.abs(i - 3) * 0.07, 2.6 - Math.abs(i - 3) * 0.25, 4).rotateX(-1.25).translate(0, 8 + i * 1.75, -4.4 + (i > 4 ? (i - 4) * 1.4 : 0)), spine, K.glow + F);
  mesh(root, body, material);
  const arms: THREE.Group[] = [];
  const legs: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(s * 3.8, 14.5, 1);
    const a = new Kit().loft('y', ringY([[-5.5, 0.6, 0.6, 2.4], [-2.8, 0.85, 0.9, 1], [0.4, 1.3, 1.3]]), hide, K.cloth + F, 10);
    for (let i = -1; i <= 1; i++) a.add(new THREE.ConeGeometry(0.22, 1.2, 5).rotateX(2.4).translate(i * 0.45, -6, 2.9), 0xe9e2c8, K.plain + F);
    mesh(arm, a, material);
    root.add(arm);
    arms.push(arm);
    const leg = new THREE.Group();
    leg.position.set(s * 3, 7.6, -0.6);
    const l = new Kit().loft('y', ringY([[-7.4, 1.15, 1.3, 0.3], [-4.4, 1, 1.1, -0.8], [-1.6, 1.9, 2.2], [0.8, 1.7, 2]]), hide, K.cloth + F, 10);
    l.box(0, -7.2, 1.3, 2.7, 0.8, 3.4, 0x214c3e, K.plain + F);
    for (let i = -1; i <= 1; i++) l.add(new THREE.ConeGeometry(0.3, 1, 5).rotateX(Math.PI / 2).translate(i * 0.8, -7.3, 3.4), 0xe9e2c8, K.plain + F);
    mesh(leg, l, material);
    root.add(leg);
    legs.push(leg);
  }
  const tail = new THREE.Group();
  tail.position.set(0, 7, -2.6);
  const t = new Kit().loft('z', [[-13, 0.2, 0.2, -5.6], [-9, 0.8, 0.8, -4.8], [-5, 1.5, 1.5, -2.6], [0, 2.4, 2.4, 0]].map(([z, a, b, y]) => ({ at: [0, y!, z!], a: a!, b: b! })), hide, K.cloth + F, 12);
  for (let i = 1; i < 6; i++) t.add(new THREE.ConeGeometry(0.4, 1.4, 4).translate(0, -i * 0.95 + 2.4 - (i > 2 ? 0.2 : 0), -i * 2.1), spine, K.glow + F);
  mesh(tail, t, material);
  root.add(tail);
  return { root, arms, legs, tail };
}

function ship(material: THREE.Material) {
  const root = new THREE.Group();
  const hull = new Kit().loft('y', ringY([[-0.2, 1.5, 1.5], [0.6, 6, 6], [1.8, 10.5, 10.5], [2.6, 9.5, 9.5], [3.4, 5, 5], [3.8, 3.4, 3.4]]), 0x6d7686, K.metal + F, 28);
  hull.add(new THREE.SphereGeometry(3.2, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 3.6, 0), 0x7dffb0, K.glow + F);
  hull.add(new THREE.SphereGeometry(1.7, 14, 10).translate(0, -0.1, 0), 0x7dff6a, K.glow + F);
  mesh(root, hull, material);
  const lights = new Kit();
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    lights.add(new THREE.SphereGeometry(0.42, 8, 6).translate(Math.cos(a) * 9.8, 1.55, Math.sin(a) * 9.8), i % 2 ? 0xff4a6a : 0xffe25a, K.glow + F);
  }
  return { root, lights: mesh(root, lights, material) };
}

/** Tanque: casco, esteiras, torre e canhão. */
function tank(material: THREE.Material) {
  const root = new THREE.Group();
  const hull = new Kit().box(0, 1.15, 0, 3.6, 1, 6.2, 0x515a35, K.metal + F).box(0, 1.75, -0.2, 3, 0.4, 4.6, 0x47502f, K.metal + F);
  for (const s of [-1, 1]) {
    hull.box(s * 1.95, 0.65, 0, 0.75, 1.2, 6.6, 0x23251c, K.plain + F);
    for (let z = -2.6; z <= 2.6; z += 1.3) hull.add(new THREE.CylinderGeometry(0.52, 0.52, 0.8, 12).rotateZ(Math.PI / 2).translate(s * 1.97, 0.6, z), 0x3a3d2c, K.metal + F);
  }
  mesh(root, hull, material);
  const turret = new Kit().box(0, 2.45, -0.4, 2.3, 0.9, 2.6, 0x59633b, K.metal + F).box(0, 3, -0.9, 0.8, 0.25, 0.8, 0x363d25, K.metal + F);
  turret.add(new THREE.CylinderGeometry(0.2, 0.24, 3.8, 10).rotateX(Math.PI / 2).translate(0, 2.45, 2.7), 0x363d25, K.metal + F);
  mesh(root, turret, material);
  return root;
}

/** Helicóptero militar; o rotor gira à parte. */
function heli(material: THREE.Material) {
  const root = new THREE.Group();
  const body = new Kit().loft('z', [[-1.8, 0.5, 0.55], [-0.6, 1.15, 1.1], [1.2, 1.1, 1.05], [2.6, 0.45, 0.5]].map(([z, a, b]) => ({ at: [0, 1.2, z!], a: a!, b: b! })), 0x3c4632, K.metal + F, 14);
  body.loft('z', [[-6, 0.14, 0.18], [-1.6, 0.4, 0.42]].map(([z, a, b]) => ({ at: [0, 1.5, z!], a: a!, b: b! })), 0x3c4632, K.metal + F, 8);
  body.box(0, 1.45, 1.75, 1.2, 0.6, 0.9, 0x1a2a38, K.darkGlass + F).box(0, 2.2, -6, 0.1, 1.5, 0.55, 0x3c4632, K.metal + F);
  for (const s of [-1, 1]) body.box(s * 1.05, 0, 0.3, 0.12, 0.12, 3.4, 0x202024, K.metal + F).box(s * 0.85, 0.35, 0.3, 0.1, 0.7, 0.1, 0x202024, K.metal + F);
  mesh(root, body, material);
  const rotor = new THREE.Group();
  rotor.position.y = 2.55;
  mesh(rotor, new Kit().box(0, 0, 0, 9, 0.06, 0.34, 0x202024, K.plain + F).box(0, 0, 0, 0.34, 0.06, 9, 0x202024, K.plain + F), material);
  root.add(rotor);
  return { root, rotor };
}

interface View { uid: number; kind: ThreatKind; root: THREE.Object3D; hero?: Hero; beast?: Beast; lights?: THREE.Object3D; x: number; y: number; z: number; speed: number }

export class ThreatViews {
  private views = new Map<number, View>();
  private material = kitMaterial({ local: true, rim: 0.3 });
  private beacon: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>;
  private position = new THREE.Vector3();
  private velocity = new THREE.Vector3();

  constructor(private scene: THREE.Scene) {
    this.beacon = new THREE.Mesh(
      new THREE.CylinderGeometry(0.8, 0.8, 90, 14, 1, true).translate(0, 45, 0),
      new THREE.MeshBasicMaterial({ color: 0xffa21f, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide, fog: false }),
    );
    this.beacon.visible = false;
    scene.add(this.beacon);
  }

  private create(uid: number, kind: ThreatKind): View {
    const view: View = { uid, kind, root: new THREE.Group(), x: 0, y: 0, z: 0, speed: 0 };
    const human = HUMANS[kind];
    if (human) {
      view.hero = new Hero(view.root);
      view.hero.setStyle(human);
    } else if (kind === ThreatKind.Golem || kind === ThreatKind.Serpe) {
      view.beast = (kind === ThreatKind.Golem ? golem : leviathan)(this.material);
      view.root.add(view.beast.root);
    } else if (kind === ThreatKind.Ship) {
      const s = ship(this.material);
      view.root.add(s.root);
      view.lights = s.lights;
    } else if (kind === ThreatKind.Van) {
      mesh(view.root, carKit(CarType.Van, 0x17181d, true), this.material, 0, 1.1, 0);
    } else if (kind === ThreatKind.SwatVan) {
      mesh(view.root, carKit(CarType.Van, 0x171c26, true), this.material, 0, 1.1, 0);
    } else if (kind === ThreatKind.ArmyTruck) {
      mesh(view.root, carKit(CarType.Van, 0x56603a, true), this.material, 0, 1.25, 0).scale.set(1.15, 1.15, 1.15);
    } else if (kind === ThreatKind.Tank) {
      view.root.add(tank(this.material));
    } else if (kind === ThreatKind.Heli) {
      const h = heli(this.material);
      view.root.add(h.root);
      view.lights = h.rotor;
    } else if (kind === ThreatKind.PoliceCar) {
      mesh(view.root, carKit(CarType.Sedan, 0x1b2f5e, true), this.material, 0, 0.74, 0);
      mesh(view.root, new Kit().box(0, 0, 0, 1.3, 0.08, 0.34, 0xf2f3f5, K.plain + F), this.material, 0, 1.5, -0.1);
      // Giroflex: vermelho e azul piscam alternados.
      view.lights = new THREE.Group();
      view.root.add(view.lights);
      mesh(view.lights, new Kit().box(0, 0, 0, 0.5, 0.2, 0.3, 0xff2a2a, K.glow + F), this.material, -0.36, 1.62, -0.1);
      mesh(view.lights, new Kit().box(0, 0, 0, 0.5, 0.2, 0.3, 0x2a6bff, K.glow + F), this.material, 0.36, 1.62, -0.1);
    } else if (kind === ThreatKind.Fire) {
      const flames = new Kit();
      for (const [x, z, r, h, c] of [[0, 0, 0.8, 2.4, 0xff5a14], [0.6, 0.3, 0.5, 1.5, 0xff8a1f], [-0.55, -0.2, 0.55, 1.8, 0xff7a1a], [0.1, -0.5, 0.45, 1.3, 0xffc23c]] as const) flames.add(new THREE.ConeGeometry(r, h, 7).translate(x, h / 2, z), c, K.glow + F);
      mesh(view.root, flames, this.material);
    }
    this.scene.add(view.root);
    return view;
  }

  private remove(view: View) {
    view.root.removeFromParent();
    view.root.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
  }

  private animate(v: View, x: number, y: number, z: number, yaw: number, state: ThreatState, time: number, dt: number) {
    const moved = Math.hypot(x - v.x, z - v.z);
    if (dt > 0) v.speed += (Math.min(20, moved / dt) - v.speed) * Math.min(1, dt * 8);
    this.velocity.set(dt > 0 ? (x - v.x) / dt : 0, dt > 0 ? (y - v.y) / dt : 0, dt > 0 ? (z - v.z) / dt : 0).clampLength(0, 25);
    [v.x, v.y, v.z] = [x, y, z];
    const dying = state === ThreatState.Dying;
    const attack = state === ThreatState.Attacking;
    if (v.hero) {
      const flies = v.kind === ThreatKind.Vendaval || v.kind === ThreatKind.Guardian || (v.kind === ThreatKind.SuperSoldier && y > 1.5);
      const victim = v.kind === ThreatKind.Victim;
      this.position.set(0, PLAYER_FEET, 0);
      v.hero.update(this.position, 0, flies ? PlayerMode.Flying : PlayerMode.Ground, this.velocity, victim && Math.sin(time * 4 + v.uid) > -0.3, attack ? 1 : 0, time, dt);
      v.root.position.set(x, y, z);
      v.root.rotation.set(dying ? -Math.PI / 2 : 0, victim ? time * 0.5 + v.uid : yaw, 0, 'YXZ');
      return;
    }
    v.root.position.set(x, y, z);
    v.root.rotation.set(0, yaw, 0, 'YXZ');
    if (v.beast) {
      const { root, arms, legs, tail } = v.beast;
      const phase = time * 2.2;
      const amp = dying || state === ThreatState.Stunned ? 0 : Math.min(1, v.speed / 2.5);
      legs.forEach((leg, i) => (leg.rotation.x = Math.sin(phase + i * Math.PI) * 0.35 * amp));
      arms.forEach((arm, i) => {
        const swing = -Math.sin(phase + i * Math.PI) * 0.3 * amp;
        const want = attack && i === (Math.floor(time / 2) % 2) ? -1.9 : swing;
        arm.rotation.x += (want - arm.rotation.x) * Math.min(1, dt * 7);
      });
      if (tail) tail.rotation.y = Math.sin(time * 1.6) * 0.35;
      root.position.y = Math.abs(Math.sin(phase)) * 0.5 * amp;
      root.rotation.x += ((dying ? 1.45 : attack ? 0.12 : 0) - root.rotation.x) * Math.min(1, dt * (dying ? 1.4 : 4));
    } else if (v.kind === ThreatKind.Ship) {
      v.lights!.rotation.y = time * 1.4;
      v.root.rotation.set(dying ? time % 6 : Math.sin(time) * 0.04, time * 0.15, Math.cos(time * 0.8) * 0.04);
    } else if (v.kind === ThreatKind.Heli) {
      v.lights!.rotation.y = time * 28;
      v.root.rotation.set(dying ? 0.5 : 0.08, dying ? time * 6 : yaw, 0, 'YXZ');
    } else if (v.kind === ThreatKind.PoliceCar) {
      const on = Math.floor(time * 6) % 2;
      v.lights!.children.forEach((c, i) => (c.visible = i === on));
    } else if (v.kind === ThreatKind.Fire) {
      v.root.scale.set(1 + Math.sin(time * 9 + v.uid) * 0.12, (dying ? 0.3 : 1) + Math.sin(time * 13 + v.uid) * 0.2, 1 + Math.cos(time * 8) * 0.12);
    } else if (dying) v.root.rotation.z = 0.5;
  }

  update(s: Float32Array, time: number, dt: number) {
    const seen = new Set<number>();
    for (let i = 0; i < MAX_THREATS; i++) {
      const at = THREATS_AT + i * THREAT_STRIDE;
      const uid = s[at]!;
      if (!uid) continue;
      seen.add(uid);
      let view = this.views.get(uid);
      if (!view) {
        view = this.create(uid, s[at + 1]! as ThreatKind);
        [view.x, view.y, view.z] = [s[at + 2]!, s[at + 3]!, s[at + 4]!];
        this.views.set(uid, view);
      }
      this.animate(view, s[at + 2]!, s[at + 3]!, s[at + 4]!, s[at + 5]!, s[at + 7]! as ThreatState, time, dt);
    }
    for (const [uid, view] of this.views) {
      if (seen.has(uid)) continue;
      this.remove(view);
      this.views.delete(uid);
    }
    // O facho só serve para achar o alvo de longe: some ao chegar perto.
    const near = Math.hypot(s[H.mx]! - s[H.px]!, s[H.mz]! - s[H.pz]!);
    const fade = Math.min(1, Math.max(0, (near - 45) / 30));
    this.beacon.visible = s[H.marker] === 1 && fade > 0;
    if (this.beacon.visible) {
      this.beacon.position.set(s[H.mx]!, Math.max(0, s[H.my]! - 1), s[H.mz]!);
      this.beacon.material.opacity = (0.28 + Math.sin(time * 4) * 0.08) * fade;
    }
  }
}
