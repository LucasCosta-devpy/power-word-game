/** Modelo do herói (design original) com poses procedurais. */
import * as THREE from 'three';
import { PLAYER_FEET } from '../shared/constants';
import { Beast, FORMS, type Form } from '../shared/forms';
import { PlayerMode } from '../shared/protocol';
import { buildBeast, type BeastModel } from './beast';
import { Cape } from './cape';
import { FIXED, K, Kit, kitMaterial, type Ring } from './kit';

const F = FIXED;
const ringY = (list: [number, number, number, number?][]): Ring[] => list.map(([y, a, b, z]) => ({ at: [0, y, z ?? 0], a, b }));

interface Limb { root: THREE.Group; joint: THREE.Group }

/** Ar e gravidade sentidos pela capa. O padrão é o vento contrário ao movimento. */
export interface Air { wind: THREE.Vector3; gravity: THREE.Vector3; floor: number }

/** Mola amortecida: o movimento acelera, passa um pouco do alvo e assenta. */
class Spring {
  private v = 0;
  constructor(public x = 0) {}

  kick(amount: number) {
    this.v += amount;
  }

  to(target: number, dt: number, stiffness = 130, damping = 0.82) {
    const steps = Math.ceil(dt * 120);
    for (let i = 0; i < steps; i++) {
      const h = dt / steps;
      this.v += ((target - this.x) * stiffness - this.v * 2 * damping * Math.sqrt(stiffness)) * h;
      this.x += this.v * h;
    }
    return this.x;
  }
}

const smooth = THREE.MathUtils.smoothstep;
const EARTH = new THREE.Vector3(0, -9.8, 0);
/** Altura do pescoço, onde a cabeça gira. */
const NECK = 1.68;

export class Hero {
  readonly root = new THREE.Group();
  private tilt = new THREE.Group();
  private body = new THREE.Group();
  private arms: Limb[] = [];
  private legs: Limb[] = [];
  private headGroup = new THREE.Group();
  private cape = new Cape();
  /** Escolha do jogador; sem escolha, vale o desenho do avatar. */
  private capeChoice: boolean | null = null;
  private phase = 0;
  private springs = new Map<string, Spring>();
  private lastMode = PlayerMode.Ground;
  private lastYaw = 0;
  private lastFall = 0;
  private turn = 0;
  private wind = new THREE.Vector3();
  private material = kitMaterial({ local: true, rim: 0.45 });
  private parts: THREE.Mesh[] = [];
  private rings: THREE.Object3D | null = null;
  private beast: BeastModel | null = null;
  form: Form = FORMS[0]!;

  constructor(scene: THREE.Object3D) {
    // O corpo gira em torno do quadril quando voa.
    this.tilt.position.y = 0.95;
    this.body.position.y = -0.95;
    this.tilt.add(this.body);
    this.root.add(this.tilt);
    this.headGroup.position.y = NECK;
    this.body.add(this.cape.mesh, this.headGroup);
    this.tilt.rotation.order = 'XZY';
    this.build(this.form);
    scene.add(this.root);
  }

  setForm(id: number) {
    const form = FORMS[id];
    if (form && form !== this.form) this.build(form);
  }

  get wearsCape() {
    return this.capeChoice ?? this.form.look.cape !== null;
  }

  setCape(choice: boolean | null) {
    if (this.beast) return;
    this.capeChoice = choice;
    const { cape, accent } = this.form.look;
    this.cape.mesh.visible = this.wearsCape;
    this.cape.color = cape ?? accent;
  }

  /** Para outros personagens com o mesmo esqueleto (vilões, alienígenas...). */
  setStyle(form: Form) {
    this.build(form);
  }

