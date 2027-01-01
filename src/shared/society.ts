/**
 * A população de cada cidade: famílias, idades, casa, trabalho, rotina e
 * história. Tudo sai da seed, então as pessoas já existem (e seguem a rotina)
 * antes de o jogador chegar perto. Usado pela simulação e pela tela.
 */
import { CITY_RADIUS, MACRO, blockKey } from './constants';
import { createRng, type Rng } from './rng';
import { THEMES } from './themes';
import { MOON, PLACES, isCity, themeOf } from './worldgen';

export { PLACES };

/** Gênero do modelo: 0 = feminino, 1 = masculino. */
export type Gender = 0 | 1;
export type AgeGroup = 'criança' | 'adolescente' | 'jovem' | 'adulto' | 'idoso';
export type Activity = 'dormindo' | 'em casa' | 'indo' | 'trabalho' | 'escola' | 'almoço' | 'lazer';

export interface Spot { i: number; j: number }

export interface Person {
  id: number;
  index: number;
  theme: number;
  first: string;
  last: string;
  gender: Gender;
  age: number;
  household: number;
  home: Spot;
  work: Spot;
  leisure: Spot;
  job: string;
  hobby: string;
  trait: string;
  dream: string;
  partner: number | null;
  parents: number[];
  children: number[];
  /** Nome do bicho da casa. */
  pet: string | null;
  bravery: number;
  curiosity: number;
  sociability: number;
  /** Deslocamento pessoal da rotina, em horas. */
  offset: number;
}

export interface City { mx: number; mz: number; theme: number; people: Person[] }

export const ageGroup = (age: number): AgeGroup =>
  age < 13 ? 'criança' : age < 18 ? 'adolescente' : age < 31 ? 'jovem' : age < 65 ? 'adulto' : 'idoso';

const NAMES: { f: string[]; m: string[]; last: string[] }[] = [
  {
    f: ['Ana', 'Beatriz', 'Camila', 'Débora', 'Fernanda', 'Gabriela', 'Helena', 'Isabela', 'Júlia', 'Larissa', 'Mariana', 'Patrícia', 'Rafaela', 'Sofia', 'Vitória', 'Luana'],
    m: ['André', 'Bruno', 'Caio', 'Diego', 'Eduardo', 'Felipe', 'Gustavo', 'Henrique', 'João', 'Leandro', 'Marcos', 'Pedro', 'Rafael', 'Thiago', 'Vinícius', 'Davi'],
    last: ['Silva', 'Souza', 'Oliveira', 'Santos', 'Pereira', 'Lima', 'Carvalho', 'Ferreira', 'Rodrigues', 'Almeida', 'Nascimento', 'Ribeiro', 'Barbosa', 'Teixeira'],
  },
  {
    f: ['Aiko', 'Emi', 'Hana', 'Kaori', 'Mei', 'Rin', 'Sakura', 'Yui', 'Yuki', 'Nanami', 'Akari', 'Mio'],
    m: ['Daiki', 'Haruto', 'Hiroshi', 'Kaito', 'Kenji', 'Ren', 'Riku', 'Sora', 'Takumi', 'Yuto', 'Ryota', 'Shin'],
    last: ['Sato', 'Suzuki', 'Takahashi', 'Tanaka', 'Watanabe', 'Ito', 'Yamamoto', 'Nakamura', 'Kobayashi', 'Kato'],
  },
  {
    f: ['Amélie', 'Camille', 'Chloé', 'Élise', 'Inès', 'Juliette', 'Léa', 'Manon', 'Margaux', 'Zoé', 'Louise', 'Sarah'],
    m: ['Antoine', 'Baptiste', 'Étienne', 'Gabriel', 'Hugo', 'Julien', 'Louis', 'Lucas', 'Mathis', 'Nathan', 'Théo', 'Rémi'],
    last: ['Martin', 'Bernard', 'Dubois', 'Laurent', 'Moreau', 'Simon', 'Michel', 'Leroy', 'Roux', 'Fournier'],
  },
  {
    f: ['Amira', 'Dalia', 'Farida', 'Hana', 'Layla', 'Mariam', 'Nadia', 'Nour', 'Salma', 'Yasmin', 'Rania', 'Aya'],
    m: ['Ahmed', 'Amr', 'Hassan', 'Karim', 'Khaled', 'Mahmoud', 'Mostafa', 'Omar', 'Tarek', 'Youssef', 'Sami', 'Adel'],
    last: ['Hassan', 'Ibrahim', 'Mansour', 'Fahmy', 'Saleh', 'Naguib', 'Farouk', 'Sayed', 'Aziz', 'Shawky'],
  },
  {
    f: ['Ashley', 'Brooke', 'Chelsea', 'Emily', 'Grace', 'Hannah', 'Madison', 'Megan', 'Olivia', 'Taylor', 'Ava', 'Chloe'],
    m: ['Austin', 'Brandon', 'Chris', 'Dylan', 'Ethan', 'Jake', 'Logan', 'Mason', 'Ryan', 'Tyler', 'Noah', 'Wyatt'],
    last: ['Johnson', 'Smith', 'Brown', 'Miller', 'Davis', 'Wilson', 'Anderson', 'Carter', 'Brooks', 'Parker'],
  },
];

