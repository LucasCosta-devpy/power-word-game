/** As missões: lado (herói ou vilão), objetivo e recompensa em fama. */
export const enum MissionId { Resgate, Incendio, Assalto, Vilao, Monstro, Invasao, Demolicao, CarroForte, Caos, Guardia, Gangues }

export interface Mission {
  id: MissionId;
  side: 'herói' | 'vilão';
  name: string;
  brief: string;
  objective: string;
  /** Tempo limite em segundos (0 = sem limite). */
  time: number;
  reward: number;
}

export const MISSIONS: Mission[] = [
  { id: MissionId.Resgate, side: 'herói', name: 'Resgate nos telhados', brief: 'Três pessoas ficaram presas no alto de prédios.', objective: 'Chegue perto de cada pessoa', time: 150, reward: 12 },
  { id: MissionId.Incendio, side: 'herói', name: 'Incêndio no quarteirão', brief: 'O fogo se espalha. Vento ou gelo apagam.', objective: 'Apague os focos (G no Aurora, ou Nevasca)', time: 150, reward: 12 },
  { id: MissionId.Assalto, side: 'herói', name: 'Assalto ao banco', brief: 'Os ladrões fogem num furgão preto.', objective: 'Pare o furgão', time: 100, reward: 12 },
  { id: MissionId.Vilao, side: 'herói', name: 'Vilão à solta', brief: 'Um morador ganhou poderes e está furioso.', objective: 'Derrote o vilão', time: 0, reward: 10 },
  { id: MissionId.Monstro, side: 'herói', name: 'Monstro gigante', brief: 'Os sismógrafos enlouqueceram.', objective: 'Derrube a criatura', time: 0, reward: 15 },
  { id: MissionId.Invasao, side: 'herói', name: 'Invasão alienígena', brief: 'Um objeto gigante entrou na atmosfera.', objective: 'Destrua a nave-mãe', time: 0, reward: 20 },
  { id: MissionId.Demolicao, side: 'vilão', name: 'Demolição', brief: 'Alguém paga bem para ver aquele prédio no chão.', objective: 'Destrua o prédio marcado', time: 150, reward: -15 },
  { id: MissionId.CarroForte, side: 'vilão', name: 'Carro-forte', brief: 'O dinheiro da cidade está passando na rua.', objective: 'Destrua o carro-forte e leve o dinheiro ao esconderijo', time: 150, reward: -14 },
  { id: MissionId.Caos, side: 'vilão', name: 'Caos no trânsito', brief: 'Faça a cidade parar.', objective: 'Exploda 5 veículos', time: 120, reward: -12 },
  { id: MissionId.Guardia, side: 'vilão', name: 'Derrubar a Guardiã', brief: 'A Guardiã Solar vem atrás de você. Acabe com ela.', objective: 'Derrote a Guardiã Solar', time: 0, reward: -10 },
  { id: MissionId.Gangues, side: 'herói', name: 'Guerra de gangues', brief: 'Duas gangues transformaram o bairro num campo de batalha.', objective: 'Derrube os integrantes das duas gangues', time: 0, reward: 14 },
];
