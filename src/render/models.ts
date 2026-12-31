/** Modelos low-poly arredondados, todos gerados por código. */
import * as THREE from 'three';
import { AnimalKind, PropType } from '../shared/worldgen';
import { CarType, VEHICLES } from '../shared/vehicles';
import { FIXED, K, Kit, type Ring } from './kit';

const F = FIXED;
const WHITE = 0xffffff;
const DARK = 0x23272e;
const TIRE = 0x17181c;
const STEEL = 0xc3c9d1;

const blob = (k: Kit, x: number, y: number, z: number, r: number, color: number, kind: number = K.foliage + F, detail = 1) =>
  k.add(new THREE.IcosahedronGeometry(r, detail).translate(x, y, z), color, kind, (_x, py) => 0.72 + 0.34 * Math.min(1, Math.max(0, (py - y) / r * 0.5 + 0.5)));
const cyl = (k: Kit, x: number, y: number, z: number, r1: number, r2: number, h: number, color: number, kind: number, seg = 8) =>
  k.add(new THREE.CylinderGeometry(r1, r2, h, seg).translate(x, y, z), color, kind);

// ---------- Objetos da cidade (origem no chão) ----------

export function propKit(type: PropType): Kit {
  const k = new Kit();
  switch (type) {
    case PropType.Lamp: {
      cyl(k, 0, 0.25, 0, 0.14, 0.2, 0.5, 0x2e353d, K.metal + F);
      cyl(k, 0, 2.6, 0, 0.07, 0.1, 4.4, 0x39424c, K.metal + F);
      k.box(0, 4.8, 0.35, 0.09, 0.09, 0.8, 0x39424c, K.metal + F);
      cyl(k, 0, 4.66, 0.72, 0.12, 0.3, 0.24, 0x2e353d, K.metal + F, 10);
      blob(k, 0, 4.5, 0.72, 0.13, 0xffe9b0, K.glow + F);
      break;
    }
    case PropType.Tree: {
      cyl(k, 0, 1.3, 0, 0.16, 0.3, 2.6, 0x7a5536, K.plaster + F, 7);
      blob(k, 0, 3.5, 0, 1.55, 0x57994a);
      blob(k, 0.95, 3.1, 0.3, 1.0, 0x6cae52);
      blob(k, -0.85, 3.2, -0.45, 1.05, 0x478a45);
      blob(k, 0.15, 4.5, -0.15, 0.95, 0x7dbb5a);
      break;
    }
    case PropType.Sakura: {
      cyl(k, 0, 1.1, 0, 0.14, 0.28, 2.2, 0x5f4034, K.plaster + F, 7);
      k.box(0.45, 2.3, 0, 0.9, 0.14, 0.14, 0x5f4034, K.plaster + F);
      for (const [x, y, z, r, c] of [[0, 3.2, 0, 1.3, 0xf6a9c4], [1.0, 2.8, 0.2, 0.9, 0xfbc3d6], [-0.9, 2.9, -0.3, 0.95, 0xee92b4], [0.1, 3.9, 0.2, 0.8, 0xffd6e4]] as const) blob(k, x, y, z, r, c);
      break;
    }
    case PropType.Palm: {
      const rings: Ring[] = [];
      for (let i = 0; i <= 6; i++) rings.push({ at: [Math.pow(i / 6, 2) * 0.7, i * 0.8, 0], a: 0.24 - i * 0.022, b: 0.24 - i * 0.022, color: i % 2 ? 0x9a7248 : 0x85603d });
      k.loft('y', rings, 0x8d6842, K.plaster + F, 8);
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        const [c, s] = [Math.cos(a), Math.sin(a)];
        const point = (r: number, y: number, w: number): [number, number, number] => [0.7 + c * r - s * w, y, s * r + c * w];
        const green = i % 2 ? 0x4f9a3e : 0x66ad45;
        for (const [r0, y0, w0, r1, y1, w1] of [[0.1, 4.9, 0.12, 1.1, 5.35, 0.45], [1.1, 5.35, 0.45, 2.1, 4.95, 0.34], [2.1, 4.95, 0.34, 2.8, 4.0, 0.03]] as const) {
          const q = [point(r0, y0, -w0), point(r1, y1, -w1), point(r1, y1, w1), point(r0, y0, w0)];
          k.quad(q, green, K.foliage + F);
          k.quad([q[3]!, q[2]!, q[1]!, q[0]!], green, K.foliage + F, () => 0.75);
        }
      }
      for (const [x, z] of [[0.85, 0.15], [0.55, -0.1], [0.75, -0.2]] as const) blob(k, x, 4.65, z, 0.17, 0x6b4a2a, K.plain + F);
      break;
    }
    case PropType.Cypress: {
      cyl(k, 0, 0.4, 0, 0.12, 0.16, 0.8, 0x6e4e33, K.plaster + F, 7);
      k.loft('y', [[0.6, 0.3], [1.4, 0.62], [2.8, 0.55], [4, 0.32], [4.8, 0.02]].map(([y, r]) => ({ at: [0, y!, 0], a: r!, b: r! })), 0x3f7a44, K.foliage + F, 9, 2, (x, y, z) => 0.8 + 0.12 * Math.sin(x * 9 + y * 7 + z * 11) + y * 0.04);
      break;
    }
    case PropType.Bench: {
      for (let i = 0; i < 3; i++) k.box(0, 0.47, -0.16 + i * 0.17, 1.9, 0.05, 0.13, 0xb47a45, K.plaster + F);
      for (let i = 0; i < 2; i++) k.box(0, 0.7 + i * 0.18, -0.3 - i * 0.03, 1.9, 0.12, 0.05, 0xb47a45, K.plaster + F);
      for (const x of [-0.82, 0.82]) {
        k.box(x, 0.23, 0, 0.07, 0.46, 0.46, DARK, K.metal + F);
        k.box(x, 0.68, -0.3, 0.07, 0.5, 0.07, DARK, K.metal + F);
      }
      break;
    }
    case PropType.Cart: {
      k.box(0, 0.75, 0, 1.7, 0.7, 0.9, 0xe2574c, K.paint + F);
      k.box(0, 1.14, 0, 1.85, 0.09, 1.05, 0xf4ecdc, K.plain + F);
      for (const x of [-0.55, 0.55]) k.add(new THREE.CylinderGeometry(0.34, 0.34, 0.12, 12).rotateX(Math.PI / 2).translate(x, 0.34, 0.5), TIRE, K.plain + F);
      cyl(k, 0.6, 1.9, 0, 0.03, 0.03, 1.5, STEEL, K.metal + F, 6);
      const n = 10;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const b = ((i + 1) / n) * Math.PI * 2;
        const rim = (t: number): [number, number, number] => [0.6 + Math.cos(t) * 1.3, 2.3, Math.sin(t) * 1.3];
        const tip: [number, number, number] = [0.6, 2.85, 0];
        const c = i % 2 ? 0xf7f1e3 : 0x2f9e8f;
        k.quad([tip, rim(b), rim(a), rim(a)], c, K.cloth + F);
        k.quad([tip, rim(a), rim(b), rim(b)], c, K.cloth + F, () => 0.65);
      }
      for (let i = 0; i < 8; i++) blob(k, -0.65 + (i % 4) * 0.24, 1.27, i < 4 ? -0.17 : 0.17, 0.11, [0xf2b33d, 0xd9542f, 0x7fb83e, 0xf7e27a][i % 4]!, K.plain + F);
      break;
    }
    case PropType.Hydrant: {
      cyl(k, 0, 0.35, 0, 0.16, 0.19, 0.6, 0xd8362f, K.paint + F, 10);
      blob(k, 0, 0.68, 0, 0.17, 0xd8362f, K.paint + F);
      k.box(0, 0.46, 0, 0.5, 0.14, 0.14, 0xb52c27, K.paint + F);
      break;
    }
  }
  return k;
}

