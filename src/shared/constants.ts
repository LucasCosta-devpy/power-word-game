/** Passo fixo da simulação: a física não depende do FPS da tela. */
export const DT = 1 / 60;

export const PITCH = 48; // distância entre eixos de ruas (um quarteirão)
export const ROAD = 12;
export const BLOCK = PITCH - ROAD;
export const SIDEWALK = 3;
export const CELL = 3; // largura de um módulo de fachada
export const LEVEL = 3; // altura de um andar
export const SLAB_T = 0.3;

/** Cada "país" é uma área de MACRO x MACRO quarteirões com uma cidade no meio. */
export const MACRO = 32;
/** Alcance máximo de uma cidade, em quarteirões a partir do centro. */
export const CITY_RADIUS = 12;

export const DEBRIS_MAX = 600;
/** Alcance do poder supremo, em metros. */
export const CATACLYSM_RADIUS = 60;
export const MAX_CARS = 64;
export const MAX_PEDS = 180;
export const MAX_ANIMALS = 60;
export const MAX_FALLEN = 80;
export const MAX_SHOTS = 64;
export const MAX_THREATS = 32;

/** Raio (em quarteirões) com física ativa e com gente e bichos. */
export const SIM_RADIUS = 3;
export const LIFE_RADIUS = 2;

export const PLAYER_RADIUS = 0.4;
export const PLAYER_HALF_HEIGHT = 0.55;
/** Distância do centro do corpo do herói até os pés. */
export const PLAYER_FEET = PLAYER_HALF_HEIGHT + PLAYER_RADIUS;

export const DEFAULT_SEED = 1337;

/** Altitude em que o herói deixa a atmosfera e passa para a vista orbital. */
export const SPACE_ALT = 520;
export const CEILING = 600;
/** Camada de nuvens que separa a cidade do espaço. */
export const CLOUD_ALT = 270;

export const roadCoord = (k: number) => k * PITCH;
export const blockCenter = (i: number) => i * PITCH + PITCH / 2;
export const blockIndex = (x: number) => Math.floor(x / PITCH);
export const blockKey = (i: number, j: number) => (i + 2048) * 4096 + (j + 2048);
export const keyCoords = (key: number) => ({ i: Math.floor(key / 4096) - 2048, j: (key % 4096) - 2048 });
