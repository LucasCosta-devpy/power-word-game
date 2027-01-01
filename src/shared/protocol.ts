import { DEBRIS_MAX, MAX_ANIMALS, MAX_CARS, MAX_FALLEN, MAX_PEDS, MAX_SHOTS, MAX_THREATS } from './constants';
import type { Vec3 } from './math';

/** Entrada do jogador. Campos *Pressed/*Released são bordas, consumidas em um passo. */
export interface InputState {
  moveX: number;
  moveZ: number;
  up: boolean;
  down: boolean;
  sprint: boolean;
  attackHeld: boolean;
  /** Visão de calor. */
  beamHeld: boolean;
  speedPressed: boolean;
  breathPressed: boolean;
  ultimatePressed: boolean;
  /** Multiplicador de velocidade escolhido pelo jogador. */
  boost: number;
  jumpPressed: boolean;
  flyPressed: boolean;
  attackPressed: boolean;
  attackReleased: boolean;
  grabPressed: boolean;
  slamPressed: boolean;
  aimOrigin: Vec3;
  aimDir: Vec3;
}

export const EDGE_KEYS = ['jumpPressed', 'flyPressed', 'attackPressed', 'attackReleased', 'grabPressed', 'slamPressed', 'speedPressed', 'breathPressed', 'ultimatePressed'] as const;

export const emptyInput = (): InputState => ({
  moveX: 0, moveZ: 0, up: false, down: false, sprint: false, attackHeld: false, beamHeld: false, speedPressed: false, breathPressed: false, ultimatePressed: false, boost: 1,
  jumpPressed: false, flyPressed: false, attackPressed: false, attackReleased: false, grabPressed: false, slamPressed: false,
  aimOrigin: { x: 0, y: 5, z: 0 }, aimDir: { x: 0, y: 0, z: 1 },
});

export type FxKind = 'dust' | 'glass' | 'spark' | 'explosion' | 'shockwave' | 'punch' | 'crater' | 'smoke' | 'crash' | 'collapse' | 'boom' | 'breath'
  | 'fire' | 'ice' | 'zap' | 'lightning' | 'tornado' | 'portal' | 'rock' | 'dark' | 'siren' | 'roar' | 'cheer' | 'scream' | 'omen' | 'nova' | 'splash' | 'blood' | 'stretch';
export type SoundKind = 'horn' | 'bark' | 'meow' | 'moo' | 'neigh' | 'flutter';

export type SimEvent =
  | { t: 'broken'; block: number; ids: number[] }
  /** Peças ainda não erguidas (somem sem estrago) e peças que os pedreiros puseram. */
  | { t: 'unbuilt'; block: number; ids: number[] }
  | { t: 'built'; block: number; ids: number[] }
  | { t: 'propDown'; block: number; index: number }
  | { t: 'fx'; kind: FxKind; x: number; y: number; z: number; s: number; dir?: Vec3 }
  | { t: 'sound'; kind: SoundKind; x: number; y: number; z: number }
  | { t: 'say'; ped: number; text: string; voice: number }
  | { t: 'dent'; car: number; lx: number; ly: number; lz: number; amount: number }
  | { t: 'toast'; text: string }
  | { t: 'card'; card: Card | null }
  | { t: 'news'; text: string }
  /** O que está acontecendo pelo mundo, para o mapa. */
  | { t: 'incidents'; list: Incident[] };

/** Gesto de quem percebeu o herói. */
export const enum Gesture { None, Look, Wave, Point, Photo, Cheer, Fear }

/** Ficha de um ser vivo, mostrada quando o jogador o observa. */
export interface Card {
  uid: number;
  title: string;
  subtitle: string;
  now: string;
  thought: string;
  /** Caminho percorrido na árvore de decisão. */
  path: string[];
  family: { relation: string; name: string; age: number }[];
  story: string[];
  memory: string[];
}

export const enum PlayerMode { Ground = 0, Air = 1, Flying = 2, Slam = 3 }
export const enum PedState { Walk, Chat, Flee, Cower, Watch, Down, Sit, Phone, Jog, Vendor, Fight, Work, Wait, Trapped, Falling, Held, Dead }
/** Ofício de quem está em serviço, para o uniforme. */
export const enum Role { Civil, Farmer, Builder, Astronaut }
export const enum AnimalState { Idle, Walk, Flee, Fly }
export interface Incident { id: number; kind: 'fogo' | 'assalto' | 'gangue' | 'monstro' | 'vilao' | 'invasao'; x: number; z: number }

export const enum Hint { None = 0, Grab = 1, Throw = 2 }

