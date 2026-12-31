/** As formas animais do Metamorfo: corpo, pernas, cauda e asas com pivôs próprios. */
import * as THREE from 'three';
import { Beast } from '../shared/forms';
import { FIXED, K, Kit } from './kit';
import { quadruped } from './models';

const F = FIXED;
const DARK = 0x15161b;
const IVORY = 0xf0e8d2;

export interface BeastModel {
  group: THREE.Group;
  /** Altura dos olhos. */
  eye: number;
  animate(speed: number, phase: number, time: number, flying: boolean, punch: number): void;
}

type Mesh = (parent: THREE.Object3D, kit: Kit, x?: number, y?: number, z?: number) => THREE.Mesh;

/** Tamanho e jeito de cada quadrúpede: [meia largura, altura, meio comprimento, opções]. */
const FOUR: Partial<Record<Beast, [number, number, number, Parameters<typeof quadruped>[4]]>> = {
  [Beast.Lobo]: [0.24, 0.72, 0.56, { neck: 0.3, head: 0.22, ears: 0.15, tail: 0.6, legW: 0.065, hoof: 0x2b2624 }],
  [Beast.Touro]: [0.52, 1.1, 0.95, { neck: 0.28, head: 0.34, ears: 0.12, tail: 0.8, horns: true, legW: 0.13, hoof: 0x1d1917 }],
  [Beast.Elefante]: [0.85, 2, 1.35, { neck: 0.35, head: 0.6, ears: 0.1, tail: 0.9, legW: 0.26, hoof: 0x55575e }],
  [Beast.Gato]: [0.13, 0.34, 0.26, { neck: 0.14, head: 0.13, ears: 0.09, tail: 0.44, legW: 0.033, hoof: 0xefe9df }],
  [Beast.Cavalo]: [0.36, 1.25, 0.82, { neck: 0.72, head: 0.26, ears: 0.11, tail: 0.9, mane: 0x2e1f16, legW: 0.08, hoof: 0x2b2624 }],
  [Beast.Cachorro]: [0.2, 0.52, 0.4, { neck: 0.26, head: 0.18, ears: 0.11, tail: 0.36, legW: 0.055, hoof: 0x3a2f2a }],
  [Beast.Vaca]: [0.46, 1.05, 0.9, { neck: 0.3, head: 0.31, ears: 0.12, tail: 0.75, horns: true, spots: true, legW: 0.11, hoof: 0x2b2624 }],
  [Beast.Camelo]: [0.38, 1.5, 0.8, { neck: 0.95, head: 0.23, ears: 0.09, tail: 0.6, hump: true, legW: 0.08, hoof: 0x6b5236 }],
};

