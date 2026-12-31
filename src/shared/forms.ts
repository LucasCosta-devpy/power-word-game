/** Os avatares do Núcleo Prisma: aparência, atributos e poderes de cada um. */
export const enum FormId { Aurora, Brasa, Colosso, Faisca, Nevasca, Basalto, Vortice, Umbra, Elastico, Metamorfo }
/** Bichos em que o Metamorfo se transforma. */
export const enum Beast { Gorila, Lobo, Aguia, Touro, Elefante, Rex, Gato, Cavalo, Cachorro, Vaca, Camelo, Pombo }
/** Quantos avatares aparecem na tabela; os demais são as formas do Metamorfo. */
export const AVATARS = 10;

export type Extra = 'emblem' | 'flame' | 'giant' | 'bolts' | 'ice' | 'rock' | 'wind' | 'shadow' | 'alien' | 'police' | 'none';

export interface Form {
  id: FormId;
  name: string;
  title: string;
  color: number;
  flies: boolean;
  /** Multiplicadores de corrida, voo, pulo, alcance e força do soco. */
  speed: number; fly: number; jump: number; reach: number; force: number;
  /** Fração do dano que chega ao herói. */
  armor: number;
  size: number;
  /** Poder contínuo ou repetido (V) e poder especial (G). */
  primary: string;
  secondary: string;
  /** Poder supremo (B): arrasa um bairro inteiro. */
  ultimate: string;
  /** Força, velocidade e defesa, de 1 a 5, para a tabela. */
  stats: [number, number, number];
  look: { suit: number; dark: number; accent: number; skin: number; hair: number; cape: number | null; bulk: number; extra: Extra };
  /** Presente nas formas animais. */
  beast?: Beast;
}

export const FORMS: Form[] = [
  {
    id: FormId.Aurora, name: 'Aurora', title: 'O herói de sempre, equilibrado', color: 0x16c3c9, flies: true,
    speed: 1, fly: 1, jump: 1, reach: 1, force: 1, armor: 1, size: 1, primary: 'Visão de calor', secondary: 'Super sopro', ultimate: 'Supernova', stats: [4, 4, 3],
    look: { suit: 0x13969c, dark: 0x0c5f68, accent: 0xff7a1a, skin: 0xc98d62, hair: 0x1b2033, cape: 0xff5a1f, bulk: 1, extra: 'emblem' },
  },
  {
    id: FormId.Brasa, name: 'Brasa', title: 'Coração de magma, voa em chamas', color: 0xff6a1f, flies: true,
    speed: 1, fly: 1.1, jump: 1.1, reach: 1.1, force: 1.1, armor: 0.8, size: 1.05, primary: 'Rajada de fogo', secondary: 'Explosão solar', ultimate: 'Meteoro em chamas', stats: [3, 4, 3],
    look: { suit: 0x3a1512, dark: 0x1f0c0b, accent: 0xff6a1f, skin: 0x8a2f18, hair: 0xffb02e, cape: null, bulk: 1.05, extra: 'flame' },
  },
  {
    id: FormId.Colosso, name: 'Colosso', title: 'Gigante: cada passo treme o chão', color: 0x8fbf5a, flies: false,
    speed: 1.25, fly: 1, jump: 1.9, reach: 2.6, force: 3, armor: 0.35, size: 3, primary: 'Onda de choque', secondary: 'Pisão sísmico', ultimate: 'Terremoto', stats: [5, 2, 5],
    look: { suit: 0x4b5d3a, dark: 0x2e3a24, accent: 0xd8b45a, skin: 0x8fae6a, hair: 0x2a2416, cape: null, bulk: 1.5, extra: 'giant' },
  },
  {
    id: FormId.Faisca, name: 'Faísca', title: 'Mais rápido que o raio', color: 0xffe23c, flies: false,
    speed: 4.2, fly: 1, jump: 1.5, reach: 1, force: 0.9, armor: 0.9, size: 0.95, primary: 'Raio em cadeia', secondary: 'Pulso elétrico', ultimate: 'Tempestade total', stats: [2, 5, 2],
    look: { suit: 0x22242e, dark: 0x14151c, accent: 0xffe23c, skin: 0xe8b48e, hair: 0xffe23c, cape: null, bulk: 0.9, extra: 'bolts' },
  },
  {
    id: FormId.Nevasca, name: 'Nevasca', title: 'Congela tudo o que toca', color: 0x8fdcff, flies: true,
    speed: 1, fly: 1, jump: 1, reach: 1, force: 1, armor: 0.75, size: 1, primary: 'Raio de gelo', secondary: 'Zona congelante', ultimate: 'Era glacial', stats: [3, 3, 4],
    look: { suit: 0x2f6f9f, dark: 0x1c4668, accent: 0xbfeeff, skin: 0xbfdcef, hair: 0xf2fbff, cape: 0x9fe0ff, bulk: 1, extra: 'ice' },
  },
  {
    id: FormId.Basalto, name: 'Basalto', title: 'Pedra viva, quase impossível de ferir', color: 0xb08a66, flies: false,
    speed: 0.9, fly: 1, jump: 1.2, reach: 1.4, force: 2.2, armor: 0.25, size: 1.3, primary: 'Atirar rocha', secondary: 'Muralha de espinhos', ultimate: 'Queda do asteroide', stats: [5, 2, 5],
    look: { suit: 0x6d5d50, dark: 0x4a3f37, accent: 0xff9a3a, skin: 0x857264, hair: 0x4a3f37, cape: null, bulk: 1.35, extra: 'rock' },
  },
  {
    id: FormId.Vortice, name: 'Vórtice', title: 'Senhor das tempestades', color: 0x9fffe0, flies: true,
    speed: 1.2, fly: 1.35, jump: 1.3, reach: 1, force: 0.9, armor: 0.85, size: 1, primary: 'Relâmpago', secondary: 'Tornado', ultimate: 'Furacão elétrico', stats: [3, 5, 2],
    look: { suit: 0xe8f2f0, dark: 0x3f8f86, accent: 0x3fd1b5, skin: 0xa56a44, hair: 0xd8fff4, cape: 0x3fd1b5, bulk: 0.95, extra: 'wind' },
  },
  {
    id: FormId.Umbra, name: 'Umbra', title: 'Sombra que dobra o espaço', color: 0xb46bff, flies: true,
    speed: 1.1, fly: 1, jump: 1.2, reach: 1.1, force: 1.2, armor: 0.7, size: 1.05, primary: 'Teleporte', secondary: 'Poço de gravidade', ultimate: 'Buraco negro', stats: [4, 3, 3],
    look: { suit: 0x1d1630, dark: 0x100c1c, accent: 0xb46bff, skin: 0x6a5a8a, hair: 0x100c1c, cape: 0x2a1648, bulk: 1, extra: 'shadow' },
  },
  {
    id: FormId.Elastico, name: 'Mola', title: 'Borracha viva: os braços cruzam o quarteirão', color: 0xff4fa0, flies: false,
    speed: 1.2, fly: 1, jump: 2.6, reach: 1.5, force: 1.1, armor: 0.5, size: 1, primary: 'Soco esticado', secondary: 'Estilingue', ultimate: 'Chicotada total', stats: [3, 4, 4],
    look: { suit: 0xd9318a, dark: 0x7a1c52, accent: 0xffd23c, skin: 0xd59a70, hair: 0x2a1a3a, cape: null, bulk: 0.9, extra: 'emblem' },
  },
];