/** Layout do snapshot: um único Float32Array reaproveitado entre worker e tela. */
export const H = {
  simMs: 0, px: 1, py: 2, pz: 3, vx: 4, vy: 5, vz: 6, yaw: 7, mode: 8, health: 9, energy: 10,
  holding: 11, charge: 12, punch: 13, hint: 14, debris: 15, step: 16,
  /** Supervelocidade ligada; visão de calor ativa e onde o raio termina. */
  turbo: 17, beam: 18, bx: 19, by: 20, bz: 21,
  /** Relógio do jogo (0 a 24) e fama (-100 vilão, 100 herói). */
  hour: 22, fame: 23, form: 24,
  /** Missão atual (-1 = nenhuma), andamento, tempo restante e alvo da seta. */
  mission: 25, mdone: 26, mtotal: 27, mtime: 28, mx: 29, my: 30, mz: 31, marker: 32,
  /** Estrelas de procurado, 0 a 5. */
  wanted: 33, size: 34,
} as const;

/** [uid (0 = vazio), tipo, cor, x y z, qx qy qz qw, vida, explodido, velocidade, piloto] */
export const CAR_STRIDE = 14;
/** [uid, x y z, rumo, estado, pessoa, gesto, ofício, partes perdidas, família (ver FamilyStage)] */
export const PED_STRIDE = 11;
/** [uid, espécie, x y z, rumo, estado] */
export const ANIMAL_STRIDE = 7;
/** [tipo (-1 = vazio), x y z, qx qy qz qw] */
export const FALLEN_STRIDE = 8;
/** [cor (-1 = vazio), x y z, qx qy qz qw, hx hy hz] */
export const DEBRIS_STRIDE = 11;

export const CARS_AT = H.size;
export const PEDS_AT = CARS_AT + MAX_CARS * CAR_STRIDE;
export const ANIMALS_AT = PEDS_AT + MAX_PEDS * PED_STRIDE;
export const FALLEN_AT = ANIMALS_AT + MAX_ANIMALS * ANIMAL_STRIDE;
export const DEBRIS_AT = FALLEN_AT + MAX_FALLEN * FALLEN_STRIDE;
/** [tipo (-1 = vazio), x y z, raio] */
export const SHOT_STRIDE = 5;
export const SHOTS_AT = DEBRIS_AT + DEBRIS_MAX * DEBRIS_STRIDE;
/** [uid (0 = vazio), tipo, x y z, rumo, vida (0 a 1), estado] */
export const THREAT_STRIDE = 8;
export const THREATS_AT = SHOTS_AT + MAX_SHOTS * SHOT_STRIDE;
export const SNAPSHOT_LENGTH = THREATS_AT + MAX_THREATS * THREAT_STRIDE;

export const SAVE_VERSION = 6;

export interface SavedCar { type: number; color: number; x: number; y: number; z: number; qx: number; qy: number; qz: number; qw: number; health: number; exploded: boolean }

export interface SaveData {
  version: number;
  seed: number;
  savedAt: number;
  player: { x: number; y: number; z: number; health: number; flying: boolean; form?: number };
  /** [quarteirão, módulos destruídos] */
  broken: [number, number[]][];
  /** [quarteirão, objetos derrubados] */
  props: [number, number[]][];
  /** Carros que o jogador tirou do lugar. */
  cars: SavedCar[];
  /** Vagas cujos carros já foram retirados. */
  taken: number[];
  craters: { x: number; z: number; s: number }[];
  /** [cor, posição (3), rotação (4), meias-medidas (3)] */
  rubble: number[][];
  hour: number;
  /** Dias de jogo; salvamentos antigos não têm. */
  day?: number;
  fame: number;
  /** [pessoa, lembranças sobre o herói] */
  memories: [number, string[]][];
}

export type ToWorker =
  | { t: 'init'; seed: number; save: SaveData | null }
  | { t: 'input'; input: InputState }
  | { t: 'pause'; paused: boolean }
  | { t: 'save' }
  /** Desce do espaço sobre outro ponto do mundo. */
  | { t: 'travel'; to: Vec3 }
  | { t: 'form'; id: number }
  /** Liga ou desliga mortes, sangue e desmembramento. */
  | { t: 'violence'; on: boolean }
  /** Começa a missão; -1 abandona. */
  | { t: 'mission'; id: number }
  | { t: 'buffer'; buffer: ArrayBuffer }
  | { t: 'inspect'; target: 'ped' | 'animal'; slot: number }
  /** Atalho só de desenvolvimento, usado para gerar as capturas de tela. */
  | { t: 'debug'; teleport: Vec3 };

export type FromWorker =
  | { t: 'progress'; value: number }
  | { t: 'ready' }
  | { t: 'snapshot'; buffer: ArrayBuffer; events: SimEvent[] }
  | { t: 'save'; data: SaveData }
  | { t: 'error'; message: string };