  /** Monta o corpo do avatar: mesmas juntas, cores e adereços diferentes. */
  private build(form: Form) {
    this.form = form;
    const { suit, dark, accent, skin, hair, cape, bulk, extra } = form.look;
    for (const mesh of this.parts) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
    }
    this.parts = [];
    for (const limb of [...this.arms, ...this.legs]) limb.root.removeFromParent();
    this.arms = [];
    this.legs = [];
    this.rings = null;
    if (this.beast) {
      this.beast.group.removeFromParent();
      this.beast.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
      this.beast = null;
    }
    // O gorila anda em pé: usa o corpo do herói, coberto de pelos.
    const animal = form.beast !== undefined && form.beast !== Beast.Gorila;
    this.headGroup.visible = !animal;
    this.root.scale.setScalar(form.size);
    this.body.scale.set(bulk, 1, bulk);
    this.cape.mesh.visible = this.wearsCape;
    this.cape.color = cape ?? accent;

    if (animal) {
      this.cape.mesh.visible = false;
      this.beast = buildBeast(form.beast!, suit, this.material);
      this.body.add(this.beast.group);
      return;
    }
    const part = (parent: THREE.Object3D, kit: Kit) => {
      const mesh = new THREE.Mesh(kit.build(), this.material);
      mesh.castShadow = true;
      parent.add(mesh);
      this.parts.push(mesh);
      return mesh;
    };
    const spike = (k: Kit, x: number, y: number, z: number, r: number, h: number, color: number, kind: number, tilt = 0, back = 0) =>
      k.add(new THREE.ConeGeometry(r, h, 6).rotateZ(tilt).rotateX(back).translate(x, y, z), color, kind);
    const stone = (k: Kit, x: number, y: number, z: number, r: number, color: number) =>
      k.add(new THREE.IcosahedronGeometry(r, 0).rotateX(x * 7).rotateY(y * 5).translate(x, y, z), color, K.concrete + F);

    const trunk = new Kit();
    const head = new Kit();
    trunk.loft('y', ringY([[0.86, 0.17, 0.12], [1.02, 0.17, 0.12], [1.2, 0.22, 0.14], [1.42, 0.32, 0.175], [1.55, 0.29, 0.15], [1.64, 0.1, 0.09]]), suit, K.cloth + F, 16, 2.6);
    trunk.loft('y', ringY([[0.92, 0.185, 0.132], [1.02, 0.185, 0.132]]), accent, K.paint + F, 16, 2.6);
    trunk.loft('y', ringY([[0.8, 0.15, 0.11], [0.9, 0.18, 0.13], [0.93, 0.172, 0.122]]), dark, K.cloth + F, 14, 2.6);
    trunk.add(new THREE.CylinderGeometry(0.075, 0.085, 0.14, 10).translate(0, 1.67, 0), skin, K.skin + F);
    head.loft('y', ringY([[1.7, 0.06, 0.06, 0.02], [1.76, 0.125, 0.125, 0.01], [1.85, 0.155, 0.155], [1.96, 0.14, 0.145], [2.02, 0.07, 0.08]]), skin, K.skin + F, 16);
    if (extra !== 'flame' && extra !== 'rock' && extra !== 'alien') head.loft('y', ringY([[1.88, 0.163, 0.163, -0.015], [1.97, 0.155, 0.165, -0.01], [2.07, 0.09, 0.11, 0.01], [2.1, 0.02, 0.03, 0.03]]), hair, K.plain + F, 16);
    const eyes = extra === 'emblem' || extra === 'giant' ? 0xfff6e0 : accent;
    if (extra === 'emblem') head.box(0, 1.875, 0.148, 0.24, 0.06, 0.03, accent, K.paint + F);
    for (const s of [-1, 1]) head.box(s * 0.055, 1.875, 0.166, 0.05, 0.022, 0.008, eyes, K.glow + F);