/** [cargo feminino, cargo masculino] */
const JOBS: [string, string][] = [
  ['Professora', 'Professor'], ['Enfermeira', 'Enfermeiro'], ['Médica', 'Médico'], ['Engenheira', 'Engenheiro'],
  ['Padeira', 'Padeiro'], ['Motorista de ônibus', 'Motorista de ônibus'], ['Programadora', 'Programador'],
  ['Vendedora', 'Vendedor'], ['Cozinheira', 'Cozinheiro'], ['Arquiteta', 'Arquiteto'], ['Mecânica', 'Mecânico'],
  ['Jornalista', 'Jornalista'], ['Cabeleireira', 'Cabeleireiro'], ['Advogada', 'Advogado'], ['Eletricista', 'Eletricista'],
  ['Bombeira', 'Bombeiro'], ['Designer', 'Designer'], ['Bancária', 'Bancário'], ['Feirante', 'Feirante'], ['Cientista', 'Cientista'],
];
const HOBBIES = ['futebol', 'fotografia', 'jardinagem', 'violão', 'corrida', 'cozinhar', 'quadrinhos', 'dança', 'pesca', 'xadrez', 'videogame', 'pintura', 'observar pássaros', 'ciclismo'];
/** [feminino, masculino] */
const TRAITS: [string, string][] = [
  ['bem-humorada', 'bem-humorado'], ['tímida', 'tímido'], ['teimosa', 'teimoso'], ['generosa', 'generoso'], ['distraída', 'distraído'],
  ['curiosa', 'curioso'], ['pontual', 'pontual'], ['sonhadora', 'sonhador'], ['protetora', 'protetor'], ['falante', 'falante'],
];
const DREAMS = [
  'abrir o próprio negócio', 'viajar pelos cinco países', 'comprar uma casa com quintal', 'escrever um livro', 'ver a Terra do espaço',
  'aprender a tocar piano', 'reunir a família toda no fim do ano', 'ganhar um campeonato', 'conhecer um herói de verdade', 'descansar mais',
];
const PETS = ['Paçoca', 'Thor', 'Mel', 'Bidu', 'Luna', 'Pipoca', 'Nina', 'Faísca', 'Bolinha', 'Zeca', 'Amora', 'Rex'];

const ADULT = 18;

/** Onde se mora e onde se trabalha: cada cidade tem o seu contorno. */
const districtSpots = (mx: number, mz: number) => {
  const home: Spot[] = [];
  const work: Spot[] = [];
  for (let i = -CITY_RADIUS; i <= CITY_RADIUS; i++) {
    for (let j = -CITY_RADIUS; j <= CITY_RADIUS; j++) {
      if (!isCity(mx * MACRO + i, mz * MACRO + j)) continue;
      // Praça, parque, escola e hospital não são lugar de moradia nem escritório.
      if (Object.values(PLACES).some((p) => p.i === i && p.j === j)) continue;
      const d = Math.hypot(i, j);
      if (d >= 2.5) home.push({ i, j });
      if (d >= 1 && d <= 7) work.push({ i, j });
    }
  }
  return { home, work };
};
const POPULATION = 1100;

