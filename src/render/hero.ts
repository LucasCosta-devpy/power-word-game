/** Modelo do herói (design original) com poses procedurais. */
import * as THREE from 'three';
import { PLAYER_FEET } from '../shared/constants';
import { PlayerMode } from '../shared/protocol';
import { FIXED, K, Kit, kitMaterial, type Ring } from './kit';

const SUIT = 0x13969c;
const SUIT_DARK = 0x0c5f68;
const ACCENT = 0xff7a1a;
const SKIN = 0xc98d62;
const HAIR = 0x1b2033;

const F = FIXED;
const ringY = (list: [number, number, number, number?][]): Ring[] => list.map(([y, a, b, z]) => ({ at: [0, y, z ?? 0], a, b }));

interface Limb { root: THREE.Group; joint: THREE.Group }

export class Hero {
  readonly root = new THREE.Group();
  private tilt = new THREE.Group();
  private body = new THREE.Group();
  private arms: Limb[] = [];
  private legs: Limb[] = [];
  private cape: THREE.Mesh;
  private capeBase: Float32Array;
  private phase = 0;
  private lean = 0;

  constructor(scene: THREE.Object3D) {
    const material = kitMaterial({ local: true, rim: 0.45 });
    const part = (parent: THREE.Object3D, kit: Kit) => {
      const mesh = new THREE.Mesh(kit.build(), material);
      mesh.castShadow = true;
      parent.add(mesh);
      return mesh;
    };
    // O corpo gira em torno do quadril quando voa.
    this.tilt.position.y = 0.95;
    this.body.position.y = -0.95;
    this.tilt.add(this.body);
    this.root.add(this.tilt);

    const trunk = new Kit();
    trunk.loft('y', ringY([[0.86, 0.17, 0.12], [1.02, 0.17, 0.12], [1.2, 0.22, 0.14], [1.42, 0.32, 0.175], [1.55, 0.29, 0.15], [1.64, 0.1, 0.09]]), SUIT, K.cloth + F, 16, 2.6);
    trunk.loft('y', ringY([[0.92, 0.185, 0.132], [1.02, 0.185, 0.132]]), ACCENT, K.paint + F, 16, 2.6);
    trunk.loft('y', ringY([[0.8, 0.15, 0.11], [0.9, 0.18, 0.13], [0.93, 0.172, 0.122]]), SUIT_DARK, K.cloth + F, 14, 2.6);
    // Emblema em forma de losango.
    trunk.add(new THREE.OctahedronGeometry(0.105).scale(1, 1.35, 0.35).translate(0, 1.4, 0.175), 0xffc43d, K.glow + F);
    trunk.add(new THREE.CylinderGeometry(0.075, 0.085, 0.14, 10).translate(0, 1.67, 0), SKIN, K.skin + F);
    trunk.loft('y', ringY([[1.7, 0.06, 0.06, 0.02], [1.76, 0.125, 0.125, 0.01], [1.85, 0.155, 0.155], [1.96, 0.14, 0.145], [2.02, 0.07, 0.08]]), SKIN, K.skin + F, 16);
    trunk.loft('y', ringY([[1.88, 0.163, 0.163, -0.015], [1.97, 0.155, 0.165, -0.01], [2.07, 0.09, 0.11, 0.01], [2.1, 0.02, 0.03, 0.03]]), HAIR, K.plain + F, 16);
    trunk.box(0, 1.875, 0.148, 0.24, 0.06, 0.03, ACCENT, K.paint + F);
    for (const s of [-1, 1]) {
      trunk.box(s * 0.055, 1.875, 0.166, 0.05, 0.022, 0.008, 0xfff6e0, K.glow + F);
      trunk.add(new THREE.SphereGeometry(0.115, 12, 8).scale(1.15, 0.8, 1).translate(s * 0.34, 1.53, 0), ACCENT, K.paint + F);
    }
    part(this.body, trunk);

    for (const side of [-1, 1]) {
      const arm: Limb = { root: new THREE.Group(), joint: new THREE.Group() };
      arm.root.position.set(side * 0.4, 1.5, 0);
      arm.joint.position.y = -0.32;
      part(arm.root, new Kit().loft('y', ringY([[-0.34, 0.072, 0.072], [-0.14, 0.098, 0.1], [0.02, 0.095, 0.095], [0.07, 0.04, 0.04]]), SUIT, K.cloth + F, 12));
      const fore = new Kit().loft('y', ringY([[-0.28, 0.06, 0.058], [-0.12, 0.082, 0.08], [0.01, 0.07, 0.07]]), ACCENT, K.paint + F, 12);
      fore.loft('y', ringY([[-0.44, 0.04, 0.03], [-0.38, 0.07, 0.055], [-0.28, 0.055, 0.045]]), SUIT_DARK, K.cloth + F, 12, 3);
      part(arm.joint, fore);
      arm.root.add(arm.joint);
      this.body.add(arm.root);
      this.arms.push(arm);

      const leg: Limb = { root: new THREE.Group(), joint: new THREE.Group() };
      leg.root.position.set(side * 0.12, 0.9, 0);
      leg.joint.position.y = -0.43;
      part(leg.root, new Kit().loft('y', ringY([[-0.46, 0.074, 0.076], [-0.2, 0.102, 0.11], [0.02, 0.112, 0.118]]), SUIT, K.cloth + F, 12));
      const shin = new Kit().loft('y', ringY([[-0.42, 0.07, 0.075], [-0.2, 0.09, 0.095], [-0.08, 0.085, 0.088], [-0.06, 0.072, 0.074], [0.02, 0.076, 0.078]]), ACCENT, K.paint + F, 12);
      shin.loft('z', [[-0.1, 0.07, 0.055], [0.02, 0.09, 0.075], [0.18, 0.075, 0.048]].map(([z, a, b]) => ({ at: [0, -0.42, z!], a: a!, b: b! })), SUIT_DARK, K.paint + F, 12, 3);
      part(leg.joint, shin);
      leg.root.add(leg.joint);
      this.body.add(leg.root);
      this.legs.push(leg);
    }

    const capeGeometry = new THREE.PlaneGeometry(0.6, 1.15, 5, 10).translate(0, -0.575, 0);
    this.capeBase = Float32Array.from(capeGeometry.getAttribute('position').array);
    this.cape = new THREE.Mesh(capeGeometry, new THREE.MeshStandardMaterial({ color: 0xff5a1f, roughness: 0.6, side: THREE.DoubleSide }));
    this.cape.position.set(0, 1.58, -0.2);
    this.cape.castShadow = true;
    this.body.add(this.cape);
    scene.add(this.root);
  }