// ---------- Veículos (origem no centro da caixa de colisão) ----------

function wheels(k: Kit, hx: number, zs: number[], y: number, r: number) {
  for (const z of zs) {
    for (const s of [-1, 1]) {
      k.add(new THREE.CylinderGeometry(r, r, 0.26, 14).rotateZ(Math.PI / 2).translate(s * hx, y, z), TIRE, K.plain + F);
      k.add(new THREE.CylinderGeometry(r * 0.6, r * 0.6, 0.28, 10).rotateZ(Math.PI / 2).translate(s * (hx + 0.005), y, z), STEEL, K.metal + F);
      k.add(new THREE.CylinderGeometry(r * 0.18, r * 0.18, 0.31, 6).rotateZ(Math.PI / 2).translate(s * (hx + 0.005), y, z), DARK, K.metal + F);
    }
  }
}

/** Volume arredondado ao longo do comprimento: [z, base, topo, meia largura]. */
function hull(k: Kit, stations: [number, number, number, number][], color: number, kind: number, power = 4.5) {
  k.loft('z', stations.map(([z, lo, hi, w]) => ({ at: [0, (lo + hi) / 2, z], a: w, b: (hi - lo) / 2 })), color, kind, 16, power,
    (_x, y) => 0.82 + 0.18 * Math.min(1, Math.max(0, (y - stations[1]![1]) / 0.5)));
}

