/** Passo fixo da simulação: a física não depende do FPS da tela. */
export const DT = 1 / 60;

export const GRID = 6; // quarteirões por lado
export const PITCH = 48; // distância entre eixos de ruas
export const ROAD = 12;
export const BLOCK = PITCH - ROAD;
export const SIDEWALK = 3;
export const CITY_HALF = (GRID * PITCH) / 2;
export const CELL = 3; // largura de um módulo de fachada
export const LEVEL = 3; // altura de um andar
export const SLAB_T = 0.3;

export const DEBRIS_MAX = 320;
export const PED_COUNT = 80;
export const TRAFFIC_CARS = 22;
export const PARKED_CARS = 14;
export const BUSES = 3;

export const PLAYER_RADIUS = 0.4;
export const PLAYER_HALF_HEIGHT = 0.55;
/** Distância do centro do corpo do herói até os pés. */
export const PLAYER_FEET = PLAYER_HALF_HEIGHT + PLAYER_RADIUS;

export const DEFAULT_SEED = 1337;

export const roadCoord = (i: number) => -CITY_HALF + i * PITCH;
export const blockCenter = (i: number) => roadCoord(i) + PITCH / 2;