  /** Posição de um dos olhos no mundo (lado -1 ou 1). */
  eye(side: number, out: THREE.Vector3) {
    return this.body.localToWorld(out.set(side * 0.055, 1.875, 0.17));
  }

  update(position: THREE.Vector3, yaw: number, mode: PlayerMode, velocity: THREE.Vector3, holding: boolean, punch: number, time: number, dt: number) {
    this.root.position.set(position.x, position.y - PLAYER_FEET, position.z);
    this.root.rotation.y = yaw;
    const horizontal = Math.hypot(velocity.x, velocity.z);
    const speed = velocity.length();

    let lean = 0;
    const arm = [0, 0];
    const elbow = [-0.2, -0.2];
    const leg = [0, 0];
    const knee = [0.05, 0.05];
    let spread = 0.12;
    if (mode === PlayerMode.Flying) {
      lean = Math.min(1, horizontal / 30) * (Math.PI / 2 - Math.atan2(Math.max(0, velocity.y), horizontal + 1) * 0.9) * 0.95;
      arm[1] = speed > 14 ? -3 : -0.2;
      arm[0] = speed > 30 ? -3 : -0.25;
      elbow[1] = speed > 14 ? 0 : -0.3;
      elbow[0] = speed > 30 ? 0 : -0.4;
      leg[0] = 0.08;
      leg[1] = speed > 10 ? 0.12 : -0.35;
      knee[1] = speed > 10 ? 0.1 : 0.75;
      spread = 0.16;
    } else if (mode === PlayerMode.Ground) {
      this.phase += horizontal * dt * 1.35;
      const amp = Math.min(0.95, horizontal / 8);
      const swing = Math.sin(this.phase) * amp;
      arm[0] = -swing;
      arm[1] = swing;
      leg[0] = swing;
      leg[1] = -swing;
      knee[0] = Math.max(0, Math.sin(this.phase + 1.6)) * amp * 1.5 + 0.05;
      knee[1] = Math.max(0, Math.sin(this.phase + 1.6 + Math.PI)) * amp * 1.5 + 0.05;
      elbow[0] = elbow[1] = -0.2 - amp * 1.1;
      lean = horizontal > 9 ? 0.25 : horizontal * 0.01;
    } else if (mode === PlayerMode.Slam) {
      arm[0] = velocity.y > 0 ? -2.9 : -0.4;
      arm[1] = -2.9;
      leg[0] = -0.9;
      leg[1] = 0.3;
      knee[0] = 1.3;
      lean = velocity.y > 0 ? 0 : 0.6;
    } else {
      arm[0] = arm[1] = -0.5;
      leg[0] = -0.5;
      leg[1] = 0.25;
      knee[0] = 0.9;
      knee[1] = 0.3;
      spread = 0.4;
    }
    if (holding) {
      arm[0] = arm[1] = -Math.PI + 0.15;
      elbow[0] = elbow[1] = 0;
      spread = 0.05;
    }
    if (punch > 0.05) {
      arm[1] = -1.6 * Math.min(1, punch * 1.6);
      elbow[1] = -0.05;
      if (!holding) {
        arm[0] = 0.5;
        elbow[0] = -1.8;
      }
    }
    this.lean += (lean - this.lean) * Math.min(1, dt * 9);
    this.tilt.rotation.x = this.lean;
    const smooth = Math.min(1, dt * 18);
    const ease = (o: THREE.Euler, axis: 'x' | 'z', to: number) => (o[axis] += (to - o[axis]) * smooth);
    for (let i = 0; i < 2; i++) {
      ease(this.arms[i]!.root.rotation, 'x', arm[i]!);
      ease(this.arms[i]!.root.rotation, 'z', i ? spread : -spread);
      ease(this.arms[i]!.joint.rotation, 'x', elbow[i]!);
      ease(this.legs[i]!.root.rotation, 'x', leg[i]!);
      ease(this.legs[i]!.joint.rotation, 'x', knee[i]!);
    }

    // Capa: levanta com a velocidade e ondula.
    const lift = Math.min(1.35, speed / 22 + (velocity.y < -8 ? 0.8 : 0));
    this.cape.rotation.x = 0.12 + Math.max(0, lift - this.lean * 0.9);
    const positions = this.cape.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < positions.count; i++) {
      const y = this.capeBase[i * 3 + 1]!;
      const x = this.capeBase[i * 3]!;
      const depth = -y;
      positions.setZ(i, Math.sin(time * (5 + speed * 0.3) + depth * 5 + x * 3) * depth * (0.04 + Math.min(0.1, speed * 0.003)));
      positions.setX(i, x * (1 + depth * 0.4));
    }
    positions.needsUpdate = true;
    this.cape.geometry.computeVertexNormals();
  }
}