function lights(k: Kit, w: number, front: number, rear: number, y: number) {
  for (const s of [-1, 1]) {
    k.box(s * w * 0.68, y, front, w * 0.38, 0.13, 0.05, 0xfff2c4, K.glow + F);
    k.box(s * w * 0.72, y, rear, w * 0.32, 0.15, 0.05, 0xe5241f, K.paint + F);
  }
  k.box(0, y - 0.04, front - 0.02, w * 0.6, 0.18, 0.04, DARK, K.metal + F);
  k.box(0, y - 0.1, rear - 0.01, 0.5, 0.15, 0.04, 0xf4f4f0, K.plain + F);
}

function passengerCar(k: Kit, type: CarType, color: number) {
  const { half } = VEHICLES[type];
  const [w, h, l] = [half.x, half.y, half.z];
  const floor = -h + 0.3;
  const belt = floor + (type === CarType.Suv || type === CarType.Pickup ? 0.72 : 0.58);
  const nose = belt - 0.13;
  hull(k, [
    [-l, floor + 0.16, belt - 0.12, w * 0.86], [-l * 0.93, floor, belt, w], [-l * 0.3, floor, belt, w],
    [l * 0.4, floor, belt - 0.02, w], [l * 0.9, floor + 0.02, nose, w * 0.96], [l, floor + 0.18, nose - 0.1, w * 0.8],
  ], color, K.paint + F);
  k.box(0, floor + 0.04, 0, w * 1.92, 0.12, l * 1.7, DARK, K.plain + F);

  // [base do para-brisa, topo do para-brisa, fim do teto, base do vidro traseiro]
  const [a, b, c, d] = ({
    [CarType.Hatch]: [0.42, 0.08, -0.72, -0.94], [CarType.Sedan]: [0.38, 0.06, -0.42, -0.72], [CarType.Taxi]: [0.38, 0.06, -0.42, -0.72],
    [CarType.Suv]: [0.4, 0.14, -0.78, -0.95], [CarType.Pickup]: [0.42, 0.18, -0.12, -0.18],
  } as Record<number, [number, number, number, number]>)[type]!.map((v) => v * l) as [number, number, number, number];
  const top = h - 0.04;
  hull(k, [[d, belt - 0.06, belt + 0.02, w * 0.9], [c, belt - 0.06, top - 0.07, w * 0.84], [b, belt - 0.06, top - 0.07, w * 0.84], [a, belt - 0.06, belt + 0.02, w * 0.9]], 0x2b4358, K.darkGlass + F, 5);
  hull(k, [[c - 0.06, top - 0.16, top - 0.04, w * 0.78], [c + 0.12, top - 0.14, top, w * 0.83], [b - 0.12, top - 0.14, top, w * 0.83], [b + 0.08, top - 0.16, top - 0.05, w * 0.78]], color, K.paint + F);
  const pillar = (z: number) => k.box(0, (belt + top) / 2 - 0.05, z, w * 1.7, top - belt - 0.08, 0.1, color, K.paint + F);
  pillar((b + c) / 2);
  if (type === CarType.Suv || type === CarType.Hatch) pillar(c + 0.08);
  if (type === CarType.Suv) for (const s of [-1, 1]) k.box(s * w * 0.62, top + 0.07, (b + c) / 2, 0.06, 0.06, b - c - 0.2, DARK, K.metal + F);
  if (type === CarType.Pickup) {
    const rear = -l + 0.1;
    k.box(0, belt - 0.02, (d + rear) / 2, w * 1.7, 0.04, d - rear, DARK, K.plain + F);
    for (const s of [-1, 1]) k.box(s * (w - 0.08), belt + 0.16, (d + rear) / 2, 0.14, 0.34, d - rear, color, K.paint + F);
    k.box(0, belt + 0.16, rear, w * 2 - 0.04, 0.34, 0.14, color, K.paint + F);
  }
  if (type === CarType.Taxi) {
    k.box(0, top + 0.13, (b + c) / 2, 0.62, 0.2, 0.28, 0xffe27a, K.glow + F);
    for (const s of [-1, 1]) for (let i = 0; i < 9; i++) k.box(s * (w + 0.005), floor + 0.36 + (i % 2) * 0.09, -l * 0.45 + i * 0.22, 0.02, 0.09, 0.2, DARK, K.plain + F);
  }
  for (const s of [-1, 1]) {
    k.box(s * (w + 0.1), belt + 0.08, a - 0.12, 0.2, 0.13, 0.12, color, K.paint + F);
    for (const z of [b - 0.35, c + 0.35]) k.box(s * (w + 0.005), belt - 0.12, z, 0.03, 0.04, 0.17, STEEL, K.metal + F);
  }
  lights(k, w, l + 0.005, -l - 0.005, floor + 0.34);
  wheels(k, w - 0.1, [l * 0.63, -l * 0.63], -h + 0.36, 0.36);
}