/** Uma forma animal do Metamorfo. */
function beast(id: number, kind: Beast, name: string, o: Partial<Form> & { coat: number }): Form {
  return {
    id, name: `Metamorfo ${name}`, title: `Agora você é ${name.toLowerCase()}`, color: 0x6ee05a, flies: false,
    speed: 1, fly: 1, jump: 1.2, reach: 1, force: 1, armor: 0.8, size: 1, primary: 'Ataque selvagem', secondary: 'Virar outro bicho', ultimate: 'Estouro da manada', stats: [4, 4, 4], beast: kind,
    look: { suit: o.coat, dark: o.coat, accent: 0x6ee05a, skin: o.coat, hair: o.coat, cape: null, bulk: 1, extra: 'none' }, ...o,
  };
}

FORMS.push(
  // O primeiro é o que aparece na tabela de avatares.
  { ...beast(FormId.Metamorfo, Beast.Gorila, 'Gorila', { coat: 0x26262c, size: 1.55, force: 2.4, reach: 1.8, armor: 0.45, jump: 1.8 }), look: { suit: 0x26262c, dark: 0x1b1b20, accent: 0x4a4a52, skin: 0x3c3a40, hair: 0x17171a, cape: null, bulk: 1.55, extra: 'none' }, title: 'Vira qualquer bicho; comece de gorila', stats: [5, 3, 4] },
  beast(10, Beast.Lobo, 'Lobo', { coat: 0x6d717a, speed: 2.4, jump: 1.6 }),
  beast(11, Beast.Aguia, 'Águia', { coat: 0x5a3d26, flies: true, fly: 1.4, armor: 1 }),
  beast(12, Beast.Touro, 'Touro', { coat: 0x3a2418, speed: 2, force: 2.2, reach: 1.5, armor: 0.45 }),
  beast(13, Beast.Elefante, 'Elefante', { coat: 0x8d8f96, speed: 1.2, force: 3, reach: 2.6, armor: 0.3, jump: 0.8 }),
  beast(14, Beast.Rex, 'Tiranossauro', { coat: 0x4f6b35, speed: 1.6, force: 3.2, reach: 2.8, armor: 0.3 }),
  beast(15, Beast.Gato, 'Gato', { coat: 0xe09a4a, speed: 1.6, jump: 2.4, force: 0.4, reach: 0.6, armor: 1 }),
  beast(16, Beast.Cavalo, 'Cavalo', { coat: 0x8a5430, speed: 3, jump: 1.7, force: 1.4 }),
  beast(17, Beast.Cachorro, 'Cachorro', { coat: 0xc98d4f, speed: 1.9, jump: 1.5, force: 0.7 }),
  beast(18, Beast.Vaca, 'Vaca', { coat: 0xf2efe8, force: 1.4, armor: 0.6 }),
  beast(19, Beast.Camelo, 'Camelo', { coat: 0xcba26b, speed: 1.7, armor: 0.6 }),
  beast(20, Beast.Pombo, 'Pombo', { coat: 0x8b96a8, flies: true, fly: 0.8, force: 0.2, reach: 0.5, armor: 1 }),
);