    if (extra === 'emblem') {
      trunk.add(new THREE.OctahedronGeometry(0.105).scale(1, 1.35, 0.35).translate(0, 1.4, 0.175), 0xffc43d, K.glow + F);
      for (const s of [-1, 1]) trunk.add(new THREE.SphereGeometry(0.115, 12, 8).scale(1.15, 0.8, 1).translate(s * 0.34, 1.53, 0), accent, K.paint + F);
    } else if (extra === 'flame') {
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2;
        spike(head, Math.cos(a) * 0.09, 2.08 + (i % 3) * 0.04, Math.sin(a) * 0.09 - 0.02, 0.06, 0.24, i % 2 ? hair : accent, K.glow + F, -Math.cos(a) * 0.35, Math.sin(a) * 0.35);
      }
      for (const s of [-1, 1]) for (let i = 0; i < 3; i++) spike(trunk, s * (0.3 + i * 0.05), 1.62 + i * 0.03, -0.02, 0.06, 0.22 - i * 0.04, accent, K.glow + F, -s * 0.5);
      for (const [x, y, w, h] of [[0, 1.36, 0.04, 0.24], [-0.1, 1.44, 0.14, 0.03], [0.11, 1.28, 0.12, 0.03]] as const) trunk.box(x, y, 0.176, w, h, 0.012, accent, K.glow + F);
    } else if (extra === 'giant') {
      for (const s of [-1, 1]) {
        trunk.add(new THREE.SphereGeometry(0.19, 12, 8).scale(1.2, 0.85, 1.1).translate(s * 0.36, 1.55, 0), dark, K.concrete + F);
        spike(trunk, s * 0.44, 1.75, 0, 0.06, 0.18, accent, K.paint + F, -s * 0.4);
      }
      head.box(0, 1.93, 0.14, 0.24, 0.045, 0.06, dark, K.plain + F);
      head.box(0, 1.79, 0.145, 0.12, 0.035, 0.03, 0xf0ead8, K.plain + F);
      trunk.box(0, 1.0, 0.14, 0.14, 0.12, 0.03, accent, K.metal + F);
    } else if (extra === 'bolts') {
      for (const s of [-1, 1]) spike(head, s * 0.15, 2.04, -0.03, 0.035, 0.3, accent, K.glow + F, -s * 0.6, -0.4);
      for (const [x, y, t] of [[0.05, 1.45, 0.6], [-0.01, 1.36, -0.7], [0.05, 1.27, 0.6]] as const) trunk.add(new THREE.BoxGeometry(0.04, 0.15, 0.02).rotateZ(t).translate(x, y, 0.176), accent, K.glow + F);
    } else if (extra === 'ice') {
      for (const s of [-1, 1]) for (let i = 0; i < 3; i++) spike(trunk, s * (0.3 + i * 0.07), 1.66 - i * 0.03, -0.03 - i * 0.03, 0.055, 0.32 - i * 0.07, accent, K.glass + F, -s * (0.25 + i * 0.3));
      for (let i = -2; i <= 2; i++) spike(head, i * 0.055, 2.13 - Math.abs(i) * 0.02, 0.02, 0.028, 0.16 - Math.abs(i) * 0.03, accent, K.glow + F, -i * 0.2);
    } else if (extra === 'rock') {
      for (const s of [-1, 1]) {
        stone(trunk, s * 0.36, 1.57, 0, 0.19, suit);
        stone(trunk, s * 0.46, 1.47, -0.03, 0.12, dark);
      }
      stone(trunk, 0, 1.45, -0.17, 0.2, dark);
      stone(head, 0.02, 2.02, -0.02, 0.13, dark);
      for (const [x, y, t] of [[-0.07, 1.34, 0.5], [0.08, 1.42, -0.6], [0, 1.2, 0.1]] as const) trunk.add(new THREE.BoxGeometry(0.02, 0.17, 0.012).rotateZ(t).translate(x, y, 0.178), accent, K.glow + F);
    } else if (extra === 'wind') {
      head.add(new THREE.TorusGeometry(0.162, 0.016, 6, 22).rotateX(Math.PI / 2).translate(0, 1.93, -0.005), accent, K.glow + F);
      trunk.add(new THREE.TorusGeometry(0.07, 0.016, 6, 18).translate(0, 1.4, 0.175), accent, K.glow + F);
      const rings = new Kit();
      rings.add(new THREE.TorusGeometry(0.52, 0.018, 5, 36, Math.PI * 1.5).rotateX(Math.PI / 2 + 0.25).translate(0, 1.25, 0), accent, K.glow + F);
      rings.add(new THREE.TorusGeometry(0.42, 0.014, 5, 32, Math.PI * 1.3).rotateX(Math.PI / 2 - 0.3).rotateY(2.5).translate(0, 0.75, 0), 0xffffff, K.glow + F);
      this.rings = part(this.body, rings);
    } else if (extra === 'alien') {
      head.add(new THREE.SphereGeometry(0.22, 14, 10).scale(1, 1.15, 0.95).translate(0, 1.99, -0.02), skin, K.skin + F);
      for (const s of [-1, 1]) head.add(new THREE.SphereGeometry(0.075, 10, 8).scale(0.85, 1.35, 0.5).rotateZ(s * 0.5).translate(s * 0.085, 1.94, 0.18), 0x0b0f14, K.darkGlass + F);
      trunk.box(0, 1.38, 0.178, 0.12, 0.12, 0.02, accent, K.glow + F);
    } else if (extra === 'police') {
      head.add(new THREE.CylinderGeometry(0.175, 0.18, 0.09, 14).translate(0, 2.08, 0), dark, K.cloth + F);
      head.box(0, 2.04, 0.17, 0.22, 0.025, 0.11, dark, K.plain + F);
      trunk.box(-0.1, 1.45, 0.176, 0.08, 0.09, 0.02, 0xffd23c, K.metal + F);
    } else if (extra === 'none') {
      trunk.box(0, 1.4, 0.176, 0.3, 0.08, 0.02, 0xffd23c, K.glow + F);
    } else {
      head.loft('y', ringY([[1.6, 0.2, 0.17, -0.06], [1.85, 0.19, 0.19, -0.05], [2.05, 0.15, 0.17, -0.02], [2.17, 0.03, 0.05, -0.02]]), dark, K.cloth + F, 14);
      trunk.add(new THREE.OctahedronGeometry(0.08).scale(1, 1, 0.4).translate(0, 1.42, 0.178), accent, K.glow + F);
    }
    part(this.body, trunk);
    part(this.headGroup, head).position.y = -NECK;

    const fist = extra === 'giant' ? 1.7 : extra === 'rock' ? 1.45 : 1;
    for (const side of [-1, 1]) {
      const arm: Limb = { root: new THREE.Group(), joint: new THREE.Group() };
      arm.root.position.set(side * 0.4, 1.5, 0);
      arm.joint.position.y = -0.32;
      part(arm.root, new Kit().loft('y', ringY([[-0.34, 0.072, 0.072], [-0.14, 0.098, 0.1], [0.02, 0.095, 0.095], [0.07, 0.04, 0.04]]), suit, K.cloth + F, 12));
      const fore = new Kit().loft('y', ringY([[-0.28, 0.06 * fist, 0.058 * fist], [-0.12, 0.082 * fist, 0.08 * fist], [0.01, 0.07, 0.07]]), extra === 'rock' ? dark : accent, K.paint + F, 12);
      fore.loft('y', ringY([[-0.44 - (fist - 1) * 0.1, 0.04 * fist, 0.03 * fist], [-0.38, 0.07 * fist, 0.055 * fist], [-0.28, 0.055 * fist, 0.045 * fist]]), extra === 'emblem' ? dark : skin, K.cloth + F, 12, 3);
      if (extra === 'rock') stone(fore, side * 0.05, -0.16, 0.03, 0.09, suit);
      part(arm.joint, fore);
      arm.root.add(arm.joint);
      this.body.add(arm.root);
      this.arms.push(arm);

      const leg: Limb = { root: new THREE.Group(), joint: new THREE.Group() };
      leg.root.position.set(side * 0.12, 0.9, 0);
      leg.joint.position.y = -0.43;
      part(leg.root, new Kit().loft('y', ringY([[-0.46, 0.074, 0.076], [-0.2, 0.102, 0.11], [0.02, 0.112, 0.118]]), suit, K.cloth + F, 12));
      const shin = new Kit().loft('y', ringY([[-0.42, 0.07, 0.075], [-0.2, 0.09, 0.095], [-0.08, 0.085, 0.088], [-0.06, 0.072, 0.074], [0.02, 0.076, 0.078]]), accent, K.paint + F, 12);
      shin.loft('z', [[-0.1, 0.07, 0.055], [0.02, 0.09, 0.075], [0.18, 0.075, 0.048]].map(([z, a, b]) => ({ at: [0, -0.42, z!], a: a!, b: b! })), dark, K.paint + F, 12, 3);
      part(leg.joint, shin);
      leg.root.add(leg.joint);
      this.body.add(leg.root);
      this.legs.push(leg);
    }
  }

  /** Posição de um dos olhos no mundo (lado -1 ou 1). */
  eye(side: number, out: THREE.Vector3) {
    if (this.beast) return this.root.localToWorld(out.set(side * 0.1, this.beast.eye, 0.6));
    return this.headGroup.localToWorld(out.set(side * 0.055, 1.875 - NECK, 0.17));
  }

  private spring(name: string) {
    let s = this.springs.get(name);
    if (!s) this.springs.set(name, (s = new Spring()));
    return s;
  }

  update(position: THREE.Vector3, yaw: number, mode: PlayerMode, velocity: THREE.Vector3, holding: boolean, punch: number, time: number, dt: number, air?: Air) {
    dt = Math.min(dt, 0.05);
    const horizontal = Math.hypot(velocity.x, velocity.z);
    const speed = velocity.length();
    const forward = velocity.x * Math.sin(yaw) + velocity.z * Math.cos(yaw);
    const sideways = -velocity.x * Math.cos(yaw) + velocity.z * Math.sin(yaw);

    // Impulso ao decolar e agachamento ao pousar.
    if (mode !== this.lastMode && dt > 0) {
      if (mode === PlayerMode.Flying && this.lastMode === PlayerMode.Ground) this.spring('squash').kick(3.4);
      else if (mode === PlayerMode.Ground) this.spring('squash').kick(Math.min(7, 1.5 + this.lastFall * 0.2));
    }
    this.lastMode = mode;
    this.lastFall = Math.max(0, -velocity.y);
    const turned = Math.atan2(Math.sin(yaw - this.lastYaw), Math.cos(yaw - this.lastYaw));
    this.lastYaw = yaw;
    if (dt > 0) this.turn += (THREE.MathUtils.clamp(turned / dt, -6, 6) - this.turn) * Math.min(1, dt * 6);

    if (this.beast) {
      const air = mode === PlayerMode.Flying || mode === PlayerMode.Air;
      this.phase += horizontal * dt * (this.form.size > 1.2 ? 0.8 : 1.6 / Math.max(0.5, this.beast.eye));
      this.beast.animate(horizontal, this.phase, time, air, punch);
      this.root.position.set(position.x, position.y - PLAYER_FEET, position.z);
      this.root.rotation.y = yaw;
      const pitch = mode === PlayerMode.Flying ? THREE.MathUtils.clamp(-Math.atan2(velocity.y, horizontal + 8), -0.8, 0.8) : 0;
      this.tilt.rotation.set(this.spring('lean').to(pitch, dt, 55, 0.9), 0, this.spring('roll').to(THREE.MathUtils.clamp(this.turn * Math.min(horizontal, 30) * 0.008, -0.5, 0.5), dt, 45, 0.85));
      this.body.scale.set(1, 1, 1);
      this.root.updateWorldMatrix(true, true);
      return;
    }

    let lean = 0;
    let roll = 0;
    let bob = 0;
    let twist = 0;
    const arm = [0, 0];
    const elbow = [-0.2, -0.2];
    const leg = [0, 0];
    const knee = [0.05, 0.05];
    const spread = [0.12, 0.12];
    const sway = Math.sin(time * 1.6);
    if (mode === PlayerMode.Flying) {
      const go = smooth(speed, 1, 9);
      const fast = smooth(speed, 16, 34);
      const faster = smooth(speed, 55, 90);
      // O corpo aponta para onde vai: de pé parado, deitado na horizontal, de cabeça no mergulho.
      const angle = THREE.MathUtils.clamp(Math.atan2(forward, velocity.y + 0.001), -0.6, 2.95);
      lean = angle * smooth(speed, 0, 30) + 0.06;
      // Nas curvas o herói inclina, como quem plana.
      roll = THREE.MathUtils.clamp(this.turn * Math.min(horizontal, 45) * 0.009 + sideways * 0.012, -0.75, 0.75);
      bob = (1 - go) * Math.sin(time * 1.9) * 0.08 + go * Math.sin(time * 7) * 0.008 * fast;
      const rising = velocity.y > 12 && horizontal < velocity.y * 0.7;
      for (let i = 0; i < 2; i++) {
        const s = i ? 1 : -1;
        const hover = 0.06 * sway * s + 0.05;
        arm[i] = THREE.MathUtils.lerp(hover, 0.42, go);
        elbow[i] = THREE.MathUtils.lerp(-0.32 - 0.06 * sway, -0.14, go);
        spread[i] = THREE.MathUtils.lerp(0.3 + 0.04 * Math.sin(time * 1.3 + i), 0.13, go);
      }
      // Um punho à frente em velocidade; os dois quando é muito rápido.
      arm[1] = THREE.MathUtils.lerp(arm[1]!, -3.05, rising ? 1 : fast);
      elbow[1] = THREE.MathUtils.lerp(elbow[1]!, 0, rising ? 1 : fast);
      arm[0] = THREE.MathUtils.lerp(arm[0]!, -3.05, faster);
      elbow[0] = THREE.MathUtils.lerp(elbow[0]!, 0, faster);
      const kick = Math.sin(time * 1.15) * 0.07 * (1 - go);
      leg[0] = THREE.MathUtils.lerp(-0.28 + kick, 0.06, go) + Math.sin(time * 9) * 0.025 * fast;
      leg[1] = THREE.MathUtils.lerp(0.1 - kick, 0.02, go) - Math.sin(time * 9) * 0.025 * fast;
      knee[0] = THREE.MathUtils.lerp(0.75 + kick, 0.1, go);
      knee[1] = THREE.MathUtils.lerp(0.22 - kick, 0.06 + 0.2 * (1 - fast), go);
      spread[0] = Math.max(spread[0]!, 0.13);
    } else if (mode === PlayerMode.Ground) {
      this.phase += horizontal * dt * (horizontal > 14 ? 0.9 : 1.35);
      const amp = Math.min(0.95, horizontal / 8);
      const swing = Math.sin(this.phase) * amp;
      arm[0] = -swing + 0.02 * sway * (1 - amp);
      arm[1] = swing - 0.02 * sway * (1 - amp);
      leg[0] = swing;
      leg[1] = -swing;
      knee[0] = Math.max(0, Math.sin(this.phase + 1.6)) * amp * 1.5 + 0.05;
      knee[1] = Math.max(0, Math.sin(this.phase + 1.6 + Math.PI)) * amp * 1.5 + 0.05;
      elbow[0] = elbow[1] = -0.2 - amp * 1.1;
      // Quadril sobe e desce e o tronco gira junto com os braços.
      bob = Math.abs(Math.cos(this.phase)) * 0.07 * amp + Math.sin(time * 1.8) * 0.006;
      twist = Math.sin(this.phase) * 0.11 * amp;
      lean = horizontal > 9 ? Math.min(0.42, 0.14 + horizontal * 0.006) : horizontal * 0.012;
      roll = THREE.MathUtils.clamp(this.turn * horizontal * 0.006, -0.3, 0.3);
    } else if (mode === PlayerMode.Slam) {
      arm[0] = velocity.y > 0 ? -2.9 : -0.4;
      arm[1] = -2.9;
      leg[0] = -0.9;
      leg[1] = 0.3;
      knee[0] = 1.3;
      lean = velocity.y > 0 ? 0 : 0.6;
    } else {
      // No ar: braços abrem na queda e um joelho sobe no salto.
      const falling = smooth(-velocity.y, 0, 18);
      arm[0] = arm[1] = THREE.MathUtils.lerp(-0.7, -0.25, falling);
      spread[0] = spread[1] = THREE.MathUtils.lerp(0.35, 1.15, falling);
      elbow[0] = elbow[1] = -0.4;
      leg[0] = THREE.MathUtils.lerp(-0.85, -0.25, falling);
      leg[1] = 0.28;
      knee[0] = THREE.MathUtils.lerp(1.3, 0.5, falling);
      knee[1] = 0.35 + falling * 0.3 + Math.sin(time * 8) * 0.12 * falling;
      lean = falling * 0.18;
    }
    if (holding) {
      arm[0] = arm[1] = -Math.PI + 0.15;
      elbow[0] = elbow[1] = 0;
      spread[0] = spread[1] = 0.05;
    }
    if (punch > 0.05) {
      arm[1] = -1.6 * Math.min(1, punch * 1.6);
      elbow[1] = -0.05;
      twist = -0.35 * punch;
      if (!holding) {
        arm[0] = 0.5;
        elbow[0] = -1.8;
      }
    }

    const squash = Math.max(-0.4, Math.min(1, this.spring('squash').to(0, dt, 90, 0.55)));
    for (let i = 0; i < 2; i++) {
      knee[i] = knee[i]! + squash * 1.5;
      leg[i] = leg[i]! - squash * 0.8;
    }
    lean += squash * 0.25;

    this.root.position.set(position.x, position.y - PLAYER_FEET + (bob - Math.max(0, squash) * 0.3) * this.form.size, position.z);
    this.root.rotation.y = yaw;
    this.tilt.rotation.x = this.spring('lean').to(lean, dt, 55, 0.9);
    this.tilt.rotation.z = this.spring('roll').to(roll, dt, 45, 0.85);
    this.tilt.rotation.y = this.spring('twist').to(twist, dt);
    // A cabeça compensa o corpo para continuar olhando à frente.
    this.headGroup.rotation.x = this.spring('head').to(THREE.MathUtils.clamp(-this.tilt.rotation.x * 0.72, -1.15, 0.5), dt, 70, 0.9);
    this.headGroup.rotation.y = this.spring('look').to(speed < 1 ? Math.sin(time * 0.37) * 0.25 : -this.turn * 0.08, dt, 40, 0.9);
    this.body.scale.y = 1 + Math.sin(time * 1.8) * 0.006;
    if (this.rings) this.rings.rotation.y = time * 4;

    for (let i = 0; i < 2; i++) {
      this.arms[i]!.root.rotation.x = this.spring(`a${i}`).to(arm[i]!, dt, 150, 0.78);
      this.arms[i]!.root.rotation.z = this.spring(`s${i}`).to(i ? spread[i]! : -spread[i]!, dt);
      this.arms[i]!.joint.rotation.x = this.spring(`e${i}`).to(elbow[i]!, dt, 120, 0.75);
      this.legs[i]!.root.rotation.x = this.spring(`l${i}`).to(leg[i]!, dt, 190, 0.85);
      this.legs[i]!.joint.rotation.x = this.spring(`k${i}`).to(knee[i]!, dt, 190, 0.85);
    }

    this.root.updateWorldMatrix(true, true);
    this.wind.copy(velocity).negate();
    this.cape.update(this.body.matrixWorld, air?.wind ?? this.wind, air?.gravity ?? EARTH, dt, air?.floor);
  }
}