export const personId = (mx: number, mz: number, index: number) => ((mx + 32) * 64 + (mz + 32)) * 2048 + index;
export const cityOfPerson = (id: number) => {
  const c = Math.floor(id / 2048);
  return { mx: Math.floor(c / 64) - 32, mz: (c % 64) - 32, index: id % 2048 };
};

function generate(seed: number, mx: number, mz: number): City {
  const rng = createRng((seed ^ Math.imul((mx + 512) * 1024 + mz + 512, 0x85ebca6b)) >>> 0);
  const theme = themeOf(mx * MACRO, mz * MACRO);
  const SPOTS = districtSpots(mx, mz);
  const names = NAMES[theme]!;
  const people: Person[] = [];
  const at = (s: Spot): Spot => ({ i: mx * MACRO + s.i, j: mz * MACRO + s.j });
  let household = 0;

  const add = (age: number, gender: Gender, last: string, home: Spot, pet: string | null): Person => {
    const student = age < 23 && rng.chance(age < ADULT ? 1 : 0.5);
    const retired = age >= 65;
    const job = age < 6 ? 'Fica na creche' : student ? (age < ADULT ? (gender ? 'Aluno' : 'Aluna') : 'Universitário(a)')
      : retired ? (gender ? 'Aposentado' : 'Aposentada') : rng.pick(JOBS)[gender];
    const work = at(student || age < ADULT ? PLACES.school : job === 'Médico' || job === 'Médica' || job.startsWith('Enfermeir') ? PLACES.hospital : retired ? PLACES.square : rng.pick(SPOTS.work));
    const p: Person = {
      id: personId(mx, mz, people.length), index: people.length, theme,
      first: rng.pick(gender ? names.m : names.f), last, gender, age, household, home, work,
      leisure: at(rng.chance(0.35) ? PLACES.square : rng.chance(0.35) ? PLACES.park : rng.pick(SPOTS.work)),
      job, // Quem passou dos sessenta não cresceu com videogame.
      hobby: rng.pick(age >= 60 ? HOBBIES.filter((h) => h !== 'videogame') : HOBBIES), trait: rng.pick(TRAITS)[gender], dream: rng.pick(DREAMS),
      partner: null, parents: [], children: [], pet,
      bravery: rng.next(), curiosity: rng.next(), sociability: rng.next(), offset: rng.range(-0.7, 0.7),
    };
    people.push(p);
    return p;
  };
  const marry = (a: Person, b: Person) => { a.partner = b.index; b.partner = a.index; };

  while (people.length < POPULATION) {
    const home = at(rng.pick(SPOTS.home));
    const last = rng.pick(names.last);
    const pet = rng.chance(0.3) ? rng.pick(PETS) : null;
    const r = rng.next();
    if (r < 0.15) add(rng.int(19, 55), rng.int(0, 1) as Gender, last, home, pet);
    else if (r < 0.3) {
      // Avós: casal ou viúvo(a), às vezes com filhos adultos que já saíram de casa.
      const elder = add(rng.int(65, 86), rng.int(0, 1) as Gender, last, home, pet);
      const elders = [elder];
      if (rng.chance(0.6)) {
        const other = add(rng.int(65, 86), (1 - elder.gender) as Gender, last, home, pet);
        marry(elder, other);
        elders.push(other);
      }
      for (const child of people) {
        if (elder.children.length >= 2) break;
        if (child.parents.length || child.age < ADULT || child.age > Math.min(...elders.map((e) => e.age)) - 20 || child.household === household) continue;
        if (!rng.chance(0.3) || child.children.length || elder.children.some((c) => people[c]!.first === child.first)) continue;
        for (const e of elders) { e.children.push(child.index); child.parents.push(e.index); }
        child.last = elder.last;
      }
    } else {
      const age = rng.int(24, 50);
      const first = add(age, rng.int(0, 1) as Gender, last, home, pet);
      const parents = [first];
      if (r > 0.42) {
        const other = add(Math.max(20, age + rng.int(-5, 5)), rng.chance(0.93) ? ((1 - first.gender) as Gender) : first.gender, last, home, pet);
        marry(first, other);
        parents.push(other);
      }
      const kids = r > 0.42 && r < 0.6 ? 0 : rng.int(1, 3);
      const oldest = Math.min(17, Math.min(...parents.map((p) => p.age)) - 18);
      for (let k = 0; k < kids && oldest >= 3; k++) {
        const child = add(rng.int(3, oldest), rng.int(0, 1) as Gender, last, home, pet);
        // Irmãos não repetem o nome.
        const list = child.gender ? names.m : names.f;
        while (first.children.some((c) => people[c]!.first === child.first)) child.first = rng.pick(list);
        for (const p of parents) { p.children.push(child.index); child.parents.push(p.index); }
      }
    }
    household++;
  }
  return { mx, mz, theme, people };
}

