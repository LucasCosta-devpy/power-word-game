/** Tipos de ameaça (e de alvo de missão), com os atributos usados nos dois lados. */
export const enum ThreatKind { Piro, Golias, Vendaval, Golem, Serpe, Alien, Ship, Police, Guardian, Fire, Victim, Van, PoliceCar, GangRed, GangBlue, Demolisher, Specter, Swat, SwatVan, Soldier, ArmyTruck, Tank, Heli, SuperSoldier, Robber }
export const enum ThreatState { Emerging, Moving, Attacking, Stunned, Dying }

export interface ThreatDef {
  name: string;
  hp: number;
  radius: number;
  height: number;
  speed: number;
  /** Intervalo entre ataques, em segundos (0 = não ataca). */
  cooldown: number;
  /** Fama ganha (ou perdida) ao derrotar. */
  fame: number;
  /** Aparece na barra de chefe. */
  boss: boolean;
}

const def = (name: string, hp: number, radius: number, height: number, speed: number, cooldown: number, fame: number, boss = false): ThreatDef =>
  ({ name, hp, radius, height, speed, cooldown, fame, boss });

export const THREATS: Record<ThreatKind, ThreatDef> = {
  [ThreatKind.Piro]: def('Piromante', 520, 0.7, 2.1, 6, 1.4, 15, true),
  [ThreatKind.Golias]: def('Golias', 900, 1.4, 4.6, 5, 2.2, 18, true),
  [ThreatKind.Vendaval]: def('Vendaval', 460, 0.7, 2.1, 12, 2.4, 15, true),
  [ThreatKind.Golem]: def('Golem de Pedra', 2600, 5, 22, 3, 1.5, 32, true),
  [ThreatKind.Serpe]: def('Leviatã', 3000, 6, 22, 3.4, 1.8, 36, true),
  [ThreatKind.Alien]: def('Invasor', 70, 0.6, 1.9, 4.5, 2.2, 1),
  [ThreatKind.Ship]: def('Nave-mãe', 1600, 9, 5, 4, 1.8, 24, true),
  [ThreatKind.Police]: def('Policial', 80, 0.5, 1.9, 6, 1.6, -4),
  [ThreatKind.Guardian]: def('Guardiã Solar', 1100, 0.7, 2.1, 17, 1.1, -25, true),
  [ThreatKind.Fire]: def('Fogo', 60, 1.8, 2.5, 0, 0, 0),
  [ThreatKind.Victim]: def('Pessoa em perigo', 1, 0.5, 1.8, 0, 0, 0),
  [ThreatKind.Van]: def('Furgão', 260, 1.8, 2.4, 17, 0, 0, true),
  [ThreatKind.PoliceCar]: def('Viatura', 220, 1.7, 1.8, 17, 0, -3),
  [ThreatKind.GangRed]: def('Gangue Vermelha', 90, 0.6, 1.9, 5.5, 1.7, 2),
  [ThreatKind.GangBlue]: def('Gangue Azul', 90, 0.6, 1.9, 5.5, 1.7, 2),
  [ThreatKind.Demolisher]: def('Aríete', 1300, 1.4, 4, 10, 2.6, 22, true),
  [ThreatKind.Specter]: def('Espectro', 620, 0.7, 2.2, 6, 2.4, 18, true),
  [ThreatKind.Swat]: def('Tropa de Choque', 230, 0.55, 2, 5.5, 1.1, -5),
  [ThreatKind.SwatVan]: def('Blindado', 500, 1.9, 2.4, 17, 0, -4),
  [ThreatKind.Soldier]: def('Soldado', 170, 0.5, 1.9, 6, 0.7, -4),
  [ThreatKind.ArmyTruck]: def('Caminhão do Exército', 550, 1.9, 2.8, 15, 0, -5),
  [ThreatKind.Tank]: def('Tanque', 1400, 3, 3.1, 7, 3, -10, true),
  [ThreatKind.Heli]: def('Helicóptero', 520, 2.4, 2.6, 22, 0.35, -8),
  [ThreatKind.SuperSoldier]: def('Supersoldado', 750, 0.8, 2.5, 17, 1.2, -10),
  [ThreatKind.Robber]: def('Ladrão', 30, 0.5, 1.9, 6.3, 0, 4),
};

export const isGang = (kind: ThreatKind) => kind === ThreatKind.GangRed || kind === ThreatKind.GangBlue;

/** Viaturas que chegam pelas ruas e desembarcam a tropa. */
export const isTransport = (kind: ThreatKind) => kind === ThreatKind.PoliceCar || kind === ThreatKind.SwatVan || kind === ThreatKind.ArmyTruck;

/** As forças da lei, do guarda ao supersoldado. */
export const isLaw = (kind: ThreatKind) => isTransport(kind) || kind === ThreatKind.Police || kind === ThreatKind.Swat || kind === ThreatKind.Soldier
  || kind === ThreatKind.Tank || kind === ThreatKind.Heli || kind === ThreatKind.SuperSoldier;

/** Ameaças que atacam (as demais são objetivos). */
export const isHostile = (kind: ThreatKind) => kind !== ThreatKind.Fire && kind !== ThreatKind.Victim && kind !== ThreatKind.Van && kind !== ThreatKind.Robber && !isTransport(kind);