function vanOrBus(k: Kit, type: CarType, color: number) {
  const { half } = VEHICLES[type];
  const [w, h, l] = [half.x, half.y, half.z];
  const bus = type === CarType.Bus;
  const floor = -h + (bus ? 0.42 : 0.34);
  const nose = bus ? 1 : 0.78;
  hull(k, [
    [-l, floor + 0.12, h - 0.12, w * 0.9], [-l * 0.94, floor, h, w], [l * nose * 0.62, floor, h, w],
    [l * (bus ? 0.94 : 0.62), floor, h - (bus ? 0 : 0.06), w], [l * (bus ? 1 : 0.9), floor + 0.05, bus ? h - 0.14 : floor + 1.05, w * 0.95], [l, floor + 0.16, bus ? h - 0.3 : floor + 0.8, w * 0.85],
  ], color, K.paint + F, 6);
  const sill = floor + (bus ? 1.05 : 0.92);
  const height = bus ? 0.95 : 0.6;
  const count = bus ? 7 : 2;
  const from = -l * 0.82;
  const to = bus ? l * 0.78 : l * 0.5;
  const step = (to - from) / count;
  for (let i = 0; i < count; i++) for (const s of [-1, 1]) k.box(s * (w - 0.005), sill + height / 2, from + step * (i + 0.5), 0.05, height, step - 0.14, 0x2b4358, K.darkGlass + F);
  if (bus) {
    k.box(0, sill + 0.45, l - 0.005, w * 1.7, 1.25, 0.05, 0x2b4358, K.darkGlass + F);
    k.box(0, h - 0.2, l - 0.02, w * 1.2, 0.26, 0.05, 0xff9a2e, K.glow + F);
    for (const z of [l * 0.82, -l * 0.15]) k.box(-w - 0.01, floor + 0.95, z, 0.05, 1.9, 0.75, 0x22303c, K.darkGlass + F);
    for (const s of [-1, 1]) k.box(s * (w + 0.005), sill - 0.18, 0, 0.03, 0.16, l * 1.8, 0xf4f4f0, K.paint + F);
    k.box(0, h + 0.1, -l * 0.3, w * 1.3, 0.2, l * 0.5, 0xd8dde2, K.plain + F);
  } else {
    k.quad([[-w * 0.85, floor + 1.16, l * 0.89], [w * 0.85, floor + 1.16, l * 0.89], [w * 0.82, h - 0.12, l * 0.645], [-w * 0.82, h - 0.12, l * 0.645]], 0x2b4358, K.darkGlass + F);
    for (const s of [-1, 1]) k.box(s * (w + 0.11), floor + 1.1, l * 0.62, 0.2, 0.28, 0.14, DARK, K.plain + F);
  }
  k.box(0, floor + 0.04, 0, w * 1.94, 0.14, l * 1.75, DARK, K.plain + F);
  lights(k, w, l + 0.005, -l - 0.005, floor + 0.36);
  wheels(k, w - 0.12, [l * 0.66, -l * 0.66], -h + (bus ? 0.52 : 0.4), bus ? 0.52 : 0.4);
}

