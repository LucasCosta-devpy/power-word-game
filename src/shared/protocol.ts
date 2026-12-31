import { DEBRIS_MAX } from './constants';
import type { Vec3 } from './math';

/** Entrada do jogador. Campos *Pressed/*Released são bordas, consumidas em um passo. */
export interface InputState {
  moveX: number;
  moveZ: number;
  up: boolean;
  down: boolean;
  sprint: boolean;
  attackHeld: boolean;
  jumpPressed: boolean;
  flyPressed: boolean;
  attackPressed: boolean;
  attackReleased: boolean;
  grabPressed: boolean;
  slamPressed: boolean;
  aimOrigin: Vec3;
  aimDir: Vec3;
}

export const EDGE_KEYS = ['jumpPressed', 'flyPressed', 'attackPressed', 'attackReleased', 'grabPressed', 'slamPressed'] as const;

export const emptyInput = (): InputState => ({
  moveX: 0, moveZ: 0, up: false, down: false, sprint: false, attackHeld: false,
  jumpPressed: false, flyPressed: false, attackPressed: false, attackReleased: false, grabPressed: false, slamPressed: false,
  aimOrigin: { x: 0, y: 5, z: 0 }, aimDir: { x: 0, y: 0, z: 1 },
});

export type FxKind = 'dust' | 'glass' | 'spark' | 'explosion' | 'shockwave' | 'punch' | 'crater' | 'smoke' | 'crash' | 'collapse';

export type SimEvent =
  | { t: 'broken'; ids: number[] }
  | { t: 'fx'; kind: FxKind; x: number; y: number; z: number; s: number }
  | { t: 'say'; ped: number; text: string }
  | { t: 'dent'; car: number; lx: number; ly: number; lz: number; amount: number }
  | { t: 'burnt'; car: number }
  | { t: 'toast'; text: string };

export const enum PlayerMode { Ground = 0, Air = 1, Flying = 2, Slam = 3 }
export const enum PedState { Walk = 0, Chat = 1, Flee = 2, Cower = 3, Watch = 4, Down = 5 }
export const enum Hint { None = 0, Grab = 1, Throw = 2 }

/** Layout do snapshot: um único Float32Array reaproveitado entre worker e tela. */
export const H = {
  simMs: 0, px: 1, py: 2, pz: 3, vx: 4, vy: 5, vz: 6, yaw: 7, mode: 8, health: 9, energy: 10,
  holding: 11, charge: 12, punch: 13, hint: 14, debris: 15, step: 16, size: 17,
} as const;
export const CAR_STRIDE = 9; // x y z qx qy qz qw vida explodido
export const PED_STRIDE = 5; // x y z yaw estado
export const PROP_STRIDE = 8; // caído x y z qx qy qz qw
export const DEBRIS_STRIDE = 11; // chunk x y z qx qy qz qw hx hy hz

export function snapshotLayout(cars: number, peds: number, props: number) {
  const carsAt = H.size;
  const pedsAt = carsAt + cars * CAR_STRIDE;
  const propsAt = pedsAt + peds * PED_STRIDE;
  const debrisAt = propsAt + props * PROP_STRIDE;
  return { carsAt, pedsAt, propsAt, debrisAt, length: debrisAt + DEBRIS_MAX * DEBRIS_STRIDE };
}

export const SAVE_VERSION = 1;

export interface SaveData {
  version: number;
  seed: number;
  savedAt: number;
  player: { x: number; y: number; z: number; health: number; flying: boolean };
  broken: number[];
  cars: { i: number; x: number; y: number; z: number; qx: number; qy: number; qz: number; qw: number; health: number; exploded: boolean }[];
  props: number[];
  craters: { x: number; z: number; s: number }[];
  /** Escombros: [módulo, posição (3), rotação (4), meias-medidas (3)]. */
  rubble?: number[][];
}

export type ToWorker =
  | { t: 'init'; seed: number; save: SaveData | null }
  | { t: 'input'; input: InputState }
  | { t: 'pause'; paused: boolean }
  | { t: 'save' }
  | { t: 'buffer'; buffer: ArrayBuffer }
  /** Atalho só de desenvolvimento, usado para gerar as capturas de tela. */
  | { t: 'debug'; teleport: Vec3 };

export type FromWorker =
  | { t: 'progress'; value: number }
  | { t: 'ready' }
  | { t: 'snapshot'; buffer: ArrayBuffer; events: SimEvent[] }
  | { t: 'save'; data: SaveData }
  | { t: 'error'; message: string };