const cache = new Map<string, City>();

export function cityPopulation(seed: number, mx: number, mz: number): City {
  // Ninguém nasce na Lua: quem está lá veio da primeira cidade.
  if (Math.abs(mz - MOON) <= 2) [mx, mz] = [0, 0];
  const key = `${seed}:${mx}:${mz}`;
  let city = cache.get(key);
  if (!city) {
    city = generate(seed, mx, mz);
    cache.set(key, city);
    if (cache.size > 12) cache.delete(cache.keys().next().value!);
  }
  return city;
}

export function findPerson(seed: number, id: number): Person | null {
  const { mx, mz, index } = cityOfPerson(id);
  return cityPopulation(seed, mx, mz).people[index] ?? null;
}

export interface Routine { activity: Activity; spot: Spot; outside: number; text: string }

/** O que a pessoa está fazendo agora, onde, e a chance de estar na rua. */
export function routine(p: Person, hour: number): Routine {
  const h = (hour + p.offset + 24) % 24;
  const child = p.age < ADULT;
  const retired = p.age >= 65;
  const make = (activity: Activity, spot: Spot, outside: number, text: string): Routine => ({ activity, spot, outside, text });
  if (h < 6 || h >= 23) return make('dormindo', p.home, 0.03, 'Sem sono, saiu para tomar um ar');
  if (h < 7.5) return make('em casa', p.home, 0.3, p.pet ? `Passeando com ${p.pet}` : 'Começando o dia');
  if (h < 8.5) return make('indo', p.work, 1, child ? 'A caminho da escola' : retired ? 'Caminhada da manhã' : 'A caminho do trabalho');
  const place = child ? 'escola' : 'trabalho';
  if (h < 12) return retired ? make('lazer', p.leisure, 0.85, `Curtindo ${p.hobby}`) : make(place, p.work, child ? 0.35 : 0.45, child ? 'No intervalo da aula' : 'Resolvendo coisas do trabalho');
  if (h < 13.5) return make('almoço', p.work, 0.9, 'Saindo para almoçar');
  if (h < (child ? 16 : 18)) return retired ? make('lazer', p.leisure, 0.7, 'Passeando sem pressa') : make(place, p.work, child ? 0.3 : 0.4, child ? 'Na aula de educação física' : 'Numa pausa do expediente');
  if (h < 21) return make('lazer', p.leisure, 0.85, child ? 'Brincando' : `Aproveitando a folga: ${p.hobby}`);
  return make('em casa', p.home, 0.2, 'Voltando para casa');
}

/** Quem deveria estar em cada quarteirão da cidade nesta hora. */
const presence = new Map<string, Map<number, number[]>>();