export function buildBeast(beast: Beast, coat: number, material: THREE.Material): BeastModel {
  const group = new THREE.Group();
  const mesh: Mesh = (parent, kit, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(kit.build(), material);
    m.position.set(x, y, z);
    m.castShadow = true;
    parent.add(m);
    return m;
  };
  const four = FOUR[beast];
  if (four) {
    const [w, y, l, o] = four;
    const b = quadruped(w, y, l, coat, o);
    if (beast === Beast.Elefante) {
      // Tromba, presas e orelhas de abano.
      const hz = l + o.head * 0.9;
      const top = y + o.neck;
      b.body.loft('y', [{ at: [0, 0.35, hz + 1.05], a: 0.09, b: 0.09 }, { at: [0, top - 0.55, hz + 0.95], a: 0.17, b: 0.17 }, { at: [0, top, hz + o.head * 0.7], a: 0.28, b: 0.28 }], coat, K.cloth + F, 10);
      for (const s of [-1, 1]) {
        b.body.add(new THREE.ConeGeometry(0.09, 0.95, 8).rotateX(2.1).translate(s * 0.27, top - 0.45, hz + 0.85), IVORY, K.plain + F);
        b.body.add(new THREE.IcosahedronGeometry(0.6, 1).scale(0.16, 1, 0.8).translate(s * 0.68, top, hz - 0.2), coat, K.cloth + F);
      }
    }
    mesh(group, b.body);
    const [dx, hy, dz] = b.hips;
    const legs = ([[1, 1], [-1, 1], [1, -1], [-1, -1]] as const).map(([sx, sz]) => mesh(group, b.leg, sx * dx, hy, sz * dz));
    return {
      group, eye: y + o.neck + o.head * 0.4,
      animate(speed, phase, time, _flying, punch) {
        const amp = Math.min(0.85, speed / 7);
        // Patas cruzadas andam juntas, como no trote.
        legs.forEach((leg, i) => (leg.rotation.x = Math.sin(phase + (i === 1 || i === 2 ? Math.PI : 0)) * amp));
        group.position.y = Math.abs(Math.cos(phase)) * amp * 0.08 * y + Math.sin(time * 2) * 0.008;
        // No bote, as patas da frente sobem.
        group.rotation.x = -punch * 0.35;
      },
    };
  }

  if (beast === Beast.Aguia || beast === Beast.Pombo) {
    const s = beast === Beast.Aguia ? 1 : 0.34;
    const head = beast === Beast.Aguia ? 0xf2f0ea : coat;
    const body = new Kit();
    body.loft('z', ([[-0.75, 0.05, 0.04], [-0.35, 0.22, 0.2], [0.15, 0.3, 0.29], [0.5, 0.17, 0.18]] as const).map(([z, a, h]) => ({ at: [0, 0.75 * s, z * s], a: a * s, b: h * s })), coat, K.cloth + F, 12);
    body.add(new THREE.IcosahedronGeometry(0.19 * s, 1).translate(0, 0.93 * s, 0.6 * s), head, K.cloth + F);
    body.add(new THREE.ConeGeometry(0.08 * s, 0.28 * s, 8).rotateX(Math.PI / 2).translate(0, 0.9 * s, 0.86 * s), 0xf2b12a, K.plain + F);
    for (const side of [-1, 1]) {
      body.box(side * 0.12 * s, 0.98 * s, 0.73 * s, 0.05 * s, 0.05 * s, 0.05 * s, DARK, K.plain + F);
      body.box(side * 0.13 * s, 0.28 * s, -0.05 * s, 0.08 * s, 0.5 * s, 0.08 * s, 0xf2b12a, K.plain + F);
    }
    body.quad([[-0.28 * s, 0.75 * s, -1.25 * s], [0.28 * s, 0.75 * s, -1.25 * s], [0.08 * s, 0.77 * s, -0.6 * s], [-0.08 * s, 0.77 * s, -0.6 * s]], head, K.cloth + F);
    mesh(group, body);
    const wings = [-1, 1].map((side) => {
      const wing = new Kit();
      const q: [number, number, number][] = [[0, 0, -0.35 * s], [0, 0, 0.3 * s], [side * 1.6 * s, 0, 0.05 * s], [side * 1.45 * s, 0, -0.3 * s]];
      wing.quad(q, coat, K.cloth + F);
      wing.quad([q[3]!, q[2]!, q[1]!, q[0]!], coat, K.cloth + F);
      return mesh(group, wing, side * 0.22 * s, 0.85 * s, 0);
    });
    return {
      group, eye: 1 * s,
      animate(speed, _phase, time, flying) {
        // Parada no chão, fecha as asas; no ar, bate e plana.
        const beat = flying ? Math.sin(time * (speed > 25 ? 3 : 8)) * (speed > 25 ? 0.15 : 0.65) : -1.15;
        wings[0]!.rotation.z = -beat;
        wings[1]!.rotation.z = beat;
        group.position.y = flying ? Math.sin(time * 3) * 0.05 : 0;
      },
    };
  }

  // Tiranossauro: duas pernas fortes, cauda longa e uma boca enorme.
  const body = new Kit();
  body.loft('z', ([[-0.85, 0.35, 0.38], [0, 0.6, 0.68], [0.75, 0.42, 0.55]] as const).map(([z, a, h]) => ({ at: [0, 2, z], a, b: h })), coat, K.cloth + F, 14);
  body.loft('y', [{ at: [0, 2.1, 0.65], a: 0.3, b: 0.36 }, { at: [0, 3, 1.15], a: 0.24, b: 0.28 }], coat, K.cloth + F, 10);
  body.box(0, 3.25, 1.55, 0.6, 0.48, 1.05, coat, K.cloth + F);
  for (const s of [-1, 1]) {
    body.box(s * 0.31, 3.36, 1.4, 0.06, 0.11, 0.11, 0xf2d13a, K.plain + F);
    for (let i = 0; i < 4; i++) body.add(new THREE.ConeGeometry(0.045, 0.16, 5).rotateX(Math.PI).translate(s * 0.22, 2.96, 1.55 + i * 0.16), IVORY, K.plain + F);
    body.box(s * 0.42, 1.95, 0.85, 0.14, 0.14, 0.5, coat, K.cloth + F);
  }
  mesh(group, body);
  const jaw = new Kit().box(0, 0, 0.45, 0.48, 0.2, 0.9, coat, K.cloth + F);
  const mouth = mesh(group, jaw, 0, 2.85, 1.05);
  const tail = new Kit().loft('z', [{ at: [0, -0.15, -2.1], a: 0.04, b: 0.04 }, { at: [0, 0, 0], a: 0.35, b: 0.38 }], coat, K.cloth + F, 10);
  const whip = mesh(group, tail, 0, 2, -0.8);
  const leg = new Kit();
  leg.loft('y', [{ at: [0, -0.8, -0.1], a: 0.15, b: 0.18 }, { at: [0, 0, 0], a: 0.3, b: 0.42 }], coat, K.cloth + F, 10);
  leg.loft('y', [{ at: [0, -1.65, 0.05], a: 0.13, b: 0.14 }, { at: [0, -0.75, -0.12], a: 0.17, b: 0.19 }], coat, K.cloth + F, 8);
  leg.box(0, -1.68, 0.22, 0.4, 0.16, 0.62, coat, K.cloth + F);
  const legs = [-1, 1].map((s) => mesh(group, leg, s * 0.55, 1.76, -0.1));
  return {
    group, eye: 3.35,
    animate(speed, phase, time, _flying, punch) {
      const amp = Math.min(0.7, speed / 9);
      legs.forEach((l, i) => (l.rotation.x = Math.sin(phase + i * Math.PI) * amp));
      group.position.y = Math.abs(Math.cos(phase)) * amp * 0.2;
      whip.rotation.y = Math.sin(time * 2.2) * 0.25 + Math.sin(phase) * amp * 0.2;
      mouth.rotation.x = 0.1 + punch * 0.55 + Math.max(0, Math.sin(time * 0.9)) * 0.08;
    },
  };
}