function motorcycle(k: Kit, color: number, rider: boolean) {
  const h = VEHICLES[CarType.Moto].half.y;
  const axle = -h + 0.32;
  for (const z of [0.72, -0.7]) {
    k.add(new THREE.TorusGeometry(0.25, 0.085, 8, 16).rotateY(Math.PI / 2).translate(0, axle, z), TIRE, K.plain + F);
    cyl(k, 0, axle, z, 0.05, 0.05, 0.2, STEEL, K.metal + F);
    k.box(0, axle, z, 0.04, 0.34, 0.04, STEEL, K.metal + F);
    k.box(0, axle, z, 0.04, 0.04, 0.34, STEEL, K.metal + F);
  }
  hull(k, [[-0.75, axle + 0.28, axle + 0.4, 0.1], [-0.35, axle + 0.05, axle + 0.42, 0.17], [0.05, axle + 0.02, axle + 0.52, 0.2], [0.42, axle + 0.22, axle + 0.55, 0.18], [0.6, axle + 0.35, axle + 0.48, 0.08]], color, K.paint + F, 3);
  k.box(0, axle + 0.45, -0.38, 0.24, 0.1, 0.6, DARK, K.plain + F);
  k.box(0, axle + 0.35, 0.68, 0.07, 0.75, 0.07, STEEL, K.metal + F);
  k.box(0, axle + 0.75, 0.58, 0.68, 0.06, 0.06, DARK, K.metal + F);
  k.box(0, axle + 0.62, 0.74, 0.22, 0.18, 0.1, 0xfff2c4, K.glow + F);
  k.box(0, axle + 0.42, -0.82, 0.16, 0.1, 0.06, 0xe5241f, K.glow + F);
  if (!rider) return;
  k.loft('y', [[0.5, 0.15, 0.12, -0.36], [0.75, 0.2, 0.14, -0.22], [1.05, 0.22, 0.13, -0.06]].map(([y, a, b, z]) => ({ at: [0, axle + y!, z!], a: a!, b: b! })), 0x3b4a6b, K.cloth + F, 10, 3);
  blob(k, 0, axle + 1.29, 0.02, 0.2, color, K.paint + F, 2);
  k.box(0, axle + 1.29, 0.19, 0.28, 0.1, 0.05, 0x1b2430, K.darkGlass + F);
  for (const s of [-1, 1]) {
    k.box(s * 0.24, axle + 0.9, 0.24, 0.1, 0.1, 0.62, 0x3b4a6b, K.cloth + F);
    k.box(s * 0.14, axle + 0.52, -0.1, 0.14, 0.16, 0.56, 0x25283a, K.cloth + F);
    k.box(s * 0.2, axle + 0.28, 0.22, 0.13, 0.46, 0.13, 0x25283a, K.cloth + F);
    k.box(s * 0.2, axle + 0.06, 0.28, 0.14, 0.1, 0.26, DARK, K.plain + F);
  }
}

