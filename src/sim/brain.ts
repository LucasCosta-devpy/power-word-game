/**
 * Árvore de decisão dos moradores. Cada ramo testa uma condição sobre o que a
 * pessoa percebe; o caminho percorrido fica registrado e pode ser inspecionado.
 */
import { Gesture } from '../shared/protocol';
import { ageGroup, type Person, type Routine } from '../shared/society';

export interface Percept {
  person: Person;
  routine: Routine;
  danger: boolean;
  /** Decidiu não fugir. */
  fighting?: boolean;
  /** Distância horizontal até o herói e altura dele. */
  distance: number;
  altitude: number;
  holding: boolean;
  fame: number;
  /** Nome de um adulto da família por perto. */
  guardian: string | null;
  /** Nome de um filho por perto. */
  child: string | null;
  fallenNear: boolean;
  /** 0..1, sorteado a cada encontro. */
  whim: number;
}

export interface Choice {
  action: string;
  thought: string;
  gesture: Gesture;
  /** Para e olha para o herói. */
  stop: boolean;
  say: string | null;
}

type Node = (c: Percept, path: string[]) => Choice | null;

const leaf = (name: string, when: (c: Percept) => boolean, make: (c: Percept) => Partial<Choice>): Node => (c, path) => {
  if (!when(c)) return null;
  path.push(name);
  return { action: name, thought: '', gesture: Gesture.None, stop: false, say: null, ...make(c) };
};

const branch = (name: string, when: (c: Percept) => boolean, ...children: Node[]): Node => (c, path) => {
  if (!when(c)) return null;
  path.push(name);
  for (const child of children) {
    const result = child(c, path);
    if (result) return result;
  }
  path.pop();
  return null;
};

const always = () => true;
const pick = (c: Percept, list: string[]) => list[Math.floor(c.whim * list.length) % list.length]!;
const isChild = (c: Percept) => ageGroup(c.person.age) === 'criança';
const isTeen = (c: Percept) => ageGroup(c.person.age) === 'adolescente';
export const seesHero = (distance: number, altitude: number) => (altitude < 6 ? distance < 15 : altitude < 45 && distance < 28);

const tree: Node = branch(
  'Decidir', always,
  branch(
    'Há perigo?', (c) => c.danger,
    leaf('Enfrentar', (c) => !!c.fighting, () => ({ thought: 'Alguém tem que defender esta rua.' })),
    leaf('Correr para a família', (c) => isChild(c) && !!c.guardian, (c) => ({ thought: `Quero ficar perto de ${c.guardian}!`, say: `${c.guardian!.split(' ')[0]}, me espera!` })),
    leaf('Proteger o filho', (c) => !!c.child, (c) => ({ thought: `Primeiro ${c.child}. Depois eu penso em mim.`, say: 'Vem comigo, rápido!' })),
    leaf('Ajudar quem caiu', (c) => c.fallenNear && c.person.bravery > 0.75 && !isChild(c), () => ({ thought: 'Não vou deixar essa pessoa no chão.', say: 'Levanta, eu te ajudo!' })),
    leaf('Se abaixar', (c) => c.person.bravery < 0.2, () => ({ thought: 'Minhas pernas não obedecem.' })),
    leaf('Fugir', always, (c) => ({ thought: c.person.home ? 'Preciso sair daqui e voltar para casa.' : 'Preciso sair daqui.' })),
  ),
  branch(
    'Vê o herói?', (c) => seesHero(c.distance, c.altitude),
    branch(
      'Ele é conhecido como vilão?', (c) => c.fame <= -45,
      leaf('Encarar e vaiar', (c) => c.person.bravery > 0.65 && !isChild(c), (c) => ({ gesture: Gesture.Point, stop: true, thought: 'Alguém precisa dizer umas verdades.', say: pick(c, ['Vai embora daqui!', 'Olha o estrago que você fez!', 'A cidade não quer você!']) })),
      leaf('Afastar-se com medo', always, (c) => ({ gesture: Gesture.Fear, stop: true, thought: 'Não quero ser a próxima vítima.', say: pick(c, ['É ele! O vilão!', 'Por favor, não!', 'Não olha nos olhos...']) })),
    ),
    leaf('Apontar para o que ele carrega', (c) => c.holding, () => ({ gesture: Gesture.Point, stop: true, thought: 'Como alguém levanta isso?!', say: 'Olha o que ele tá segurando!' })),
    leaf('Acenar toda animada', (c) => isChild(c), (c) => ({ gesture: Gesture.Wave, stop: true, thought: 'É um herói de verdade!', say: pick(c, ['Olha, um herói!', 'Oi, herói! Oi!', 'Quero voar também!']) })),
    leaf('Apontar para o céu', (c) => c.altitude > 6, (c) => ({ gesture: Gesture.Point, stop: true, thought: 'Uma pessoa voando. Voando!', say: pick(c, ['Olha lá em cima!', 'Tá voando!', 'Você viu aquilo?']) })),
    leaf('Aplaudir', (c) => c.fame >= 25 && c.whim < 0.5, (c) => ({ gesture: Gesture.Cheer, stop: true, thought: 'Graças a ele estou em segurança.', say: pick(c, ['Nosso herói!', 'Obrigado por tudo!', 'Arrasou!']) })),
    leaf('Tirar uma foto', (c) => (isTeen(c) && c.whim < 0.8) || c.person.curiosity > 0.6, (c) => ({ gesture: Gesture.Photo, stop: true, thought: 'Ninguém vai acreditar sem foto.', say: pick(c, ['Posso tirar uma foto?', 'Vou postar isso!', 'Faz pose!']) })),
    leaf('Cumprimentar', (c) => c.person.sociability > 0.35, (c) => ({ gesture: Gesture.Wave, stop: c.distance < 7, thought: 'Não custa ser educado.', say: pick(c, ['E aí, herói!', 'Bom te ver por aqui!', 'Tudo certo?']) })),
    leaf('Olhar curioso', always, () => ({ gesture: Gesture.Look, thought: 'Quem será essa figura?' })),
  ),
  branch(
    'Seguir a rotina', always,
    leaf('Descansar', (c) => c.routine.activity === 'dormindo' || c.routine.activity === 'em casa', (c) => ({ thought: c.routine.text })),
    leaf('Ir ao compromisso', (c) => c.routine.activity === 'indo', (c) => ({ thought: c.routine.text })),
    leaf('Estudar', (c) => c.routine.activity === 'escola', (c) => ({ thought: c.routine.text })),
    leaf('Trabalhar', (c) => c.routine.activity === 'trabalho', (c) => ({ thought: c.routine.text })),
    leaf('Almoçar', (c) => c.routine.activity === 'almoço', (c) => ({ thought: c.routine.text })),
    leaf('Aproveitar o tempo livre', always, (c) => ({ thought: c.routine.text })),
  ),
);

export function decide(percept: Percept): { choice: Choice; path: string[] } {
  const path: string[] = [];
  return { choice: tree(percept, path)!, path };
}