export function presentAt(city: City, seed: number, hour: number): Map<number, number[]> {
  const slot = Math.floor(hour);
  const key = `${seed}:${city.mx}:${city.mz}:${slot}`;
  let map = presence.get(key);
  if (map) return map;
  map = new Map();
  for (const p of city.people) {
    const r = routine(p, slot + 0.5);
    // Sorteio estável por pessoa e hora: decide se ela está ao ar livre.
    const roll = Math.abs(Math.sin(p.id * 12.9898 + slot * 78.233) * 43758.5453) % 1;
    if (roll > r.outside) continue;
    const block = blockKey(r.spot.i, r.spot.j);
    const list = map.get(block);
    if (list) list.push(p.index);
    else map.set(block, [p.index]);
  }
  presence.set(key, map);
  if (presence.size > 30) presence.delete(presence.keys().next().value!);
  return map;
}

/** 0 = nada, 1 = grávida, 2 = com um bebê de colo. */
export type FamilyStage = 0 | 1 | 2;
export interface Family { stage: FamilyStage; month: number; baby: string }

/** Dias de um ciclo: gravidez, depois bebê de colo, depois vida normal. */
const CYCLE = 15;
const PREGNANCY = 5;
const BABY = 5;

/**
 * Gravidez e nascimento em função do dia do jogo. Como a rotina, sai da
 * identidade da pessoa: nada precisa ser salvo além do dia.
 */
export function familyOf(city: City, p: Person, day: number): Family {
  const none: Family = { stage: 0, month: 0, baby: '' };
  if (p.gender !== 0 || p.age < 20 || p.age > 42 || p.partner === null || city.people[p.partner]!.gender !== 1) return none;
  const rng = createRng(p.id * 22695477 + 11);
  if (!rng.chance(0.5)) return none;
  const phase = (day + rng.int(0, CYCLE - 1)) % CYCLE;
  if (phase >= PREGNANCY + BABY) return none;
  const names = NAMES[city.theme]!;
  const baby = rng.pick(rng.chance(0.5) ? names.f : names.m);
  return phase < PREGNANCY ? { stage: 1, month: 1 + Math.floor((phase * 9) / PREGNANCY), baby } : { stage: 2, month: 0, baby };
}

export const fullName = (p: Person) => `${p.first} ${p.last}`;

export interface Relative { relation: string; name: string; age: number; index: number }

/** Parentes conhecidos, do mais velho para o mais novo na árvore. */
export function relatives(city: City, p: Person): Relative[] {
  const out: Relative[] = [];
  const push = (index: number, f: string, m: string) => {
    const r = city.people[index]!;
    if (index !== p.index && !out.some((o) => o.index === index)) out.push({ relation: r.gender ? m : f, name: fullName(r), age: r.age, index });
  };
  for (const parent of p.parents) for (const g of city.people[parent]!.parents) push(g, 'Avó', 'Avô');
  for (const parent of p.parents) push(parent, 'Mãe', 'Pai');
  if (p.partner !== null) push(p.partner, p.age >= ADULT ? 'Companheira' : 'Namorada', p.age >= ADULT ? 'Companheiro' : 'Namorado');
  for (const parent of p.parents) for (const s of city.people[parent]!.children) push(s, 'Irmã', 'Irmão');
  for (const c of p.children) push(c, 'Filha', 'Filho');
  for (const c of p.children) for (const g of city.people[c]!.children) push(g, 'Neta', 'Neto');
  return out;
}

/** Ano em que o jogo se passa, para datar as histórias. */
const YEAR = 2026;