export function carKit(type: CarType, color: number, rider: boolean): Kit {
  const k = new Kit();
  if (type === CarType.Moto) motorcycle(k, color, rider);
  else if (type === CarType.Van || type === CarType.Bus) vanOrBus(k, type, color);
  else passengerCar(k, type, color);
  return k;
}

// ---------- Pessoas (cada peça com pivô próprio; branco recebe a cor da pessoa) ----------

const ringY = (list: [number, number, number][]): Ring[] => list.map(([y, a, b]) => ({ at: [0, y, 0], a, b }));

export function personKits() {
  const torso = new Kit().loft('y', ringY([[0.9, 0.17, 0.11], [1.08, 0.175, 0.115], [1.3, 0.23, 0.135], [1.43, 0.22, 0.12], [1.5, 0.08, 0.07]]), WHITE, K.cloth, 12, 2.8);
  const hips = new Kit().loft('y', ringY([[0.78, 0.15, 0.1], [0.86, 0.185, 0.12], [0.96, 0.172, 0.113]]), WHITE, K.cloth, 12, 2.8);
  const head = new Kit();
  cyl(head, 0, 1.53, 0, 0.055, 0.065, 0.12, WHITE, K.skin, 8);
  head.loft('y', ringY([[1.55, 0.05, 0.05], [1.61, 0.12, 0.115], [1.7, 0.145, 0.145], [1.8, 0.13, 0.135], [1.85, 0.06, 0.07]]), WHITE, K.skin, 14);
  for (const s of [-1, 1]) {
    head.box(s * 0.052, 1.715, 0.14, 0.033, 0.036, 0.015, 0x20242b, K.plain + F);
    head.box(s * 0.055, 1.755, 0.14, 0.055, 0.012, 0.012, 0x3a2a20, K.plain + F);
    blob(head, s * 0.145, 1.7, 0, 0.03, WHITE, K.skin);
  }
  head.box(0, 1.635, 0.128, 0.05, 0.012, 0.012, 0x8a3b3b, K.plain + F);
  head.box(0, 1.68, 0.15, 0.028, 0.045, 0.03, WHITE, K.skin);
  const hair = [
    new Kit().loft('y', ringY([[1.76, 0.152, 0.152], [1.83, 0.145, 0.15], [1.89, 0.08, 0.09]]), WHITE, K.plain, 14),
    new Kit().loft('y', [[1.45, 0.14, 0.05, -0.11], [1.62, 0.17, 0.09, -0.08], [1.77, 0.165, 0.165, -0.01], [1.86, 0.13, 0.14, 0], [1.9, 0.05, 0.06, 0]].map(([y, a, b, z]) => ({ at: [0, y!, z!], a: a!, b: b! })), WHITE, K.plain, 14),
    new Kit().loft('y', ringY([[1.77, 0.15, 0.15], [1.84, 0.14, 0.145], [1.88, 0.07, 0.08]]), WHITE, K.plain, 14),
  ];
  blob(hair[2]!, 0, 1.86, -0.13, 0.075, WHITE, K.plain);
  // Coxa com pivô no quadril; canela com pivô no joelho (0,42 abaixo).
  const thigh = new Kit().loft('y', ringY([[-0.45, 0.06, 0.063], [-0.2, 0.078, 0.084], [0, 0.092, 0.1]]), WHITE, K.cloth, 10);
  const shin = new Kit().loft('y', ringY([[-0.37, 0.05, 0.055], [-0.18, 0.064, 0.068], [0.02, 0.064, 0.066]]), WHITE, K.cloth, 10);
  shin.loft('z', [[-0.08, 0.06, 0.04], [0.02, 0.072, 0.055], [0.14, 0.066, 0.038]].map(([z, a, b]) => ({ at: [0, -0.395, z!], a: a!, b: b! })), 0x2a2d36, K.plain + F, 10, 3);
  // Braço: pivô no ombro.
  const sleeve = new Kit().loft('y', ringY([[-0.28, 0.047, 0.047], [-0.08, 0.06, 0.062], [0.01, 0.07, 0.07], [0.05, 0.03, 0.03]]), WHITE, K.cloth, 10);
  const forearm = new Kit().loft('y', ringY([[-0.54, 0.032, 0.03], [-0.27, 0.046, 0.046]]), WHITE, K.skin, 9);
  forearm.loft('y', ringY([[-0.66, 0.02, 0.012], [-0.6, 0.044, 0.026], [-0.54, 0.032, 0.026]]), WHITE, K.skin, 9);
  const phone = new Kit().box(0, -0.6, 0.06, 0.08, 0.15, 0.02, 0x1d232e, K.darkGlass + F).box(0, -0.6, 0.072, 0.065, 0.125, 0.004, 0x8fd2ff, K.glow + F);
  return { torso, hips, head, hair0: hair[0]!, hair1: hair[1]!, hair2: hair[2]!, thigh, shin, sleeve, forearm, phone };
}

