/** Modelo do herói (design original) com poses procedurais. */
import * as THREE from 'three';
import { PLAYER_FEET } from '../shared/constants';
import { PlayerMode } from '../shared/protocol';

const mat = (color: number, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.55, flatShading: true, ...extra });

export class Hero {
  readonly root = new THREE.Group();
  private tilt = new THREE.Group();
  private body = new THREE.Group();
  private arms: THREE.Group[] = [];
  private legs: THREE.Group[] = [];
  private cape: THREE.Mesh;
  private capeBase: Float32Array;
  private phase = 0;
  private lean = 0;

  constructor(scene: THREE.Scene) {
    const suit = mat(0x0e8f94, { metalness: 0.2 });
    const accent = mat(0xff7a1a);
    const skin = mat(0xc98d62);
    const dark = mat(0x172033);
    const part = (parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      parent.add(mesh);
      return mesh;
    };
    // O corpo gira em torno do quadril quando voa.
    this.tilt.position.y = 0.95;
    this.body.position.y = -0.95;
    this.tilt.add(this.body);
    this.root.add(this.tilt);

    part(this.body, new THREE.CylinderGeometry(0.34, 0.24, 0.68, 8), suit, 0, 1.3, 0);
    part(this.body, new THREE.CylinderGeometry(0.25, 0.25, 0.14, 8), accent, 0, 0.94, 0);
    part(this.body, new THREE.OctahedronGeometry(0.12), mat(0xffc43d, { emissive: 0x7a4a00 }), 0, 1.4, 0.3).scale.set(1, 1.3, 0.45);
    part(this.body, new THREE.IcosahedronGeometry(0.2, 1), skin, 0, 1.84, 0);
    part(this.body, new THREE.SphereGeometry(0.215, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.55), dark, 0, 1.87, -0.02).rotation.x = -0.35;
    part(this.body, new THREE.BoxGeometry(0.3, 0.07, 0.08), accent, 0, 1.85, 0.17);

    for (const side of [-1, 1]) {
      const arm = new THREE.Group();
      arm.position.set(side * 0.4, 1.55, 0);
      part(arm, new THREE.IcosahedronGeometry(0.15, 0), accent, 0, 0, 0);
      part(arm, new THREE.CylinderGeometry(0.11, 0.085, 0.5, 6), suit, 0, -0.27, 0);
      part(arm, new THREE.CylinderGeometry(0.095, 0.085, 0.24, 6), accent, 0, -0.6, 0);
      part(arm, new THREE.IcosahedronGeometry(0.11, 0), skin, 0, -0.78, 0);
      this.body.add(arm);
      this.arms.push(arm);

      const leg = new THREE.Group();
      leg.position.set(side * 0.15, 0.92, 0);
      part(leg, new THREE.CylinderGeometry(0.13, 0.1, 0.52, 6), suit, 0, -0.26, 0);
      part(leg, new THREE.CylinderGeometry(0.11, 0.09, 0.4, 6), accent, 0, -0.68, 0);
      part(leg, new THREE.BoxGeometry(0.18, 0.12, 0.32), dark, 0, -0.86, 0.06);
      this.body.add(leg);
      this.legs.push(leg);
    }

    const capeGeometry = new THREE.PlaneGeometry(0.66, 1.1, 4, 8).translate(0, -0.55, 0);
    this.capeBase = Float32Array.from(capeGeometry.getAttribute('position').array);
    this.cape = part(this.body, capeGeometry, mat(0xff5a1f, { side: THREE.DoubleSide }), 0, 1.6, -0.3);
    scene.add(this.root);
  }

  update(position: THREE.Vector3, yaw: number, mode: PlayerMode, velocity: THREE.Vector3, holding: boolean, punch: number, time: number, dt: number) {
    this.root.position.set(position.x, position.y - PLAYER_FEET, position.z);
    this.root.rotation.y = yaw;
    const horizontal = Math.hypot(velocity.x, velocity.z);
    const speed = velocity.length();
    const flying = mode === PlayerMode.Flying;

    let lean = 0;
    let [armL, armR, legL, legR] = [0, 0, 0, 0];
    let spread = 0.1;
    if (flying) {
      lean = Math.min(1, horizontal / 30) * (Math.PI / 2 - Math.atan2(Math.max(0, velocity.y), horizontal + 1) * 0.9) * 0.95;
      armR = speed > 14 ? -3 : -0.2;
      armL = speed > 30 ? -3 : -0.25;
      legL = 0.08;
      legR = speed > 10 ? 0.12 : -0.35;
      spread = 0.14;
    } else if (mode === PlayerMode.Ground) {
      this.phase += horizontal * dt * 1.5;
      const swing = Math.sin(this.phase) * Math.min(0.95, horizontal / 8);
      [armL, armR, legL, legR] = [-swing, swing, swing, -swing];
      lean = horizontal > 9 ? 0.25 : horizontal * 0.01;
    } else if (mode === PlayerMode.Slam) {
      [armL, armR] = velocity.y > 0 ? [-2.9, -2.9] : [-0.4, -2.9];
      [legL, legR] = [-0.9, 0.3];
      lean = velocity.y > 0 ? 0 : 0.6;
    } else {
      [armL, armR, legL, legR] = [-0.5, -0.5, -0.5, 0.25];
      spread = 0.4;
    }
    if (holding) {
      armL = armR = -Math.PI + 0.15;
      spread = 0.05;
    }
    if (punch > 0.05) {
      armR = -1.6 * Math.min(1, punch * 1.6);
      armL = holding ? armR : 0.5;
    }
    this.lean += (lean - this.lean) * Math.min(1, dt * 9);
    this.tilt.rotation.x = this.lean;
    const smooth = Math.min(1, dt * 18);
    this.arms.forEach((arm, i) => {
      arm.rotation.x += ((i ? armR : armL) - arm.rotation.x) * smooth;
      arm.rotation.z += ((i ? spread : -spread) - arm.rotation.z) * smooth;
    });
    this.legs.forEach((leg, i) => (leg.rotation.x += ((i ? legR : legL) - leg.rotation.x) * smooth));

    // Capa: levanta com a velocidade e ondula.
    const lift = Math.min(1.35, speed / 22 + (velocity.y < -8 ? 0.8 : 0));
    this.cape.rotation.x = 0.12 + Math.max(0, lift - this.lean * 0.9);
    const positions = this.cape.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < positions.count; i++) {
      const y = this.capeBase[i * 3 + 1]!;
      const x = this.capeBase[i * 3]!;
      const depth = -y;
      positions.setZ(i, Math.sin(time * (5 + speed * 0.3) + depth * 5 + x * 3) * depth * (0.04 + Math.min(0.1, speed * 0.003)));
      positions.setX(i, x * (1 + depth * 0.35));
    }
    positions.needsUpdate = true;
  }
}
