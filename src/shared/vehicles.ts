export const enum CarType { Hatch, Sedan, Suv, Pickup, Van, Taxi, Bus, Moto }

export const VEHICLES = [
  { half: { x: 0.95, y: 0.74, z: 1.9 }, mass: 950, speed: 10 },
  { half: { x: 0.98, y: 0.72, z: 2.2 }, mass: 1150, speed: 10 },
  { half: { x: 1.05, y: 0.86, z: 2.2 }, mass: 1500, speed: 9.5 },
  { half: { x: 1.05, y: 0.88, z: 2.5 }, mass: 1700, speed: 9 },
  { half: { x: 1.08, y: 1.08, z: 2.4 }, mass: 1900, speed: 8.5 },
  { half: { x: 0.98, y: 0.78, z: 2.2 }, mass: 1150, speed: 10 },
  { half: { x: 1.3, y: 1.5, z: 4.4 }, mass: 4500, speed: 7 },
  { half: { x: 0.36, y: 0.72, z: 1.05 }, mass: 180, speed: 12 },
] as const;

export const PAINTS = [0xd8362f, 0x1f6fd1, 0xf2f3f5, 0x23272f, 0xaab2bd, 0x2a9d62, 0xf08c1f, 0x7d4fc4, 0x8b1f2a, 0x1aa6b7];

/** Chance relativa de cada tipo no trânsito. */
export const TRAFFIC_MIX = [
  CarType.Hatch, CarType.Hatch, CarType.Hatch, CarType.Sedan, CarType.Sedan, CarType.Suv, CarType.Suv,
  CarType.Pickup, CarType.Van, CarType.Taxi, CarType.Taxi, CarType.Bus, CarType.Moto, CarType.Moto, CarType.Moto,
];