// ---------- Animais (corpo com origem no chão; perna com pivô no topo) ----------

interface Beast { body: Kit; leg: Kit; hips: [number, number, number] }

/** hips = [meia distância lateral, altura do quadril, meia distância entre patas]. */
function quadruped(w: number, y: number, l: number, coat: number, o: { neck: number; head: number; ears: number; tail: number; hump?: boolean; horns?: boolean; mane?: number; spots?: boolean; legW: number; hoof: number }): Beast {
  const body = new Kit();
  body.loft('z', [[-l, 0.55, 0.6], [-l * 0.7, 0.95, 1], [l * 0.2, 0.9, 0.92], [l * 0.75, 1, 1.05], [l, 0.6, 0.65]].map(([z, a, b]) => ({ at: [0, y, z!], a: w * a!, b: w * 1.05 * b! })), coat, K.cloth, 14, 2.4);
  if (o.hump) blob(body, 0, y + w * 1.0, -l * 0.1, w * 0.75, coat, K.cloth, 1);
  const top = y + o.neck;
  const hz = l + o.head * 0.9;
  body.loft('y', [{ at: [0, y, l * 0.72], a: w * 0.55, b: w * 0.6 }, { at: [0, top, hz - o.head * 0.6], a: w * 0.33, b: w * 0.4 }], coat, K.cloth, 10);
  body.loft('z', [[-o.head * 0.6, 0.7, 0.7], [0, 1, 1], [o.head * 0.7, 0.55, 0.6], [o.head * 1.15, 0.42, 0.42]].map(([z, a, b]) => ({ at: [0, top + 0.02, hz + z!], a: o.head * 0.75 * a!, b: o.head * 0.72 * b! })), coat, K.cloth, 12, 2.4);
  blob(body, 0, top - o.head * 0.05, hz + o.head * 1.17, o.head * 0.22, 0x2a2226, K.plain + F);
  for (const s of [-1, 1]) {
    blob(body, s * o.head * 0.52, top + o.head * 0.3, hz + o.head * 0.35, o.head * 0.13, 0x14161b, K.plain + F);
    body.add(new THREE.ConeGeometry(o.ears * 0.5, o.ears * 1.5, 6).rotateZ(-s * 0.4).translate(s * o.head * 0.5, top + o.head * 0.72 + o.ears * 0.4, hz - o.head * 0.15), coat, K.cloth, () => 0.8);
    if (o.horns) body.add(new THREE.ConeGeometry(0.05, 0.3, 6).rotateZ(-s * 1.1).translate(s * o.head * 0.75, top + o.head * 0.65, hz - o.head * 0.3), 0xefe6cf, K.plain + F);
  }
  body.add(new THREE.CylinderGeometry(w * 0.07, w * 0.13, o.tail, 6).translate(0, -o.tail / 2, 0).rotateX(0.7).translate(0, y + w * 0.5, -l * 0.95), coat, K.cloth, () => 0.75);
  if (o.mane !== undefined) body.loft('y', [{ at: [0, y + w * 0.8, l * 0.6], a: w * 0.13, b: w * 0.5 }, { at: [0, top + o.head * 0.7, hz - o.head * 0.75], a: w * 0.1, b: w * 0.22 }], o.mane, K.cloth + F, 8);
  const leg = new Kit();
  if (o.spots) for (const [sx, sy, sz, r] of [[1, 0.3, -0.45, 0.5], [-1, 0, 0.25, 0.6], [0.3, 1, 0.1, 0.55], [-0.6, 0.8, -0.6, 0.4]] as const) blob(body, sx * w * 0.62, y + sy * w * 0.62, sz * l, w * r, 0x2c2522, K.cloth + F, 0);
  const length = y - w * 0.4;
  leg.loft('y', ringY([[-length + 0.06, o.legW * 0.6, o.legW * 0.6], [-length * 0.5, o.legW * 0.7, o.legW * 0.75], [0, o.legW * 1.25, o.legW * 1.3]]), coat, K.cloth, 8);
  cyl(leg, 0, -length + 0.04, 0.01, o.legW * 0.75, o.legW * 0.85, 0.08, o.hoof, K.plain + F, 8);
  return { body, leg, hips: [w * 0.6, length, l * 0.66] };
}