/** A história de vida, montada a partir dos dados da pessoa. */
export function biography(city: City, p: Person): string[] {
  const rng: Rng = createRng(p.id * 2654435761);
  const theme = THEMES[city.theme]!;
  const born = YEAR - p.age;
  const lines = [`${born}: nasceu em ${theme.city}, ${theme.country}.`];
  if (p.age >= 7) lines.push(`${born + 6}: entrou na escola e descobriu o gosto por ${p.hobby}.`);
  if (p.age >= 16 && rng.chance(0.6)) lines.push(`${born + 15}: ${rng.pick(['mudou de bairro com a família', 'ganhou a primeira bicicleta e quase nunca mais parou em casa', 'fez um melhor amigo que mantém até hoje', 'levou a primeira decepção amorosa'])}.`);
  if (p.age >= 24 && !p.job.startsWith('Aposentad')) lines.push(`${born + rng.int(20, 23)}: começou a trabalhar como ${p.job.toLowerCase()}.`);
  if (p.partner !== null && p.age >= 20) {
    const other = city.people[p.partner]!;
    lines.push(`${YEAR - rng.int(1, Math.max(1, Math.min(p.age, other.age) - 19))}: foi morar com ${other.first}.`);
  }
  for (const c of p.children) {
    const child = city.people[c]!;
    lines.push(`${YEAR - child.age}: nasceu ${child.first}.`);
  }
  if (p.job.startsWith('Aposentad')) lines.push(`${born + 64}: aposentou-se depois de uma vida de trabalho.`);
  lines.push(`Hoje: é ${p.trait} e sonha em ${p.dream}.`);
  return lines.sort((a, b) => (a.startsWith('Hoje') ? 1 : b.startsWith('Hoje') ? -1 : a.localeCompare(b)));
}

export interface Look {
  scale: number;
  head: number;
  shirt: number;
  pants: number;
  skin: number;
  hair: number;
  /** 0 curto, 1 longo, 2 coque, 3 black power, 4 rabo de cavalo, 5 careca */
  style: number;
  skirt: boolean;
  glasses: boolean;
  cap: boolean;
  backpack: boolean;
  cane: boolean;
  shoes: number;
  width: number;
}

const SHIRTS = [0xe8504a, 0x3f86d8, 0xf2b33d, 0x4fae74, 0x9c6bd0, 0xf2f0ea, 0x2f3a4c, 0xf08a5c, 0x35b3b0, 0xd9638f, 0x7a9e3a, 0xc94f7c];
const PANTS = [0x2f3b55, 0x3d3d45, 0x6b5a45, 0x8a97a8, 0x26303a, 0x7a4f3a, 0xc9b896, 0x4a6fa5];
const SKINS = [0xf6d3b3, 0xe8b48e, 0xc98d62, 0xa56a44, 0x7c4a2d, 0x5a3420];
const HAIR = [0x1c1512, 0x3a2619, 0x6b4223, 0xb5853f, 0x9c3f22, 0x1f1f27];
const SHOES = [0x2a2d36, 0x6b4a30, 0xf2f2f2, 0xc0392b, 0x2e5c8a];

/** Aparência estável: a mesma pessoa é sempre desenhada igual. */
export function lookOf(p: Person): Look {
  const rng = createRng(p.id * 40503 + 7);
  const group = ageGroup(p.age);
  const height = group === 'criança' ? 0.52 + (p.age - 3) * 0.028 : group === 'adolescente' ? 0.84 + (p.age - 13) * 0.025
    : (p.gender ? 1.01 : 0.95) * rng.range(0.95, 1.06) * (group === 'idoso' ? 0.96 : 1);
  const old = group === 'idoso' || (p.age > 52 && rng.chance(0.4));
  const style = p.gender
    ? (p.age > 45 && rng.chance(0.25) ? 5 : rng.chance(0.75) ? 0 : rng.chance(0.6) ? 3 : 1)
    : rng.pick([1, 1, 1, 2, 3, 4, 4, 0]);
  return {
    scale: height,
    head: group === 'criança' ? 1.22 : group === 'adolescente' ? 1.06 : 1,
    shirt: rng.pick(SHIRTS),
    pants: rng.pick(PANTS),
    skin: rng.pick(SKINS),
    hair: old ? rng.pick([0x9a948d, 0xc9c5be, 0x78726c]) : rng.pick(HAIR),
    style,
    skirt: !p.gender && rng.chance(0.4),
    glasses: rng.chance(group === 'idoso' ? 0.55 : 0.16),
    cap: p.gender === 1 && style !== 3 && rng.chance(0.2),
    backpack: (group === 'criança' || group === 'adolescente') ? rng.chance(0.7) : rng.chance(0.12),
    cane: group === 'idoso' && rng.chance(0.35),
    shoes: rng.pick(SHOES),
    width: rng.range(0.9, 1.12) * (group === 'criança' ? 0.95 : 1),
  };
}