export function animalKits(): Record<AnimalKind, Beast> {
  const pigeon = new Kit();
  pigeon.loft('z', [[-0.2, 0.02, 0.015, 0.16], [-0.06, 0.08, 0.075, 0.15], [0.06, 0.085, 0.09, 0.17], [0.14, 0.04, 0.05, 0.23]].map(([z, a, b, y]) => ({ at: [0, y!, z!], a: a!, b: b! })), 0x8b96a8, K.cloth + F, 10);
  blob(pigeon, 0, 0.3, 0.15, 0.058, 0x6d7d99, K.cloth + F);
  pigeon.box(0, 0.29, 0.22, 0.025, 0.022, 0.06, 0xe8a43c, K.plain + F);
  for (const s of [-1, 1]) {
    pigeon.box(s * 0.035, 0.32, 0.19, 0.016, 0.016, 0.016, 0x1c1c22, K.plain + F);
    pigeon.box(s * 0.035, 0.045, 0.02, 0.018, 0.09, 0.018, 0xd9664a, K.plain + F);
  }
  const wing = new Kit();
  for (const flip of [false, true]) {
    const q: [number, number, number][] = [[0, 0, -0.1], [0, 0, 0.09], [0.28, 0, 0.0], [0.2, 0, -0.12]];
    wing.quad(flip ? [q[3]!, q[2]!, q[1]!, q[0]!] : q, 0x6f7a8d, K.cloth + F);
  }
  return {
    [AnimalKind.Dog]: quadruped(0.17, 0.43, 0.33, WHITE, { neck: 0.22, head: 0.15, ears: 0.09, tail: 0.3, legW: 0.045, hoof: 0x3a2f2a }),
    [AnimalKind.Cat]: quadruped(0.11, 0.28, 0.22, WHITE, { neck: 0.12, head: 0.11, ears: 0.075, tail: 0.38, legW: 0.028, hoof: 0xefe9df }),
    [AnimalKind.Pigeon]: { body: pigeon, leg: wing, hips: [0.06, 0.19, 0] },
    [AnimalKind.Cow]: quadruped(0.44, 1.02, 0.85, WHITE, { neck: 0.3, head: 0.3, ears: 0.11, tail: 0.75, horns: true, spots: true, legW: 0.1, hoof: 0x2b2624 }),
    [AnimalKind.Horse]: quadruped(0.34, 1.18, 0.78, WHITE, { neck: 0.7, head: 0.24, ears: 0.1, tail: 0.85, mane: 0x2e1f16, legW: 0.075, hoof: 0x2b2624 }),
    [AnimalKind.Camel]: quadruped(0.36, 1.45, 0.75, WHITE, { neck: 0.95, head: 0.22, ears: 0.09, tail: 0.6, hump: true, legW: 0.075, hoof: 0x6b5236 }),
  };
}
